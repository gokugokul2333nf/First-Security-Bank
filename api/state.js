import { Pool, neonConfig } from '@neondatabase/serverless'
import ws from 'ws'
import { handleState } from '../server/state.js'

neonConfig.webSocketConstructor = ws

/* The Vercel ↔ Neon integration may add a prefix to the variable names. */
function databaseUrl() {
  for (const k of ['DATABASE_URL', 'POSTGRES_URL', 'NEON_DATABASE_URL', 'NEON_POSTGRES_URL']) {
    if (process.env[k]) return process.env[k]
  }
  const k = Object.keys(process.env).find((name) => /_(DATABASE|POSTGRES)_URL$/.test(name) && !/UNPOOLED|NON_POOLING/.test(name))
  return k ? process.env[k] : null
}

export default async function handler(req, res) {
  res.setHeader('cache-control', 'no-store')
  const url = databaseUrl()
  if (!url) {
    res.status(500).json({ error: 'DATABASE_URL is not set' })
    return
  }

  // Serverless: open the pool for this request only and close it afterwards.
  const pool = new Pool({ connectionString: url })
  try {
    const out = await handleState({ method: req.method, query: req.query, body: req.body }, () => pool.connect())
    if (out.status === 204) res.status(204).end()
    else res.status(out.status).json(out.json)
  } catch (err) {
    console.error('[api/state]', err)
    res.status(500).json({ error: 'Database error' })
  } finally {
    await pool.end().catch(() => {})
  }
}
