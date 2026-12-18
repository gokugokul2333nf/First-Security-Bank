import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import {
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUpRight,
  Calculator,
  CheckCircle2,
  Clock3,
  Droplet,
  Eye,
  EyeOff,
  FileText,
  HelpCircle,
  Flame,
  House,
  KeyRound,
  LogOut,
  MessageCircle,
  PieChart,
  Receipt,
  ShieldAlert,
  Smartphone,
  UserRound,
  Wallet,
  Wifi,
  Zap,
} from 'lucide-react'
import Coins from '../../components/Coins.jsx'
import Logo from '../../components/Logo.jsx'
import Modal, { ConfirmDialog } from '../../components/Modal.jsx'
import { useAuth } from '../../lib/auth.jsx'
import { billsFor, findCustomerById, findPayment, paymentStatus, transactionsFor, useDb } from '../../lib/db.js'
import { formatDate, formatDateTime, formatMoney, fullName, maskAccount, maskPhone } from '../../lib/format.js'
import ChatPanel from './ChatPanel.jsx'
import ChangePassword from './ChangePassword.jsx'

const QUICK = [
  { icon: Wallet, label: 'Balance', message: 'What is my balance?', tone: 'blue' },
  { icon: FileText, label: 'Statement', message: 'Show mini statement', tone: 'violet' },
  { icon: ArrowLeftRight, label: 'Transfer', message: 'Transfer money', tone: 'teal' },
  { icon: Receipt, label: 'Bills', message: 'Pay bills', tone: 'gold' },
  { icon: Calculator, label: 'Loan', message: 'Check my loan eligibility', tone: 'green' },
  { icon: PieChart, label: 'Spending', message: 'Show my spending summary', tone: 'pink' },
  { icon: ShieldAlert, label: 'Block card', message: 'Block my debit card', tone: 'red' },
  { icon: HelpCircle, label: 'Help', message: 'What can you do?', tone: 'navy' },
]

const BILL_ICONS = { electricity: Zap, mobile: Smartphone, broadband: Wifi, water: Droplet, gas: Flame }

function BillIcon({ category }) {
  const Icon = BILL_ICONS[category] ?? Receipt
  return (
    <span className="bill-icon">
      <Icon />
    </span>
  )
}

function BillsCard({ bills, accountNo, db, onPay }) {
  const paid = bills.filter((b) => b.status === 'Paid')
  const due = bills.filter((b) => b.status === 'Due')
  // A clock that ticks only while a payment is still waiting for the biller.
  const [now, setNow] = useState(() => Date.now())
  const statusOf = (b) => {
    const txn = b.ref ? findPayment(accountNo, b.ref, db) : null
    return txn ? paymentStatus(txn, now) : 'Success'
  }
  const processing = paid.some((b) => statusOf(b) === 'Processing')
  useEffect(() => {
    if (!processing) return
    const id = setInterval(() => setNow(Date.now()), 5000)
    return () => clearInterval(id)
  }, [processing])

  return (
    <section className="card" id="bills">
      <div className="card-head">
        <h3>Bills</h3>
        {due.length > 0 && <span className="badge badge-coral">{due.length} due</span>}
      </div>
      {bills.length ? (
        <ul className="bill-list">
          {due.map((b) => (
            <li key={b.id}>
              <BillIcon category={b.category} />
              <span className="bill-main">
                <strong>{b.biller}</strong>
                <small>Due {formatDate(b.dueDate)}</small>
              </span>
              <span className="mono">{formatMoney(b.amount)}</span>
              <button type="button" className="btn btn-sm" onClick={() => onPay(b)}>
                Pay
              </button>
            </li>
          ))}
          {paid.map((b) => {
            const status = statusOf(b)
            return (
              <li key={b.id} className="is-paid">
                <BillIcon category={b.category} />
                <span className="bill-main">
                  <strong>{b.biller}</strong>
                  <small className="mono">{b.ref}</small>
                </span>
                <span className="mono">{formatMoney(b.amount)}</span>
                <span className={`badge plain ${status === 'Success' ? 'badge-green' : 'badge-amber'}`}>
                  {status === 'Success' ? <CheckCircle2 size={12} /> : <Clock3 size={12} />}
                  {status === 'Success' ? 'Paid' : 'Processing'}
                </span>
              </li>
            )
          })}
        </ul>
      ) : (
        <p className="muted card-body">No registered billers.</p>
      )}
    </section>
  )
}

function TxnRow({ t }) {
  const credit = t.type === 'credit'
  return (
    <li>
      <span className={`txn-icon ${credit ? 'in' : 'out'}`}>{credit ? <ArrowDownLeft /> : <ArrowUpRight />}</span>
      <span className="txn-main">
        <strong>{t.description}</strong>
        <small>{formatDateTime(t.date)}</small>
      </span>
      <span className={`mono ${credit ? 'amount-credit' : 'amount-debit'}`}>
        {credit ? '+' : '−'}
        {formatMoney(t.amount)}
      </span>
    </li>
  )
}

export default function UserHome() {
  const db = useDb()
  const { session, logout } = useAuth()
  const navigate = useNavigate()
  const chatApi = useRef(null)
  const [reveal, setReveal] = useState(false)
  const [showAll, setShowAll] = useState(false)
  const [confirmLogout, setConfirmLogout] = useState(false)
  const [showPassword, setShowPassword] = useState(false)
  const [showProfile, setShowProfile] = useState(false)
  // Phones show one pane at a time: the account overview or the chat.
  const [tab, setTab] = useState('home')

  const customer = session ? findCustomerById(session.userId, db) : null
  const valid = Boolean(customer && customer.status === 'Active' && customer.role === 'User')
  const txns = useMemo(() => (customer ? transactionsFor(customer.accountNo, db) : []), [customer, db])
  const bills = useMemo(() => (customer ? billsFor(customer.accountNo, db) : []), [customer, db])

  // If the admin deactivates or deletes this account, sign the customer out.
  useEffect(() => {
    if (!valid) {
      navigate('/login', { replace: true, state: { message: 'Your session ended because your account is no longer active.' } })
      logout()
    }
  }, [valid, logout, navigate])

  if (!valid) return null

  const doLogout = () => {
    logout()
    navigate('/login', { replace: true })
  }

  const ask = (message) => {
    setTab('chat')
    chatApi.current?.send(message)
  }

  const goBills = () => {
    setTab('home')
    requestAnimationFrame(() => document.getElementById('bills')?.scrollIntoView({ behavior: 'smooth', block: 'start' }))
  }

  return (
    <div className="user-shell">
      <header className="user-top">
        <div className="container user-top-inner">
          <Link to="/" aria-label="Home">
            <Logo />
          </Link>
          <div className="user-top-right">
            <span className="user-hello">
              Hello, <strong>{customer.firstName}</strong>
            </span>
            <button type="button" className="btn btn-ghost btn-sm hide-mobile" onClick={() => setShowPassword(true)} title="Change password">
              <KeyRound /> Password
            </button>
            <button type="button" className="btn btn-ghost btn-sm hide-mobile" onClick={() => setConfirmLogout(true)}>
              <LogOut /> Logout
            </button>
            <button type="button" className="profile-btn show-mobile" onClick={() => setShowProfile(true)} aria-label="My profile">
              {customer.firstName[0]}
            </button>
          </div>
        </div>
      </header>

      <main className="container user-grid" data-tab={tab}>
        <aside className="user-aside">
          <section className="account-card">
            <div className="account-card-top">
              <span className="eyebrow">Savings account</span>
              <span className={`badge ${customer.cardBlocked ? 'badge-red' : 'badge-green'} badge-on-dark`}>
                Card {customer.cardBlocked ? 'blocked' : 'active'}
              </span>
            </div>
            <span className="account-label">Available balance</span>
            <strong className="account-balance mono">{formatMoney(customer.balance)}</strong>
            <div className="account-meta">
              <span className="mono">{reveal ? customer.accountNo : maskAccount(customer.accountNo)}</span>
              <button
                type="button"
                className="icon-btn icon-btn-dark"
                onClick={() => setReveal((r) => !r)}
                aria-label={reveal ? 'Hide account number' : 'Show account number'}
              >
                {reveal ? <EyeOff /> : <Eye />}
              </button>
            </div>
            <div className="account-foot">
              <span>{fullName(customer)}</span>
              <span>Since {formatDate(customer.date)}</span>
            </div>
            <Coins className="account-coins" />
          </section>

          <section className="card quick">
            <div className="card-head quick-head">
              <h3>Ask Mitra</h3>
              <span className="muted small">Tap to ask</span>
            </div>
            <div className="quick-grid">
              {QUICK.map(({ icon: Icon, label, message, tone }) => (
                <button key={label} type="button" onClick={() => ask(message)}>
                  <span className={`tile tone-${tone}`}>
                    <Icon />
                  </span>
                  <span>{label}</span>
                </button>
              ))}
            </div>
          </section>

          <BillsCard bills={bills} accountNo={customer.accountNo} db={db} onPay={(b) => ask(`Pay my ${b.biller} bill`)} />

          <section className="card">
            <div className="card-head">
              <h3>Recent activity</h3>
              {txns.length > 4 && (
                <button type="button" className="link-btn" onClick={() => setShowAll(true)}>
                  View all
                </button>
              )}
            </div>
            {txns.length ? (
              <ul className="txn-list txn-list-pad">
                {txns.slice(0, 4).map((t) => (
                  <TxnRow key={t.id} t={t} />
                ))}
              </ul>
            ) : (
              <p className="muted card-body">No transactions yet.</p>
            )}
          </section>
        </aside>

        <ChatPanel userId={customer.id} apiRef={chatApi} onAction={(a) => a === 'change-password' && setShowPassword(true)} />
      </main>

      <nav className="bottom-nav" aria-label="Sections">
        <button type="button" className={tab === 'home' ? 'on' : ''} onClick={() => setTab('home')}>
          <House />
          <span>Overview</span>
        </button>
        <button type="button" onClick={() => setShowAll(true)}>
          <FileText />
          <span>Activity</span>
        </button>
        <button type="button" className={`fab${tab === 'chat' ? ' on' : ''}`} onClick={() => setTab('chat')} aria-label="Chat with Mitra">
          <MessageCircle />
        </button>
        <button type="button" onClick={goBills}>
          <Receipt />
          <span>Bills</span>
        </button>
        <button type="button" onClick={() => setShowProfile(true)}>
          <UserRound />
          <span>Profile</span>
        </button>
      </nav>

      {showAll && (
        <Modal title="All transactions" subtitle={`Account ${maskAccount(customer.accountNo)}`} onClose={() => setShowAll(false)} wide>
          <ul className="txn-list">
            {txns.map((t) => (
              <TxnRow key={t.id} t={t} />
            ))}
          </ul>
        </Modal>
      )}

      {showProfile && (
        <Modal title={fullName(customer)} subtitle={`@${customer.userName}`} onClose={() => setShowProfile(false)}>
          <dl className="profile-list">
            <div>
              <dt>Account number</dt>
              <dd className="mono">{customer.accountNo}</dd>
            </div>
            <div>
              <dt>Registered mobile</dt>
              <dd className="mono">{maskPhone(customer.contactNo)}</dd>
            </div>
            <div>
              <dt>Email</dt>
              <dd>{customer.email}</dd>
            </div>
            <div>
              <dt>Debit card</dt>
              <dd>{customer.cardBlocked ? 'Blocked' : 'Active'}</dd>
            </div>
          </dl>
          <div className="profile-actions">
            <button
              type="button"
              className="btn btn-ghost btn-block"
              onClick={() => {
                setShowProfile(false)
                setShowPassword(true)
              }}
            >
              <KeyRound /> Change password
            </button>
            <button
              type="button"
              className="btn btn-block"
              onClick={() => {
                setShowProfile(false)
                setConfirmLogout(true)
              }}
            >
              <LogOut /> Log out
            </button>
          </div>
        </Modal>
      )}

      {showPassword && <ChangePassword userId={customer.id} onClose={() => setShowPassword(false)} />}

      {confirmLogout && (
        <ConfirmDialog
          title="Log out?"
          message="Your conversation will be cleared."
          confirmLabel="Log out"
          onCancel={() => setConfirmLogout(false)}
          onConfirm={doLogout}
        />
      )}
    </div>
  )
}
