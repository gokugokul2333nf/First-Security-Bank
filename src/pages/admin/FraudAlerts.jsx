import { useMemo, useState } from 'react'
import { Check, CreditCard, ShieldAlert, ShieldCheck } from 'lucide-react'
import { useToast } from '../../components/Toast.jsx'
import { findCustomerByAccount, reviewAlert, setCardBlocked, useDb } from '../../lib/db.js'
import { formatDateTime, formatMoney } from '../../lib/format.js'
import { RISK_REASONS } from '../../lib/fraud.js'

const LEVEL = {
  block: { label: 'Stopped', cls: 'badge-red' },
  high: { label: 'High risk', cls: 'badge-red' },
  medium: { label: 'Medium risk', cls: 'badge-amber' },
}

export default function FraudAlerts() {
  const db = useDb()
  const toast = useToast()
  const [tab, setTab] = useState('open')

  const items = useMemo(
    () =>
      db.alerts
        .filter((a) => (tab === 'open' ? !a.reviewed : a.reviewed))
        .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1)),
    [db, tab],
  )

  return (
    <section className="card">
      <div className="card-head wrap">
        <div>
          <h2>Fraud alerts</h2>
          <p className="muted small">Transfers the screening rules flagged or stopped. Review each one and freeze the card if it looks wrong.</p>
        </div>
        <div className="segmented" role="group" aria-label="Filter">
          <button type="button" className={tab === 'open' ? 'on' : ''} onClick={() => setTab('open')}>
            Open
          </button>
          <button type="button" className={tab === 'reviewed' ? 'on' : ''} onClick={() => setTab('reviewed')}>
            Reviewed
          </button>
        </div>
      </div>
      {items.length ? (
        <ul className="unq-list alert-list">
          {items.map((a) => {
            const level = a.action === 'blocked' ? LEVEL.block : LEVEL[a.level] ?? LEVEL.medium
            const customer = findCustomerByAccount(a.accountNo, db)
            const beneficiary = findCustomerByAccount(a.toAccount, db)
            return (
              <li key={a.id}>
                <span className={`avatar avatar-sm ${a.action === 'blocked' || a.level === 'high' ? 'avatar-red' : 'avatar-coral'}`}>
                  <ShieldAlert size={16} />
                </span>
                <div className="unq-main">
                  <div className="alert-title">
                    <strong>
                      {formatMoney(a.amount)} · {a.customerName} → {beneficiary ? `${beneficiary.firstName} ${beneficiary.lastName}` : a.toAccount}
                    </strong>
                    <span className={`badge ${level.cls}`}>{level.label}</span>
                    <span className="badge plain">Score {a.score}</span>
                  </div>
                  <small className="muted">
                    <span className="mono">{a.accountNo}</span> → <span className="mono">{a.toAccount}</span> · {formatDateTime(a.createdAt)} ·{' '}
                    {a.action === 'blocked' ? 'Transfer stopped, no money moved' : 'Allowed after warning and OTP'}
                  </small>
                  <ul className="alert-reasons">
                    {a.reasons.map((r) => (
                      <li key={r}>{RISK_REASONS[r] ?? r}</li>
                    ))}
                  </ul>
                </div>
                {!a.reviewed && (
                  <div className="row-actions">
                    {customer && !customer.cardBlocked && (
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={() => {
                          setCardBlocked(a.accountNo, true)
                          toast.success(`${a.customerName}'s debit card is now blocked.`)
                        }}
                      >
                        <CreditCard /> Freeze card
                      </button>
                    )}
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => {
                        reviewAlert(a.id)
                        toast.success('Alert marked as reviewed.')
                      }}
                    >
                      <Check /> Mark reviewed
                    </button>
                  </div>
                )}
              </li>
            )
          })}
        </ul>
      ) : (
        <div className="empty">
          <ShieldCheck />
          <strong>{tab === 'open' ? 'No open alerts' : 'Nothing reviewed yet'}</strong>
          {tab === 'open' && <span>Unusual transfers (new payee, most of the balance, bursts of payments) will appear here.</span>}
        </div>
      )}
    </section>
  )
}
