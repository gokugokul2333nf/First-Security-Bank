import pg from 'pg'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { handleState, TABLES } from './state.js'
import { createSeed } from '../src/lib/seed.js'

/* Runs against a real Postgres when TEST_DATABASE_URL is set, e.g. postgres:///fsb_test */
const url = process.env.TEST_DATABASE_URL
const pool = url ? new pg.Pool({ connectionString: url }) : null
const call = (req) => handleState(req, () => pool.connect())

describe.skipIf(!url)('server state (Postgres)', () => {
  beforeEach(async () => {
    for (const t of ['app_meta', ...TABLES.map((x) => x.table)]) await pool.query(`DROP TABLE IF EXISTS ${t}`)
  })
  afterAll(() => pool?.end())

  it('starts empty, then stores and returns a snapshot in order', async () => {
    const empty = await call({ method: 'GET', query: {} })
    expect(empty).toEqual({ status: 200, json: { rev: 0, data: null } })

    const seed = createSeed()
    const saved = await call({ method: 'PUT', body: { baseRev: 0, data: seed } })
    expect(saved).toEqual({ status: 200, json: { rev: 1 } })

    const back = await call({ method: 'GET', query: {} })
    expect(back.json.rev).toBe(1)
    expect(back.json.data).toEqual(seed)
  })

  it('fills readable columns', async () => {
    const seed = createSeed()
    await call({ method: 'PUT', body: { baseRev: 0, data: seed } })
    const { rows } = await pool.query("SELECT user_name, balance_paise, status FROM account WHERE user_name = 'nanmalar'")
    expect(rows[0].status).toBe('Active')
    expect(Number(rows[0].balance_paise)).toBe(seed.customers.find((c) => c.userName === 'nanmalar').balance)
    const qa = await pool.query('SELECT count(*)::int AS n FROM qto_answer')
    expect(qa.rows[0].n).toBe(seed.qa.length)
  })

  it('answers 204 when nothing changed since a revision', async () => {
    await call({ method: 'PUT', body: { baseRev: 0, data: createSeed() } })
    expect((await call({ method: 'GET', query: { since: '1' } })).status).toBe(204)
    expect((await call({ method: 'GET', query: { since: '0' } })).status).toBe(200)
  })

  it('refuses a save based on an old revision and returns the newer data', async () => {
    const a = createSeed()
    await call({ method: 'PUT', body: { baseRev: 0, data: a } })
    const b = { ...a, unanswered: [{ id: 'unq1', key: 'x', text: 'x', count: 1, resolved: false }] }
    expect((await call({ method: 'PUT', body: { baseRev: 1, data: b } })).json.rev).toBe(2)

    const stale = await call({ method: 'PUT', body: { baseRev: 1, data: a } })
    expect(stale.status).toBe(409)
    expect(stale.json.rev).toBe(2)
    expect(stale.json.data.unanswered).toHaveLength(1)
  })

  it('lets only one of two simultaneous saves win', async () => {
    const seed = createSeed()
    await call({ method: 'PUT', body: { baseRev: 0, data: seed } })
    const results = await Promise.all([
      call({ method: 'PUT', body: { baseRev: 1, data: { ...seed, alerts: [] } } }),
      call({ method: 'PUT', body: { baseRev: 1, data: { ...seed, unanswered: [] } } }),
    ])
    expect(results.map((r) => r.status).sort()).toEqual([200, 409])
  })

  it('rejects malformed bodies without touching the database', async () => {
    expect((await call({ method: 'PUT', body: { baseRev: 0, data: { version: 2 } } })).status).toBe(400)
    expect((await call({ method: 'PUT', body: '{nope' })).status).toBe(400)
    expect((await call({ method: 'DELETE' })).status).toBe(405)
  })
})
