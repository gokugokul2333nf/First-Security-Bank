import {
  assessRisk,
  findCustomerById,
  getState,
  logUnanswered,
  PASSWORD_RULE,
  payBill,
  recordBlockedTransfer,
  replaceState,
  setCardBlocked,
  transfer,
} from '../src/lib/db.js'
import { checkPassword, hashPassword } from './passwords.js'

/*
 * What a signed-in customer may change. The browser names the action; the bank
 * rules in src/lib/db.js are run again here on the stored data, always for the
 * customer's own account.
 */

// Working hours in the fraud rules are Indian time; servers run on UTC.
process.env.TZ = 'Asia/Kolkata'

const REF = /^FSB\d{8}$/
const done = { ok: true }

const OPS = {
  transfer(me, { to, amount, note, ref }) {
    if (alreadyPaid(me, ref)) return done
    const risk = assessRisk(me.accountNo, to, amount)
    if (risk.level === 'block') {
      recordBlockedTransfer(me.accountNo, to, amount, risk)
      return { ok: false, error: 'This transfer was stopped for security reasons.' }
    }
    return transfer(me.accountNo, String(to), amount, { note: String(note ?? '').slice(0, 100), risk, ref })
  },
  payBill(me, { billId, ref }) {
    return alreadyPaid(me, ref) ? done : payBill(me.accountNo, billId, ref)
  },
  blockedTransfer(me, { to, amount }) {
    const risk = assessRisk(me.accountNo, to, amount)
    if (risk.level === 'block' && Number.isSafeInteger(amount)) recordBlockedTransfer(me.accountNo, String(to).slice(0, 30), amount, risk)
    return done
  },
  blockCard(me) {
    setCardBlocked(me.accountNo, true)
    return done
  },
  unanswered(me, { text }) {
    logUnanswered(String(text ?? '').slice(0, 500), me.userName)
    return done
  },
}

/** The browser sends an action again when it never got the answer; it must not count twice. */
function alreadyPaid(me, ref) {
  return Boolean(ref) && getState().transactions.some((t) => t.ref === ref && t.accountNo === me.accountNo && t.type === 'debit')
}

/** Returns { ok, error?, field?, data } with the new full snapshot. */
export async function applyOp(data, userId, op) {
  if (op.type === 'changePassword') return changePassword(data, userId, op)
  if (!Object.hasOwn(OPS, op.type)) return { ok: false, error: 'Unknown action', data }
  // The db module holds one snapshot. Nothing below waits, so requests cannot mix.
  replaceState(data)
  const ref = REF.test(op.ref) ? op.ref : undefined
  const { ok, error } = OPS[op.type](findCustomerById(userId), { ...op, ref })
  return { ok, error, data: getState() }
}

async function changePassword(data, userId, { current, next }) {
  const me = data.customers.find((c) => c.id === userId)
  if (!(await checkPassword(current, me.password))) return { ok: false, field: 'current', error: 'Your current password is incorrect.', data }
  if (typeof next !== 'string' || !PASSWORD_RULE.test(next)) return { ok: false, field: 'next', error: 'Use 6 to 20 characters.', data }
  if (next === current) return { ok: false, field: 'next', error: 'Choose a password different from the current one.', data }
  const password = await hashPassword(next)
  const customers = data.customers.map((c) => (c.id === userId ? { ...c, password, passwordChangedAt: new Date().toISOString() } : c))
  return { ok: true, data: { ...data, customers } }
}
