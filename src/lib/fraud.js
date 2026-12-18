/** English labels for the reason codes, used on the admin side. */
export const RISK_REASONS = {
  velocity: 'Several transfers in the last few minutes',
  drainsBalance: 'Uses most of the available balance',
  newPayee: 'First transfer to this beneficiary',
  unusualAmount: 'Much larger than the usual payments',
  oddHour: 'Made at an unusual hour',
  tooFast: 'Too many transfers in the last 10 minutes',
}

/*
 * Rule-based fraud screening for outgoing transfers. Each rule adds to a risk
 * score; the level decides whether the transfer goes through quietly, goes
 * through with a warning and an alert for the admin, or is stopped.
 */

const MIN = 60 * 1000
const DAY = 24 * 60 * MIN

export function assessTransfer({ from, toAccount, amount, transactions, now = new Date() }) {
  const reasons = []
  let score = 0
  const mine = transactions.filter((t) => t.accountNo === from.accountNo)
  const nowMs = now.getTime()

  // Velocity: several transfers in a short window is a classic takeover sign.
  const recentTransfers = mine.filter(
    (t) => t.type === 'debit' && t.kind === 'transfer' && nowMs - new Date(t.date).getTime() < 10 * MIN,
  ).length
  if (recentTransfers >= 5) {
    return {
      score: 100,
      level: 'block',
      reasons: ['tooFast'],
    }
  }
  if (recentTransfers >= 3) {
    score += 40
    reasons.push('velocity')
  }

  if (amount >= 10_000_00 && amount >= from.balance * 0.8) {
    score += 35
    reasons.push('drainsBalance')
  }

  const paidBefore = mine.some((t) => t.type === 'debit' && t.toAccount === toAccount)
  if (!paidBefore && amount >= 20_000_00) {
    score += 30
    reasons.push('newPayee')
  }

  const debits = mine.filter((t) => t.type === 'debit' && nowMs - new Date(t.date).getTime() < 90 * DAY)
  if (debits.length >= 4) {
    const avg = debits.reduce((s, t) => s + t.amount, 0) / debits.length
    if (amount >= 10_000_00 && amount >= avg * 3) {
      score += 25
      reasons.push('unusualAmount')
    }
  }

  const hour = now.getHours()
  if (hour < 5 && amount >= 10_000_00) {
    score += 20
    reasons.push('oddHour')
  }

  const level = score >= 70 ? 'high' : score >= 35 ? 'medium' : 'low'
  return { score: Math.min(score, 99), level, reasons }
}
