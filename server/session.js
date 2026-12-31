import { createHash, randomBytes } from 'node:crypto'
import { normalizeState } from '../src/lib/db.js'
import { ADMIN_ACCOUNT, createSeed } from '../src/lib/seed.js'
import { checkPassword, hashPassword, isHashed } from './passwords.js'
import { ensureSchema, hashNewPasswords, readState, SCHEMA, viewFor, writeState } from './state.js'

/*
 * Sign-in for the shared database. The browser gets a random token; only its
 * SHA-256 is stored, so the table is useless to anyone who can read it.
 */

const HOURS = 12
const TOKEN = /^Bearer ([0-9a-f]{64})$/
const BAD_LOGIN = 'Invalid user name or password.'

const tokenHash = (authorization) => {
  const m = TOKEN.exec(authorization ?? '')
  return m ? createHash('sha256').update(m[1]).digest('hex') : null
}

const refuse = (error) => ({ status: 401, json: { error } })

/** A preview deployment can share the live database, so it must not change how live passwords are stored. */
const mayUpgrade = () => process.env.VERCEL_ENV !== 'preview'

async function signIn(client, { userName, password, mode }) {
  let { rev, data } = await readState(client)
  if (!data) {
    // First sign-in on an empty database: fill it with the demo data.
    await writeState(client, rev, (await hashNewPasswords(createSeed())).data)
    ;({ rev, data } = await readState(client))
  }
  data = normalizeState(data)
  if (!data) throw new Error('The stored data has an unknown version')

  const name = userName.trim().toLowerCase()
  let session = null
  if (mode === 'admin' && name === ADMIN_ACCOUNT.userName) {
    const ok = await checkPassword(password, process.env.FSB_ADMIN_PASSWORD || ADMIN_ACCOUNT.password)
    if (!ok) return refuse(BAD_LOGIN)
    session = { role: 'admin', userId: 'admin', name: ADMIN_ACCOUNT.name }
  } else {
    const c = data.customers.find((x) => !x.deleted && x.userName.toLowerCase() === name)
    if (!c || !(await checkPassword(password, c.password))) return refuse(BAD_LOGIN)
    if (c.status !== 'Active') return refuse('This account is inactive. Please contact your branch.')
    if (mode === 'admin' && c.role !== 'Admin') return refuse('This account does not have admin access.')
    if (mode !== 'admin' && c.role !== 'User') return refuse('Admin accounts must sign in from the admin login.')
    if (!isHashed(c.password) && mayUpgrade()) {
      await client.query(
        `UPDATE ${SCHEMA}.account SET data = jsonb_set(data, '{password}', to_jsonb($1::text)) WHERE id = $2 AND data->>'password' = $3`,
        [await hashPassword(c.password), c.id, c.password],
      )
    }
    session = { role: mode === 'admin' ? 'admin' : 'user', userId: c.id, name: c.firstName }
  }

  const token = randomBytes(32).toString('hex')
  await client.query(`DELETE FROM ${SCHEMA}.session WHERE expires_at < now()`)
  await client.query(
    `INSERT INTO ${SCHEMA}.session (token_hash, role, user_id, expires_at) VALUES ($1, $2, $3, now() + interval '${HOURS} hours')`,
    [tokenHash(`Bearer ${token}`), session.role, session.userId],
  )
  return { status: 200, json: { session: { ...session, token }, rev, data: viewFor(session, data) } }
}

/** POST signs in, DELETE signs out. */
export async function handleSession({ method, body, authorization }, getClient) {
  if (method !== 'POST' && method !== 'DELETE') return { status: 405, json: { error: 'Method not allowed' } }
  const { userName, password, mode } = body ?? {}
  if (method === 'POST') {
    const valid = [userName, password].every((v) => typeof v === 'string' && v && v.length <= 200) && (mode === 'admin' || mode === 'user')
    if (!valid) return { status: 400, json: { error: 'userName, password and mode are required' } }
  }

  const client = await getClient()
  try {
    await ensureSchema(client)
    if (method === 'POST') return await signIn(client, { userName, password, mode })
    await client.query(`DELETE FROM ${SCHEMA}.session WHERE token_hash = $1`, [tokenHash(authorization)])
    return { status: 204 }
  } finally {
    await client.release?.()
  }
}
