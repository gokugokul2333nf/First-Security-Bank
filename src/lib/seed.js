import { uid } from './format.js'

export const DB_VERSION = 2

export const ADMIN_ACCOUNT = { userName: 'admin', password: 'admin123', name: 'Bank Admin' }

const DAY = 24 * 60 * 60 * 1000

export { QA as SEED_QA }

function daysAgoISO(days, hour = 11) {
  const d = new Date(Date.now() - days * DAY)
  d.setHours(hour, 15, 0, 0)
  return d.toISOString()
}

function dateOnly(days) {
  const d = new Date(Date.now() - days * DAY)
  const pad = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

/**
 * Builds a transaction ledger from oldest to newest and returns the
 * transactions plus the closing balance, so balances always reconcile.
 */
function ledger(accountNo, entries) {
  let balance = 0
  const txns = entries.map(([daysAgo, type, rupees, description]) => {
    const amount = Math.round(rupees * 100)
    balance += type === 'credit' ? amount : -amount
    return {
      id: uid('txn'),
      accountNo,
      type,
      amount,
      description,
      date: daysAgoISO(daysAgo),
      balanceAfter: balance,
      ref: `FSB${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`,
      kind: /bill|recharge|gas cylinder/i.test(description) ? 'bill' : /neft|transfer/i.test(description) && type === 'debit' ? 'transfer' : 'other',
    }
  })
  return { txns, balance }
}

const CUSTOMERS = [
  {
    accountNo: '5012365478987',
    firstName: 'Nanmalar',
    lastName: 'Selvam',
    address: '14, Perundurai Road, Erode',
    email: 'nanmalar@example.com',
    contactNo: '9965354535',
    userName: 'nanmalar',
    password: 'user123',
    openedDaysAgo: 420,
    ledger: [
      [60, 'credit', 25000, 'Account opening deposit'],
      [45, 'credit', 48500, 'Salary credit · Sri Lakshmi Textiles'],
      [40, 'debit', 3200, 'UPI · Kannan Stores'],
      [33, 'debit', 1874.5, 'TNEB electricity bill'],
      [21, 'debit', 5000, 'ATM withdrawal · Erode Main'],
      [15, 'credit', 48500, 'Salary credit · Sri Lakshmi Textiles'],
      [9, 'debit', 12000, 'Rent transfer · NEFT'],
      [4, 'debit', 799, 'Mobile recharge'],
      [2, 'debit', 2450, 'UPI · Annapoorna Restaurant'],
    ],
  },
  {
    accountNo: '12345',
    firstName: 'Dhinesh',
    lastName: 'Kumar',
    address: '7, Anna Nagar, Madurai',
    email: 'dhinesh@example.com',
    contactNo: '6381451827',
    userName: 'dhinesh',
    password: 'user123',
    openedDaysAgo: 210,
    ledger: [
      [50, 'credit', 10000, 'Account opening deposit'],
      [38, 'credit', 32000, 'Salary credit · Madurai Motors'],
      [30, 'debit', 6500, 'College fee · NEFT'],
      [18, 'debit', 1200, 'Gas cylinder booking'],
      [8, 'credit', 32000, 'Salary credit · Madurai Motors'],
      [3, 'debit', 4000, 'ATM withdrawal · Madurai'],
    ],
  },
  {
    accountNo: '704449082',
    firstName: 'Kannan',
    lastName: 'Varathan',
    address: '22, Ram Nagar, Coimbatore',
    email: 'kannan@example.com',
    contactNo: '9344211348',
    userName: 'kannan',
    password: 'user123',
    openedDaysAgo: 95,
    status: 'Inactive',
    ledger: [[90, 'credit', 5000, 'Account opening deposit']],
  },
]

/* Registered billers per account: [biller, category, consumerNo, rupees, dueInDays] */
const BILLS = {
  '5012365478987': [
    ['TNEB Electricity', 'electricity', '0912-340-5512', 1642, 6],
    ['Airtel Postpaid', 'mobile', '9965354535', 599, 11],
    ['ACT Fibernet', 'broadband', 'ACT1188273', 1180, 3],
  ],
  '12345': [
    ['TNEB Electricity', 'electricity', '0731-118-2209', 986, 4],
    ['Jio Prepaid', 'mobile', '6381451827', 349, 9],
    ['Madurai Corporation Water', 'water', 'MDU-W-44821', 420, 14],
  ],
}

export function seedBillsFor(accountNos) {
  const out = []
  for (const acc of accountNos) {
    for (const [biller, category, consumerNo, rupees, dueIn] of BILLS[acc] ?? []) {
      out.push({
        id: uid('bill'),
        accountNo: acc,
        biller,
        category,
        consumerNo,
        amount: Math.round(rupees * 100),
        dueDate: dateOnly(-dueIn),
        status: 'Due',
        paidAt: null,
        ref: null,
      })
    }
  }
  return out
}

const QA = [
  {
    question: 'How do I open a new savings account?',
    answer:
      'You can open a savings account at any branch in about 15 minutes. Bring one photo ID (Aadhaar, PAN or passport), one address proof and a passport-size photo. The minimum opening deposit is ₹1,000.',
    answerTa:
      'எந்தக் கிளையிலும் சுமார் 15 நிமிடங்களில் சேமிப்புக் கணக்கு திறக்கலாம். ஒரு அடையாளச் சான்று (ஆதார், PAN அல்லது பாஸ்போர்ட்), ஒரு முகவரிச் சான்று மற்றும் ஒரு புகைப்படம் கொண்டு வாருங்கள். குறைந்தபட்ச தொடக்க வைப்பு ₹1,000.',
    keyword: 'open account, new account, savings account, account opening, கணக்கு திறக்க'
  },
  {
    question: 'What documents are required for KYC?',
    answer:
      'For KYC we need: (1) PAN card, (2) Aadhaar or passport or voter ID as address proof, and (3) a recent photograph. Existing customers can update KYC at the branch or by uploading documents in net banking.',
    answerTa:
      'KYC க்கு தேவை: (1) PAN அட்டை, (2) முகவரிச் சான்றாக ஆதார், பாஸ்போர்ட் அல்லது வாக்காளர் அட்டை, (3) சமீபத்திய புகைப்படம். கிளையிலோ நெட் பேங்கிங்கிலோ புதுப்பிக்கலாம்.',
    keyword: 'kyc, documents, document required, id proof, address proof',
  },
  {
    question: 'What is the home loan interest rate?',
    answer:
      'Home loans start at 8.40% p.a. (floating) for salaried applicants with a good credit score. Tenure is up to 30 years and processing fee is 0.35% of the loan amount. Rates are indicative and depend on your profile.',
    answerTa:
      'வீட்டுக் கடன் ஆண்டுக்கு 8.40% (மிதக்கும் வட்டி) முதல் தொடங்குகிறது. 30 ஆண்டுகள் வரை காலம், செயலாக்கக் கட்டணம் கடன் தொகையில் 0.35%.',
    keyword: 'home loan, housing loan, house loan, வீட்டுக் கடன்'
  },
  {
    question: 'What is the personal loan interest rate?',
    answer:
      'Personal loans start at 10.75% p.a. for salaried customers aged 21–58 with a net monthly income of at least ₹20,000. You can borrow up to ₹15 lakh for 12 to 60 months. Ask me to "check my loan eligibility" for an instant estimate.',
    answerTa:
      'தனிநபர் கடன் 10.75% வட்டியில் தொடங்குகிறது. மாத வருமானம் குறைந்தது ₹20,000 உள்ள 21–58 வயதுடையவர்கள் 12 முதல் 60 மாதங்களுக்கு ₹15 லட்சம் வரை பெறலாம். உடனடி மதிப்பீட்டுக்கு "கடன் தகுதி" என்று கேளுங்கள்.',
    keyword: 'personal loan, personal loan rate, personal loan interest',
  },
  {
    question: 'Do you offer education loans?',
    answer:
      'Yes. Education loans cover tuition, hostel and exam fees for courses in India and abroad. Loans up to ₹7.5 lakh need no collateral. Repayment starts one year after course completion.',
    keyword: 'education loan, student loan, study loan',
  },
  {
    question: 'What are the fixed deposit interest rates?',
    answer:
      'Fixed deposits earn 6.50% to 7.25% p.a. depending on tenure (7 days to 10 years). Senior citizens get an extra 0.50%. You can open an FD from net banking or this chat with a branch visit.',
    answerTa:
      'நிலை வைப்புகளுக்கு (FD) காலத்தைப் பொறுத்து ஆண்டுக்கு 6.50% முதல் 7.25% வரை வட்டி. மூத்த குடிமக்களுக்கு கூடுதல் 0.50%.',
    keyword: 'fixed deposit, fd, deposit rate, fd rate',
  },
  {
    question: 'How do I reset my net banking password?',
    answer:
      'Click "Forgot password" on the login page, enter your user name and registered mobile number, and verify the OTP. You can then set a new password. For security, the bank will never ask for your password over phone or chat.',
    answerTa:
      'உள்நுழைவுப் பக்கத்தில் "Forgot password" ஐத் தட்டி, பயனர் பெயர் மற்றும் பதிவு செய்த மொபைல் எண்ணை உள்ளிட்டு OTP ஐச் சரிபார்க்கவும். பின்னர் புதிய கடவுச்சொல்லை அமைக்கலாம். வங்கி ஒருபோதும் உங்கள் கடவுச்சொல்லைக் கேட்காது.',
    keyword: 'reset password, forgot password, net banking password',
  },
  {
    question: 'What is the IFSC code of my branch?',
    answer:
      'Every branch has a unique 11-character IFSC code printed on your cheque book and passbook. You can also find it under Account details in net banking.',
    keyword: 'ifsc, ifsc code, branch code',
  },
  {
    question: 'What are the bank working hours?',
    answer:
      'Branches are open Monday to Saturday, 10:00 AM to 4:00 PM, and closed on the 2nd and 4th Saturdays and public holidays. This assistant and net banking are available 24×7.',
    keyword: 'working hours, timings, bank timing, open time, holiday',
  },
  {
    question: 'What is the minimum balance requirement?',
    answer:
      'Regular savings accounts need an average monthly balance of ₹1,000 (rural), ₹2,000 (semi-urban) or ₹3,000 (urban). Basic savings (BSBD) accounts have no minimum balance.',
    keyword: 'minimum balance, average balance, maintain balance',
  },
  {
    question: 'How can I apply for a credit card?',
    answer:
      'You can apply for a credit card at any branch or from net banking under Cards → Apply. Approval depends on your income and credit score; most applications are processed within 7 working days.',
    keyword: 'credit card, apply card, new card',
  },
  {
    question: 'What RuPay card offers are available?',
    answer:
      'RuPay debit card holders get 10% cashback on grocery spends (up to ₹150 a month), complimentary domestic lounge access once a quarter, and accident insurance cover up to ₹2 lakh.',
    keyword: 'rupay, rupay offer, card offer, cashback',
  },
  {
    question: 'How do I request a new cheque book?',
    answer:
      'Ask "request cheque book" at the branch, use net banking (Services → Cheque book request) or send a written request. A 25-leaf cheque book is delivered to your registered address within 5 working days.',
    keyword: 'cheque book, chequebook, check book, cheque',
  },
  {
    question: 'How do I update my mobile number or email?',
    answer:
      'Visit your home branch with an ID proof and fill the contact update form. The change is effective within 2 working days, and you will receive a confirmation SMS on both old and new numbers.',
    keyword: 'update mobile, change mobile, update email, change email, mobile number',
  },
  {
    question: 'What are the NEFT, RTGS and IMPS timings?',
    answer:
      'NEFT and RTGS run 24×7 on all days. IMPS is instant and available 24×7. RTGS is meant for ₹2 lakh and above. Online NEFT, RTGS and IMPS transfers are free for savings account customers.',
    keyword: 'neft, rtgs, imps, transfer timing',
  },
  {
    question: 'How do I raise a complaint?',
    answer:
      'You can raise a complaint at any branch, through net banking under Help → Grievance, or by writing to the branch manager. Complaints are acknowledged within 24 hours and resolved within 7 working days.',
    keyword: 'complaint, grievance, customer care, issue, problem',
  },
  {
    question: 'How do I repay my loan EMI?',
    answer:
      'EMIs are auto-debited from your linked account on the due date. You can also pay from net banking under Loans → Repay, or at the branch. Keep sufficient balance a day before the due date to avoid penal charges.',
    keyword: 'emi, loan repayment, repay loan, pay emi',
  },
  {
    question: 'Do you have accounts for NRI customers?',
    answer:
      'Yes. NRIs can open NRE and NRO savings accounts and fixed deposits. NRE balances are fully repatriable and tax-free in India. Account opening needs a passport, visa and overseas address proof.',
    keyword: 'nri, nre, nro, abroad account',
  },
  {
    question: 'What insurance can I buy online?',
    answer:
      'You can buy term life, health and motor insurance online from our partner insurers in net banking under Insurance. Premiums can be auto-debited from your account.',
    keyword: 'insurance, life insurance, health insurance, motor insurance',
  },
  {
    question: 'Do you provide agriculture or crop loans?',
    answer:
      'Yes. Crop loans and Kisan Credit Cards are available at 7% p.a., with a 3% interest subvention for prompt repayment. Tractor and farm equipment loans are also offered.',
    keyword: 'agriculture loan, crop loan, kisan, farm loan, tractor loan',
  },
]

export function createSeed() {
  const customers = []
  const transactions = []

  for (const c of CUSTOMERS) {
    const { txns, balance } = ledger(c.accountNo, c.ledger)
    transactions.push(...txns)
    customers.push({
      id: uid('cus'),
      accountNo: c.accountNo,
      firstName: c.firstName,
      lastName: c.lastName,
      address: c.address,
      email: c.email,
      contactNo: c.contactNo,
      date: dateOnly(c.openedDaysAgo),
      userName: c.userName,
      password: c.password,
      role: 'User',
      status: c.status ?? 'Active',
      balance,
      cardBlocked: false,
      deleted: false,
      createdAt: daysAgoISO(c.openedDaysAgo),
    })
  }

  const qa = QA.map((q, i) => ({
    id: uid('qa'),
    ...q,
    deleted: false,
    createdAt: daysAgoISO(30 - i),
  }))

  return {
    version: DB_VERSION,
    customers,
    transactions,
    qa,
    unanswered: [],
    bills: seedBillsFor(customers.map((c) => c.accountNo)),
    alerts: [],
  }
}
