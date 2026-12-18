import { useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { CreditCard, Eye, Pencil, Search, Trash2, UserPlus, Users } from 'lucide-react'
import Modal, { ConfirmDialog } from '../../components/Modal.jsx'
import { useToast } from '../../components/Toast.jsx'
import { activeCustomers, deleteCustomer, findCustomerById, setCardBlocked, transactionsFor, useDb } from '../../lib/db.js'
import { formatDate, formatDateTime, formatMoney, fullName } from '../../lib/format.js'

export default function CustomerList() {
  const db = useDb()
  const navigate = useNavigate()
  const toast = useToast()
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState('All')
  const [viewId, setViewId] = useState(null)
  const [deleteId, setDeleteId] = useState(null)

  const customers = useMemo(() => {
    const q = query.trim().toLowerCase()
    return activeCustomers(db)
      .filter((c) => status === 'All' || c.status === status)
      .filter(
        (c) =>
          !q ||
          fullName(c).toLowerCase().includes(q) ||
          c.accountNo.includes(q) ||
          c.contactNo.includes(q) ||
          c.userName.toLowerCase().includes(q) ||
          c.address.toLowerCase().includes(q),
      )
      .sort((a, b) => a.firstName.localeCompare(b.firstName))
  }, [db, query, status])

  const total = activeCustomers(db).length
  const viewing = viewId ? findCustomerById(viewId, db) : null
  const deleting = deleteId ? findCustomerById(deleteId, db) : null

  return (
    <section className="card">
      <div className="card-head wrap">
        <div>
          <h2>Customer list</h2>
          <p className="muted small">
            {customers.length === total ? `${total} customers` : `${customers.length} of ${total} customers`}
          </p>
        </div>
        <div className="toolbar">
          <label className="search">
            <Search />
            <span className="sr-only">Search customers</span>
            <input
              type="search"
              placeholder="Name, account, phone…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>
          <div className="segmented" role="group" aria-label="Filter by status">
            {['All', 'Active', 'Inactive'].map((s) => (
              <button key={s} type="button" className={status === s ? 'on' : ''} onClick={() => setStatus(s)}>
                {s}
              </button>
            ))}
          </div>
          <Link to="/admin/customers/new" className="btn btn-sm">
            <UserPlus /> New
          </Link>
        </div>
      </div>

      {customers.length ? (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>#</th>
                <th>Customer</th>
                <th>Account no</th>
                <th className="col-address">Address</th>
                <th className="col-contact">Contact no</th>
                <th>Balance</th>
                <th>Status</th>
                <th className="right">Action</th>
              </tr>
            </thead>
            <tbody>
              {customers.map((c, i) => (
                <tr key={c.id}>
                  <td className="muted">{i + 1}</td>
                  <td>
                    <div className="cell-person">
                      <span className="avatar avatar-sm">{c.firstName[0]}</span>
                      <span>
                        <strong>{fullName(c)}</strong>
                        <small className="muted">@{c.userName}{c.role === 'Admin' ? ' · Admin' : ''}</small>
                      </span>
                    </div>
                  </td>
                  <td className="mono">{c.accountNo}</td>
                  <td className="truncate col-address" title={c.address}>{c.address}</td>
                  <td className="mono col-contact">{c.contactNo}</td>
                  <td className="mono">{formatMoney(c.balance)}</td>
                  <td>
                    <span className={`badge ${c.status === 'Active' ? 'badge-green' : 'badge-red'}`}>{c.status}</span>
                  </td>
                  <td>
                    <div className="row-actions">
                      <button type="button" className="icon-btn" title="Update" aria-label={`Update ${fullName(c)}`} onClick={() => navigate(`/admin/customers/${c.id}/edit`)}>
                        <Pencil />
                      </button>
                      <button type="button" className="icon-btn" title="View" aria-label={`View ${fullName(c)}`} onClick={() => setViewId(c.id)}>
                        <Eye />
                      </button>
                      <button type="button" className="icon-btn danger" title="Delete" aria-label={`Delete ${fullName(c)}`} onClick={() => setDeleteId(c.id)}>
                        <Trash2 />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="empty">
          <Users />
          <strong>{total ? 'No customers match your search' : 'No customers yet'}</strong>
          {total ? (
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => { setQuery(''); setStatus('All') }}>
              Clear filters
            </button>
          ) : (
            <Link to="/admin/customers/new" className="btn btn-sm">Register the first customer</Link>
          )}
        </div>
      )}

      {viewing && (
        <CustomerView
          customer={viewing}
          onClose={() => setViewId(null)}
          onToggleCard={() => {
            setCardBlocked(viewing.accountNo, !viewing.cardBlocked)
            toast.success(viewing.cardBlocked ? 'Debit card unblocked.' : 'Debit card blocked.')
          }}
        />
      )}

      {deleting && (
        <ConfirmDialog
          title={`Delete ${fullName(deleting)}?`}
          message={`Account ${deleting.accountNo} will be closed and removed from the list. The customer will no longer be able to sign in or receive transfers.`}
          confirmLabel="Delete customer"
          danger
          onCancel={() => setDeleteId(null)}
          onConfirm={() => {
            deleteCustomer(deleting.id)
            setDeleteId(null)
            toast.success(`${fullName(deleting)} was deleted.`)
          }}
        />
      )}
    </section>
  )
}

function CustomerView({ customer: c, onClose, onToggleCard }) {
  const db = useDb()
  const txns = useMemo(() => transactionsFor(c.accountNo, db).slice(0, 6), [c.accountNo, db])
  const rows = [
    ['Account no', c.accountNo],
    ['User name', c.userName],
    ['Role', c.role],
    ['E-mail', c.email],
    ['Contact no', c.contactNo],
    ['Date', formatDate(c.date)],
    ['Address', c.address],
  ]
  return (
    <Modal title={fullName(c)} subtitle={`Customer since ${formatDate(c.date)}`} onClose={onClose} wide>
      <div className="view-top">
        <div className="view-balance">
          <span className="muted small">Available balance</span>
          <strong className="mono">{formatMoney(c.balance)}</strong>
          <span className={`badge ${c.status === 'Active' ? 'badge-green' : 'badge-red'}`}>{c.status}</span>
        </div>
        <div className="view-card">
          <CreditCard />
          <span>
            Debit card <strong>{c.cardBlocked ? 'blocked' : 'active'}</strong>
          </span>
          <button type="button" className={`btn btn-sm ${c.cardBlocked ? '' : 'btn-ghost'}`} onClick={onToggleCard}>
            {c.cardBlocked ? 'Unblock card' : 'Block card'}
          </button>
        </div>
      </div>
      <dl className="detail-list">
        {rows.map(([k, v]) => (
          <div key={k}>
            <dt>{k}</dt>
            <dd className={k === 'Account no' || k === 'Contact no' ? 'mono' : undefined}>{v}</dd>
          </div>
        ))}
      </dl>
      <h3 className="sub-title">Recent transactions</h3>
      {txns.length ? (
        <ul className="txn-list">
          {txns.map((t) => (
            <li key={t.id}>
              <span className="txn-main">
                <strong>{t.description}</strong>
                <small>{formatDateTime(t.date)}</small>
              </span>
              <span className={`mono ${t.type === 'credit' ? 'amount-credit' : 'amount-debit'}`}>
                {t.type === 'credit' ? '+' : '−'}
                {formatMoney(t.amount)}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted">No transactions yet.</p>
      )}
    </Modal>
  )
}
