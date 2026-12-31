import { neonRoute } from '../server/neon.js'
import { handleState } from '../server/state.js'

export default neonRoute('state', handleState)
