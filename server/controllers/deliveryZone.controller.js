import DeliveryZoneModel from "../models/deliveryZone.model.js";
import { cleanString, isObjectId, money } from "../utils/security.js";
import { logAdminAction } from "../utils/auditLog.js";

const audit = (...args) => { try { const r = logAdminAction(...args); if (r?.catch) r.catch(() => {}) } catch {} }
const DEFAULT_ETA = "3-5 business days";

// Pincode entries may be:
//   exact  "110001"
//   prefix "110" or "110*"   (1-5 digits)
//   range  "110001-110099"
// Selection is shared by the PIN check and checkout pricing: exact beats
// prefix/range, a longer prefix / narrower range beats a broader one, and
// ties go to the lowest effective charge, then the oldest zone.
export function matchPincodeEntry(entry, pin) {
    const value = String(entry || "").trim();
    if (/^[1-9]\d{5}$/.test(value)) {
        return value === pin ? { kind: "exact", specificity: 100 } : null;
    }
    const range = value.match(/^([1-9]\d{5})-([1-9]\d{5})$/);
    if (range) {
        const [lo, hi] = [Number(range[1]), Number(range[2])];
        if (lo > hi) return null;
        const n = Number(pin);
        return n >= lo && n <= hi ? { kind: "range", specificity: 50 - Math.min(49, Math.floor((hi - lo) / 1000)) } : null;
    }
    const prefix = value.match(/^([1-9]\d{0,4})\*?$/);
    if (prefix) {
        return pin.startsWith(prefix[1]) ? { kind: "prefix", specificity: 60 + prefix[1].length } : null;
    }
    return null;
}

export function effectiveZoneCharge(zone, subTotalAmt = 0) {
    const charge = Math.max(0, Number(zone?.deliveryCharge) || 0);
    const freeAbove = Math.max(0, Number(zone?.freeDeliveryAbove) || 0);
    return freeAbove > 0 && Number(subTotalAmt || 0) >= freeAbove ? 0 : money(charge);
}

export function selectDeliveryZoneForPincode(zones, pin, subTotalAmt = 0) {
    if (!/^[1-9]\d{5}$/.test(String(pin || ""))) return null;
    let best = null;
    for (const zone of zones || []) {
        if (!zone || zone.isActive === false) continue;
        for (const entry of zone.pincodes || []) {
            const match = matchPincodeEntry(entry, pin);
            if (!match) continue;
            const candidate = { zone, ...match, charge: effectiveZoneCharge(zone, subTotalAmt) };
            if (!best ||
                candidate.specificity > best.specificity ||
                (candidate.specificity === best.specificity && candidate.charge < best.charge) ||
                (candidate.specificity === best.specificity && candidate.charge === best.charge &&
                    new Date(zone.createdAt || 0) < new Date(best.zone.createdAt || 0))) {
                best = candidate;
            }
        }
    }
    return best;
}

function parsePincodes(raw) {
    const list = Array.isArray(raw) ? raw : typeof raw === "string" ? raw.split(",") : null;
    if (!list) return null;
    const cleaned = [...new Set(list.map(v => String(v).trim()).filter(Boolean))];
    if (cleaned.length > 1000) return null;
    const valid = cleaned.every(v =>
        /^[1-9]\d{5}$/.test(v) ||
        /^[1-9]\d{0,4}\*?$/.test(v) ||
        (/^([1-9]\d{5})-([1-9]\d{5})$/.test(v) && Number(v.slice(0, 6)) <= Number(v.slice(7))));
    return valid ? cleaned : null;
}

function zoneFields(body = {}, { partial = false } = {}) {
    const fields = {};
    if (!partial || body.zoneName !== undefined) {
        fields.zoneName = cleanString(body.zoneName, 100);
        if (!fields.zoneName) return { error: "Zone name is required" };
    }
    if (!partial || body.pincodes !== undefined) {
        fields.pincodes = parsePincodes(body.pincodes ?? []);
        if (!fields.pincodes) return { error: "Pincodes must be 6-digit PINs, prefixes like 110, or ranges like 110001-110099" };
        if (!fields.pincodes.length) return { error: "Add at least one pincode, prefix or range" };
    }
    if (!partial || body.estimatedTime !== undefined) {
        fields.estimatedTime = cleanString(body.estimatedTime, 60) || DEFAULT_ETA;
    }
    for (const key of ["deliveryCharge", "freeDeliveryAbove"]) {
        if (!partial || body[key] !== undefined) {
            const value = Number(body[key] ?? 0);
            if (!Number.isFinite(value) || value < 0 || value > 100000) {
                return { error: `${key === "deliveryCharge" ? "Delivery charge" : "Free-delivery threshold"} is out of range` };
            }
            fields[key] = money(value);
        }
    }
    if (body.isActive !== undefined) {
        if (typeof body.isActive !== "boolean") return { error: "isActive must be true or false" };
        fields.isActive = body.isActive;
    }
    return { fields };
}

const fail = (response, status, message) => response.status(status).json({ message, error: true, success: false });

export async function createDeliveryZone(request, response) {
    try {
        const { fields, error } = zoneFields(request.body || {});
        if (error) return fail(response, 400, error);
        const duplicate = await DeliveryZoneModel.findOne({
            zoneName: { $regex: `^${fields.zoneName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, $options: "i" },
        }).lean();
        if (duplicate) return fail(response, 409, "A delivery zone with this name already exists");
        const saved = await new DeliveryZoneModel(fields).save();
        audit(request, "delivery_zone.create", "delivery_zone", String(saved._id),
            `Created delivery zone "${fields.zoneName}"`, { pincodes: fields.pincodes.length, deliveryCharge: fields.deliveryCharge });
        return response.json({ message: "Delivery zone created", data: saved, error: false, success: true });
    } catch {
        return fail(response, 500, "Unable to create delivery zone");
    }
}

export async function getDeliveryZones(request, response) {
    try {
        const search = cleanString(request.query.search, 100);
        const filter = search
            ? { zoneName: { $regex: search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), $options: "i" } }
            : {};
        const hasPaging = request.query.page !== undefined || request.query.limit !== undefined;
        const page = Math.min(10000, Math.max(1, parseInt(request.query.page) || 1));
        const limit = Math.min(100, Math.max(1, parseInt(request.query.limit) || 50));
        const query = DeliveryZoneModel.find(filter).sort({ createdAt: -1 });
        if (hasPaging) query.skip((page - 1) * limit).limit(limit);
        else query.limit(500);
        const [zones, total] = await Promise.all([query.lean(), DeliveryZoneModel.countDocuments(filter)]);
        return response.json({ message: "Delivery zones", data: zones, total, page, limit, error: false, success: true });
    } catch {
        return fail(response, 500, "Unable to load delivery zones");
    }
}

export async function updateDeliveryZone(request, response) {
    try {
        const { _id } = request.body || {};
        if (!isObjectId(String(_id || ""))) return fail(response, 400, "Valid zone ID is required");
        const { fields, error } = zoneFields(request.body || {}, { partial: true });
        if (error) return fail(response, 400, error);
        if (!Object.keys(fields).length) return fail(response, 400, "Nothing to update");
        if (fields.zoneName) {
            const duplicate = await DeliveryZoneModel.findOne({
                _id: { $ne: _id },
                zoneName: { $regex: `^${fields.zoneName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, $options: "i" },
            }).lean();
            if (duplicate) return fail(response, 409, "A delivery zone with this name already exists");
        }
        const updated = await DeliveryZoneModel.findByIdAndUpdate(_id, fields, { new: true });
        if (!updated) return fail(response, 404, "Delivery zone not found");
        audit(request, "delivery_zone.update", "delivery_zone", String(_id),
            `Updated delivery zone "${updated.zoneName}"`, { fields: Object.keys(fields) });
        return response.json({ message: "Delivery zone updated", data: updated, error: false, success: true });
    } catch {
        return fail(response, 500, "Unable to update delivery zone");
    }
}

export async function deleteDeliveryZone(request, response) {
    try {
        const { _id } = request.body || {};
        if (!isObjectId(String(_id || ""))) return fail(response, 400, "Valid zone ID is required");
        const deleted = await DeliveryZoneModel.findByIdAndDelete(_id);
        if (!deleted) return fail(response, 404, "Delivery zone not found");
        audit(request, "delivery_zone.delete", "delivery_zone", String(_id),
            `Deleted delivery zone "${deleted.zoneName}"`, {});
        return response.json({ message: "Delivery zone deleted", data: null, error: false, success: true });
    } catch {
        return fail(response, 500, "Unable to delete delivery zone");
    }
}

export async function checkPincode(request, response) {
    try {
        const pincode = String(request.body?.pincode || request.body?.pin || request.query?.pincode || "").trim();
        if (!/^[1-9]\d{5}$/.test(pincode)) return fail(response, 400, "Enter a valid 6-digit PIN code");
        const subTotalAmt = Math.max(0, Number(request.body?.cartAmount ?? request.body?.subTotalAmt ?? 0) || 0);
        const zones = await DeliveryZoneModel.find({ isActive: true }).limit(500).lean();
        const selected = selectDeliveryZoneForPincode(zones, pincode, subTotalAmt);
        if (selected) {
            const { zone } = selected;
            return response.json({
                message: "Delivery available",
                data: {
                    available: true,
                    zoneName: zone.zoneName,
                    estimatedTime: zone.estimatedTime || DEFAULT_ETA,
                    deliveryCharge: selected.charge,
                    baseDeliveryCharge: money(Math.max(0, Number(zone.deliveryCharge) || 0)),
                    freeDeliveryAbove: zone.freeDeliveryAbove || 0,
                    matchedBy: selected.kind,
                },
                error: false,
                success: true,
            });
        }
        // Pan-India delivery, matching the Magic shipping callback:
        // delivery zones only set the fee, so a valid PIN with no matching
        // zone is serviceable with the default (free) delivery charge.
        return response.json({
            message: "Delivery available",
            data: {
                available: true,
                zoneName: null,
                estimatedTime: DEFAULT_ETA,
                deliveryCharge: 0,
                baseDeliveryCharge: 0,
                freeDeliveryAbove: 0,
                matchedBy: null,
            },
            error: false,
            success: true,
        });
    } catch {
        return fail(response, 500, "Unable to check pincode");
    }
}
