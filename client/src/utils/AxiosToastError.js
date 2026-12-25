import toast from "react-hot-toast"
import { apiErrorMessage } from "./adminHelpers"

const AxiosToastError = (error) => {
    toast.error(apiErrorMessage(error, 'Something went wrong. Please try again.'))
}

export default AxiosToastError
