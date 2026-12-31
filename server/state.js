/*
 * Server side of the shared bank database (Postgres on Neon).
 *
 * Each collection of the app's snapshot is stored in its own table, one row per
 * record. The full record is kept in `data` (jsonb); the other columns copy the
 * main fields so the tables are easy to read and query in the Neon console.
 * Everything lives in the `fsb` schema. `fsb.app_meta.rev` is bumped on every save and gives optimistic concurrency:
 * a save based on an older revision is refused with 409.
 *
 * Every request needs the token from server/session.js. Admins read and save the
 * whole snapshot; customers read their own records and send single actions
 * (server/ops.js). Passwords never leave the server.
 *
 * `client` is anything with `query(text, params) -> { rows }` (pg or Neon Pool).
 */

import { createHash } from 'node:crypto'
import { normalizeState, PASSWORD_RULE } from '../src/lib/db.js'
import { applyOp } from './ops.js'
import { hashPassword } from './passwords.js'

/* Own schema, so the bank's tables never clash with another app sharing the database. */
export const SCHEMA = 'fsb'
const META = `${SCHEMA}.app_meta`
const SESSION = `${SCHEMA}.session`

const T = (key, table, cols) => ({ key, table: `${SCHEMA}.${table}`, cols })
const text = (field) => ({ type: 'text', expr: `e->>'${field}'` })
const num = (field) => ({ type: 'numeric', expr: `(e->>'${field}')::numeric` })
const bool = (field) => ({ type: 'boolean', expr: `(e->>'${field}')::boolean` })

export const TABLES = [
  T('customers', 'account', {
    account_no: text('accountNo'),
    user_name: text('userName'),
    first_name: text('firstName'),
    last_name: text('lastName'),
    email: text('email'),
    contact_no: text('contactNo'),
    status: text('status'),
    balance_paise: num('balance'),
    card_blocked: bool('cardBlocked'),
    deleted: bool('deleted'),
  }),
  T('transactions', 'transactions', {
    account_no: text('accountNo'),
    type: text('type'),
    amount_paise: num('amount'),
    description: text('description'),
    kind: text('kind'),
    ref: text('ref'),
    txn_date: text('date'),
  }),
  T('qa', 'qto_answer', {
    question: text('question'),
    answer: text('answer'),
    keyword: text('keyword'),
    deleted: bool('deleted'),
  }),
  T('unanswered', 'unanswered_query', {
    question: text('text'),
    user_name: text('userName'),
    times_asked: num('count'),
    resolved: bool('resolved'),
  }),
  T('bills', 'bills', {
    account_no: text('accountNo'),
    biller: text('biller'),
    category: text('category'),
    amount_paise: num('amount'),
    due_date: text('dueDate'),
    status: text('status'),
  }),
  T('alerts', 'fraud_alerts', {
    account_no: text('accountNo'),
    to_account: text('toAccount'),
    amount_paise: num('amount'),
    risk_level: text('level'),
    risk_score: num('score'),
    reviewed: bool('reviewed'),
  }),
]

const KEYS = new Set(TABLES.map((t) => t.key))
export const MAX_BYTES = 3_000_000

export function schemaSql() {
  const stmts = [
    `CREATE SCHEMA IF NOT EXISTS ${SCHEMA}`,
    `CREATE TABLE IF NOT EXISTS ${META} (
      id int PRIMARY KEY,
      rev bigint NOT NULL DEFAULT 0,
      version int,
      extra jsonb NOT NULL DEFAULT '{}'::jsonb,
      updated_at timestamptz NOT NULL DEFAULT now()
    )`,
    `CREATE TABLE IF NOT EXISTS ${SESSION} (
      token_hash text PRIMARY KEY,
      role text NOT NULL,
      user_id text NOT NULL,
      expires_at timestamptz NOT NULL
    )`,
  ]
  for (const t of TABLES) {
    const cols = Object.entries(t.cols).map(([name, c]) => `${name} ${c.type}`)
    stmts.push(`CREATE TABLE IF NOT EXISTS ${t.table} (
      id text PRIMARY KEY,
      pos int NOT NULL,
      ${cols.join(',\n      ')},
      data jsonb NOT NULL
    )`)
  }
  return stmts
}

export async function ensureSchema(client) {
  for (const sql of schemaSql()) {
    try {
      await client.query(sql)
    } catch (err) {
      // Two cold starts creating the same table at once: the other one won.
      if (err.code !== '23505' && err.code !== '42P07') throw err
    }
  }
}

/** Checks a snapshot sent by the browser. Returns an error message or null. */
export function validate(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return 'data must be an object'
  if (typeof data.version !== 'number') return 'data.version must be a number'
  for (const key of KEYS) {
    if (!Array.isArray(data[key])) return `data.${key} must be an array`
    if (data[key].some((r) => !r || typeof r !== 'object' || Array.isArray(r))) return `data.${key} must hold objects`
  }
  const badPassword = data.customers.some((c) => c.password && !(typeof c.password === 'string' && PASSWORD_RULE.test(c.password)))
  if (badPassword) return 'A password must have 6 to 20 characters'
  return null
}

export async function currentRev(client) {
  const { rows } = await client.query(`SELECT rev FROM ${META} WHERE id = 1`)
  return rows.length ? Number(rows[0].rev) : 0
}

export async function readState(client) {
  const { rows } = await client.query(`SELECT rev, version, extra FROM ${META} WHERE id = 1`)
  if (!rows.length) return { rev: 0, data: null }
  const meta = rows[0]
  const data = { ...(meta.extra ?? {}), version: meta.version }
  for (const t of TABLES) {
    const res = await client.query(`SELECT data FROM ${t.table} ORDER BY pos`)
    data[t.key] = res.rows.map((r) => r.data)
  }
  return { rev: Number(meta.rev), data }
}

/**
 * Saves a snapshot if `baseRev` is still the latest revision.
 * Returns { ok: true, rev } or { ok: false, rev, data } (the newer snapshot).
 */
export async function writeState(client, baseRev, data) {
  await client.query('BEGIN')
  try {
    await client.query(`INSERT INTO ${META} (id, rev) VALUES (1, 0) ON CONFLICT (id) DO NOTHING`)
    const { rows } = await client.query(`SELECT rev FROM ${META} WHERE id = 1 FOR UPDATE`)
    if (Number(rows[0].rev) !== baseRev) {
      await client.query('ROLLBACK')
      return { ok: false, ...(await readState(client)) }
    }

    const extra = {}
    for (const [k, v] of Object.entries(data)) if (!KEYS.has(k) && k !== 'version') extra[k] = v

    for (const t of TABLES) {
      const names = Object.keys(t.cols)
      const exprs = names.map((n) => t.cols[n].expr)
      await client.query(`DELETE FROM ${t.table}`)
      await client.query(
        `INSERT INTO ${t.table} (id, pos, ${names.join(', ')}, data)
         SELECT COALESCE(e->>'id', '${t.key}-' || o), (o - 1)::int, ${exprs.join(', ')}, e
         FROM jsonb_array_elements($1::jsonb) WITH ORDINALITY AS x(e, o)`,
        [JSON.stringify(data[t.key])],
      )
    }

    const done = await client.query(
      `UPDATE ${META} SET rev = rev + 1, version = $1, extra = $2::jsonb, updated_at = now() WHERE id = 1 RETURNING rev`,
      [data.version, JSON.stringify(extra)],
    )
    await client.query('COMMIT')
    return { ok: true, rev: Number(done.rows[0].rev) }
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {})
    throw err
  }
}

/* ---------------------------- access ---------------------------- */

const refuse = (error) => ({ status: 401, json: { error } })

/** The signed-in person behind a request, or { error } when they may not continue. */
async function currentSession(client, tokenHash) {
  const { rows } = await client.query(`SELECT role, user_id FROM ${SESSION} WHERE token_hash = $1 AND expires_at > now()`, [tokenHash])
  if (!rows.length) return { error: 'Your session has ended. Please sign in again.' }
  const session = { role: rows[0].role, userId: rows[0].user_id }
  if (session.userId === 'admin') return session

  const found = await client.query(`SELECT data FROM ${SCHEMA}.account WHERE id = $1`, [session.userId])
  const c = found.rows[0]?.data
  const active = c && !c.deleted && c.status === 'Active'
  if (session.role === 'admin' && !(active && c.role === 'Admin')) return { error: 'Your admin access has changed. Please sign in again.' }
  if (session.role === 'user' && !(active && c.role === 'User')) return { error: 'Your session ended because your account is no longer active.' }
  return session
}

/** The part of the snapshot a person may see. */
export function viewFor(session, data) {
  if (session.role === 'admin') {
    return { ...data, customers: data.customers.map(({ password: _hidden, ...c }) => c) }
  }
  const me = data.customers.find((c) => c.id === session.userId)
  const mine = (r) => r.accountNo === me.accountNo
  return {
    version: data.version,
    customers: data.customers
      .filter((c) => !c.deleted)
      .map(({ password: _hidden, ...c }) =>
        c.id === me.id
          ? c
          : // Enough to check a beneficiary and show the name before a transfer.
            { id: c.id, accountNo: c.accountNo, firstName: c.firstName, lastName: c.lastName, status: c.status, deleted: false },
      ),
    transactions: data.transactions.filter(mine),
    qa: data.qa.filter((q) => !q.deleted),
    bills: data.bills.filter(mine),
    unanswered: [],
    alerts: [],
  }
}

/**
 * Prepares customers sent by an admin's browser for saving: a password in the
 * snapshot is a new one and gets hashed, otherwise the stored one (`stored`: id -> password) is kept.
 */
export async function hashNewPasswords(data, stored = new Map()) {
  const changed = []
  const customers = await Promise.all(
    data.customers.map(async ({ password, ...c }) => {
      if (!password) return stored.has(c.id) ? { ...c, password: stored.get(c.id) } : c
      changed.push(c.id)
      return { ...c, password: await hashPassword(password) }
    }),
  )
  return { data: { ...data, customers }, changed }
}

function endOtherSessions(client, userIds, tokenHash) {
  return client.query(`DELETE FROM ${SESSION} WHERE user_id = ANY($1::text[]) AND token_hash <> $2`, [userIds, tokenHash])
}

async function readView(client, session) {
  const { rev, data } = await readState(client)
  const full = data && normalizeState(data)
  if (!full) throw new Error('The stored data has an unknown version')
  return { rev, data: viewFor(session, full) }
}

async function saveSnapshot(client, session, tokenHash, { baseRev, data }) {
  const { rows } = await client.query(`SELECT id, data->>'password' AS password FROM ${SCHEMA}.account`)
  const next = await hashNewPasswords(data, new Map(rows.filter((r) => r.password).map((r) => [r.id, r.password])))
  const result = await writeState(client, baseRev, next.data)
  if (!result.ok) return { status: 409, json: await readView(client, session) }
  if (next.changed.length) await endOtherSessions(client, next.changed, tokenHash)
  return { status: 200, json: { rev: result.rev } }
}

async function runOp(client, session, tokenHash, op) {
  // Someone else may save between our read and write; then the action is checked again on the newer data.
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const { rev, data } = await readState(client)
    const { ok, error, field, data: next } = await applyOp(normalizeState(data), session.userId, op)
    if (!ok && next === data) return { status: 200, json: { ok, error, field, ...(await readView(client, session)) } }
    const saved = await writeState(client, rev, next)
    if (!saved.ok) continue
    if (op.type === 'changePassword' && ok) await endOtherSessions(client, [session.userId], tokenHash)
    return { status: 200, json: { ok, error, field, rev: saved.rev, data: viewFor(session, next) } }
  }
  return { status: 503, json: { error: 'The bank is busy. Please try again.' } }
}

/**
 * Framework-free request handler. `getClient` returns a connected client with a
 * `release()` (or `end()`) method.
 */
export async function handleState({ method, query, body, authorization }, getClient) {
  if (method !== 'GET' && method !== 'PUT' && method !== 'POST') return { status: 405, json: { error: 'Method not allowed' } }
  const token = /^Bearer ([0-9a-f]{64})$/.exec(authorization ?? '')?.[1]
  if (!token) return refuse('Please sign in.')
  const tokenHash = createHash('sha256').update(token).digest('hex')

  let payload = body
  if (method === 'PUT') {
    if (typeof payload === 'string') {
      if (payload.length > MAX_BYTES) return { status: 413, json: { error: 'Snapshot too large' } }
      try {
        payload = JSON.parse(payload)
      } catch {
        return { status: 400, json: { error: 'Body must be JSON' } }
      }
    }
    const baseRev = payload?.baseRev
    if (!Number.isInteger(baseRev) || baseRev < 0) return { status: 400, json: { error: 'baseRev must be a whole number' } }
    const problem = validate(payload.data)
    if (problem) return { status: 400, json: { error: problem } }
    if (JSON.stringify(payload.data).length > MAX_BYTES) return { status: 413, json: { error: 'Snapshot too large' } }
  }
  if (method === 'POST' && typeof payload?.op?.type !== 'string') return { status: 400, json: { error: 'op.type is required' } }

  const client = await getClient()
  try {
    await ensureSchema(client)
    const session = await currentSession(client, tokenHash)
    if (session.error) return refuse(session.error)

    if (method === 'GET') {
      const since = query?.since
      if (since !== undefined && since !== '' && Number(since) === (await currentRev(client))) return { status: 204 }
      return { status: 200, json: await readView(client, session) }
    }
    if (method === 'PUT') {
      if (session.role !== 'admin') return { status: 403, json: { error: 'Only an admin can save the whole database' } }
      return await saveSnapshot(client, session, tokenHash, payload)
    }
    if (session.role !== 'user') return { status: 403, json: { error: 'Only a customer can do this' } }
    return await runOp(client, session, tokenHash, payload.op)
  } finally {
    await client.release?.()
  }
}
