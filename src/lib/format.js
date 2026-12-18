// Money is always stored as integer paise to avoid floating point drift.

const inr = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
})

export function formatMoney(paise) {
  const value = Number.isFinite(paise) ? paise : 0
  return inr.format(value / 100)
}

/** "1,500.50" -> 150050. Returns null when the text is not a valid amount. */
export function rupeesToPaise(input) {
  if (input === null || input === undefined) return null
  const cleaned = String(input).replace(/[₹,\s]/g, '').replace(/^rs\.?/i, '')
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) return null
  const paise = Math.round(parseFloat(cleaned) * 100)
  return Number.isSafeInteger(paise) ? paise : null
}

export function maskAccount(accountNo = '') {
  const s = String(accountNo)
  if (s.length <= 4) return s
  return `•••• ${s.slice(-4)}`
}

export function maskPhone(phone = '') {
  const s = String(phone)
  if (s.length < 4) return s
  return `${'•'.repeat(s.length - 4)}${s.slice(-4)}`
}

const dateFmt = new Intl.DateTimeFormat('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })
const dateTimeFmt = new Intl.DateTimeFormat('en-IN', {
  day: '2-digit',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
})
const timeFmt = new Intl.DateTimeFormat('en-IN', { hour: '2-digit', minute: '2-digit' })

function toDate(value) {
  if (!value) return null
  // Plain "YYYY-MM-DD" strings are parsed as local dates, not UTC midnight.
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const [y, m, d] = value.split('-').map(Number)
    return new Date(y, m - 1, d)
  }
  const d = new Date(value)
  return Number.isNaN(d.getTime()) ? null : d
}

export function formatDate(value) {
  const d = toDate(value)
  return d ? dateFmt.format(d) : '—'
}

export function formatDateTime(value) {
  const d = toDate(value)
  return d ? dateTimeFmt.format(d) : '—'
}

export function formatTime(value) {
  const d = toDate(value)
  return d ? timeFmt.format(d) : ''
}

/** Today's date as YYYY-MM-DD in local time. */
export function todayISO() {
  const d = new Date()
  const pad = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

export function uid(prefix = 'id') {
  const rand = Math.random().toString(36).slice(2, 8)
  return `${prefix}_${Date.now().toString(36)}${rand}`
}

export function fullName(c) {
  if (!c) return ''
  return [c.firstName, c.lastName].filter(Boolean).join(' ')
}

export function initials(c) {
  const a = c?.firstName?.[0] ?? ''
  const b = c?.lastName?.[0] ?? ''
  return (a + b).toUpperCase() || '?'
}
