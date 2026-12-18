/*
 * Personal financial insights: groups a customer's debits into categories and
 * turns the numbers into a few practical tips. Category ids map to i18n keys
 * (cat_<id>); tips are returned as { key, ...vars } for the same reason.
 */

const DAY = 24 * 60 * 60 * 1000

export const CATEGORIES = [
  ['Bills', /bill|electricity|tneb|recharge|gas|water|dth|broadband|postpaid/i],
  ['Rent', /rent/i],
  ['Cash', /atm|cash/i],
  ['Food', /restaurant|food|cafe|hotel|bakery/i],
  ['Education', /fee|college|school|tuition/i],
  ['Transfers', /transfer to|neft|imps/i],
  ['Shopping', /upi|store|mart|shop/i],
]

export function categorize(t) {
  for (const [id, re] of CATEGORIES) if (re.test(t.description)) return id
  return 'Other'
}

export function summarize(transactions, { days = 30, now = new Date() } = {}) {
  const since = now.getTime() - days * DAY
  const inRange = transactions.filter((t) => {
    const at = new Date(t.date).getTime()
    return at >= since && at <= now.getTime()
  })
  let income = 0
  let spent = 0
  const byCat = new Map()
  for (const t of inRange) {
    if (t.type === 'credit') income += t.amount
    else {
      spent += t.amount
      const c = categorize(t)
      byCat.set(c, (byCat.get(c) ?? 0) + t.amount)
    }
  }
  const categories = [...byCat.entries()]
    .map(([id, amount]) => ({ id, amount, share: spent ? amount / spent : 0 }))
    .sort((a, b) => b.amount - a.amount)
  return { days, income, spent, saved: income - spent, categories, count: inRange.length }
}

/** Up to three tips derived from the summary. Amounts are in paise. */
export function tips(summary, { balance, dueBills = [] }) {
  const out = []
  const { income, spent, categories } = summary
  const savingsRate = income > 0 ? (income - spent) / income : null
  const share = (id) => categories.find((c) => c.id === id)?.share ?? 0

  if ((income === 0 && spent > 0) || (savingsRate !== null && savingsRate < 0)) {
    out.push({ key: 'overspend' })
  } else if (savingsRate !== null && savingsRate < 0.2) {
    out.push({ key: 'lowSavings', pct: Math.round(savingsRate * 100) })
  } else if (savingsRate !== null && savingsRate >= 0.3) {
    // Suggest parking half of the surplus, rounded down to ₹100.
    out.push({ key: 'goodSavings', pct: Math.round(savingsRate * 100), amount: Math.floor((income - spent) / 2 / 100_00) * 100_00 })
  }
  if (share('Food') > 0.15) out.push({ key: 'food', pct: Math.round(share('Food') * 100) })
  if (share('Cash') > 0.25) out.push({ key: 'cash', pct: Math.round(share('Cash') * 100) })
  if (dueBills.length) out.push({ key: 'bills', count: dueBills.length })
  if (balance < 3_000_00) out.push({ key: 'minBalance' })
  if (!out.length) out.push({ key: 'steady' })
  return out.slice(0, 3)
}
