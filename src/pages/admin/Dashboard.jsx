import { useMemo } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight, Landmark, MessageCircleQuestion, MessagesSquare, ShieldAlert, UserCheck, UserPlus, Users } from 'lucide-react'
import { activeCustomers, activeQa, useDb } from '../../lib/db.js'
import { formatDateTime, formatMoney, fullName } from '../../lib/format.js'

export default function Dashboard() {
  const db = useDb()

  const data = useMemo(() => {
    const customers = activeCustomers(db)
    const active = customers.filter((c) => c.status === 'Active')
    const deposits = customers.reduce((sum, c) => sum + c.balance, 0)
    const open = db.unanswered.filter((u) => !u.resolved).sort((a, b) => (a.lastAt < b.lastAt ? 1 : -1))
    const recent = [...customers].sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1)).slice(0, 5)
    const alerts = db.alerts.filter((a) => !a.reviewed).length
    return { customers, active, deposits, qa: activeQa(db).length, open, recent, alerts }
  }, [db])

  const stats = [
    { icon: UserCheck, label: 'Active / total customers', value: `${data.active.length} / ${data.customers.length}` },
    { icon: Landmark, label: 'Total deposits', value: formatMoney(data.deposits) },
    { icon: MessagesSquare, label: 'Questions in dataset', value: data.qa },
    { icon: ShieldAlert, label: 'Open fraud alerts', value: data.alerts, to: '/admin/alerts', alert: data.alerts > 0 },
  ]

  return (
    <div className="stack">
      <section className="welcome-band">
        <div>
          <p className="eyebrow">Admin desk</p>
          <h2>Good to see you. Here’s how the bank is doing.</h2>
        </div>
        <div className="welcome-actions">
          <Link className="btn btn-accent" to="/admin/customers/new">
            <UserPlus /> Register customer
          </Link>
          <Link className="btn btn-ghost-light" to="/admin/qa">
            <MessagesSquare /> Add a question
          </Link>
        </div>
      </section>

      <div className="stat-grid">
        {stats.map(({ icon: Icon, label, value, to, alert }) => {
          const body = (
            <>
              <span className="stat-icon">
                <Icon />
              </span>
              <span className="stat-label">{label}</span>
              <strong className="stat-value mono">{value}</strong>
            </>
          )
          return to ? (
            <Link key={label} to={to} className={`stat stat-link${alert ? ' stat-alert' : ''}`}>
              {body}
            </Link>
          ) : (
            <div key={label} className="stat">
              {body}
            </div>
          )
        })}
      </div>

      <div className="two-col">
        <section className="card">
          <div className="card-head">
            <h3>Recently registered</h3>
            <Link to="/admin/customers" className="link-arrow">
              All customers <ArrowRight size={15} />
            </Link>
          </div>
          {data.recent.length ? (
            <ul className="mini-list">
              {data.recent.map((c) => (
                <li key={c.id}>
                  <span className="avatar avatar-sm">{c.firstName[0]}</span>
                  <span className="mini-main">
                    <strong>{fullName(c)}</strong>
                    <small className="mono">A/c {c.accountNo}</small>
                  </span>
                  <span className={`badge ${c.status === 'Active' ? 'badge-green' : 'badge-red'}`}>{c.status}</span>
                </li>
              ))}
            </ul>
          ) : (
            <div className="empty">
              <Users />
              <strong>No customers yet</strong>
            </div>
          )}
        </section>

        <section className="card">
          <div className="card-head">
            <h3>Questions the bot couldn’t answer</h3>
            <Link to="/admin/unanswered" className="link-arrow">
              Review <ArrowRight size={15} />
            </Link>
          </div>
          {data.open.length ? (
            <ul className="mini-list">
              {data.open.slice(0, 5).map((u) => (
                <li key={u.id}>
                  <span className="avatar avatar-sm avatar-coral">?</span>
                  <span className="mini-main">
                    <strong>“{u.text}”</strong>
                    <small>
                      {u.userName} · {formatDateTime(u.lastAt)}
                      {u.count > 1 ? ` · asked ${u.count}×` : ''}
                    </small>
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <div className="empty">
              <MessageCircleQuestion />
              <strong>All caught up</strong>
              <span>Questions customers ask that the assistant can’t answer will appear here.</span>
            </div>
          )}
        </section>
      </div>
    </div>
  )
}
