export const pricewithDiscount = (price, dis = 0) => {
    const numPrice = Number(price);
    const numDis = Math.min(100, Math.max(0, Number(dis) || 0));
    if (!Number.isFinite(numPrice) || numPrice <= 0) return 0;
    const discountAmount = Math.ceil((numPrice * numDis) / 100);
    return Math.max(0, numPrice - discountAmount);
}
