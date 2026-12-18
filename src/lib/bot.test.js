import { beforeEach, describe, expect, it } from 'vitest'
import { classify, extractAmountOnly, extractEntities, extractOtp, preprocess, stem } from './nlp.js'
import { initialContext, matchBill, OTP_TTL, respond } from './bot.js'
import { checkEligibility, emiFor, principalFor } from './loan.js'
import { assessTransfer } from './fraud.js'
import { summarize } from './insights.js'
import { DB_VERSION } from './seed.js'
import * as db from './db.js'
import { rupeesToPaise } from './format.js'
import { validateCustomer } from './validators.js'

const OTP = '482913'
let clock = Date.now()

function env(userName = 'nanmalar') {
  const s = db.getState()
  const user = s.customers.find((c) => c.userName === userName)
  return {
    user: db.findCustomerById(user.id),
    entries: db.activeQa(),
    now: () => clock,
    otp: () => OTP,
    actions: {
      transactions: (acc) => db.transactionsFor(acc),
      checkBeneficiary: db.checkBeneficiary,
      checkTransfer: db.checkTransfer,
      transfer: db.transfer,
      assessRisk: (from, to, amount) => db.assessRisk(from, to, amount),
      recordBlockedTransfer: db.recordBlockedTransfer,
      blockCard: (acc) => db.setCardBlocked(acc, true),
      logUnanswered: db.logUnanswered,
      dueBills: (acc) => db.dueBillsFor(acc),
      checkBill: db.checkBill,
      payBill: db.payBill,
      payments: (acc) => db.paymentsFor(acc),
      findPayment: db.findPayment,
      paymentStatus: db.paymentStatus,
    },
  }
}

/** Sends several messages in a row, refreshing the user between turns. */
function talkAs(userName, ...messages) {
  let ctx = initialContext()
  const replies = []
  for (const m of messages) {
    const r = respond(m, ctx, env(userName))
    ctx = r.ctx
    replies.push(r.reply)
  }
  return { replies, ctx, last: replies.at(-1) }
}
const talk = (...messages) => talkAs('nanmalar', ...messages)

beforeEach(() => {
  db.resetDemoData()
  clock = Date.now()
})

describe('preprocessing', () => {
  it('stems related word forms to the same root', () => {
    expect(stem('transferred')).toBe(stem('transfer'))
    expect(stem('charges')).toBe(stem('charge'))
    expect(stem('blocking')).toBe(stem('block'))
    expect(stem('accounts')).toBe('account')
    expect(stem('status')).toBe('status')
  })
  it('drops stopwords and punctuation', () => {
    expect(preprocess('What is my BALANCE??').stems).toEqual(['balanc'])
  })
})

describe('intent classification', () => {
  const cases = [
    ['what is my balance', 'balance'],
    ['how much money do I have', 'balance'],
    ['show my last transactions', 'statement'],
    ['mini statement please', 'statement'],
    ['I want to transfer money', 'transfer'],
    ['send 500 to 12345', 'transfer'],
    ['my debit card is lost', 'block_card'],
    ['please block my atm', 'block_card'],
    ['unblock my card', 'unblock_card'],
    ['hi', 'greeting'],
    ['thank you', 'thanks'],
    ['bye', 'goodbye'],
    ['what can you do', 'help'],
    ['who are you', 'identity'],
    ['my account details', 'account_details'],
    ['pay my electricity bill', 'pay_bill'],
    ['bill payment status', 'payment_status'],
    ['status of FSB12345678', 'payment_status'],
    ['am i eligible for personal loan', 'loan_eligibility'],
    ['how much loan can i get', 'loan_eligibility'],
    ['where did my money go', 'spending'],
    ['give me saving tips', 'spending'],
    ['I want to change my password', 'change_password'],
    ['இருப்பு எவ்வளவு', 'balance'],
    ['கடன் தகுதி', 'loan_eligibility'],
    ['மின் கட்டணம் செலுத்த வேண்டும்', 'pay_bill'],
    ['என் அட்டை தொலைந்துவிட்டது', 'block_card'],
  ]
  it.each(cases)('"%s" -> %s', (text, intent) => {
    expect(classify(text, db.activeQa()).decision.intent).toBe(intent)
  })

  const datasetCases = [
    ['what is the interest rate for home loan', 'What is the home loan interest rate?'],
    ['how can i open a new account', 'How do I open a new savings account?'],
    ['I forgot my password', 'How do I reset my net banking password?'],
    ['fd rates', 'What are the fixed deposit interest rates?'],
    ['what is the ifsc', 'What is the IFSC code of my branch?'],
    ['bank timings on saturday', 'What are the bank working hours?'],
    ['need a chequebook', 'How do I request a new cheque book?'],
    ['personal loan interest rate', 'What is the personal loan interest rate?'],
    ['what is the minimum balance', 'What is the minimum balance requirement?'],
  ]
  it.each(datasetCases)('"%s" answers from the dataset', (text, question) => {
    const { decision } = classify(text, db.activeQa())
    expect(decision.kind).toBe('dataset')
    expect(decision.entry.question).toBe(question)
  })

  it('falls back on nonsense', () => {
    expect(classify('purple elephant dance', db.activeQa()).decision.kind).toBe('fallback')
    expect(classify('', db.activeQa()).decision.kind).toBe('fallback')
  })

  it('does not treat a lost password as a lost card', () => {
    expect(classify('I lost my password', db.activeQa()).decision.intent).not.toBe('block_card')
  })
})

describe('entity extraction', () => {
  it('finds account and amount', () => {
    expect(extractEntities('send 500 to 12345')).toEqual({ accountNo: '12345', amount: 50000 })
    expect(extractEntities('transfer ₹1,250.50 to account 5012365478987')).toEqual({
      accountNo: '5012365478987',
      amount: 125050,
    })
    expect(extractEntities('pay 2 lakh to 12345').amount).toBe(200000_00)
    expect(extractEntities('pay 1.5k to 12345').amount).toBe(1500_00)
    expect(extractEntities('transfer money')).toEqual({ accountNo: null, amount: null })
  })
  it('reads Tamil account and amount', () => {
    expect(extractEntities('12345 க்கு 500 ரூபாய் அனுப்பு')).toEqual({ accountNo: '12345', amount: 500_00 })
  })
  it('reads OTPs typed or spoken with spaces', () => {
    expect(extractOtp('4 8 2 9 1 3')).toBe('482913')
    expect(extractOtp('my otp is 482913')).toBe('482913')
    expect(extractOtp('12345')).toBeNull()
  })
  it('parses amounts on their own', () => {
    expect(extractAmountOnly('₹1,000')).toBe(1000_00)
    expect(extractAmountOnly('rs. 250.75')).toBe(25075)
    expect(extractAmountOnly('abc')).toBeNull()
  })
  it('parses rupee strings', () => {
    expect(rupeesToPaise('0.29')).toBe(29)
    expect(rupeesToPaise('1,500.5')).toBe(150050)
    expect(rupeesToPaise('12.345')).toBeNull()
    expect(rupeesToPaise('-5')).toBeNull()
  })
})

describe('dialogue', () => {
  it('reports the live balance', () => {
    const { last } = talk('balance')
    expect(last.card.type).toBe('balance')
    expect(last.card.balance).toBe(env().user.balance)
  })

  it('completes a multi-turn transfer and moves money both ways', () => {
    const before = env().user.balance
    const dhineshBefore = db.findCustomerByAccount('12345').balance
    const { replies, ctx } = talk('transfer money', '12345', '₹1,000', 'confirm', OTP)
    expect(replies[1].text).toContain('Dhinesh')
    expect(replies[2].card.type).toBe('confirm-transfer')
    expect(replies[3].sms.text).toContain(OTP)
    expect(replies[3].text).not.toContain(OTP)
    expect(replies[4].card.type).toBe('receipt')
    expect(ctx.pending).toBeNull()
    expect(env().user.balance).toBe(before - 1000_00)
    expect(db.findCustomerByAccount('12345').balance).toBe(dhineshBefore + 1000_00)
    const [latest] = db.transactionsFor('12345')
    expect(latest.type).toBe('credit')
    expect(latest.balanceAfter).toBe(dhineshBefore + 1000_00)
  })

  it('handles a one-shot transfer request', () => {
    const { replies } = talk('send 500 to 12345', 'yes', OTP)
    expect(replies[0].card.type).toBe('confirm-transfer')
    expect(replies[2].card.type).toBe('receipt')
  })

  it('cancels without moving money', () => {
    const before = env().user.balance
    const { last, ctx } = talk('send 500 to 12345', 'cancel')
    expect(last.text).toMatch(/cancelled/i)
    expect(ctx.pending).toBeNull()
    expect(env().user.balance).toBe(before)
  })

  it('rejects own account, unknown account, inactive account and overdraft', () => {
    expect(talk('transfer money', '5012365478987').last.text).toMatch(/own account/)
    expect(talk('transfer money', '99999999').last.text).toMatch(/No active account/)
    expect(talk('transfer money', '704449082').last.text).toMatch(/inactive/)
    expect(talk('transfer money', '12345', '99999999').last.text).toMatch(/exceed|Insufficient/)
  })

  it('gives up after three bad attempts', () => {
    const { ctx, last } = talk('transfer money', '11111', '22222', '33333')
    expect(ctx.pending).toBeNull()
    expect(last.text).toMatch(/cancelled this request/)
  })

  it('answers a side question mid-flow and keeps the transfer pending', () => {
    const { last, ctx } = talk('transfer money', 'what is my balance')
    expect(last.card.type).toBe('balance')
    expect(last.text).toMatch(/Back to your transfer/)
    expect(ctx.pending.step).toBe('account')
  })

  it('blocks the card after confirmation', () => {
    const { last } = talk('I lost my card', 'confirm')
    expect(last.text).toMatch(/now blocked/)
    expect(env().user.cardBlocked).toBe(true)
    expect(talk('block my card').last.text).toMatch(/already blocked/)
  })

  it('ends the session on bye and refuses further input', () => {
    const { ctx } = talk('bye')
    expect(ctx.ended).toBe(true)
    const r = respond('balance', ctx, env())
    expect(r.reply.text).toMatch(/ended/)
  })

  it('logs unanswered questions once and counts repeats', () => {
    talk('zebra crossing stripes')
    talk('Zebra   crossing stripes')
    const open = db.getState().unanswered.filter((u) => !u.resolved)
    expect(open).toHaveLength(1)
    expect(open[0].count).toBe(2)
  })

  it('does not move money until the right OTP is entered', () => {
    const before = env().user.balance
    const wrong = talk('send 500 to 12345', 'yes', '111111')
    expect(wrong.last.text).toMatch(/incorrect\. 2 attempts left/)
    expect(env().user.balance).toBe(before)
    const locked = talk('send 500 to 12345', 'yes', '111111', '222222', '333333')
    expect(locked.last.text).toMatch(/Too many wrong OTP/)
    expect(locked.ctx.pending).toBeNull()
    expect(env().user.balance).toBe(before)
  })

  it('rejects an expired OTP', () => {
    const before = env().user.balance
    let ctx = initialContext()
    for (const m of ['send 500 to 12345', 'yes']) ctx = respond(m, ctx, env()).ctx
    clock += OTP_TTL + 1000
    const r = respond(OTP, ctx, env())
    expect(r.reply.text).toMatch(/expired/)
    expect(env().user.balance).toBe(before)
  })

  it('resends the OTP at most twice', () => {
    const { replies } = talk('send 500 to 12345', 'yes', 'resend otp', 'resend otp', 'resend otp')
    expect(replies[2].sms).toBeTruthy()
    expect(replies[3].sms).toBeTruthy()
    expect(replies[4].text).toMatch(/resend limit/)
  })

  it('pays a bill with OTP and tracks its status', () => {
    const due = db.dueBillsFor(env().user.accountNo)
    const tneb = due.find((b) => b.category === 'electricity')
    const before = env().user.balance
    const { replies } = talk('pay my electricity bill', 'confirm', OTP)
    expect(replies[0].card.type).toBe('confirm-bill')
    expect(replies[2].card.type).toBe('bill-receipt')
    expect(env().user.balance).toBe(before - tneb.amount)
    expect(db.dueBillsFor(env().user.accountNo)).toHaveLength(due.length - 1)

    const ref = replies[2].card.ref
    expect(talk(`status of ${ref}`).last.text).toMatch(/processing/)
    clock += 2 * 60 * 1000
    expect(talk(`status of ${ref}`).last.text).toMatch(/successful/)
    expect(talk('pay electricity bill').last.text).not.toMatch(/TNEB/)
  })

  it('lists bills to choose from and understands the choice', () => {
    const { replies } = talk('pay bills', 'broadband')
    expect(replies[0].card.type).toBe('bills')
    expect(replies[1].card.type).toBe('confirm-bill')
    expect(replies[1].card.biller).toBe('ACT Fibernet')
  })

  it('checks loan eligibility step by step', () => {
    const { replies, last } = talk('check my loan eligibility', 'home loan', '60000', '35', 'none')
    expect(replies[0].text).toMatch(/Which loan/)
    expect(last.card.type).toBe('loan')
    expect(last.card.eligible).toBe(true)
    expect(last.card.amount).toBeGreaterThan(0)
    const no = talk('am i eligible for personal loan', '15000', '30', '0')
    expect(no.last.card.eligible).toBe(false)
    expect(no.last.text).toMatch(/minimum monthly income/)
  })

  it('summarises spending with tips', () => {
    const { last } = talk('where did my money go')
    expect(last.card.type).toBe('spending')
    expect(last.card.spent).toBeGreaterThan(0)
    expect(last.card.tips.length).toBeGreaterThan(0)
  })

  it('asks the app to open the change password window', () => {
    expect(talk('change my password').last.action).toBe('change-password')
  })

  it('replies in Tamil when the customer writes in Tamil', () => {
    const { last, ctx } = talk('இருப்பு எவ்வளவு')
    expect(ctx.lang).toBe('ta')
    expect(last.text).toMatch(/இருப்பு/)
    expect(last.card.type).toBe('balance')
  })

  it('completes a Tamil transfer end to end', () => {
    const before = env().user.balance
    const { replies } = talk('12345 க்கு 500 ரூபாய் அனுப்பு', 'உறுதி', OTP)
    expect(replies[0].card.type).toBe('confirm-transfer')
    expect(replies[2].card.type).toBe('receipt')
    expect(replies[2].text).toMatch(/அனுப்பப்பட்டது/)
    expect(env().user.balance).toBe(before - 500_00)
  })

  it('answers dataset questions in Tamil when a Tamil answer exists', () => {
    expect(talk('வீட்டுக் கடன் வட்டி').last.text).toMatch(/வீட்டுக் கடன்/)
  })

  it('warns about a risky transfer and alerts the admin', () => {
    const { replies } = talk('send 80000 to 12345', 'yes', OTP)
    expect(replies[0].card.risk.level).toBe('high')
    expect(replies[0].text).toMatch(/Security check/)
    expect(replies[2].card.type).toBe('receipt')
    const [alert] = db.getState().alerts
    expect(alert.action).toBe('allowed')
    expect(alert.reasons).toContain('newPayee')
  })

  it('stops a burst of transfers', () => {
    for (let i = 0; i < 5; i++) expect(talk('send 100 to 12345', 'yes', OTP).last.card.type).toBe('receipt')
    const blocked = talk('send 100 to 12345')
    expect(blocked.last.text).toMatch(/stopped this transfer/)
    expect(blocked.ctx.pending).toBeNull()
    expect(db.getState().alerts.at(-1).action).toBe('blocked')
  })

  it('uses newly added Q&A immediately', () => {
    db.createQa({ question: 'Do you offer gold loans?', answer: 'Yes, gold loans at 9% p.a.', keyword: 'gold loan, jewel loan' })
    expect(talk('jewel loan interest').last.text).toBe('Yes, gold loans at 9% p.a.')
  })
})

describe('customer validation', () => {
  const valid = {
    accountNo: '123456789012',
    firstName: 'Priya',
    lastName: 'R',
    address: 'Coimbatore',
    email: 'priya@example.com',
    contactNo: '9876543210',
    date: '2026-01-10',
    userName: 'priya',
    password: 'secret1',
    confirmPassword: 'secret1',
    role: 'User',
    status: 'Active',
    openingDeposit: '1000',
  }
  it('accepts a valid form', () => {
    expect(validateCustomer(valid, { customers: db.getState().customers })).toEqual({})
  })
  it('flags duplicates and bad values', () => {
    const e = validateCustomer(
      { ...valid, accountNo: '12345', userName: 'Dhinesh', email: 'x', contactNo: '12345', confirmPassword: 'nope' },
      { customers: db.getState().customers },
    )
    expect(Object.keys(e).sort()).toEqual(['accountNo', 'confirmPassword', 'contactNo', 'email', 'userName'])
  })
  it('lets an edit keep its own user name and skip the password', () => {
    const d = db.getState().customers.find((c) => c.userName === 'dhinesh')
    const e = validateCustomer(
      { ...valid, userName: 'dhinesh', password: '', confirmPassword: '' },
      { customers: db.getState().customers, editingId: d.id },
    )
    expect(e).toEqual({})
  })
})

describe('banking engines', () => {
  it('EMI and principal formulas are inverses', () => {
    const emi = emiFor(10_00_000_00, 9, 120)
    expect(Math.round(emi / 100)).toBe(12668)
    expect(Math.abs(principalFor(emi, 9, 120) - 10_00_000_00)).toBeLessThan(100_00)
  })
  it('caps eligibility at the product limit and respects age', () => {
    const big = checkEligibility({ type: 'personal', income: 10_00_000_00, age: 30, emis: 0 })
    expect(big.amount).toBe(15_00_000_00)
    const old = checkEligibility({ type: 'home', income: 80_000_00, age: 69, emis: 0 })
    expect(old.years).toBe(1)
    expect(checkEligibility({ type: 'home', income: 80_000_00, age: 75, emis: 0 }).eligible).toBe(false)
  })
  it('scores a normal small payment as low risk', () => {
    const from = db.findCustomerByAccount('5012365478987')
    const r = assessTransfer({ from, toAccount: '12345', amount: 500_00, transactions: db.getState().transactions, now: new Date('2026-06-01T12:00:00') })
    expect(r.level).toBe('low')
  })
  it('summarises income and spending for the last 30 days', () => {
    const s = summarize(db.transactionsFor('5012365478987'))
    expect(s.income).toBe(48500_00)
    expect(s.spent).toBe((5000 + 12000 + 799 + 2450) * 100)
  })
})

describe('data layer', () => {
  it('changes a password only with the current one', () => {
    const u = env().user
    expect(db.changePassword(u.id, 'wrong', 'newpass1').ok).toBe(false)
    expect(db.changePassword(u.id, 'user123', 'user123').ok).toBe(false)
    expect(db.changePassword(u.id, 'user123', '123').ok).toBe(false)
    expect(db.changePassword(u.id, 'user123', 'newpass1').ok).toBe(true)
    expect(db.authenticateCustomer('nanmalar', 'user123').ok).toBe(false)
    expect(db.authenticateCustomer('nanmalar', 'newpass1').ok).toBe(true)
  })
  it('migrates a version 1 database without losing customers', () => {
    const v2 = db.getState()
    const { bills, alerts, ...rest } = v2
    void bills
    void alerts
    const v1 = {
      ...rest,
      version: 1,
      qa: v2.qa.map((q) =>
        q.question === 'What is the personal loan interest rate?'
          ? { ...q, question: 'Am I eligible for a personal loan?', keyword: 'personal loan, loan eligibility, eligible loan' }
          : q,
      ),
    }
    const up = db.migrate(v1)
    expect(up.version).toBe(DB_VERSION)
    expect(up.customers).toEqual(v2.customers)
    expect(up.bills.length).toBeGreaterThan(0)
    expect(up.qa.some((q) => q.question === 'What is the personal loan interest rate?')).toBe(true)
    expect(db.migrate({ version: 7 })).toBeNull()
  })
  it('matches bills by category, biller or number', () => {
    const due = db.dueBillsFor('5012365478987')
    expect(matchBill('airtel', due).category).toBe('mobile')
    expect(matchBill('my phone bill', due).category).toBe('mobile')
    expect(matchBill('2', due)).toBe(due[1])
    expect(matchBill('gas', due)).toBeNull()
  })
})
