/*
 * The assistant's language pipeline, following the modules in the project report:
 *   Preprocessing      -> normalize(), tokenize(), stopword removal, stem()
 *   Intent classifier  -> classifyBuiltin() for banking actions, matchDataset() for the admin Q&A table
 *   Entity extraction  -> extractEntities() for amounts and account numbers
 * Everything here is pure so it can be unit tested.
 */

export const STOPWORDS = new Set(
  (
    'a an the is am are was were be been being i im me my mine we our ours you your yours u ur he she it its ' +
    'they them their this that these those to of in on at for from by with about as into than then so ' +
    'do does did done can could would should will shall may might must please pls kindly tell show give ' +
    'let lets know want wanna need like just also and or but if what whats which who whom how when where why ' +
    'there here have has had get got any some all is are sir madam ok okay dear bot assistant mitra'
  ).split(/\s+/),
)

const SYNONYMS = {
  bal: 'balance',
  amt: 'amount',
  acc: 'account',
  acct: 'account',
  ac: 'account',
  pwd: 'password',
  passcode: 'password',
  pin: 'password',
  txn: 'transaction',
  txns: 'transaction',
  trans: 'transaction',
  stmt: 'statement',
  chequebook: 'cheque book',
  checkbook: 'cheque book',
  mob: 'mobile',
  phone: 'mobile',
  mail: 'email',
  atm: 'card',
  debitcard: 'debit card',
  creditcard: 'credit card',
  thx: 'thanks',
  ty: 'thanks',
  hii: 'hi',
  hai: 'hi',
  helo: 'hello',
  timing: 'timings',
}

/*
 * Tamil support: common Tamil banking words are mapped to their English
 * equivalents before the normal pipeline runs, so one intent model serves both
 * languages. Roots are matched inside words because Tamil adds suffixes
 * (இருப்பு, இருப்பை, இருப்பைக் → balance). Longest entries are applied first.
 */
const TAMIL_LEXICON = [
  ['வணக்கம்', 'hello'],
  ['நன்றி', 'thanks'],
  ['போய் வருகிறேன்', 'bye'],
  ['விடைபெறுகிறேன்', 'bye'],
  ['உதவி', 'help'],
  ['நீ யார்', 'who are you'],
  ['நீங்கள் யார்', 'who are you'],
  ['பேலன்ஸ்', 'balance'],
  ['இருப்', 'balance'],
  ['சிறு அறிக்கை', 'mini statement'],
  ['அறிக்கை', 'statement'],
  ['பரிவர்த்தனை', 'transaction'],
  ['பணம் அனுப்ப', 'send money'],
  ['அனுப்ப', 'send'],
  ['அனுப்பு', 'send'],
  ['பரிமாற்ற', 'transfer'],
  ['கட்டண நிலை', 'payment status'],
  ['மின் கட்டண', 'electricity bill'],
  ['மின்சார', 'electricity'],
  ['கட்டணம் செலுத்த', 'pay bill'],
  ['கட்டணம்', 'bill'],
  ['கட்டண', 'bill'],
  ['செலுத்த', 'pay'],
  ['கடன் தகுதி', 'loan eligibility'],
  ['தகுதி', 'eligibility'],
  ['வீட்டுக் கடன்', 'home loan'],
  ['வீட்டு கடன்', 'home loan'],
  ['கல்விக் கடன்', 'education loan'],
  ['வாகனக் கடன்', 'vehicle loan'],
  ['தனிநபர் கடன்', 'personal loan'],
  ['கடன்', 'loan'],
  ['கடனு', 'loan'],
  ['கடனை', 'loan'],
  ['அட்டை', 'card'],
  ['முடக்க', 'block'],
  ['தொலைந்', 'lost'],
  ['திருட', 'stolen'],
  ['கடவுச்சொல்', 'password'],
  ['மாற்ற', 'change'],
  ['செலவுச் சுருக்கம்', 'spending summary'],
  ['செலவு', 'spending'],
  ['சேமிப்பு குறிப்பு', 'saving tip'],
  ['நிலை', 'status'],
  ['கணக்கு விவர', 'account detail'],
  ['கணக்கு', 'account'],
  ['விவர', 'detail'],
  ['திறப்பது', 'open'],
  ['திறக்க', 'open'],
  ['ஆமாம்', 'yes'],
  ['ஆம்', 'yes'],
  ['உறுதி', 'confirm'],
  ['சரி', 'ok'],
  ['வேண்டாம்', 'no'],
  ['இல்லை', 'no'],
  ['ரத்து', 'cancel'],
  ['மீண்டும் அனுப்பு', 'resend'],
  ['ரூபாய்', 'rupees'],
  ['எவ்வளவு', 'how much'],
].sort((a, b) => b[0].length - a[0].length)

export const hasTamilScript = (text) => /[\u0B80-\u0BFF]/.test(String(text ?? ''))

export function translateTamil(text) {
  let s = String(text ?? '')
  if (!hasTamilScript(s)) return s
  for (const [ta, en] of TAMIL_LEXICON) if (s.includes(ta)) s = s.split(ta).join(` ${en} `)
  return s
}

export function normalize(text) {
  return translateTamil(text)
    .toLowerCase()
    .replace(/₹/g, ' rs ')
    .replace(/a\/c/g, ' account ')
    .replace(/['’`]/g, '')
    .replace(/[^a-z0-9.\s\u0B80-\u0BFF]/g, ' ')
    .replace(/(?<!\d)\.|\.(?!\d)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

export function tokenize(text) {
  const norm = normalize(text)
  if (!norm) return []
  const out = []
  for (const raw of norm.split(' ')) {
    const mapped = SYNONYMS[raw] ?? raw
    for (const t of mapped.split(' ')) if (t) out.push(t)
  }
  return out
}

/** A small, predictable suffix stripper (Porter-lite). */
export function stem(word) {
  let w = String(word)
  if (w.length <= 3 || /\d/.test(w)) return w
  let stripped = false
  if (w.endsWith('ies') && w.length > 4) {
    w = w.slice(0, -3) + 'y'
  } else if (w.endsWith('ing') && w.length > 5) {
    w = w.slice(0, -3)
    stripped = true
  } else if (w.endsWith('ed') && w.length > 4) {
    w = w.slice(0, -2)
    stripped = true
  } else if (w.endsWith('es') && w.length > 4) {
    w = w.slice(0, -2)
  } else if (w.endsWith('s') && !w.endsWith('ss') && !w.endsWith('us') && w.length > 3) {
    w = w.slice(0, -1)
  }
  // transferred -> transferr -> transfer
  if (stripped && w.length > 3 && w.at(-1) === w.at(-2) && !'lsz'.includes(w.at(-1))) w = w.slice(0, -1)
  if (w.endsWith('e') && w.length > 4) w = w.slice(0, -1)
  return w
}

/** Full preprocessing step: returns tokens without stopwords and their stems. */
export function preprocess(text) {
  const normalized = normalize(text)
  const tokens = tokenize(text).filter((t) => !STOPWORDS.has(t))
  const stems = tokens.map(stem)
  return { original: String(text ?? ''), normalized, tokens, stems, stemSet: new Set(stems) }
}

function phraseStems(phrase) {
  return preprocess(phrase).stems
}

function phraseMatches(stemsOfPhrase, stemSet) {
  return stemsOfPhrase.length > 0 && stemsOfPhrase.every((s) => stemSet.has(s))
}

/* ---------------------------- similarity ---------------------------- */

function termFreq(stems) {
  const m = new Map()
  for (const s of stems) m.set(s, (m.get(s) ?? 0) + 1)
  return m
}

export function cosine(aStems, bStems) {
  if (!aStems.length || !bStems.length) return 0
  const a = termFreq(aStems)
  const b = termFreq(bStems)
  let dot = 0
  for (const [k, v] of a) if (b.has(k)) dot += v * b.get(k)
  const norm = (m) => Math.sqrt([...m.values()].reduce((s, v) => s + v * v, 0))
  return dot / (norm(a) * norm(b))
}

/* ---------------------------- built-in intents ---------------------------- */

export const INTENT_LABELS = {
  greeting: 'Greeting',
  thanks: 'Thanks',
  goodbye: 'End conversation',
  help: 'Help menu',
  identity: 'About the assistant',
  balance: 'Balance enquiry',
  statement: 'Mini statement',
  transfer: 'Fund transfer',
  block_card: 'Block card',
  unblock_card: 'Unblock card',
  account_details: 'Account details',
  pay_bill: 'Bill payment',
  payment_status: 'Payment status',
  loan_eligibility: 'Loan eligibility',
  spending: 'Spending insights',
  change_password: 'Change password',
  dataset: 'Knowledge base answer',
  fallback: 'Not understood',
  cancel: 'Cancel',
  confirm: 'Confirm',
  slot: 'Collecting details',
  otp: 'OTP verified',
}

const INTENTS = [
  {
    id: 'goodbye',
    phrases: [['bye', 1], ['goodbye', 1], ['exit', 0.9], ['quit', 0.9], ['end chat', 1], ['end conversation', 1], ['close chat', 1], ['see you', 0.8], ['logout chat', 0.9]],
  },
  { id: 'thanks', shortOnly: true, phrases: [['thanks', 0.9], ['thank', 0.9], ['great help', 0.8]] },
  {
    id: 'greeting',
    shortOnly: true,
    phrases: [['hi', 0.8], ['hello', 0.85], ['hey', 0.75], ['good morning', 0.9], ['good afternoon', 0.9], ['good evening', 0.9], ['vanakkam', 0.9], ['namaste', 0.9]],
  },
  {
    id: 'help',
    phrases: [['help', 0.8], ['menu', 0.8], ['option', 0.6], ['feature', 0.6], ['service', 0.5]],
    patterns: [[/\bwhat (can|could) (you|u) do\b/, 0.95], [/\bhow (can|do) (you|u) help\b/, 0.95]],
  },
  {
    id: 'identity',
    phrases: [],
    patterns: [[/\b(who|what) (are|r) (you|u)\b/, 0.95], [/\byour name\b/, 0.9], [/\bare (you|u) (a )?(human|robot|bot)\b/, 0.95]],
  },
  {
    id: 'balance',
    phrases: [['balance', 0.95], ['account balance', 1], ['available fund', 0.9], ['how much money', 0.9]],
    patterns: [[/\bhow much (money )?(do )?i have\b/, 0.95]],
  },
  {
    id: 'statement',
    phrases: [['statement', 0.9], ['mini statement', 1], ['transaction', 0.85], ['transaction history', 1], ['recent transaction', 1], ['last transaction', 1], ['passbook', 0.85], ['history', 0.6]],
  },
  {
    id: 'transfer',
    phrases: [['transfer', 0.9], ['fund transfer', 1], ['money transfer', 1], ['send money', 1], ['send', 0.6], ['pay', 0.55]],
    patterns: [[/\b(send|pay|transfer)\b.*\bto\b/, 0.9]],
  },
  {
    id: 'block_card',
    phrases: [['block card', 1], ['lost card', 1], ['card lost', 1], ['stolen card', 1], ['card stolen', 1], ['freeze card', 1], ['block debit card', 1], ['card block', 1], ['block', 0.5], ['lost', 0.4], ['stolen', 0.45]],
  },
  {
    id: 'unblock_card',
    phrases: [['unblock', 0.95], ['unblock card', 1], ['unfreeze', 0.9], ['activate card', 0.85], ['card unblock', 1]],
  },
  {
    // Listed before pay_bill so "bill payment status" is a status question.
    id: 'payment_status',
    phrases: [['payment status', 1], ['transaction status', 1], ['transfer status', 1], ['bill status', 1], ['track payment', 1], ['status', 0.6], ['track', 0.7], ['reference', 0.7]],
    patterns: [[/\bfsb\d{6,}\b/, 0.95]],
  },
  {
    id: 'pay_bill',
    phrases: [['bill', 0.9], ['pay bill', 1], ['bill payment', 1], ['electricity bill', 1], ['electricity', 0.85], ['recharge', 0.85], ['postpaid', 0.85], ['broadband', 0.8], ['water bill', 1], ['utility', 0.85], ['due bill', 1], ['pending bill', 1]],
  },
  {
    id: 'loan_eligibility',
    phrases: [['loan eligibility', 1], ['eligible loan', 1], ['eligibility', 0.8], ['eligible', 0.75], ['check loan', 0.95], ['loan calculator', 1], ['emi calculator', 0.95], ['qualify loan', 1]],
    patterns: [[/\bhow much (of a )?loan\b/, 0.95]],
  },
  {
    id: 'spending',
    phrases: [['spend', 0.95], ['spent', 0.85], ['expense', 0.9], ['budget', 0.9], ['spending summary', 1], ['saving tip', 1], ['save money', 0.95], ['financial advice', 1], ['financial report', 1], ['insight', 0.9], ['analysis', 0.8], ['advice', 0.75]],
    patterns: [[/\bwhere (did|does|is) my money go/, 0.95]],
  },
  {
    id: 'change_password',
    phrases: [['change password', 1], ['update password', 1], ['modify password', 1], ['new password', 0.9], ['set password', 0.9]],
  },
  {
    id: 'account_details',
    phrases: [['account detail', 1], ['account number', 0.9], ['account info', 0.95], ['account information', 0.95], ['profile', 0.7], ['card status', 0.9]],
    patterns: [[/\bmy account\b$/, 0.7]],
  },
]

// Pre-stem every phrase once.
const COMPILED = INTENTS.map((intent) => ({
  ...intent,
  phrases: intent.phrases.map(([p, w]) => [phraseStems(p), w, p]),
  patterns: intent.patterns ?? [],
}))

/** Scores every built-in intent; returns them sorted, best first. */
export function classifyBuiltin(pre) {
  const results = []
  for (const intent of COMPILED) {
    if (intent.shortOnly && pre.stems.length > 4) continue
    let best = 0
    let why = ''
    let specific = false
    for (const [stems, weight, phrase] of intent.phrases) {
      if (weight > best && phraseMatches(stems, pre.stemSet)) {
        best = weight
        why = phrase
        specific = stems.length >= 2
      }
    }
    for (const [re, weight] of intent.patterns) {
      if (weight > best && re.test(pre.normalized)) {
        best = weight
        why = 'pattern'
        specific = true
      }
    }
    if (best > 0) results.push({ intent: intent.id, score: best, matched: why, specific })
  }
  return results.sort((a, b) => b.score - a.score)
}

/* ---------------------------- dataset (Qto_answer) ---------------------------- */

export function keywordList(keywordField) {
  return String(keywordField ?? '')
    .split(',')
    .map((k) => k.trim())
    .filter(Boolean)
}

/**
 * Scores the admin-maintained Q&A table against the user's message.
 * score = keyword hit (0.6–0.9 for the longest matching keyword phrase)
 *       + 0.6 × cosine similarity with the stored question and keywords
 */
export function matchDataset(pre, entries) {
  if (!pre.stems.length) return []
  const out = []
  for (const entry of entries) {
    const kwPhrases = keywordList(entry.keyword).map((k) => ({ k, stems: phraseStems(k) }))
    let kwHit = 0
    let matchedKeyword = null
    for (const { k, stems } of kwPhrases) {
      if (!phraseMatches(stems, pre.stemSet)) continue
      const hit = 0.6 + 0.1 * Math.min(stems.length - 1, 3)
      if (hit > kwHit) {
        kwHit = hit
        matchedKeyword = k
      }
    }
    const questionStems = phraseStems(entry.question)
    const kwStems = [...new Set(kwPhrases.flatMap((p) => p.stems))]
    const sim = cosine(pre.stems, [...questionStems, ...kwStems])
    const simQ = cosine(pre.stems, questionStems)
    const score = kwHit + 0.6 * Math.max(sim, simQ)
    if (score > 0) out.push({ entry, score, kwHit, similarity: Math.max(sim, simQ), matchedKeyword })
  }
  return out.sort((a, b) => b.score - a.score)
}

export const BUILTIN_THRESHOLD = 0.55
export const DATASET_THRESHOLD = 0.4

/**
 * Runs the full classification and decides between a built-in banking action,
 * a dataset answer, or a fallback.
 */
export function classify(text, entries) {
  const pre = preprocess(text)
  const builtins = classifyBuiltin(pre)
  const dataset = matchDataset(pre, entries)
  const topBuiltin = builtins[0] ?? null
  const topDataset = dataset[0] ?? null
  const greeted = builtins.some((b) => b.intent === 'greeting')

  const builtinOk = topBuiltin && topBuiltin.score >= BUILTIN_THRESHOLD
  const datasetOk = topDataset && topDataset.score >= DATASET_THRESHOLD

  // A precise multi-word banking command ("loan eligibility", "mini statement")
  // is an action request even when the FAQ table also mentions those words.
  const strongBuiltin = builtinOk && topBuiltin.specific && topBuiltin.score >= 0.95

  let decision
  if (builtinOk && (strongBuiltin || !datasetOk || topBuiltin.score >= topDataset.score)) {
    decision = { kind: 'builtin', intent: topBuiltin.intent, confidence: Math.min(1, topBuiltin.score) }
  } else if (datasetOk) {
    decision = {
      kind: 'dataset',
      intent: 'dataset',
      entry: topDataset.entry,
      confidence: Math.min(1, topDataset.score),
      matchedKeyword: topDataset.matchedKeyword,
    }
  } else {
    decision = { kind: 'fallback', intent: 'fallback', confidence: 0 }
  }

  const suggestions = dataset
    .filter((d) => d.similarity >= 0.15 || d.kwHit > 0)
    .slice(0, 3)
    .map((d) => d.entry.question)

  return { pre, builtins, dataset, decision, greeted, suggestions }
}

/* ---------------------------- entity extraction ---------------------------- */

const MULTIPLIERS = { k: 1e3, thousand: 1e3, lakh: 1e5, lakhs: 1e5, lac: 1e5, lacs: 1e5, crore: 1e7 }

function toPaise(numStr, mult) {
  const n = parseFloat(numStr)
  if (!Number.isFinite(n)) return null
  const factor = mult ? MULTIPLIERS[mult.toLowerCase()] ?? 1 : 1
  const paise = Math.round(n * factor * 100)
  return Number.isSafeInteger(paise) && paise > 0 ? paise : null
}

/** Pulls an account number and an amount (in paise) out of free text. */
export function extractEntities(text) {
  const clean = translateTamil(text).replace(/(\d),(?=\d)/g, '$1')
  let accountNo = null
  let amount = null
  let consumed = clean

  // Tamil puts "to" after the number: 12345 க்கு / 12345-க்கு
  const taAcc = clean.match(/(\d{5,18})\s*-?\s*(?:க்கு|கு)/)
  if (taAcc) {
    accountNo = taAcc[1]
    consumed = consumed.replace(taAcc[0], ' ')
  }

  const accRe = /\b(?:to|account|acc|a\/c|ac|beneficiary)\s*(?:no\.?|number|num|#)?\s*[:-]?\s*(\d{5,18})\b/i
  const accMatch = accountNo ? null : consumed.match(accRe)
  if (accMatch) {
    accountNo = accMatch[1]
    consumed = consumed.replace(accMatch[0], ' ')
  }

  const unit = '(k|thousand|lakhs?|lacs?|crore)?'
  const withCurrency =
    consumed.match(new RegExp(`(?:\\brs\\.?|\\binr|₹)\\s*(\\d+(?:\\.\\d{1,2})?)\\s*${unit}\\b`, 'i')) ??
    consumed.match(new RegExp(`(\\d+(?:\\.\\d{1,2})?)\\s*${unit}\\s*(?:rs|rupees?|inr|\\/-)`, 'i'))
  if (withCurrency) {
    amount = toPaise(withCurrency[1], withCurrency[2])
  } else {
    const withUnit = consumed.match(/(\d+(?:\.\d{1,2})?)\s*(k|thousand|lakhs?|lacs?|crore)\b/i)
    if (withUnit) amount = toPaise(withUnit[1], withUnit[2])
    else {
      const nums = [...consumed.matchAll(/(?<![\d.])(\d{1,7}(?:\.\d{1,2})?)(?![\d.])/g)].map((m) => m[1])
      if (nums.length === 1) amount = toPaise(nums[0])
    }
  }

  return { accountNo, amount }
}

/** Any standalone 5–18 digit number, used when we are explicitly asking for an account. */
export function extractAccountOnly(text) {
  const m = String(text ?? '').replace(/[\s-]/g, '').match(/\d{5,18}/)
  return m ? m[0] : null
}

/** Any amount, used when we are explicitly asking for an amount. */
export function extractAmountOnly(text) {
  const clean = translateTamil(text).replace(/(\d),(?=\d)/g, '$1')
  const m = clean.match(/(\d+(?:\.\d{1,2})?)\s*(k|thousand|lakhs?|lacs?|crore)?\b/i)
  return m ? toPaise(m[1], m[2]) : null
}

const YES = new Set(['yes', 'y', 'yeah', 'yep', 'confirm', 'confirmed', 'proceed', 'ok', 'okay', 'sure', 'go', 'do it', 'go ahead', 'yes please', 'yes confirm'])
const NO = new Set(['no', 'n', 'nope', 'cancel', 'stop', 'dont', 'do not', 'abort', 'never mind', 'nevermind', 'no thanks', 'cancel it', 'cancel transfer'])

export function isYes(text) {
  return YES.has(normalize(text))
}

export function isNo(text) {
  const n = normalize(text)
  return NO.has(n) || /^(cancel|stop|abort)\b/.test(n)
}

/** A 6-digit OTP, also when spoken with spaces ("4 8 2 9 1 3"). */
export function extractOtp(text) {
  const digits = String(text ?? '').replace(/\D/g, '')
  return digits.length === 6 ? digits : null
}

/** Age in whole years, or null. */
export function extractAge(text) {
  const m = String(text ?? '').match(/(?<![\d.])(\d{1,3})(?![\d.])/)
  return m ? Number(m[1]) : null
}

/** A payment reference such as FSB12345678. */
export function extractRef(text) {
  const m = String(text ?? '').match(/\bFSB\d{6,10}\b/i)
  return m ? m[0].toUpperCase() : null
}

/** "no", "none", "nil", "0", "இல்லை": the customer has no EMIs. */
export function isNone(text) {
  return /^(no|none|nil|zero|0|nothing|no emi|no emis|illai)$/.test(normalize(text))
}
