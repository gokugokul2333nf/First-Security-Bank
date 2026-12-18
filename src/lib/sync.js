import { getState, normalizeState, onCommit, replaceState } from './db.js'

/*
 * Keeps the in-browser database in step with Postgres (Neon) through /api/state.
 *
 * The app reads and writes the local snapshot synchronously, as before. Every
 * local write is pushed to the server with the revision it was based on; if
 * someone else wrote first the server answers 409 with its newer snapshot,
 * which replaces ours. Open tabs poll for other people's changes.
 *
 * When /api/state is missing (plain `vite` dev server) the app stays local-only.
 */

const API = '/api/state'
const POLL_MS = 8000
const RETRY_MS = 4000

let rev = null // server revision our snapshot is based on; null = local-only
let inflight = false
let dirty = false // a local write is waiting to be pushed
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

async function push() {
  if (rev === null) return
  if (inflight) {
    dirty = true // picked up when the current save finishes
    return
  }
  inflight = true
  dirty = false
  clearTimeout(retryTimer)
  retryTimer = null
  let failed = false
  try {
    const res = await fetch(API, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ baseRev: rev, data: getState() }),
    })
    const body = await readJson(res)
    if (res.ok) {
      rev = body.rev
    } else if (res.status === 409) {
      // Someone else saved first: their data wins and replaces ours.
      rev = body.rev
      dirty = !replaceState(body.data) // unreadable server data: overwrite it with ours
      if (!dirty) emitConflict()
    } else {
      throw new Error(body.error ?? `HTTP ${res.status}`)
    }
  } catch (err) {
    console.warn('[sync] save failed, will retry', err)
    failed = true
    dirty = true
  } finally {
    inflight = false
  }
  if (failed) retryTimer = setTimeout(push, RETRY_MS)
  else if (dirty) push()
}

async function poll() {
  if (rev === null || inflight || dirty || document.visibilityState !== 'visible') return
  const before = localWrites
  try {
    const res = await fetch(`${API}?since=${rev}`, { cache: 'no-store' })
    if (res.status === 204) return
    const body = await readJson(res)
    if (!res.ok) return
    // Ignore if the user changed something while we were fetching; the push will reconcile.
    if (localWrites !== before || inflight || dirty) return
    if (body.data && replaceState(body.data)) rev = body.rev
  } catch {
    /* offline: try again on the next tick */
  }
}

/**
 * Loads the shared database from the server. Resolves when the app can render;
 * never rejects (falls back to local-only data).
 */
export async function startSync() {
  try {
    const res = await fetch(API, { cache: 'no-store' })
    const body = await readJson(res)
    if (!res.ok) throw new Error(body.error ?? `HTTP ${res.status}`)

    if (body.data && normalizeState(body.data)) {
      replaceState(body.data)
      rev = body.rev
    } else {
      // Empty (or unreadable) server database: seed it from this browser's data.
      rev = body.rev ?? 0
      dirty = true
    }
    syncInfo.mode = 'server'
  } catch (err) {
    console.info('[sync] running local-only:', err.message)
    return
  }

  onCommit(() => {
    localWrites += 1
    push()
  })
  if (dirty) push()
  setInterval(poll, POLL_MS)
  document.addEventListener('visibilitychange', poll)
}
