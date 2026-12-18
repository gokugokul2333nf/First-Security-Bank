import { useCallback, useEffect, useRef, useState } from 'react'
import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  Clock3,
  Info,
  Lightbulb,
  MessageSquareText,
  X,
  XCircle,
  LogOut,
  Mic,
  MicOff,
  RotateCcw,
  SendHorizontal,
  Square,
  Volume2,
  VolumeX,
} from 'lucide-react'
import { BOT_NAME, initialContext, respond, welcomeReply } from '../../lib/bot.js'
import {
  activeQa,
  assessRisk,
  checkBeneficiary,
  checkBill,
  checkTransfer,
  dueBillsFor,
  findCustomerById,
  findPayment,
  getState,
  logUnanswered,
  payBill,
  paymentsFor,
  paymentStatus,
  recordBlockedTransfer,
  setCardBlocked,
  transactionsFor,
  transfer,
} from '../../lib/db.js'
import { formatDate, formatDateTime, formatMoney, formatTime, maskAccount, uid } from '../../lib/format.js'
import { LANGS, t } from '../../lib/i18n.js'
import { useSpeechRecognition, useSpeechSynthesis } from '../../lib/speech.js'
import { useToast } from '../../components/Toast.jsx'

const MAX_LEN = 500

const ACTIONS = {
  transactions: (acc) => transactionsFor(acc),
  checkBeneficiary: (from, to) => checkBeneficiary(from, to),
  checkTransfer: (from, to, amount) => checkTransfer(from, to, amount),
  transfer: (from, to, amount, opts) => transfer(from, to, amount, opts),
  assessRisk: (from, to, amount) => assessRisk(from, to, amount),
  recordBlockedTransfer: (from, to, amount, risk) => recordBlockedTransfer(from, to, amount, risk),
  blockCard: (acc) => setCardBlocked(acc, true),
  logUnanswered: (text, userName) => logUnanswered(text, userName),
  dueBills: (acc) => dueBillsFor(acc),
  checkBill: (acc, id) => checkBill(acc, id),
  payBill: (acc, id) => payBill(acc, id),
  payments: (acc) => paymentsFor(acc),
  findPayment: (acc, ref) => findPayment(acc, ref),
  paymentStatus: (txn, now) => paymentStatus(txn, now),
}

const speechLang = (lang) => LANGS.find((l) => l.code === lang)?.speech ?? 'en-IN'

function botMessage(reply) {
  return { id: uid('msg'), from: 'bot', at: new Date().toISOString(), ...reply }
}

export function BotAvatar({ state = 'idle', size = 44 }) {
  return (
    <span className={`bot-avatar is-${state}`} style={{ width: size, height: size }} aria-hidden="true">
      <svg viewBox="0 0 48 48">
        <circle cx="24" cy="24" r="24" fill="#E1EAFF" />
        <path d="M9 44c2.5-8 8.4-12 15-12s12.5 4 15 12" fill="#2F5BE9" />
        <circle cx="24" cy="19" r="9" fill="#F1DEB8" />
        <path d="M15 18.5c0-6 4-9.5 9-9.5s9 3.5 9 9.5c-2.2-2.6-5.4-4-9-4s-6.8 1.4-9 4Z" fill="#2B2118" />
        <circle cx="20.6" cy="19.6" r="1.1" fill="#2B2118" />
        <circle cx="27.4" cy="19.6" r="1.1" fill="#2B2118" />
        <ellipse className="bot-mouth" cx="24" cy="24.2" rx="2.6" ry="1.1" fill="#9C4A33" />
        <path d="M18 36.5h12" stroke="#F6B23E" strokeWidth="2" strokeLinecap="round" />
      </svg>
      <i className="bot-ring" />
    </span>
  )
}

function Rows({ rows }) {
  return (
    <dl>
      {rows.map(([k, v]) => (
        <div key={k}>
          <dt>{k}</dt>
          <dd>{v}</dd>
        </div>
      ))}
    </dl>
  )
}

function StatusBadge({ status, lang }) {
  const done = status === 'Success'
  return (
    <span className={`badge plain ${done ? 'badge-green' : 'badge-amber'}`}>
      {done ? <CheckCircle2 size={12} /> : <Clock3 size={12} />}
      {t(lang, done ? 'c_successShort' : 'c_processing')}
    </span>
  )
}

function ReplyCard({ card }) {
  const L = (key) => t(card.lang ?? 'en', key)
  switch (card.type) {
    case 'balance':
      return (
        <div className="rcard rcard-balance">
          <span className="rcard-label">
            {L('c_available')} · {maskAccount(card.accountNo)}
          </span>
          <strong className="mono">{formatMoney(card.balance)}</strong>
          <small>
            {L('c_asOf')} {formatDateTime(card.at)}
          </small>
        </div>
      )
    case 'statement':
      return (
        <div className="rcard">
          <span className="rcard-label">{L('c_statement')}</span>
          <ul className="rcard-txns">
            {card.items.map((x) => (
              <li key={x.id}>
                <span>
                  <strong>{x.description}</strong>
                  <small>{formatDateTime(x.date)}</small>
                </span>
                <span className={`mono ${x.type === 'credit' ? 'amount-credit' : 'amount-debit'}`}>
                  {x.type === 'credit' ? '+' : '−'}
                  {formatMoney(x.amount)}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )
    case 'confirm-transfer':
      return (
        <div className="rcard rcard-confirm">
          <span className="rcard-label">{L('c_review')}</span>
          <strong className="mono rcard-amount">{formatMoney(card.amount)}</strong>
          <Rows
            rows={[
              [L('c_to'), card.toName],
              [L('c_account'), <span key="v1" className="mono">{card.toAccount}</span>],
              [L('c_from'), <span key="v2" className="mono">{maskAccount(card.fromAccount)}</span>],
            ]}
          />
          {card.risk && (
            <div className={`risk risk-${card.risk.level}`}>
              <strong>
                <AlertTriangle size={15} /> {L('c_risk')}
              </strong>
              <ul>
                {card.risk.reasons.map((r) => (
                  <li key={r}>{L(`risk_${r}`)}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )
    case 'confirm-bill':
      return (
        <div className="rcard rcard-confirm">
          <span className="rcard-label">{L('c_review')}</span>
          <strong className="mono rcard-amount">{formatMoney(card.amount)}</strong>
          <Rows
            rows={[
              [L('c_biller'), card.biller],
              [L('c_consumer'), <span key="v3" className="mono">{card.consumerNo}</span>],
              [L('c_due'), formatDate(card.dueDate)],
            ]}
          />
        </div>
      )
    case 'receipt':
      return (
        <div className="rcard rcard-receipt">
          <span className="rcard-label">
            <CheckCircle2 size={15} /> {L('c_success')}
          </span>
          <strong className="mono rcard-amount">{formatMoney(card.amount)}</strong>
          <Rows
            rows={[
              [
                L('c_to'),
                <span key="to">
                  {card.toName} · <span className="mono">{card.toAccount}</span>
                </span>,
              ],
              [L('c_reference'), <span key="v4" className="mono">{card.ref}</span>],
              [L('c_newBalance'), <span key="v5" className="mono">{formatMoney(card.balance)}</span>],
            ]}
          />
        </div>
      )
    case 'bill-receipt':
      return (
        <div className="rcard rcard-receipt">
          <span className="rcard-label">
            <CheckCircle2 size={15} /> {L('c_billPaid')}
          </span>
          <strong className="mono rcard-amount">{formatMoney(card.amount)}</strong>
          <Rows
            rows={[
              [L('c_biller'), card.biller],
              [L('c_reference'), <span key="v6" className="mono">{card.ref}</span>],
              [L('c_status'), <StatusBadge key="v7" status={card.status} lang={card.lang} />],
              [L('c_newBalance'), <span key="v8" className="mono">{formatMoney(card.balance)}</span>],
            ]}
          />
        </div>
      )
    case 'bills':
      return (
        <div className="rcard">
          <span className="rcard-label">{L('c_bills')}</span>
          <ol className="rcard-bills">
            {card.items.map((b) => (
              <li key={b.id}>
                <span>
                  <strong>{b.biller}</strong>
                  <small>
                    {L('c_due')}: {formatDate(b.dueDate)}
                  </small>
                </span>
                <span className="mono">{formatMoney(b.amount)}</span>
              </li>
            ))}
          </ol>
        </div>
      )
    case 'status':
      return (
        <div className="rcard">
          <span className="rcard-label">{L('c_status')}</span>
          <ul className="rcard-txns">
            {card.items.map((p) => (
              <li key={p.ref}>
                <span>
                  <strong>{p.payee}</strong>
                  <small>
                    <span className="mono">{p.ref}</span> · {formatDateTime(p.date)}
                  </small>
                </span>
                <span className="rcard-status">
                  <span className="mono">{formatMoney(p.amount)}</span>
                  <StatusBadge status={p.status} lang={card.lang} />
                </span>
              </li>
            ))}
          </ul>
        </div>
      )
    case 'loan':
      return card.eligible ? (
        <div className="rcard rcard-loan">
          <span className="rcard-label">
            {L('c_loanResult')} · {card.loanType}
          </span>
          <small className="rcard-sub">{L('c_eligible')}</small>
          <strong className="mono rcard-amount">{formatMoney(card.amount)}</strong>
          <Rows
            rows={[
              [L('c_emi'), <span key="v9" className="mono">{formatMoney(card.emi)}</span>],
              [L('c_rate'), `${card.rate}% p.a.`],
              [L('c_tenure'), `${card.years} ${L('c_years')}`],
            ]}
          />
        </div>
      ) : (
        <div className="rcard rcard-declined">
          <span className="rcard-label">
            <XCircle size={15} /> {L('c_notEligible')} · {card.loanType}
          </span>
          <ul className="rcard-reasons">
            {card.reasons.map((r) => (
              <li key={r}>{r}</li>
            ))}
          </ul>
        </div>
      )
    case 'spending': {
      const max = Math.max(1, ...card.categories.map((c) => c.amount))
      return (
        <div className="rcard rcard-spending">
          <div className="spend-totals">
            <div>
              <small>{L('c_income')}</small>
              <strong className="mono amount-credit">{formatMoney(card.income)}</strong>
            </div>
            <div>
              <small>{L('c_spent')}</small>
              <strong className="mono amount-debit">{formatMoney(card.spent)}</strong>
            </div>
            <div>
              <small>{L('c_saved')}</small>
              <strong className="mono">{formatMoney(card.saved)}</strong>
            </div>
          </div>
          <ul className="spend-bars">
            {card.categories.map((c) => (
              <li key={c.id}>
                <span className="spend-name">{c.label}</span>
                <span className="spend-track">
                  <i style={{ width: `${Math.max(4, Math.round((c.amount / max) * 100))}%` }} />
                </span>
                <span className="mono">{Math.round(c.share * 100)}%</span>
              </li>
            ))}
          </ul>
          <div className="spend-tips">
            <span className="rcard-label">
              <Lightbulb size={14} /> {L('c_tips')}
            </span>
            <ul>
              {card.tips.map((tip) => (
                <li key={tip}>{tip}</li>
              ))}
            </ul>
          </div>
        </div>
      )
    }
    case 'account':
      return (
        <div className="rcard">
          <dl className="rcard-rows">
            {card.rows.map(([k, v]) => (
              <div key={k}>
                <dt>{k}</dt>
                <dd>{v}</dd>
              </div>
            ))}
          </dl>
        </div>
      )
    default:
      return null
  }
}

/** Simulated SMS from the bank, shown like a phone notification. */
function SmsNotice({ sms, onUse, onClose }) {
  const otp = sms.text.match(/\b\d{6}\b/)?.[0]
  useEffect(() => {
    const id = setTimeout(onClose, 30000)
    return () => clearTimeout(id)
  }, [sms, onClose])
  return (
    <div className="sms" role="status">
      <span className="sms-icon">
        <MessageSquareText size={18} />
      </span>
      <div className="sms-body">
        <span className="sms-head">
          <strong>{sms.from}</strong> · now
        </span>
        <p>{sms.text}</p>
        {otp && (
          <button type="button" className="sms-use" onClick={() => onUse(otp)}>
            Use code {otp}
          </button>
        )}
      </div>
      <button type="button" className="sms-close" onClick={onClose} aria-label="Dismiss message">
        <X size={16} />
      </button>
    </div>
  )
}

function MetaLine({ meta }) {
  if (!meta) return null
  const pct = Math.round((meta.confidence ?? 0) * 100)
  return (
    <div className="meta-line">
      <span className={`meta-pill src-${meta.source}`}>{meta.label}</span>
      {meta.source !== 'fallback' && <span>{pct}% confident</span>}
      {meta.matchedQuestion && <span>matched “{meta.matchedQuestion}”</span>}
      {meta.stems?.length > 0 && <span className="meta-stems">words: {meta.stems.join(', ')}</span>}
    </div>
  )
}

export default function ChatPanel({ userId, apiRef, onAction }) {
  const toast = useToast()
  const [messages, setMessages] = useState(() => {
    const u = findCustomerById(userId)
    return u ? [botMessage(welcomeReply(u))] : []
  })
  const [lang, setLang] = useState('en')
  const [sms, setSms] = useState(null)
  const closeSms = useCallback(() => setSms(null), [])
  const onActionRef = useRef(onAction)
  useEffect(() => {
    onActionRef.current = onAction
  }, [onAction])
  const [input, setInput] = useState('')
  const [typing, setTyping] = useState(false)
  const [ended, setEnded] = useState(false)
  const [showDetails, setShowDetails] = useState(false)
  const [voiceOn, setVoiceOn] = useState(false)

  const ctxRef = useRef(initialContext())
  const sessionRef = useRef(0)
  const timerRef = useRef(null)
  const listRef = useRef(null)
  const inputRef = useRef(null)
  const voiceRef = useRef(voiceOn)
  const busyRef = useRef(false)

  const tts = useSpeechSynthesis()
  const ttsRef = useRef(tts)
  useEffect(() => {
    voiceRef.current = voiceOn
    ttsRef.current = tts
  }, [voiceOn, tts])

  const send = useCallback((raw) => {
    const text = String(raw ?? '').trim().slice(0, MAX_LEN)
    if (!text || busyRef.current || ctxRef.current.ended) return
    busyRef.current = true
    const session = sessionRef.current
    setMessages((m) => [...m, { id: uid('msg'), from: 'user', text, at: new Date().toISOString() }])
    setInput('')
    setTyping(true)
    ttsRef.current.cancel()

    const delay = 380 + Math.min(700, text.length * 10)
    timerRef.current = setTimeout(() => {
      if (session !== sessionRef.current) return
      const user = findCustomerById(userId)
      busyRef.current = false
      setTyping(false)
      if (!user) return
      const env = { user, entries: activeQa(getState()), actions: ACTIONS }
      const { reply, ctx } = respond(text, ctxRef.current, env)
      ctxRef.current = ctx
      setLang(ctx.lang)
      setMessages((m) => [...m, botMessage(reply)])
      if (ctx.ended) setEnded(true)
      if (reply.sms) setSms({ ...reply.sms, id: uid('sms') })
      if (reply.action) onActionRef.current?.(reply.action)
      if (voiceRef.current) ttsRef.current.speak(reply.text, speechLang(ctx.lang))
    }, delay)
  }, [userId])

  const stt = useSpeechRecognition({
    lang: speechLang(lang),
    onFinal: send,
    onError: (msg) => toast.error(msg),
  })

  const sttStop = stt.stop
  const reset = useCallback(() => {
    sessionRef.current += 1
    clearTimeout(timerRef.current)
    busyRef.current = false
    ttsRef.current.cancel()
    sttStop()
    const keepLang = ctxRef.current.lang ?? 'en'
    ctxRef.current = initialContext(keepLang)
    const u = findCustomerById(userId)
    setMessages(u ? [botMessage(welcomeReply(u, keepLang))] : [])
    setSms(null)
    setTyping(false)
    setEnded(false)
    setInput('')
    requestAnimationFrame(() => inputRef.current?.focus())
  }, [userId, sttStop])

  // Let the account panel trigger messages (quick actions).
  useEffect(() => {
    if (!apiRef) return
    apiRef.current = {
      // Quick actions reopen a closed conversation instead of being ignored.
      send: (message) => {
        if (ctxRef.current.ended) reset()
        send(message)
      },
      reset,
    }
    return () => {
      apiRef.current = null
    }
  }, [apiRef, send, reset])

  useEffect(() => () => clearTimeout(timerRef.current), [])

  useEffect(() => {
    const el = listRef.current
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' })
  }, [messages, typing, showDetails])

  const lastBotIndex = messages.findLastIndex((m) => m.from === 'bot')
  const avatarState = stt.listening ? 'listening' : tts.speaking ? 'speaking' : typing ? 'thinking' : 'idle'
  const status = ended
    ? 'Conversation closed'
    : stt.listening
      ? 'Listening…'
      : tts.speaking
        ? 'Speaking…'
        : typing
          ? 'Typing…'
          : 'Online'

  const switchLang = (code) => {
    if (code === lang) return
    sttStop()
    ctxRef.current = { ...ctxRef.current, lang: code }
    setLang(code)
    tts.cancel()
    const u = findCustomerById(userId)
    // Greet in the new language unless a task is half-way through.
    if (u && !ctxRef.current.ended && !ctxRef.current.pending && !busyRef.current) {
      setMessages((m) => [...m, botMessage({ ...welcomeReply(u, code), text: t(code, 'greeting', { name: u.firstName }) })])
    }
  }

  const onSubmit = (e) => {
    e.preventDefault()
    send(input)
  }

  const toggleVoice = () => {
    if (!tts.supported) {
      toast.error('Voice replies are not supported in this browser.')
      return
    }
    setVoiceOn((v) => {
      if (v) tts.cancel()
      return !v
    })
  }

  return (
    <section className="chat" aria-label={`Chat with ${BOT_NAME}`}>
      <header className="chat-head">
        <BotAvatar state={avatarState} />
        <div className="chat-title">
          <strong>{BOT_NAME}</strong>
          <small className={ended ? '' : 'online'}>{status}</small>
        </div>
        <div className="lang-switch" role="group" aria-label="Chat language">
          {LANGS.map((l) => (
            <button
              key={l.code}
              type="button"
              className={lang === l.code ? 'on' : ''}
              onClick={() => switchLang(l.code)}
              aria-pressed={lang === l.code}
              title={l.label}
            >
              {l.short}
            </button>
          ))}
        </div>
        <div className="chat-tools">
          <button
            type="button"
            className={`icon-btn${showDetails ? ' on' : ''}`}
            onClick={() => setShowDetails((s) => !s)}
            aria-pressed={showDetails}
            title={showDetails ? 'Hide how I understood each message' : 'Show how I understood each message'}
            aria-label="Toggle understanding details"
          >
            <Info />
          </button>
          <button
            type="button"
            className={`icon-btn${voiceOn ? ' on' : ''}`}
            onClick={toggleVoice}
            aria-pressed={voiceOn}
            title={voiceOn ? 'Turn voice replies off' : 'Read replies aloud'}
            aria-label="Toggle voice replies"
          >
            {voiceOn ? <Volume2 /> : <VolumeX />}
          </button>
          <button type="button" className="icon-btn" onClick={reset} title="Start a new chat" aria-label="Start a new chat">
            <RotateCcw />
          </button>
          {!ended && (
            <button type="button" className="icon-btn" onClick={() => send('bye')} disabled={typing} title="End conversation" aria-label="End conversation">
              <LogOut />
            </button>
          )}
        </div>
      </header>

      {sms && <SmsNotice key={sms.id} sms={sms} onClose={closeSms} onUse={(code) => { setInput(code); closeSms(); inputRef.current?.focus() }} />}

      <div className="chat-list" ref={listRef} aria-live="polite">
        {messages.map((m, i) =>
          m.from === 'user' ? (
            <div key={m.id} className="msg msg-user">
              <div className="bubble">{m.text}</div>
              <time>{formatTime(m.at)}</time>
            </div>
          ) : (
            <div key={m.id} className="msg msg-bot">
              <div className="msg-bot-body">
                <div className="bubble">{m.text}</div>
                {m.card && <ReplyCard card={m.card} />}
                {showDetails && <MetaLine meta={m.meta} />}
                {i === lastBotIndex && !typing && !ended && m.chips?.length > 0 && (
                  <div className="chips">
                    {m.chips.map((c) => {
                      const label = typeof c === 'string' ? c : c.label
                      const message = typeof c === 'string' ? c : c.send
                      return (
                        <button key={label} type="button" className="chip" onClick={() => send(message)}>
                          {label}
                          <ArrowUpRight size={14} />
                        </button>
                      )
                    })}
                  </div>
                )}
                <time>{formatTime(m.at)}</time>
              </div>
            </div>
          ),
        )}
        {typing && (
          <div className="msg msg-bot">
            <div className="msg-bot-body">
              <div className="bubble typing" aria-label={`${BOT_NAME} is typing`}>
                <i />
                <i />
                <i />
              </div>
            </div>
          </div>
        )}
        {ended && (
          <div className="chat-ended">
            <p>This conversation is closed and its context has been reset.</p>
            <button type="button" className="btn btn-sm" onClick={reset}>
              <RotateCcw /> Start a new chat
            </button>
          </div>
        )}
      </div>

      <form className="chat-input" onSubmit={onSubmit}>
        <div className={`chat-field${stt.listening ? ' listening' : ''}`}>
          <input
            ref={inputRef}
            value={stt.listening ? stt.interim : input}
            onChange={(e) => setInput(e.target.value.slice(0, MAX_LEN))}
            placeholder={
              ended
                ? 'Start a new chat to continue'
                : stt.listening
                  ? lang === 'ta' ? 'கேட்கிறேன்… பேசுங்கள்' : 'Listening… speak now'
                  : lang === 'ta' ? 'இருப்பு, பணம் அனுப்புதல், கடன் பற்றி கேளுங்கள்…' : 'Ask about balance, bills, loans…'
            }
            disabled={ended}
            readOnly={stt.listening}
            aria-label="Message"
            maxLength={MAX_LEN}
            autoComplete="off"
          />
          <button
            type="button"
            className={`mic${stt.listening ? ' on' : ''}`}
            onClick={stt.listening ? stt.stop : stt.start}
            disabled={!stt.supported || ended || typing}
            title={!stt.supported ? 'Voice input is not supported in this browser (try Chrome or Edge)' : stt.listening ? 'Stop listening' : 'Speak your question'}
            aria-label={stt.listening ? 'Stop listening' : 'Speak your question'}
          >
            {!stt.supported ? <MicOff /> : stt.listening ? <Square /> : <Mic />}
          </button>
        </div>
        <button type="submit" className="send" disabled={ended || typing || !input.trim() || stt.listening} aria-label="Send message">
          <SendHorizontal />
        </button>
      </form>
    </section>
  )
}
