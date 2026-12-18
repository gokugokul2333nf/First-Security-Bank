import { createContext, useCallback, useContext, useMemo, useState } from 'react'
import { ADMIN_ACCOUNT } from './seed.js'
import { authenticateCustomer, getState } from './db.js'

/*
 * Session lives in sessionStorage, so closing the tab signs the user out.
 * Admin access: the built-in admin account, or any active customer with role "Admin".
 * Customer access: active customers with role "User".
 */

const KEY = 'fsb.session'
const AuthContext = createContext(null)

function readSession() {
  try {
    const s = JSON.parse(sessionStorage.getItem(KEY))
    if (s && (s.role === 'admin' || s.role === 'user')) return s
  } catch {
    /* ignore */
  }
  return null
}

export function AuthProvider({ children }) {
  const [session, setSession] = useState(readSession)
  // Why the last session ended (e.g. the admin deactivated the account); shown once on the sign-in page.
  const [notice, setNotice] = useState('')

  const save = useCallback((s) => {
    if (s) sessionStorage.setItem(KEY, JSON.stringify(s))
    else sessionStorage.removeItem(KEY)
    setSession(s)
  }, [])

  const loginAdmin = useCallback(
    (userName, password) => {
      const u = userName.trim().toLowerCase()
      if (u === ADMIN_ACCOUNT.userName && password === ADMIN_ACCOUNT.password) {
        save({ role: 'admin', userId: 'admin', name: ADMIN_ACCOUNT.name })
        return { ok: true }
      }
      const res = authenticateCustomer(userName, password)
      if (res.ok && res.customer.role === 'Admin') {
        save({ role: 'admin', userId: res.customer.id, name: res.customer.firstName })
        return { ok: true }
      }
      if (res.ok) return { ok: false, error: 'This account does not have admin access.' }
      return res
    },
    [save],
  )

  const loginUser = useCallback(
    (userName, password) => {
      const res = authenticateCustomer(userName, password)
      if (!res.ok) return res
      if (res.customer.role !== 'User') return { ok: false, error: 'Admin accounts must sign in from the admin login.' }
      save({ role: 'user', userId: res.customer.id, name: res.customer.firstName })
      return { ok: true }
    },
    [save],
  )

  /**
   * Ends the session. The route guards then send the person to the right sign-in page,
   * which shows `reason` if given (navigating here as well would race the guard).
   */
  const logout = useCallback(
    (reason = '') => {
      setNotice(typeof reason === 'string' ? reason : '')
      save(null)
    },
    [save],
  )
  const clearNotice = useCallback(() => setNotice(''), [])

  const value = useMemo(
    () => ({ session, notice, clearNotice, loginAdmin, loginUser, logout }),
    [session, notice, clearNotice, loginAdmin, loginUser, logout],
  )
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

// eslint-disable-next-line react-refresh/only-export-components
export function useAuth() {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider')
  return ctx
}

/** True when an admin session still points at a valid account. */
// eslint-disable-next-line react-refresh/only-export-components
export function isAdminSessionValid(session) {
  if (!session || session.role !== 'admin') return false
  if (session.userId === 'admin') return true
  const c = getState().customers.find((x) => x.id === session.userId)
  return Boolean(c && !c.deleted && c.status === 'Active' && c.role === 'Admin')
}
