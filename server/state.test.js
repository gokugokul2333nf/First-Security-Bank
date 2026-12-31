import pg from 'pg'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { handleSession } from './session.js'
import { handleState, SCHEMA } from './state.js'
import { createSeed } from '../src/lib/seed.js'

/* Runs against a real Postgres when TEST_DATABASE_URL is set, e.g. postgres:///fsb_test */
const url = process.env.TEST_DATABASE_URL
const pool = url ? new pg.Pool({ connectionString: url }) : null
const connect = () => pool.connect()
const login = (userName, password, mode = 'user') => handleSession({ method: 'POST', body: { userName, password, mode } }, connect)

/** Signs in and returns a caller that sends that person's token. */
async function as(userName, password, mode) {
  const { status, json } = await login(userName, password, mode)
  expect(status).toBe(200)
  const authorization = `Bearer ${json.session.token}`
  const call = (req) => handleState({ ...req, authorization }, connect)
  const op = (type, args) => call({ method: 'POST', body: { op: { type, ...args } } })
  return { ...json, call, op, signOut: () => handleSession({ method: 'DELETE', authorization }, connect) }
}
const admin = () => as('admin', 'admin123', 'admin')
const customer = (userName = 'nanmalar') => as(userName, 'user123', 'user')

const stored = async (userName) => (await pool.query("SELECT data FROM fsb.account WHERE data->>'userName' = $1", [userName])).rows[0].data
const setStored = (userName, patch) =>
  pool.query("UPDATE fsb.account SET data = data || $2::jsonb WHERE data->>'userName' = $1", [userName, JSON.stringify(patch)])

describe('without a token', () => {
  it('is refused before the database is opened', async () => {
    const noDb = () => {
      throw new Error('opened the database')
    }
    for (const req of [{ method: 'GET', query: {} }, { method: 'PUT', body: { baseRev: 0, data: createSeed() } }, { method: 'POST', body: { op: { type: 'blockCard' } } }]) {
      expect((await handleState(req, noDb)).status).toBe(401)
      expect((await handleState({ ...req, authorization: 'Bearer nope' }, noDb)).status).toBe(401)
    }
    expect((await handleState({ method: 'DELETE' }, noDb)).status).toBe(405)
  })
})

describe.skipIf(!url)('server state (Postgres)', () => {
  beforeEach(async () => {
    await pool.query(`DROP SCHEMA IF EXISTS ${SCHEMA} CASCADE`)
  })
  afterAll(() => pool?.end())

  it('fills an empty database on the first sign-in and never sends or stores plain passwords', async () => {
    const a = await admin()
    expect(a.data.customers.length).toBe(createSeed().customers.length)
    expect(JSON.stringify(a.data)).not.toMatch(/user123|scrypt/)
    expect((await stored('nanmalar')).password).toMatch(/^scrypt\$/)
  })

  it('fills readable columns', async () => {
    const a = await admin()
    const { rows } = await pool.query("SELECT balance_paise, status FROM fsb.account WHERE user_name = 'nanmalar'")
    expect(rows[0].status).toBe('Active')
    expect(Number(rows[0].balance_paise)).toBe(a.data.customers.find((c) => c.userName === 'nanmalar').balance)
  })

  it('accepts an old plain password and stores it hashed', async () => {
    await admin()
    await setStored('dhinesh', { password: 'oldplain1' })
    expect((await login('dhinesh', 'wrong')).status).toBe(401)
    expect((await stored('dhinesh')).password).toBe('oldplain1')
    expect((await login('dhinesh', 'oldplain1')).status).toBe(200)
    expect((await stored('dhinesh')).password).toMatch(/^scrypt\$/)
    expect((await login('dhinesh', 'oldplain1')).status).toBe(200)
    expect((await login('dhinesh', (await stored('dhinesh')).password)).status).toBe(401)
  })

  it('leaves old passwords alone on a preview deployment', async () => {
    await admin()
    await setStored('dhinesh', { password: 'oldplain1' })
    process.env.VERCEL_ENV = 'preview'
    try {
      expect((await login('dhinesh', 'oldplain1')).status).toBe(200)
    } finally {
      delete process.env.VERCEL_ENV
    }
    expect((await stored('dhinesh')).password).toBe('oldplain1')
  })

  it('keeps the sign-in rules: wrong page, inactive, unknown, malformed', async () => {
    await admin()
    expect((await login('nanmalar', 'user123', 'admin')).json.error).toMatch(/admin access/)
    expect((await login('kannan', 'user123')).json.error).toMatch(/inactive/)
    expect((await login('nobody', 'user123')).status).toBe(401)
    expect((await login({ $ne: 1 }, 'user123')).status).toBe(400)
    expect((await login('admin', 'admin123', 'root')).status).toBe(400)
  })

  it('lets the owner replace the built-in admin password', async () => {
    process.env.FSB_ADMIN_PASSWORD = 'set-by-owner'
    try {
      expect((await login('admin', 'admin123', 'admin')).status).toBe(401)
      expect((await login('admin', 'set-by-owner', 'admin')).status).toBe(200)
    } finally {
      delete process.env.FSB_ADMIN_PASSWORD
    }
  })

  it('shows a customer only their own records', async () => {
    const c = await customer()
    const me = c.data.customers.find((x) => x.userName === 'nanmalar')
    expect(me.balance).toBeGreaterThan(0)
    for (const other of c.data.customers.filter((x) => x.id !== me.id)) {
      expect(Object.keys(other).sort()).toEqual(['accountNo', 'deleted', 'firstName', 'id', 'lastName', 'status'])
    }
    expect(c.data.transactions.every((t) => t.accountNo === me.accountNo)).toBe(true)
    expect(c.data.bills.every((b) => b.accountNo === me.accountNo)).toBe(true)
    expect(JSON.stringify(c.data)).not.toMatch(/user123|scrypt/)
    expect((await c.call({ method: 'PUT', body: { baseRev: c.rev, data: createSeed() } })).status).toBe(403)
  })

  it('carries out a transfer once, with the bank rules', async () => {
    const a = await admin()
    const c = await customer()
    const [from, to] = ['nanmalar', 'dhinesh'].map((u) => a.data.customers.find((x) => x.userName === u))
    const send = { to: to.accountNo, amount: 50000, ref: 'FSB12345678' }
    const res = await c.op('transfer', send)
    expect(res.json.ok).toBe(true)
    expect(res.json.data.customers.find((x) => x.id === from.id).balance).toBe(from.balance - 50000)
    expect(res.json.data.transactions.some((t) => t.ref === 'FSB12345678')).toBe(true)
    await c.op('transfer', send) // sent again after a lost answer
    expect((await stored('nanmalar')).balance).toBe(from.balance - 50000)
    expect((await stored('dhinesh')).balance).toBe(to.balance + 50000)

    for (const amount of [-100, 0, 1.5, '100', from.balance * 100]) {
      expect((await c.op('transfer', { to: to.accountNo, amount })).json.ok).toBe(false)
    }
    expect((await stored('nanmalar')).balance).toBe(from.balance - 50000)
    expect((await c.op('constructor', {})).json.ok).toBe(false)
  })

  it('pays a bill, blocks the card and logs a question for the signed-in customer only', async () => {
    const a = await admin()
    const c = await customer()
    const me = a.data.customers.find((x) => x.userName === 'nanmalar')
    const bill = c.data.bills.find((b) => b.status === 'Due')
    const foreign = a.data.bills.find((b) => b.accountNo !== me.accountNo && b.status === 'Due')
    expect((await c.op('payBill', { billId: foreign.id })).json.ok).toBe(false)
    expect((await c.op('payBill', { billId: bill.id, ref: 'FSB11112222' })).json.ok).toBe(true)
    expect((await c.op('payBill', { billId: bill.id, ref: 'FSB11112222' })).json.ok).toBe(true)
    expect((await stored('nanmalar')).balance).toBe(me.balance - bill.amount)
    await c.op('blockCard')
    expect((await stored('nanmalar')).cardBlocked).toBe(true)
    expect((await stored('dhinesh')).cardBlocked).toBe(false)
    await c.op('unanswered', { text: 'Do you sell gold?' })
    const seen = (await a.call({ method: 'GET', query: {} })).json.data
    expect(seen.unanswered.map((u) => [u.text, u.userName])).toEqual([['Do you sell gold?', 'nanmalar']])
  })

  it('changes a password and ends the other sessions', async () => {
    const c = await customer()
    const other = await customer()
    expect((await c.op('changePassword', { current: 'nope', next: 'newpass1' })).json).toMatchObject({ ok: false, field: 'current' })
    expect((await c.op('changePassword', { current: 'user123', next: '123' })).json).toMatchObject({ ok: false, field: 'next' })
    expect((await c.op('changePassword', { current: 'user123', next: 'newpass1' })).json.ok).toBe(true)
    expect((await c.call({ method: 'GET', query: {} })).status).toBe(200)
    expect((await other.call({ method: 'GET', query: {} })).status).toBe(401)
    expect((await login('nanmalar', 'user123')).status).toBe(401)
    expect((await login('nanmalar', 'newpass1')).status).toBe(200)
  })

  it('saves an admin snapshot: keeps passwords it did not send, hashes new ones', async () => {
    const a = await admin()
    const before = (await stored('nanmalar')).password
    const added = { ...a.data.customers[0], id: 'cus-new', accountNo: '99999', userName: 'newbie', password: 'fresh123' }
    const saved = await a.call({ method: 'PUT', body: { baseRev: a.rev, data: { ...a.data, customers: [...a.data.customers, added] } } })
    expect(saved).toEqual({ status: 200, json: { rev: a.rev + 1 } })
    expect((await stored('nanmalar')).password).toBe(before)
    expect((await stored('newbie')).password).toMatch(/^scrypt\$/)
    expect((await login('nanmalar', 'user123')).status).toBe(200)
    expect((await login('newbie', 'fresh123')).status).toBe(200)
    expect((await a.call({ method: 'GET', query: { since: String(a.rev + 1) } })).status).toBe(204)
    expect((await a.call({ method: 'GET', query: { since: String(a.rev) } })).status).toBe(200)
  })

  it('refuses a save based on an old revision and returns the newer data', async () => {
    const a = await admin()
    const b = { ...a.data, unanswered: [{ id: 'unq1', key: 'x', text: 'x', count: 1, resolved: false }] }
    expect((await a.call({ method: 'PUT', body: { baseRev: a.rev, data: b } })).status).toBe(200)
    const stale = await a.call({ method: 'PUT', body: { baseRev: a.rev, data: a.data } })
    expect(stale.status).toBe(409)
    expect(stale.json.data.unanswered).toHaveLength(1)
    expect(JSON.stringify(stale.json)).not.toMatch(/scrypt/)
  })

  it('keeps both of two simultaneous customer actions, and one of two admin saves', async () => {
    const a = await admin()
    const [c, d] = [await customer(), await customer('dhinesh')]
    await Promise.all([c.op('blockCard'), d.op('blockCard')])
    expect([(await stored('nanmalar')).cardBlocked, (await stored('dhinesh')).cardBlocked]).toEqual([true, true])
    const { rev, data } = (await a.call({ method: 'GET', query: {} })).json
    const results = await Promise.all([
      a.call({ method: 'PUT', body: { baseRev: rev, data: { ...data, alerts: [] } } }),
      a.call({ method: 'PUT', body: { baseRev: rev, data: { ...data, unanswered: [] } } }),
    ])
    expect(results.map((r) => r.status).sort()).toEqual([200, 409])
  })

  it('ends the session on sign-out, deactivation and expiry', async () => {
    const c = await customer()
    expect((await c.signOut()).status).toBe(204)
    expect((await c.call({ method: 'GET', query: {} })).status).toBe(401)
    const d = await customer('dhinesh')
    await setStored('dhinesh', { status: 'Inactive' })
    expect((await d.call({ method: 'GET', query: {} })).json.error).toMatch(/no longer active/)
    const a = await admin()
    await pool.query("UPDATE fsb.session SET expires_at = now() - interval '1 second'")
    expect((await a.call({ method: 'GET', query: {} })).status).toBe(401)
  })

  it('rejects malformed bodies', async () => {
    const a = await admin()
    expect((await a.call({ method: 'PUT', body: { baseRev: 0, data: { version: 2 } } })).status).toBe(400)
    expect((await a.call({ method: 'PUT', body: '{nope' })).status).toBe(400)
    expect((await a.op('blockCard')).status).toBe(403)
    expect((await a.call({ method: 'POST', body: {} })).status).toBe(400)
  })
})
