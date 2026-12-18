import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Check, MessageCircleQuestion, Reply } from 'lucide-react'
import { useToast } from '../../components/Toast.jsx'
import { resolveUnanswered, useDb } from '../../lib/db.js'
import { formatDateTime } from '../../lib/format.js'

export default function Unanswered() {
  const db = useDb()
  const navigate = useNavigate()
  const toast = useToast()
  const [tab, setTab] = useState('open')

  const items = useMemo(
    () =>
      db.unanswered
        .filter((u) => (tab === 'open' ? !u.resolved : u.resolved))
        .sort((a, b) => (a.lastAt < b.lastAt ? 1 : -1)),
    [db, tab],
  )

  return (
    <section className="card">
      <div className="card-head wrap">
        <div>
          <h2>Unanswered queries</h2>
          <p className="muted small">Messages the assistant could not match. Answer them to teach it.</p>
        </div>
        <div className="segmented" role="group" aria-label="Filter">
          <button type="button" className={tab === 'open' ? 'on' : ''} onClick={() => setTab('open')}>
            Open
          </button>
          <button type="button" className={tab === 'resolved' ? 'on' : ''} onClick={() => setTab('resolved')}>
            Resolved
          </button>
        </div>
      </div>
      {items.length ? (
        <ul className="unq-list">
          {items.map((u) => (
            <li key={u.id}>
              <span className="avatar avatar-sm avatar-coral">?</span>
              <div className="unq-main">
                <strong>“{u.text}”</strong>
                <small className="muted">
                  Asked by {u.userName} · last {formatDateTime(u.lastAt)}
                  {u.count > 1 ? ` · ${u.count} times` : ''}
                </small>
              </div>
              {!u.resolved && (
                <div className="row-actions">
                  <button type="button" className="btn btn-sm" onClick={() => navigate('/admin/qa', { state: { prefill: u.text, unansweredId: u.id } })}>
                    <Reply /> Answer
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => {
                      resolveUnanswered(u.id)
                      toast.success('Marked as resolved.')
                    }}
                  >
                    <Check /> Dismiss
                  </button>
                </div>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <div className="empty">
          <MessageCircleQuestion />
          <strong>{tab === 'open' ? 'Nothing to review' : 'No resolved queries yet'}</strong>
          {tab === 'open' && <span>When a customer asks something the assistant can’t answer, it shows up here.</span>}
        </div>
      )}
    </section>
  )
}
