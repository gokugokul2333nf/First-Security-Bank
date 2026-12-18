import { rupeesToPaise } from './format.js'

export const ROLES = ['User', 'Admin']
export const STATUSES = ['Active', 'Inactive']

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/
const NAME_RE = /^[A-Za-z][A-Za-z .'-]*$/
const USERNAME_RE = /^[A-Za-z0-9_.]{3,30}$/

/**
 * Validates a customer form.
 * @param {object} form       raw form values (strings)
 * @param {object} ctx
 * @param {Array}  ctx.customers  every customer record, deleted ones included
 * @param {string} [ctx.editingId] id of the record being edited
 * @returns {Record<string,string>} field -> message; empty when valid
 */
export function validateCustomer(form, { customers, editingId } = { customers: [] }) {
  const e = {}
  const isEdit = Boolean(editingId)
  const v = (k) => String(form[k] ?? '').trim()

  if (!isEdit) {
    const acc = v('accountNo')
    if (!acc) e.accountNo = 'Account number is required'
    else if (!/^\d{5,18}$/.test(acc)) e.accountNo = 'Use 5 to 18 digits only'
    else if (customers.some((c) => c.accountNo === acc)) e.accountNo = 'This account number already exists'
  }

  const first = v('firstName')
  if (!first) e.firstName = 'First name is required'
  else if (first.length > 30) e.firstName = 'Keep it under 30 characters'
  else if (!NAME_RE.test(first)) e.firstName = 'Letters, spaces and . \' - only'

  const last = v('lastName')
  if (!last) e.lastName = 'Last name is required'
  else if (last.length > 50) e.lastName = 'Keep it under 50 characters'
  else if (!NAME_RE.test(last)) e.lastName = 'Letters, spaces and . \' - only'

  const address = v('address')
  if (!address) e.address = 'Address is required'
  else if (address.length > 160) e.address = 'Keep it under 160 characters'

  const email = v('email')
  if (!email) e.email = 'Email is required'
  else if (!EMAIL_RE.test(email)) e.email = 'Enter a valid email address'

  const phone = v('contactNo')
  if (!phone) e.contactNo = 'Contact number is required'
  else if (!/^[6-9]\d{9}$/.test(phone)) e.contactNo = 'Enter a valid 10-digit mobile number'

  const date = v('date')
  if (!date) e.date = 'Date is required'
  else if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(new Date(date).getTime())) e.date = 'Enter a valid date'

  const userName = v('userName')
  if (!userName) e.userName = 'User name is required'
  else if (!USERNAME_RE.test(userName)) e.userName = '3–30 letters, numbers, _ or .'
  else if (userName.toLowerCase() === 'admin') e.userName = 'This user name is reserved'
  else if (
    customers.some(
      (c) => !c.deleted && c.id !== editingId && c.userName.toLowerCase() === userName.toLowerCase(),
    )
  )
    e.userName = 'This user name is taken'

  const password = String(form.password ?? '')
  const confirm = String(form.confirmPassword ?? '')
  const needPassword = !isEdit || password.length > 0 || confirm.length > 0
  if (needPassword) {
    if (!password) e.password = 'Password is required'
    else if (password.length < 6) e.password = 'Use at least 6 characters'
    else if (password.length > 20) e.password = 'Keep it under 20 characters'
    if (!e.password && confirm !== password) e.confirmPassword = 'Passwords do not match'
  }

  if (!ROLES.includes(form.role)) e.role = 'Choose a role'
  if (!STATUSES.includes(form.status)) e.status = 'Choose a status'

  if (!isEdit) {
    const deposit = v('openingDeposit')
    if (deposit) {
      const paise = rupeesToPaise(deposit)
      if (paise === null) e.openingDeposit = 'Enter an amount like 5000 or 5000.50'
      else if (paise > 100_000_000_00) e.openingDeposit = 'Opening deposit is capped at ₹10 crore'
    }
  }

  return e
}

export function validateQa(form) {
  const e = {}
  const q = String(form.question ?? '').trim()
  const a = String(form.answer ?? '').trim()
  const k = String(form.keyword ?? '').trim()
  if (!q) e.question = 'Question is required'
  else if (q.length > 250) e.question = 'Keep it under 250 characters'
  if (!a) e.answer = 'Answer is required'
  else if (a.length > 1000) e.answer = 'Keep it under 1000 characters'
  if (String(form.answerTa ?? '').trim().length > 1000) e.answerTa = 'Keep it under 1000 characters'
  if (!k) e.keyword = 'Add at least one keyword'
  else if (k.length > 250) e.keyword = 'Keep it under 250 characters'
  return e
}

/** Generates a 12-digit account number that is not already used. */
export function generateAccountNo(customers) {
  const used = new Set(customers.map((c) => c.accountNo))
  for (let i = 0; i < 50; i++) {
    let n = String(Math.floor(1 + Math.random() * 9))
    for (let j = 0; j < 11; j++) n += Math.floor(Math.random() * 10)
    if (!used.has(n)) return n
  }
  return String(Date.now()).slice(-12)
}
