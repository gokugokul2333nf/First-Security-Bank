import { useSyncExternalStore } from 'react'
import { createSeed, DB_VERSION, SEED_QA, seedBillsFor } from './seed.js'
import { fullName, rupeesToPaise, uid } from './format.js'
import { assessTransfer } from './fraud.js'

/*
 * A tiny local "database" persisted to localStorage. It mirrors the tables in the
 * project report (account, Qto_answer) plus transactions and unanswered queries.
 * Every write goes through commit() so React views and other tabs stay in sync.
 */

const KEY = 'fsb.db.v1'
const hasStorage = typeof window !== 'undefined' && typeof window.localStorage !== 'undefined'
let persisting = true

export const TRANSFER_LIMIT = 200_000_00 // ₹2,00,000 per transfer
/** Bill payments are confirmed by the biller a little after they are debited. */
export const SETTLE_MS = 90 * 1000

function isValidShape(s) {
  return (
    s &&
    s.version === DB_VERSION &&
    Array.isArray(s.customers) &&
    Array.isArray(s.transactions) &&
    Array.isArray(s.qa) &&
    Array.isArray(s.unanswered) &&
    Array.isArray(s.bills) &&
    Array.isArray(s.alerts)
  )
}

/* v1 entries whose wording changed in v2; replaced only if the admin never edited them. */
const V1_REPLACED = {
  'Am I eligible for a personal loan?': {
    keyword: 'personal loan, loan eligibility, eligible loan',
    next: 'What is the personal loan interest rate?',
  },
  'How do I reset my net banking password?': {
    keyword: 'reset password, forgot password, net banking password, change password',
    next: 'How do I reset my net banking password?',
  },
}

/** Upgrades a version 1 database in place of wiping it, so sessions and edits survive. */
export function migrate(s) {
  if (!s || s.version !== 1 || !Array.isArray(s.customers) || !Array.isArray(s.transactions) || !Array.isArray(s.qa)) return null
  const seedByQuestion = new Map(SEED_QA.map((q) => [q.question, q]))
  const qa = s.qa.map((q) => {
    const replaced = V1_REPLACED[q.question]
    if (replaced && q.keyword === replaced.keyword) {
      const next = seedByQuestion.get(replaced.next)
      return { ...q, question: next.question, answer: next.answer, keyword: next.keyword, answerTa: next.answerTa ?? '' }
    }
    const seed = seedByQuestion.get(q.question)
    return { ...q, answerTa: q.answerTa ?? (seed && seed.answer === q.answer ? seed.answerTa ?? '' : '') }
  })
  return {
    ...s,
    version: DB_VERSION,
    qa,
    unanswered: Array.isArray(s.unanswered) ? s.unanswered : [],
    bills: seedBillsFor(s.customers.filter((c) => !c.deleted).map((c) => c.accountNo)),
    alerts: [],
  }
}

function load() {
  if (hasStorage) {
    try {
      const parsed = JSON.parse(window.localStorage.getItem(KEY))
      if (isValidShape(parsed)) return parsed
      const upgraded = migrate(parsed)
      if (upgraded) {
        persist(upgraded)
        return upgraded
      }
    } catch {
      /* fall through to a fresh seed */
    }
  }
  const seed = createSeed()
  persist(seed)
  return seed
}

function persist(next) {
  if (!hasStorage || !persisting) return
  try {
    window.localStorage.setItem(KEY, JSON.stringify(next))
  } catch {
    /* storage full or blocked: keep working in memory */
  }
}

let state = load()
const listeners = new Set()
let commitListener = null

function emit() {
  listeners.forEach((l) => l())
}

/** `op` names the change for a customer's session, which may not save the whole snapshot. */
function commit(next, op) {
  state = next
  persist(next)
  emit()
  commitListener?.(next, op)
}

/** With a shared database nothing is kept in this browser's storage. */
export function stopPersisting() {
  persisting = false
  if (hasStorage) window.localStorage.removeItem(KEY)
}

/** Drops passwords from memory once the server has saved them. */
export function forgetPasswords(saved) {
  const sent = new Map(saved.customers.filter((c) => c.password).map((c) => [c.id, c.password]))
  if (!sent.size) return
  state = {
    ...state,
    customers: state.customers.map((c) => {
      if (!c.password || c.password !== sent.get(c.id)) return c
      const { password: _saved, ...rest } = c
      return rest
    }),
  }
  emit()
}

/** Lets the server sync (src/lib/sync.js) hear about every local write. */
export function onCommit(fn) {
  commitListener = fn
}

/**
 * Validates (and upgrades) a database snapshot from elsewhere, e.g. the server.
 * Returns null when it cannot be used.
 */
export function normalizeState(s) {
  if (isValidShape(s)) return s
  return migrate(s)
}

/** Replaces the whole snapshot with one from the server, without echoing it back. */
export function replaceState(next) {
  const ok = normalizeState(next)
  if (!ok) return false
  state = ok
  persist(ok)
  emit()
  return true
}

if (hasStorage) {
  // Keep tabs in sync: an admin change in one tab shows up in a customer's tab.
  window.addEventListener('storage', (e) => {
    if (e.key !== KEY) return
    try {
      const parsed = JSON.parse(e.newValue)
      if (isValidShape(parsed)) {
        state = parsed
        emit()
      }
    } catch {
      /* ignore malformed writes */
    }
  })
}

export function subscribe(listener) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function getState() {
  return state
}

/** Returns the whole (immutable) db snapshot. Derive views with useMemo. */
export function useDb() {
  return useSyncExternalStore(subscribe, getState, getState)
}

/* ---------------------------- queries ---------------------------- */

export function activeCustomers(s = state) {
  return s.customers.filter((c) => !c.deleted)
}

export function findCustomerById(id, s = state) {
  return s.customers.find((c) => c.id === id && !c.deleted) ?? null
}

export function findCustomerByAccount(accountNo, s = state) {
  return s.customers.find((c) => c.accountNo === String(accountNo) && !c.deleted) ?? null
}

export function transactionsFor(accountNo, s = state) {
  return s.transactions
    .filter((t) => t.accountNo === accountNo)
    .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0))
}

export function activeQa(s = state) {
  return s.qa.filter((q) => !q.deleted)
}

/* ---------------------------- auth ---------------------------- */

export function authenticateCustomer(userName, password) {
  const u = String(userName).trim().toLowerCase()
  const c = state.customers.find((x) => !x.deleted && x.userName.toLowerCase() === u)
  if (!c || c.password !== password) return { ok: false, error: 'Invalid user name or password.' }
  if (c.status !== 'Active') return { ok: false, error: 'This account is inactive. Please contact your branch.' }
  return { ok: true, customer: c }
}

export const PASSWORD_RULE = /^.{6,20}$/

/** Lets a signed-in customer replace the password the admin gave them. */
export function changePassword(id, current, next) {
  const c = findCustomerById(id)
  if (!c) return { ok: false, field: 'current', error: 'Your account could not be found.' }
  if (c.password !== current) return { ok: false, field: 'current', error: 'Your current password is incorrect.' }
  if (!PASSWORD_RULE.test(next)) return { ok: false, field: 'next', error: 'Use 6 to 20 characters.' }
  if (next === current) return { ok: false, field: 'next', error: 'Choose a password different from the current one.' }
  commit({
    ...state,
    customers: state.customers.map((x) => (x.id === id ? { ...x, password: next, passwordChangedAt: new Date().toISOString() } : x)),
  })
  return { ok: true }
}

/* ---------------------------- customers ---------------------------- */

export function createCustomer(form) {
  const now = new Date().toISOString()
  const deposit = rupeesToPaise(String(form.openingDeposit ?? '').trim() || '0') ?? 0
  const customer = {
    id: uid('cus'),
    accountNo: String(form.accountNo).trim(),
    firstName: form.firstName.trim(),
    lastName: form.lastName.trim(),
    address: form.address.trim(),
    email: form.email.trim(),
    contactNo: form.contactNo.trim(),
    date: form.date,
    userName: form.userName.trim(),
    password: form.password,
    role: form.role,
    status: form.status,
    balance: deposit,
    cardBlocked: false,
    deleted: false,
    createdAt: now,
  }
  const txns =
    deposit > 0
      ? [
          {
            id: uid('txn'),
            accountNo: customer.accountNo,
            type: 'credit',
            amount: deposit,
            description: 'Account opening deposit',
            date: now,
            balanceAfter: deposit,
            ref: makeRef(),
            kind: 'deposit',
          },
        ]
      : []
  commit({
    ...state,
    customers: [...state.customers, customer],
    transactions: [...state.transactions, ...txns],
  })
  return customer
}

export function updateCustomer(id, form) {
  let updated = null
  const customers = state.customers.map((c) => {
    if (c.id !== id) return c
    updated = {
      ...c,
      firstName: form.firstName.trim(),
      lastName: form.lastName.trim(),
      address: form.address.trim(),
      email: form.email.trim(),
      contactNo: form.contactNo.trim(),
      date: form.date,
      userName: form.userName.trim(),
      role: form.role,
      status: form.status,
      ...(form.password ? { password: form.password } : {}),
    }
    return updated
  })
  if (updated) commit({ ...state, customers })
  return updated
}

export function deleteCustomer(id) {
  commit({
    ...state,
    customers: state.customers.map((c) => (c.id === id ? { ...c, deleted: true, status: 'Inactive' } : c)),
  })
}

export function setCardBlocked(accountNo, blocked) {
  commit({
    ...state,
    customers: state.customers.map((c) =>
      c.accountNo === accountNo && !c.deleted ? { ...c, cardBlocked: blocked } : c,
    ),
  }, { type: 'blockCard' })
}

/* ---------------------------- money ---------------------------- */

function makeRef() {
  return `FSB${String(Date.now()).slice(-6)}${String(Math.floor(Math.random() * 100)).padStart(2, '0')}`
}

/** Checks that money can be sent to this beneficiary (amount not considered). */
function fail(code, error) {
  return { ok: false, code, error }
}

export function checkBeneficiary(fromAccount, toAccount, s = state) {
  const to = findCustomerByAccount(toAccount, s)
  if (!to) return fail('noAccount', `No active account found with number ${toAccount}.`)
  if (to.accountNo === String(fromAccount)) return fail('ownAccount', 'You cannot transfer money to your own account.')
  if (to.status !== 'Active') return fail('beneficiaryInactive', 'The beneficiary account is inactive and cannot receive money.')
  return { ok: true, to }
}

/** Checks a transfer without moving money. */
export function checkTransfer(fromAccount, toAccount, amount, s = state) {
  const from = findCustomerByAccount(fromAccount, s)
  const to = findCustomerByAccount(toAccount, s)
  if (!from) return fail('noSender', 'Your account could not be found.')
  if (from.status !== 'Active') return fail('senderInactive', 'Your account is inactive.')
  if (!to) return fail('noAccount', `No active account found with number ${toAccount}.`)
  if (to.accountNo === from.accountNo) return fail('ownAccount', 'You cannot transfer money to your own account.')
  if (to.status !== 'Active') return fail('beneficiaryInactive', 'The beneficiary account is inactive and cannot receive money.')
  if (!Number.isSafeInteger(amount) || amount <= 0) return fail('badAmount', 'The amount must be greater than zero.')
  if (amount > TRANSFER_LIMIT) return fail('overLimit', 'A single transfer cannot exceed ₹2,00,000.')
  if (amount > from.balance) return fail('insufficient', 'Insufficient balance for this payment.')
  return { ok: true, from, to }
}

/** Fraud screening for a transfer that has passed checkTransfer. */
export function assessRisk(fromAccount, toAccount, amount, now = new Date()) {
  const from = findCustomerByAccount(fromAccount)
  if (!from) return { score: 0, level: 'low', reasons: [] }
  return assessTransfer({ from, toAccount: String(toAccount), amount, transactions: state.transactions, now })
}

function alertFor(from, toAccount, amount, risk, action) {
  return {
    id: uid('alert'),
    accountNo: from.accountNo,
    customerName: fullName(from),
    userName: from.userName,
    toAccount: String(toAccount),
    amount,
    score: risk.score,
    level: risk.level,
    reasons: risk.reasons,
    action,
    reviewed: false,
    createdAt: new Date().toISOString(),
  }
}

/** A transfer the screening stopped: nothing moves, the admin gets an alert. */
export function recordBlockedTransfer(fromAccount, toAccount, amount, risk) {
  const from = findCustomerByAccount(fromAccount)
  if (!from) return
  commit({ ...state, alerts: [...state.alerts, alertFor(from, toAccount, amount, risk, 'blocked')] }, { type: 'blockedTransfer', to: toAccount, amount })
}

export function reviewAlert(id) {
  commit({ ...state, alerts: state.alerts.map((a) => (a.id === id ? { ...a, reviewed: true } : a)) })
}

export function transfer(fromAccount, toAccount, amount, { note = '', risk = null, ref = makeRef() } = {}) {
  const check = checkTransfer(fromAccount, toAccount, amount)
  if (!check.ok) return check
  const { from, to } = check
  const now = new Date().toISOString()
  const fromBalance = from.balance - amount
  const toBalance = to.balance + amount
  const label = note ? ` · ${note}` : ''
  const debit = {
    id: uid('txn'),
    accountNo: from.accountNo,
    type: 'debit',
    amount,
    description: `Transfer to ${to.firstName} ${to.lastName} (${to.accountNo})${label}`,
    date: now,
    balanceAfter: fromBalance,
    ref,
    kind: 'transfer',
    toAccount: to.accountNo,
    payee: fullName(to),
  }
  const credit = {
    id: uid('txn'),
    accountNo: to.accountNo,
    type: 'credit',
    amount,
    description: `Transfer from ${from.firstName} ${from.lastName} (${from.accountNo})${label}`,
    date: now,
    balanceAfter: toBalance,
    ref,
    kind: 'transfer',
    fromAccount: from.accountNo,
  }
  commit({
    ...state,
    customers: state.customers.map((c) => {
      if (c.id === from.id) return { ...c, balance: fromBalance }
      if (c.id === to.id) return { ...c, balance: toBalance }
      return c
    }),
    transactions: [...state.transactions, debit, credit],
    alerts:
      risk && (risk.level === 'medium' || risk.level === 'high')
        ? [...state.alerts, alertFor(from, to.accountNo, amount, risk, 'allowed')]
        : state.alerts,
  }, { type: 'transfer', to: to.accountNo, amount, note, ref })
  return { ok: true, ref, amount, to, balance: fromBalance, date: now }
}

/* ---------------------------- bills & payment status ---------------------------- */

export function billsFor(accountNo, s = state) {
  return s.bills
    .filter((b) => b.accountNo === accountNo)
    .sort((a, b) => (a.status === b.status ? a.dueDate.localeCompare(b.dueDate) : a.status === 'Due' ? -1 : 1))
}

export function dueBillsFor(accountNo, s = state) {
  return billsFor(accountNo, s).filter((b) => b.status === 'Due')
}

export function checkBill(accountNo, billId, s = state) {
  const from = findCustomerByAccount(accountNo, s)
  const bill = s.bills.find((b) => b.id === billId && b.accountNo === accountNo)
  if (!from) return fail('noSender', 'Your account could not be found.')
  if (from.status !== 'Active') return fail('senderInactive', 'Your account is inactive.')
  if (!bill) return fail('noBill', 'That bill could not be found.')
  if (bill.status !== 'Due') return { ok: false, code: 'billPaid', error: 'This bill is already paid.', bill }
  if (bill.amount > from.balance) return fail('insufficient', 'Insufficient balance for this payment.')
  return { ok: true, from, bill }
}

export function payBill(accountNo, billId, ref = makeRef()) {
  const check = checkBill(accountNo, billId)
  if (!check.ok) return check
  const { from, bill } = check
  const now = new Date().toISOString()
  const balance = from.balance - bill.amount
  const debit = {
    id: uid('txn'),
    accountNo,
    type: 'debit',
    amount: bill.amount,
    description: `Bill payment · ${bill.biller} (${bill.consumerNo})`,
    date: now,
    balanceAfter: balance,
    ref,
    kind: 'bill',
    payee: bill.biller,
    billId: bill.id,
  }
  commit({
    ...state,
    customers: state.customers.map((c) => (c.id === from.id ? { ...c, balance } : c)),
    transactions: [...state.transactions, debit],
    bills: state.bills.map((b) => (b.id === bill.id ? { ...b, status: 'Paid', paidAt: now, ref } : b)),
  }, { type: 'payBill', billId: bill.id, ref })
  return { ok: true, ref, amount: bill.amount, bill, balance, date: now }
}

/** Transfers settle instantly; bill payments show Processing until the biller confirms. */
export function paymentStatus(txn, now = Date.now()) {
  if (txn.kind === 'bill' && now - new Date(txn.date).getTime() < SETTLE_MS) return 'Processing'
  return 'Success'
}

export function paymentsFor(accountNo, s = state) {
  return transactionsFor(accountNo, s).filter((t) => t.type === 'debit' && (t.kind === 'transfer' || t.kind === 'bill'))
}

export function findPayment(accountNo, ref, s = state) {
  const r = String(ref).toUpperCase()
  return s.transactions.find((t) => t.accountNo === accountNo && t.type === 'debit' && t.ref === r) ?? null
}

/* ---------------------------- Q&A dataset ---------------------------- */

function cleanQa(form) {
  return {
    question: form.question.trim(),
    answer: form.answer.trim(),
    answerTa: String(form.answerTa ?? '').trim(),
    keyword: form.keyword
      .split(',')
      .map((k) => k.trim())
      .filter(Boolean)
      .join(', '),
  }
}

export function createQa(form) {
  const entry = { id: uid('qa'), ...cleanQa(form), deleted: false, createdAt: new Date().toISOString() }
  commit({ ...state, qa: [...state.qa, entry] })
  return entry
}

export function updateQa(id, form) {
  commit({ ...state, qa: state.qa.map((q) => (q.id === id ? { ...q, ...cleanQa(form) } : q)) })
}

export function deleteQa(id) {
  commit({ ...state, qa: state.qa.map((q) => (q.id === id ? { ...q, deleted: true } : q)) })
}

/* ---------------------------- unanswered queries ---------------------------- */

export function logUnanswered(text, userName) {
  const key = text.trim().toLowerCase().replace(/\s+/g, ' ')
  if (!key) return
  const now = new Date().toISOString()
  const existing = state.unanswered.find((u) => !u.resolved && u.key === key)
  const unanswered = existing
    ? state.unanswered.map((u) =>
        u.id === existing.id ? { ...u, count: u.count + 1, lastAt: now, userName } : u,
      )
    : [...state.unanswered, { id: uid('unq'), key, text: text.trim(), userName, count: 1, firstAt: now, lastAt: now, resolved: false }]
  commit({ ...state, unanswered }, { type: 'unanswered', text: text.trim() })
}

export function resolveUnanswered(id) {
  commit({ ...state, unanswered: state.unanswered.map((u) => (u.id === id ? { ...u, resolved: true } : u)) })
}

/* ---------------------------- maintenance ---------------------------- */

export function resetDemoData() {
  commit(createSeed())
}
