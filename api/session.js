import { neonRoute } from '../server/neon.js'
import { handleSession } from '../server/session.js'

export default neonRoute('session', handleSession)
