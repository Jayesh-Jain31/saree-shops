import { Router } from 'express'
import auth from '../middleware/auth.js'
import { admin } from '../middleware/Admin.js'
import {
    listFiles,
    newSession,
    getSessionData,
    chat,
    applyBatch,
    undoChange,
    codeAgentEnabled,
} from '../controllers/codeAgent.controller.js'

const codeAgentRouter = Router()

// Production default-off unless ENABLE_CODE_AGENT=true.
const requireEnabled = (req, res, next) => {
    if (!codeAgentEnabled()) {
        return res.status(403).json({
            success: false,
            message: 'Code agent is disabled. Set ENABLE_CODE_AGENT=true in the backend environment to enable it.',
        })
    }
    return next()
}

codeAgentRouter.use(auth, admin, requireEnabled)
codeAgentRouter.get('/files',          listFiles)
codeAgentRouter.post('/session/new',   newSession)
codeAgentRouter.get('/session/:id',    getSessionData)
codeAgentRouter.post('/chat',          chat)
codeAgentRouter.post('/apply-batch',   applyBatch)
codeAgentRouter.post('/undo',          undoChange)

export default codeAgentRouter
