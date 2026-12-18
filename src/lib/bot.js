import {
  classify,
  extractAccountOnly,
  extractAge,
  extractAmountOnly,
  extractEntities,
  extractOtp,
  extractRef,
  hasTamilScript,
  INTENT_LABELS,
  isNo,
  isNone,
  isYes,
  normalize,
  tokenize,
} from './nlp.js'
import { formatDate, formatMoney, fullName, maskAccount, maskPhone } from './format.js'
import { chip, STRINGS, t } from './i18n.js'
import { checkEligibility, detectLoanType, LOAN_TYPES } from './loan.js'
import { summarize, tips as buildTips } from './insights.js'

/*
 * Dialogue manager. respond() takes the user's text, the conversation context
 * and an environment (signed-in customer, Q&A dataset, banking actions, clock
 * and OTP generator) and returns the bot's reply plus the next context.
 * Context reset (module 5 in the report) happens on "bye" or a new chat.
 */

export const BOT_NAME = 'Mitra'
const MAX_ATTEMPTS = 3
export const OTP_TTL = 5 * 60 * 1000
const OTP_MAX_TRIES = 3
const OTP_MAX_RESENDS = 2

/** Intents that start a new task and replace anything pending. */
const TASK_INTENTS = new Set(['transfer', 'block_card', 'pay_bill', 'loan_eligibility', 'goodbye'])

export function initialContext(lang = 'en') {
  return { pending: null, ended: false, turns: 0, lang }
}

export function defaultChips(lang) {
  return ['chip_balance', 'chip_statement', 'chip_transfer', 'chip_bills', 'chip_loan', 'chip_spending'].map((k) => chip(lang, k))
}

export function welcomeReply(user, lang = 'en') {
  return { text: t(lang, 'welcome', { name: user.firstName, bot: BOT_NAME }), chips: defaultChips(lang), meta: null }
}

const money = (paise) => formatMoney(paise)
const amountChips = (lang) => [...['₹500', '₹1,000', '₹5,000'].map((a) => ({ label: a, send: a })), chip(lang, 'chip_cancel')]
const confirmChips = (lang) => [chip(lang, 'chip_confirm'), chip(lang, 'chip_cancel')]
const otpChips = (lang) => [chip(lang, 'chip_resend'), chip(lang, 'chip_cancel')]

/** Translates a failed check from the data layer into the chat language. */
function errorText(lang, res, vars = {}) {
  const key = `err_${res.code}`
  return res.code && STRINGS.en[key] ? t(lang, key, vars) : res.error
}

function promptFor(pending, lang, env) {
  const { intent, step } = pending
  if (step === 'otp') return { text: t(lang, 'otpPrompt'), chips: otpChips(lang) }
  if (step === 'confirm') {
    if (intent === 'block_card') return { text: t(lang, 'cardPrompt'), chips: confirmChips(lang) }
    return { text: t(lang, 'confirmPrompt'), chips: confirmChips(lang) }
  }
  if (intent === 'transfer') {
    if (step === 'account') return { text: t(lang, 'askAccount'), chips: [chip(lang, 'chip_cancel')] }
    return { text: t(lang, 'askAmount'), chips: amountChips(lang) }
  }
  if (intent === 'pay_bill') {
    const bills = env.actions.dueBills(env.user.accountNo)
    return { text: t(lang, 'billPrompt'), chips: [...bills.map((b) => ({ label: b.biller, send: b.biller })), chip(lang, 'chip_cancel')] }
  }
  if (intent === 'loan_eligibility') {
    if (step === 'type') return { text: t(lang, 'loanAskType'), chips: Object.keys(LOAN_TYPES).map((k) => chip(lang, `loan_${k}`)) }
    if (step === 'income')
      return {
        text: t(lang, 'loanAskIncome', { type: t(lang, `loan_${pending.type}`) }),
        chips: ['₹25,000', '₹50,000', '₹1,00,000'].map((a) => ({ label: a, send: a })),
      }
    if (step === 'age') return { text: t(lang, 'loanAskAge'), chips: [chip(lang, 'chip_cancel')] }
    return { text: t(lang, 'loanAskEmi'), chips: [chip(lang, 'chip_none'), { label: '₹5,000', send: '₹5,000' }, { label: '₹10,000', send: '₹10,000' }] }
  }
  return { text: '', chips: defaultChips(lang) }
}

/* ---------------------------- transfer ---------------------------- */

function transferConfirm(pending, to, env, lang) {
  const { user, actions } = env
  const risk = actions.assessRisk(user.accountNo, to.accountNo, pending.amount)
  if (risk.level === 'block') {
    actions.recordBlockedTransfer(user.accountNo, to.accountNo, pending.amount, risk)
    return { reply: { text: t(lang, 'transferBlocked'), chips: defaultChips(lang) }, pending: null }
  }
  const flagged = risk.level === 'medium' || risk.level === 'high'
  const next = { ...pending, step: 'confirm', attempts: 0, toName: fullName(to), risk }
  const lines = [
    t(lang, 'confirmTransfer', { amount: money(pending.amount), name: fullName(to), acc: to.accountNo, from: maskAccount(user.accountNo) }),
  ]
  if (flagged) lines.push(t(lang, 'riskWarning'))
  return {
    reply: {
      text: lines.join('\n\n'),
      card: {
        type: 'confirm-transfer',
        lang,
        amount: pending.amount,
        toName: fullName(to),
        toAccount: to.accountNo,
        fromAccount: user.accountNo,
        risk: flagged ? { level: risk.level, reasons: risk.reasons } : null,
      },
      chips: confirmChips(lang),
    },
    pending: next,
  }
}

function startTransfer(input, ctx, env, lang) {
  const { user, actions } = env
  const entities = extractEntities(input)
  const pending = { intent: 'transfer', step: 'account', toAccount: null, amount: null, attempts: 0 }
  const notes = []

  if (entities.accountNo) {
    const check = actions.checkBeneficiary(user.accountNo, entities.accountNo)
    if (check.ok) pending.toAccount = entities.accountNo
    else notes.push(errorText(lang, check, { acc: entities.accountNo }))
  }
  if (entities.amount) pending.amount = entities.amount

  if (pending.toAccount && pending.amount) {
    const check = actions.checkTransfer(user.accountNo, pending.toAccount, pending.amount)
    if (check.ok) {
      const res = transferConfirm(pending, check.to, env, lang)
      return { reply: res.reply, ctx: { ...ctx, pending: res.pending }, entities }
    }
    notes.push(errorText(lang, check, { acc: pending.toAccount }))
    pending.amount = null
  }
  pending.step = pending.toAccount ? 'amount' : 'account'

  const prompt = promptFor(pending, lang, env)
  const lead = notes.length ? `${notes.join(' ')} ` : t(lang, 'transferStart')
  return { reply: { text: lead + prompt.text, chips: prompt.chips }, ctx: { ...ctx, pending }, entities }
}

/* ---------------------------- bills ---------------------------- */

const BILL_WORDS = {
  electricity: ['electricity', 'eb', 'tneb', 'power', 'current'],
  mobile: ['mobile', 'postpaid', 'prepaid', 'recharge'],
  broadband: ['broadband', 'internet', 'wifi', 'fibernet', 'fiber'],
  water: ['water'],
  gas: ['gas', 'lpg', 'cylinder'],
}

/** Finds the one bill the customer is talking about, if the words make it clear. */
export function matchBill(input, bills) {
  const tokens = new Set(tokenize(input))
  const n = normalize(input)
  if (/^\d$/.test(n) && bills[Number(n) - 1]) return bills[Number(n) - 1]
  let best = null
  let bestScore = 0
  let tie = false
  for (const b of bills) {
    const words = [...(BILL_WORDS[b.category] ?? []), ...normalize(b.biller).split(' ')]
    const score = words.filter((w) => w.length > 1 && tokens.has(w)).length
    if (score > bestScore) {
      best = b
      bestScore = score
      tie = false
    } else if (score > 0 && score === bestScore) tie = true
  }
  return bestScore > 0 && !tie ? best : null
}

function billConfirm(bill, env, lang) {
  const check = env.actions.checkBill(env.user.accountNo, bill.id)
  if (!check.ok) {
    const text = check.code === 'billPaid' ? t(lang, 'billAlreadyPaid', { biller: bill.biller }) : errorText(lang, check)
    return { reply: { text, chips: defaultChips(lang) }, pending: null }
  }
  return {
    reply: {
      text: `${t(lang, 'billAsk', { biller: bill.biller, amount: money(bill.amount), due: formatDate(bill.dueDate) })}`,
      card: { type: 'confirm-bill', lang, biller: bill.biller, consumerNo: bill.consumerNo, amount: bill.amount, dueDate: bill.dueDate },
      chips: confirmChips(lang),
    },
    pending: { intent: 'pay_bill', step: 'confirm', billId: bill.id, biller: bill.biller, amount: bill.amount, attempts: 0 },
  }
}

function billList(bills, lang) {
  return { type: 'bills', lang, items: bills.map((b) => ({ id: b.id, biller: b.biller, amount: b.amount, dueDate: b.dueDate })) }
}

function startBill(input, ctx, env, lang) {
  const { user, actions } = env
  const due = actions.dueBills(user.accountNo)
  const picked = matchBill(input, due)
  if (picked || due.length === 1) {
    const res = billConfirm(picked ?? due[0], env, lang)
    return { reply: res.reply, ctx: { ...ctx, pending: res.pending } }
  }
  if (!due.length) return { reply: { text: t(lang, 'billsNone'), chips: defaultChips(lang) }, ctx: { ...ctx, pending: null } }
  const pending = { intent: 'pay_bill', step: 'choose', attempts: 0 }
  const prompt = promptFor(pending, lang, env)
  return {
    reply: { text: t(lang, 'billsChoose', { n: due.length }), card: billList(due, lang), chips: prompt.chips },
    ctx: { ...ctx, pending },
  }
}

/* ---------------------------- OTP ---------------------------- */

function issueOtp(pending, env, lang, resend = false) {
  const code = env.otp()
  const otp = { code, expiresAt: env.now() + OTP_TTL, tries: 0, resends: resend ? pending.otp.resends + 1 : 0 }
  const payee = pending.intent === 'transfer' ? pending.toName : pending.biller
  const phone = maskPhone(env.user.contactNo)
  return {
    reply: {
      text: resend ? `${t(lang, 'otpResent', { phone })} ${t(lang, 'otpPrompt')}` : t(lang, 'otpSent', { phone }),
      chips: otpChips(lang),
      sms: { from: 'FSBANK', text: t(lang, 'smsOtp', { otp: code, amount: money(pending.amount), payee }) },
    },
    pending: { ...pending, step: 'otp', otp, attempts: 0 },
  }
}

function completePayment(pending, env, lang) {
  const { user, actions } = env
  if (pending.intent === 'transfer') {
    const result = actions.transfer(user.accountNo, pending.toAccount, pending.amount, { risk: pending.risk })
    if (!result.ok) {
      return { text: t(lang, 'transferFailed', { error: errorText(lang, result, { acc: pending.toAccount }) }), chips: defaultChips(lang) }
    }
    return {
      text: t(lang, 'transferDone', { amount: money(result.amount), name: fullName(result.to), balance: money(result.balance) }),
      card: {
        type: 'receipt',
        lang,
        ref: result.ref,
        amount: result.amount,
        toName: fullName(result.to),
        toAccount: result.to.accountNo,
        balance: result.balance,
        date: result.date,
      },
      chips: [chip(lang, 'chip_statement'), chip(lang, 'chip_balance')],
    }
  }
  const result = actions.payBill(user.accountNo, pending.billId)
  if (!result.ok) {
    const text = result.code === 'billPaid' ? t(lang, 'billAlreadyPaid', { biller: pending.biller }) : t(lang, 'transferFailed', { error: errorText(lang, result) })
    return { text, chips: defaultChips(lang) }
  }
  return {
    text: t(lang, 'billDone', { biller: result.bill.biller, amount: money(result.amount), ref: result.ref }),
    card: {
      type: 'bill-receipt',
      lang,
      ref: result.ref,
      amount: result.amount,
      biller: result.bill.biller,
      consumerNo: result.bill.consumerNo,
      balance: result.balance,
      status: 'Processing',
    },
    chips: [chip(lang, 'chip_status'), chip(lang, 'chip_bills')],
  }
}

/* ---------------------------- other handlers ---------------------------- */

function startLoan(input, ctx, env, lang) {
  const type = detectLoanType(input)
  const pending = { intent: 'loan_eligibility', step: type ? 'income' : 'type', type, attempts: 0 }
  const prompt = promptFor(pending, lang, env)
  return { reply: { text: prompt.text, chips: prompt.chips }, ctx: { ...ctx, pending } }
}

function loanResult(pending, emis, lang) {
  const r = checkEligibility({ type: pending.type, income: pending.income, age: pending.age, emis })
  const label = t(lang, `loan_${pending.type}`)
  if (!r.eligible) {
    const reasons = r.reasons.map(({ code, min, max }) =>
      t(lang, `loanR_${code}`, { min: code === 'minAge' ? min : money(min ?? 0), max }),
    )
    return {
      text: `${t(lang, 'loanNo', { type: label })} ${reasons.join(' ')}`,
      card: { type: 'loan', lang, eligible: false, loanType: label, reasons },
    }
  }
  return {
    text: t(lang, 'loanYes', { type: label, amount: money(r.amount), rate: r.rate, years: r.years, emi: money(r.emi) }),
    card: { type: 'loan', lang, eligible: true, loanType: label, amount: r.amount, emi: r.emi, rate: r.rate, years: r.years },
  }
}

function spendingReply(env, lang) {
  const { user, actions } = env
  const summary = summarize(actions.transactions(user.accountNo), { now: new Date(env.now()) })
  if (!summary.count) return { text: t(lang, 'spendingNone'), chips: defaultChips(lang) }
  const tipList = buildTips(summary, { balance: user.balance, dueBills: actions.dueBills(user.accountNo) }).map(({ key, ...v }) =>
    t(lang, `tip_${key}`, { ...v, amount: v.amount !== undefined ? money(v.amount) : undefined }),
  )
  return {
    text: t(lang, 'spendingIntro', { days: summary.days }),
    card: {
      type: 'spending',
      lang,
      income: summary.income,
      spent: summary.spent,
      saved: summary.saved,
      categories: summary.categories.slice(0, 4).map((c) => ({ ...c, label: t(lang, `cat_${c.id}`) })),
      tips: tipList,
    },
    chips: [chip(lang, 'chip_statement'), chip(lang, 'chip_bills')],
  }
}

function statusItem(p, env) {
  return { ref: p.ref, payee: p.payee ?? p.description, amount: p.amount, date: p.date, kind: p.kind, status: env.actions.paymentStatus(p, env.now()) }
}

function statusReply(input, env, lang) {
  const { user, actions } = env
  const ref = extractRef(input)
  if (ref) {
    const p = actions.findPayment(user.accountNo, ref)
    if (!p) return { text: t(lang, 'statusRefNotFound', { ref }), chips: [chip(lang, 'chip_status')] }
    const item = statusItem(p, env)
    return {
      text: t(lang, 'statusRef', { ref, amount: money(p.amount), payee: item.payee, status: t(lang, `st_${item.status}`) }),
      card: { type: 'status', lang, items: [item] },
      chips: defaultChips(lang),
    }
  }
  const items = actions.payments(user.accountNo).slice(0, 5).map((p) => statusItem(p, env))
  if (!items.length) return { text: t(lang, 'statusNone'), chips: defaultChips(lang) }
  return { text: t(lang, 'statusList'), card: { type: 'status', lang, items }, chips: defaultChips(lang) }
}

function handleIntent(intent, input, ctx, env, analysis, lang) {
  const { user, actions } = env
  const name = user.firstName
  const reply = (r) => ({ reply: r, ctx })

  switch (intent) {
    case 'greeting':
      return reply({ text: t(lang, 'greeting', { name }), chips: defaultChips(lang) })
    case 'thanks':
      return reply({ text: t(lang, 'thanks'), chips: defaultChips(lang) })
    case 'goodbye':
      return { reply: { text: t(lang, 'goodbye', { name }) }, ctx: { ...initialContext(lang), ended: true } }
    case 'help':
      return reply({
        text: t(lang, 'help'),
        chips: [...defaultChips(lang), chip(lang, 'chip_status')],
      })
    case 'identity':
      return reply({ text: t(lang, 'identity', { bot: BOT_NAME }), chips: defaultChips(lang) })
    case 'balance':
      return reply({
        text: t(lang, 'balance', { amount: money(user.balance) }),
        card: { type: 'balance', lang, balance: user.balance, accountNo: user.accountNo, at: new Date(env.now()).toISOString() },
        chips: [chip(lang, 'chip_statement'), chip(lang, 'chip_transfer'), chip(lang, 'chip_spending')],
      })
    case 'statement': {
      const items = actions.transactions(user.accountNo).slice(0, 5)
      return reply(
        items.length
          ? { text: t(lang, 'statementSome', { n: items.length }), card: { type: 'statement', lang, items }, chips: [chip(lang, 'chip_balance'), chip(lang, 'chip_spending')] }
          : { text: t(lang, 'statementNone'), chips: defaultChips(lang) },
      )
    }
    case 'transfer':
      return startTransfer(input, ctx, env, lang)
    case 'pay_bill':
      return startBill(input, ctx, env, lang)
    case 'payment_status':
      return reply(statusReply(input, env, lang))
    case 'loan_eligibility':
      return startLoan(input, ctx, env, lang)
    case 'spending':
      return reply(spendingReply(env, lang))
    case 'change_password':
      return reply({ text: t(lang, 'passwordOpen'), action: 'change-password', chips: defaultChips(lang) })
    case 'block_card':
      if (user.cardBlocked) return reply({ text: t(lang, 'cardAlready', { acc: maskAccount(user.accountNo) }), chips: defaultChips(lang) })
      return {
        reply: { text: t(lang, 'cardAsk', { acc: maskAccount(user.accountNo) }), chips: confirmChips(lang) },
        ctx: { ...ctx, pending: { intent: 'block_card', step: 'confirm', attempts: 0 } },
      }
    case 'unblock_card':
      return reply({ text: t(lang, user.cardBlocked ? 'unblockBlocked' : 'unblockActive'), chips: defaultChips(lang) })
    case 'account_details':
      return reply({
        text: t(lang, 'accountDetails', { name }),
        card: {
          type: 'account',
          lang,
          rows: [
            ['Account holder', fullName(user)],
            ['Account number', user.accountNo],
            ['Status', user.status],
            ['Debit card', user.cardBlocked ? 'Blocked' : 'Active'],
            ['Registered mobile', maskPhone(user.contactNo)],
            ['Email', user.email],
          ],
        },
        chips: [chip(lang, 'chip_balance'), chip(lang, 'chip_statement')],
      })
    case 'dataset': {
      const entry = analysis.decision.entry
      const text = lang === 'ta' && entry.answerTa ? entry.answerTa : entry.answer
      const chips = analysis.suggestions.filter((q) => q !== entry.question).slice(0, 2).map((q) => ({ label: q, send: q }))
      return reply({ text, chips })
    }
    default: {
      if (!analysis.suggestions.length && input) actions.logUnanswered(input, user.userName)
      return reply({
        text: t(lang, analysis.suggestions.length ? 'fallbackSuggest' : 'fallbackNone'),
        chips: analysis.suggestions.length ? analysis.suggestions.map((q) => ({ label: q, send: q })) : defaultChips(lang),
      })
    }
  }
}

/* ---------------------------- pending flows ---------------------------- */

function retryOrGiveUp(ctx, pending, message, env, lang) {
  const attempts = pending.attempts + 1
  if (attempts >= MAX_ATTEMPTS) {
    return { reply: { text: t(lang, 'giveUp', { msg: message }), chips: defaultChips(lang) }, ctx: { ...ctx, pending: null }, flow: 'cancel' }
  }
  const next = { ...pending, attempts }
  const prompt = promptFor(next, lang, env)
  return { reply: { text: `${message} ${prompt.text}`, chips: prompt.chips }, ctx: { ...ctx, pending: next }, flow: 'slot' }
}

/** The user said something unrelated mid-flow: answer it, then remind them. */
function divert(input, ctx, env, analysis, lang) {
  const intent = analysis.decision.intent
  if (TASK_INTENTS.has(intent)) {
    // A new task replaces the pending one.
    const res = handleIntent(intent, input, { ...ctx, pending: null }, env, analysis, lang)
    if (intent !== 'goodbye') res.reply.text = t(lang, 'setAside') + res.reply.text
    return res
  }
  const res = handleIntent(intent, input, ctx, env, analysis, lang)
  const prompt = promptFor(ctx.pending, lang, env)
  return {
    ...res,
    reply: {
      ...res.reply,
      text: res.reply.text + t(lang, 'backTo', { what: t(lang, `what_${ctx.pending.intent}`), prompt: prompt.text }),
      chips: prompt.chips,
    },
    ctx: { ...res.ctx, pending: ctx.pending },
  }
}

function slot(ctx, pending, reply, extra = {}) {
  return { reply, ctx: { ...ctx, pending }, flow: 'slot', ...extra }
}

function continuePending(input, ctx, env, analysis, lang) {
  const { user, actions } = env
  const pending = ctx.pending
  const canDivert = analysis.decision.kind !== 'fallback' && analysis.decision.intent !== pending.intent
  const done = (reply) => ({ reply, ctx: { ...ctx, pending: null }, flow: 'confirm' })

  // "No EMIs" must not be read as "no, cancel".
  if (pending.intent === 'loan_eligibility' && pending.step === 'emi' && isNone(input)) {
    const r = loanResult(pending, 0, lang)
    return done({ ...r, chips: defaultChips(lang) })
  }

  if (isNo(input)) {
    return { reply: { text: t(lang, `cancel_${pending.intent === 'pay_bill' ? 'bill' : pending.intent === 'loan_eligibility' ? 'loan' : pending.intent}`), chips: defaultChips(lang) }, ctx: { ...ctx, pending: null }, flow: 'cancel' }
  }

  /* ---- OTP verification for transfers and bills ---- */
  if (pending.step === 'otp') {
    if (/\bresend\b/.test(normalize(input))) {
      if (pending.otp.resends >= OTP_MAX_RESENDS) return slot(ctx, pending, { text: t(lang, 'otpResendLimit'), chips: [chip(lang, 'chip_cancel')] })
      const res = issueOtp(pending, env, lang, true)
      return slot(ctx, res.pending, res.reply)
    }
    const code = extractOtp(input)
    if (!code) {
      if (canDivert) return divert(input, ctx, env, analysis, lang)
      return retryOrGiveUp(ctx, pending, t(lang, 'didntCatch'), env, lang)
    }
    if (env.now() > pending.otp.expiresAt) return { ...done({ text: t(lang, 'otpExpired'), chips: defaultChips(lang) }), flow: 'cancel' }
    if (code !== pending.otp.code) {
      const tries = pending.otp.tries + 1
      if (tries >= OTP_MAX_TRIES) return { ...done({ text: t(lang, 'otpGiveUp'), chips: defaultChips(lang) }), flow: 'cancel' }
      return slot(ctx, { ...pending, otp: { ...pending.otp, tries } }, { text: t(lang, 'otpWrong', { left: OTP_MAX_TRIES - tries }), chips: otpChips(lang) })
    }
    return { ...done(completePayment(pending, env, lang)), flow: 'otp' }
  }

  /* ---- confirmations ---- */
  if (pending.step === 'confirm') {
    if (isYes(input)) {
      if (pending.intent === 'block_card') {
        actions.blockCard(user.accountNo)
        return done({ text: t(lang, 'cardDone', { acc: maskAccount(user.accountNo) }), chips: defaultChips(lang) })
      }
      const res = issueOtp(pending, env, lang)
      return { ...slot(ctx, res.pending, res.reply), flow: 'confirm' }
    }
    // A fresh request of the same kind ("send 200 to 12345") replaces the one awaiting confirmation.
    if (analysis.decision.intent === pending.intent && TASK_INTENTS.has(pending.intent)) {
      return handleIntent(pending.intent, input, { ...ctx, pending: null }, env, analysis, lang)
    }
    if (canDivert) return divert(input, ctx, env, analysis, lang)
    return retryOrGiveUp(ctx, pending, t(lang, 'didntCatch'), env, lang)
  }

  /* ---- bill choice ---- */
  if (pending.intent === 'pay_bill') {
    const bill = matchBill(input, actions.dueBills(user.accountNo))
    if (!bill) {
      if (canDivert) return divert(input, ctx, env, analysis, lang)
      return retryOrGiveUp(ctx, pending, t(lang, 'billNotFound'), env, lang)
    }
    const res = billConfirm(bill, env, lang)
    return slot(ctx, res.pending, res.reply)
  }

  /* ---- loan eligibility ---- */
  if (pending.intent === 'loan_eligibility') {
    if (pending.step === 'type') {
      const type = detectLoanType(input)
      if (!type) {
        if (canDivert) return divert(input, ctx, env, analysis, lang)
        return retryOrGiveUp(ctx, pending, t(lang, 'didntCatch'), env, lang)
      }
      const next = { ...pending, type, step: 'income', attempts: 0 }
      return slot(ctx, next, promptFor(next, lang, env))
    }
    if (pending.step === 'income') {
      const income = extractAmountOnly(input)
      if (!income || income < 1_000_00 || income > 1_00_00_000_00) {
        if (!income && canDivert) return divert(input, ctx, env, analysis, lang)
        return retryOrGiveUp(ctx, pending, t(lang, 'loanBadIncome'), env, lang)
      }
      const next = { ...pending, income, step: 'age', attempts: 0 }
      return slot(ctx, next, promptFor(next, lang, env), { entities: { amount: income } })
    }
    if (pending.step === 'age') {
      const age = extractAge(input)
      if (age === null || age < 16 || age > 100) {
        if (age === null && canDivert) return divert(input, ctx, env, analysis, lang)
        return retryOrGiveUp(ctx, pending, t(lang, 'loanBadAge'), env, lang)
      }
      const next = { ...pending, age, step: 'emi', attempts: 0 }
      return slot(ctx, next, promptFor(next, lang, env))
    }
    // step === 'emi'
    const emis = extractAmountOnly(input)
    if (!emis) {
      if (canDivert) return divert(input, ctx, env, analysis, lang)
      return retryOrGiveUp(ctx, pending, t(lang, 'loanBadEmi'), env, lang)
    }
    return done({ ...loanResult(pending, emis, lang), chips: defaultChips(lang) })
  }

  /* ---- fund transfer slot filling ---- */
  if (pending.step === 'account') {
    const acc = extractAccountOnly(input)
    if (!acc) {
      if (canDivert) return divert(input, ctx, env, analysis, lang)
      return retryOrGiveUp(ctx, pending, t(lang, 'notAccount'), env, lang)
    }
    const check = actions.checkBeneficiary(user.accountNo, acc)
    if (!check.ok) return retryOrGiveUp(ctx, pending, errorText(lang, check, { acc }), env, lang)
    const next = { ...pending, toAccount: acc, attempts: 0 }
    if (next.amount) {
      const full = actions.checkTransfer(user.accountNo, acc, next.amount)
      if (full.ok) {
        const res = transferConfirm(next, full.to, env, lang)
        return { reply: res.reply, ctx: { ...ctx, pending: res.pending }, flow: 'slot', entities: { accountNo: acc } }
      }
      next.amount = null
      next.step = 'amount'
      return slot(ctx, next, { text: `${errorText(lang, full, { acc })} ${t(lang, 'askAmount')}`, chips: amountChips(lang) })
    }
    next.step = 'amount'
    return slot(ctx, next, { text: t(lang, 'gotAccount', { name: fullName(check.to), acc }), chips: amountChips(lang) }, { entities: { accountNo: acc } })
  }

  // step === 'amount'
  const amount = extractAmountOnly(input)
  if (!amount) {
    if (canDivert) return divert(input, ctx, env, analysis, lang)
    return retryOrGiveUp(ctx, pending, t(lang, 'invalidAmount'), env, lang)
  }
  const check = actions.checkTransfer(user.accountNo, pending.toAccount, amount)
  if (!check.ok) return retryOrGiveUp(ctx, pending, errorText(lang, check, { acc: pending.toAccount }), env, lang)
  const res = transferConfirm({ ...pending, amount }, check.to, env, lang)
  return { reply: res.reply, ctx: { ...ctx, pending: res.pending }, flow: 'slot', entities: { amount } }
}

/* ---------------------------- entry point ---------------------------- */

function defaultOtp() {
  const buf = new Uint32Array(1)
  globalThis.crypto.getRandomValues(buf)
  return String(100000 + (buf[0] % 900000))
}

/**
 * @param {string} text
 * @param {object} ctx   from initialContext()
 * @param {object} env   { user, entries, actions, now?: () => ms, otp?: () => '123456' }
 */
export function respond(text, ctx, env) {
  const input = String(text ?? '').trim().slice(0, 500)
  // Typing in Tamil switches the conversation to Tamil.
  const lang = hasTamilScript(input) ? 'ta' : ctx.lang ?? 'en'
  const fullEnv = { now: () => Date.now(), otp: defaultOtp, ...env }
  if (ctx.ended) return { reply: { text: t(lang, 'ended'), meta: null }, ctx }

  const analysis = classify(input, fullEnv.entries)
  let result
  let source
  if (ctx.pending) {
    result = continuePending(input, { ...ctx, lang }, fullEnv, analysis, lang)
    source = result.flow ? 'flow' : analysis.decision.kind
  } else if (analysis.decision.kind === 'fallback' && isNo(input)) {
    result = { reply: { text: t(lang, 'noAfter'), chips: defaultChips(lang) }, ctx }
    source = 'builtin'
  } else if (analysis.decision.kind === 'fallback' && isYes(input)) {
    result = { reply: { text: t(lang, 'yesAfter'), chips: defaultChips(lang) }, ctx }
    source = 'builtin'
  } else {
    result = handleIntent(analysis.decision.intent, input, ctx, fullEnv, analysis, lang)
    source = analysis.decision.kind
  }

  const { decision } = analysis
  const FLOW_INTENT = { cancel: 'cancel', confirm: 'confirm', slot: 'slot', otp: 'otp' }
  const intent = FLOW_INTENT[result.flow] ?? decision.intent

  let replyText = result.reply.text
  if (analysis.greeted && decision.intent !== 'greeting' && !ctx.pending && decision.intent !== 'goodbye') {
    replyText = t(lang, 'greetPrefix', { name: fullEnv.user.firstName }) + replyText
  }

  const meta = {
    intent,
    label: INTENT_LABELS[intent] ?? intent,
    source,
    confidence: result.flow ? 1 : decision.confidence,
    stems: analysis.pre.stems,
    entities: result.entities ?? null,
    matchedQuestion: decision.kind === 'dataset' && !result.flow ? decision.entry.question : null,
    lang,
  }

  return {
    reply: { ...result.reply, text: replyText, meta },
    ctx: { ...result.ctx, lang, turns: (ctx.turns ?? 0) + 1 },
  }
}
