import { useEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { CircleCheck, FlaskConical, MessagesSquare, Pencil, RotateCcw, Search, Trash2, X } from 'lucide-react'
import { TextField } from '../../components/Field.jsx'
import { ConfirmDialog } from '../../components/Modal.jsx'
import { useToast } from '../../components/Toast.jsx'
import { activeQa, createQa, deleteQa, resolveUnanswered, updateQa, useDb } from '../../lib/db.js'
import { classify, INTENT_LABELS, keywordList } from '../../lib/nlp.js'
import { validateQa } from '../../lib/validators.js'

const EMPTY = { question: '', answer: '', answerTa: '', keyword: '' }

export default function QaManager() {
  const db = useDb()
  const toast = useToast()
  const location = useLocation()
  const navigate = useNavigate()
  const formRef = useRef(null)

  const prefill = location.state?.prefill ?? ''
  const [unansweredId, setUnansweredId] = useState(location.state?.unansweredId ?? null)
  const [form, setForm] = useState(prefill ? { ...EMPTY, question: prefill } : EMPTY)
  const [errors, setErrors] = useState({})
  const [editingId, setEditingId] = useState(null)
  const [deleteId, setDeleteId] = useState(null)
  const [query, setQuery] = useState('')

  // Clear router state so a refresh doesn't prefill again.
  useEffect(() => {
    if (location.state) navigate(location.pathname, { replace: true, state: null })
  }, [location.state, location.pathname, navigate])

  const entries = useMemo(() => activeQa(db), [db])
  const visible = useMemo(() => {
    const q = query.trim().toLowerCase()
    return [...entries]
      .reverse()
      .filter((e) => !q || e.question.toLowerCase().includes(q) || e.answer.toLowerCase().includes(q) || e.keyword.toLowerCase().includes(q))
  }, [entries, query])

  const set = (k) => (e) => {
    setForm((f) => ({ ...f, [k]: e.target.value }))
    if (errors[k]) setErrors((er) => ({ ...er, [k]: undefined }))
  }

  const resetForm = () => {
    setForm(EMPTY)
    setErrors({})
    setEditingId(null)
    setUnansweredId(null)
  }

  const submit = (e) => {
    e.preventDefault()
    const errs = validateQa(form)
    setErrors(errs)
    if (Object.keys(errs).length) return
    if (editingId) {
      updateQa(editingId, form)
      toast.success('Answer updated. The assistant uses it right away.')
    } else {
      createQa(form)
      if (unansweredId) resolveUnanswered(unansweredId)
      toast.success('Question added. The assistant can answer it now.')
    }
    resetForm()
  }

  const startEdit = (entry) => {
    setEditingId(entry.id)
    setUnansweredId(null)
    setForm({ question: entry.question, answer: entry.answer, answerTa: entry.answerTa ?? '', keyword: entry.keyword })
    setErrors({})
    formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  const deleting = deleteId ? entries.find((e) => e.id === deleteId) : null

  return (
    <div className="qa-layout">
      <div className="stack">
        <form ref={formRef} className="card" onSubmit={submit} noValidate>
          <div className="card-head">
            <div>
              <h2>{editingId ? 'Edit question' : 'Conversation questions & answers'}</h2>
              <p className="muted small">
                Keywords are how the assistant recognises a question. Separate them with commas.
              </p>
            </div>
            {editingId && (
              <button type="button" className="icon-btn" onClick={resetForm} aria-label="Cancel editing">
                <X />
              </button>
            )}
          </div>
          <div className="card-body stack-sm">
            {unansweredId && (
              <div className="alert alert-info">
                Answering a customer’s question. It will be marked resolved when you save.
              </div>
            )}
            <TextField as="textarea" label="Question" required rows={2} value={form.question} onChange={set('question')} error={errors.question} maxLength={250} placeholder="e.g. Do you offer gold loans?" />
            <TextField as="textarea" label="Answer" required rows={4} value={form.answer} onChange={set('answer')} error={errors.answer} maxLength={1000} placeholder="The reply customers will see" />
            <TextField
              as="textarea"
              label="Answer in Tamil (தமிழ்)"
              rows={3}
              value={form.answerTa}
              onChange={set('answerTa')}
              error={errors.answerTa}
              maxLength={1000}
              lang="ta"
              placeholder="Optional. Shown when the customer chats in Tamil."
              hint="Leave empty to reply in English to Tamil questions."
            />
            <TextField label="Keyword" required value={form.keyword} onChange={set('keyword')} error={errors.keyword} maxLength={250} placeholder="gold loan, jewel loan, தங்கக் கடன்" hint="Comma separated, English or Tamil. Multi-word keywords match when every word is present." />
          </div>
          <div className="form-actions">
            <button type="button" className="btn btn-ghost" onClick={resetForm}>
              <RotateCcw /> Reset
            </button>
            <button type="submit" className="btn">
              <CircleCheck /> {editingId ? 'Save changes' : 'Submit'}
            </button>
          </div>
        </form>

        <TestBench entries={entries} />
      </div>

      <section className="card">
        <div className="card-head wrap">
          <div>
            <h2>Dataset</h2>
            <p className="muted small">{entries.length} questions</p>
          </div>
          <label className="search">
            <Search />
            <span className="sr-only">Search questions</span>
            <input type="search" placeholder="Search questions…" value={query} onChange={(e) => setQuery(e.target.value)} />
          </label>
        </div>
        {visible.length ? (
          <ul className="qa-list">
            {visible.map((e) => (
              <li key={e.id} className={editingId === e.id ? 'editing' : undefined}>
                <div className="qa-text">
                  <strong>{e.question}</strong>
                  <p>{e.answer}</p>
                  {e.answerTa && (
                    <p className="qa-ta" lang="ta">
                      <span className="tag">தமிழ்</span> {e.answerTa}
                    </p>
                  )}
                  <div className="tags">
                    {keywordList(e.keyword).map((k) => (
                      <span key={k} className="tag">{k}</span>
                    ))}
                  </div>
                </div>
                <div className="row-actions">
                  <button type="button" className="icon-btn" aria-label="Edit question" title="Edit" onClick={() => startEdit(e)}>
                    <Pencil />
                  </button>
                  <button type="button" className="icon-btn danger" aria-label="Delete question" title="Delete" onClick={() => setDeleteId(e.id)}>
                    <Trash2 />
                  </button>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <div className="empty">
            <MessagesSquare />
            <strong>{entries.length ? 'No questions match' : 'No questions yet'}</strong>
          </div>
        )}
      </section>

      {deleting && (
        <ConfirmDialog
          title="Delete this question?"
          message={`“${deleting.question}” will be removed and the assistant will stop answering it.`}
          confirmLabel="Delete"
          danger
          onCancel={() => setDeleteId(null)}
          onConfirm={() => {
            deleteQa(deleting.id)
            if (editingId === deleting.id) resetForm()
            setDeleteId(null)
            toast.success('Question deleted.')
          }}
        />
      )}
    </div>
  )
}

function TestBench({ entries }) {
  const [text, setText] = useState('')
  const result = useMemo(() => (text.trim() ? classify(text, entries) : null), [text, entries])

  return (
    <section className="card">
      <div className="card-head">
        <div>
          <h3>
            <FlaskConical size={18} className="inline-icon" /> Test the assistant
          </h3>
          <p className="muted small">See how a customer’s message is understood before it reaches them.</p>
        </div>
      </div>
      <div className="card-body stack-sm">
        <input className="input" value={text} onChange={(e) => setText(e.target.value)} placeholder="Type a customer message, e.g. jewel loan interest" />
        {result && (
          <div className="bench">
            <div className="bench-row">
              <span>Words used</span>
              <div className="tags">
                {result.pre.stems.length ? result.pre.stems.map((s, i) => <span key={`${s}-${i}`} className="tag tag-plain">{s}</span>) : <em className="muted">none</em>}
              </div>
            </div>
            <div className="bench-row">
              <span>Decision</span>
              <strong>
                {result.decision.kind === 'dataset'
                  ? `Answer: “${result.decision.entry.question}”`
                  : result.decision.kind === 'builtin'
                    ? `Banking action: ${INTENT_LABELS[result.decision.intent]}`
                    : 'Not understood — would be logged as unanswered'}
              </strong>
            </div>
            {result.dataset.length > 0 && (
              <div className="bench-row">
                <span>Closest questions</span>
                <ol className="bench-matches">
                  {result.dataset.slice(0, 3).map((d) => (
                    <li key={d.entry.id}>
                      <span className="bench-q">{d.entry.question}</span>
                      <span className="meter" aria-label={`score ${Math.round(Math.min(1, d.score) * 100)} percent`}>
                        <i style={{ width: `${Math.round(Math.min(1, d.score) * 100)}%` }} />
                      </span>
                      <span className="mono small">{Math.round(Math.min(1, d.score) * 100)}%</span>
                    </li>
                  ))}
                </ol>
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  )
}
