import Axios from "./Axios"
import SummaryApi from "../common/SummaryApi"

// Contract:
// - resolves with the API body ({ success, data: user, ... }) when a valid
//   profile is present;
// - resolves with explicit null when there is no usable session/profile
//   (401/403, success:false, or a malformed/empty profile);
// - throws for transient failures (network, 429, 5xx) so login can show a
//   retryable error instead of treating them as "logged out".
const fetchUserDetails = async () => {
    try {
        const response = await Axios({
            ...SummaryApi.userDetails
        })
        const body = response?.data
        if (!body?.success || !body?.data || typeof body.data !== 'object' || !body.data._id) {
            return null
        }
        return body
    } catch (error) {
        if ([401, 403].includes(error?.response?.status)) return null
        throw error
    }
}

export default fetchUserDetails
