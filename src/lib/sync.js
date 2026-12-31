import { changePassword as changeLocalPassword, forgetPasswords, getState, onCommit, replaceState, stopPersisting } from './db.js'
import { createSeed } from './seed.js'

/*
 * Keeps the in-browser database in step with Postgres (Neon) through /api/state.
 *
 * The server only answers a signed-in person (/api/session gives the token) and
 * sends the records that person may see. The app reads and writes its local
 * snapshot synchronously. An admin's writes push the snapshot with the revision
 * it was based on; if someone else wrote first the server answers 409 with its
 * newer snapshot, which replaces ours. A customer's writes are sent as single
 * actions that the server checks and carries out itself. Open tabs poll for
 * other people's changes.
 *
 * When /api/state is missing (plain `vite` dev server) the app stays local-only.
 */

const API = '/api/state'
const SESSION_API = '/api/session'
const POLL_MS = 8000
const RETRY_MS = 4000

let session = null // the signed-in person ({ role, token, … }); null = nothing to sync
let rev = null // server revision our snapshot is based on
let inflight = false
let dirty = false // an admin's local write is waiting to be pushed
let ops = [] // a customer's actions waiting to be sent
let localWrites = 0
let retryTimer = null

export const syncInfo = { mode: 'local', conflicts: 0 }

function emitConflict() {
  syncInfo.conflicts += 1
  window.dispatchEvent(new CustomEvent('fsb:sync-conflict'))
}

async function readJson(res) {
  const type = res.headers.get('content-type') ?? ''
  if (!type.includes('application/json')) throw new Error(`Not the sync API (HTTP ${res.status})`)
  return res.json()
}

function send(method, body, query = '') {
  return fetch(API + query, {
    method,
    cache: 'no-store',
    headers: { 'content-type': 'application/json', ...(session ? { authorization: `Bearer ${session.token}` } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  })
}

/** The server no longer accepts our token: src/lib/auth.jsx signs the person out and shows why. */
function endSession(reason) {
  stop()
  window.dispatchEvent(new CustomEvent('fsb:session-ended', { detail: reason }))
}

function stop() {
  session = null
  rev = null
  dirty = false
  ops = []
  clearTimeout(retryTimer)
  retryTimer = null
}

/** Saves what is waiting, one request at a time. */
async function push() {
  const pending = () => (session?.role === 'user' ? ops.length > 0 : dirty)
  if (!session || inflight || !pending()) return // a running save picks up new work when it finishes
  const mine = session
  inflight = true
  clearTimeout(retryTimer)
  retryTimer = null
  let failed = false
  try {
    if (mine.role === 'user') await pushOp(mine)
    else await pushSnapshot(mine)
  } catch (err) {
    console.warn('[sync] save failed, will retry', err)
    failed = true
  } finally {
    inflight = false
  }
  if (failed && session === mine) retryTimer = setTimeout(push, RETRY_MS)
  else push()
}

async function pushSnapshot(mine) {
  dirty = false
  try {
    const sent = getState()
    const res = await send('PUT', { baseRev: rev, data: sent })
    const body = await readJson(res)
    if (session !== mine) return
    if (res.ok) {
      rev = body.rev
      forgetPasswords(sent)
    } else if (res.status === 409) {
      // Someone else saved first: their data wins and replaces ours.
      rev = body.rev
      dirty = false
      replaceState(body.data)
      emitConflict()
    } else if (res.status === 401) {
      endSession(body.error)
    } else {
      throw new Error(body.error ?? `HTTP ${res.status}`)
    }
  } catch (err) {
    if (session === mine) dirty = true
    throw err
  }
}

async function pushOp(mine) {
  const res = await send('POST', { op: ops[0] })
  const body = await readJson(res)
  if (session !== mine) return
  if (res.status === 401) return endSession(body.error)
  if (!res.ok && res.status !== 400) throw new Error(body.error ?? `HTTP ${res.status}`)
  ops.shift()
  if (!body.ok) emitConflict()
  // Later actions are still only in our copy; the last answer brings everything.
  if (!ops.length && body.data) {
    rev = body.rev
    replaceState(body.data)
  }
}

async function poll() {
  if (!session || inflight || dirty || ops.length || document.visibilityState !== 'visible') return
  const mine = session
  const before = localWrites
  try {
    const res = await send('GET', null, `?since=${rev}`)
    if (session !== mine || res.status === 204) return
    const body = await readJson(res)
    if (res.status === 401) {
      endSession(body.error)
      return
    }
    if (!res.ok) return
    // Ignore if the user changed something while we were fetching; the push will reconcile.
    if (session !== mine || localWrites !== before || inflight || dirty || ops.length) return
    if (body.data && replaceState(body.data)) rev = body.rev
  } catch {
    /* offline: try again on the next tick */
  }
}

/** Resolves once we know whether a server is there. */
let ready = Promise.resolve()

/**
 * Finds the server and, when `saved` holds a session from before a page reload,
 * loads that person's data. Resolves with the session that is still valid (or
 * null); never rejects (falls back to local-only data).
 */
export function startSync(saved) {
  const started = connect(saved)
  ready = started
  return started
}

async function connect(saved) {
  try {
    session = saved?.token ? saved : null
    const res = await send('GET')
    const body = await readJson(res)
    if (!res.ok && res.status !== 401) throw new Error(body.error ?? `HTTP ${res.status}`)
    syncInfo.mode = 'server'
    stopPersisting()
    if (res.ok && replaceState(body.data)) rev = body.rev
    else session = null
  } catch (err) {
    session = null
    console.info('[sync] running local-only:', err.message)
    return saved ?? null
  }

  onCommit((_next, op) => {
    localWrites += 1
    if (session?.role === 'user') {
      if (op) ops.push(op)
    } else {
      dirty = Boolean(session)
    }
    push()
  })
  setInterval(poll, POLL_MS)
  document.addEventListener('visibilitychange', poll)
  return session
}

/** Signs in on the server. Returns null when there is none, so the caller checks the local data instead. */
export async function signIn(mode, userName, password) {
  await ready
  if (syncInfo.mode !== 'server') return null
  try {
    const res = await fetch(SESSION_API, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ mode, userName, password }),
    })
    const body = await readJson(res)
    if (!res.ok) return { ok: false, error: body.error }
    stop()
    session = body.session
    rev = body.rev
    replaceState(body.data)
    return { ok: true, session }
  } catch {
    return { ok: false, error: 'The bank could not be reached. Please try again.' }
  }
}

/** Forgets the signed-in person's data and token, here and on the server. */
export async function signOut() {
  if (syncInfo.mode !== 'server') return
  const mine = session
  // Let a change made just before signing out reach the server first (max 5 s).
  for (let i = 0; i < 50 && mine && session === mine && (inflight || dirty || ops.length); i += 1) {
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
  if (session === mine) {
    stop()
    replaceState(createSeed())
  }
  if (mine) await fetch(SESSION_API, { method: 'DELETE', headers: { authorization: `Bearer ${mine.token}` } }).catch(() => {})
}

export async function changePassword(userId, current, next) {
  if (syncInfo.mode !== 'server') return changeLocalPassword(userId, current, next)
  try {
    const res = await send('POST', { op: { type: 'changePassword', current, next } })
    const body = await readJson(res)
    if (res.ok) return body.ok ? { ok: true } : { ok: false, field: body.field ?? 'current', error: body.error }
    if (res.status === 401) endSession(body.error)
    return { ok: false, field: 'current', error: body.error }
  } catch {
    return { ok: false, field: 'current', error: 'The bank could not be reached. Please try again.' }
  }
}
