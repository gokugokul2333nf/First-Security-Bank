/*
 * Loan eligibility using the standard FOIR method: the bank lets total EMIs
 * reach a fixed share of monthly income, then converts the spare EMI into a
 * loan amount with the annuity formula. All money values are in paise.
 */

export const LOAN_TYPES = {
  personal: { label: 'Personal loan', rate: 10.75, maxYears: 5, maxAmount: 15_00_000_00, minIncome: 20_000_00, minAge: 21, maturityAge: 60, foir: 0.5 },
  home: { label: 'Home loan', rate: 8.4, maxYears: 30, maxAmount: 5_00_00_000_00, minIncome: 25_000_00, minAge: 21, maturityAge: 70, foir: 0.55 },
  vehicle: { label: 'Vehicle loan', rate: 9.25, maxYears: 7, maxAmount: 25_00_000_00, minIncome: 20_000_00, minAge: 21, maturityAge: 65, foir: 0.5 },
  education: { label: 'Education loan', rate: 9.5, maxYears: 10, maxAmount: 75_00_000_00, minIncome: 15_000_00, minAge: 18, maturityAge: 65, foir: 0.5 },
}

/** Monthly EMI for a principal (paise), annual rate (%) and tenure in months. */
export function emiFor(principal, annualRate, months) {
  const r = annualRate / 12 / 100
  if (months <= 0) return 0
  if (r === 0) return Math.round(principal / months)
  const f = Math.pow(1 + r, months)
  return Math.round((principal * r * f) / (f - 1))
}

/** Largest principal (paise) a given monthly EMI can service. */
export function principalFor(emi, annualRate, months) {
  const r = annualRate / 12 / 100
  if (months <= 0 || emi <= 0) return 0
  if (r === 0) return emi * months
  const f = Math.pow(1 + r, months)
  return Math.floor((emi * (f - 1)) / (r * f))
}

/**
 * @param {{type:string, income:number, age:number, emis:number}} p  income and emis in paise per month
 */
export function checkEligibility({ type, income, age, emis = 0 }) {
  const t = LOAN_TYPES[type]
  if (!t) return { eligible: false, reasons: [{ code: 'unknownType' }] }
  const reasons = []
  if (age < t.minAge) reasons.push({ code: 'minAge', min: t.minAge })
  const years = Math.min(t.maxYears, t.maturityAge - age)
  if (years < 1) reasons.push({ code: 'tenure', max: t.maturityAge })
  if (income < t.minIncome) reasons.push({ code: 'minIncome', min: t.minIncome })
  const maxEmi = Math.floor(income * t.foir) - emis
  if (maxEmi <= 0) reasons.push({ code: 'emiCapacity' })

  if (reasons.length) return { eligible: false, reasons, type: t.label, rate: t.rate }

  const months = years * 12
  const raw = principalFor(maxEmi, t.rate, months)
  // Round down to the nearest ₹1,000.
  const amount = Math.floor(Math.min(raw, t.maxAmount) / 1_000_00) * 1_000_00
  if (amount < 50_000_00) {
    return { eligible: false, reasons: [{ code: 'minAmount', min: 50_000_00 }], type: t.label, rate: t.rate }
  }
  return {
    eligible: true,
    type: t.label,
    rate: t.rate,
    years,
    amount,
    emi: emiFor(amount, t.rate, months),
    maxEmi,
    foir: t.foir,
  }
}

export function detectLoanType(text) {
  const s = String(text ?? '').toLowerCase()
  if (/\b(home|house|housing|flat)\b|வீட்டு|வீடு/.test(s)) return 'home'
  if (/\b(car|bike|vehicle|auto|two wheeler)\b|வாகன/.test(s)) return 'vehicle'
  if (/\b(education|student|study|college)\b|கல்வி/.test(s)) return 'education'
  if (/\b(personal)\b|தனிநபர்/.test(s)) return 'personal'
  return null
}
