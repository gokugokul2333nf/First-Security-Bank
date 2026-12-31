import { useEffect, useState } from 'react'
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom'
import { AlertCircle, ArrowLeft, ArrowRight, KeyRound, ShieldCheck, UserRound } from 'lucide-react'
import Logo from '../../components/Logo.jsx'
import { PasswordField, TextField } from '../../components/Field.jsx'
import { isAdminSessionValid, useAuth } from '../../lib/auth.jsx'

const COPY = {
  user: {
    title: 'Customer sign in',
    lede: 'Use your net banking user name and password to talk to Mitra about your account.',
    demo: [['nanmalar', 'user123'], ['dhinesh', 'user123']],
    other: { to: '/admin/login', label: 'Admin login' },
    icon: UserRound,
  },
  admin: {
    title: 'Admin sign in',
    lede: 'Manage customers, the question set the assistant learns from, and unanswered queries.',
    demo: [['admin', 'admin123']],
    other: { to: '/login', label: 'Customer login' },
    icon: ShieldCheck,
  },
}

export default function Login({ mode }) {
  const { session, notice, clearNotice, loginAdmin, loginUser } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const copy = COPY[mode]
  const [form, setForm] = useState({ userName: '', password: '' })
  const [errors, setErrors] = useState({})
  const [busy, setBusy] = useState(false)
  const [formError, setFormError] = useState(location.state?.message || notice || '')

  // The notice is shown once; leaving and coming back shows a clean form.
  useEffect(() => {
    if (notice) clearNotice()
  }, [notice, clearNotice])

  const from = location.state?.from
  const home = mode === 'admin' ? (from?.startsWith('/admin') ? from : '/admin') : '/app'
  if (mode === 'admin' && isAdminSessionValid(session)) return <Navigate to={home} replace />
  if (mode === 'user' && session?.role === 'user') return <Navigate to={home} replace />

  const set = (k) => (e) => {
    setForm((f) => ({ ...f, [k]: e.target.value }))
    setErrors((er) => ({ ...er, [k]: undefined }))
    setFormError('')
  }

  const submit = async (e) => {
    e.preventDefault()
    if (busy) return
    const errs = {}
    if (!form.userName.trim()) errs.userName = 'Enter your user name'
    if (!form.password) errs.password = 'Enter your password'
    setErrors(errs)
    if (Object.keys(errs).length) return
    setBusy(true)
    const res = await (mode === 'admin' ? loginAdmin : loginUser)(form.userName, form.password)
    setBusy(false)
    if (!res.ok) {
      setFormError(res.error)
      return
    }
    navigate(home, { replace: true })
  }

  const fillDemo = ([u, p]) => {
    setForm({ userName: u, password: p })
    setErrors({})
    setFormError('')
  }

  const Icon = copy.icon

  return (
    <div className="auth">
      <aside className="auth-aside">
        <Link to="/" className="auth-logo">
          <Logo light />
        </Link>
        <div className="auth-aside-copy">
          <p className="eyebrow">{mode === 'admin' ? 'Admin desk' : 'Net banking'}</p>
          <h1>{mode === 'admin' ? 'Teach the assistant. Serve every customer.' : 'Your bank, in a conversation.'}</h1>
          <ul>
            <li>Balance and mini statement in seconds</li>
            <li>Transfers that wait for your confirmation</li>
            <li>Speak or type — whichever is easier</li>
          </ul>
        </div>
        <p className="auth-aside-foot">Never share your password or OTP with anyone, including bank staff.</p>
      </aside>

      <main className="auth-main">
        <Link to="/" className="back-link">
          <ArrowLeft size={16} /> Back to home
        </Link>
        <div className="auth-card">
          <span className="auth-icon">
            <Icon />
          </span>
          <h2>{copy.title}</h2>
          <p className="muted">{copy.lede}</p>

          {formError && (
            <div className="alert alert-error" role="alert">
              <AlertCircle /> {formError}
            </div>
          )}

          <form onSubmit={submit} noValidate className="auth-form">
            <TextField
              label="User name"
              value={form.userName}
              onChange={set('userName')}
              error={errors.userName}
              autoComplete="username"
              autoFocus
              placeholder="e.g. nanmalar"
            />
            <PasswordField
              label="Password"
              value={form.password}
              onChange={set('password')}
              error={errors.password}
              autoComplete="current-password"
              placeholder="Your password"
            />
            <button type="submit" className="btn btn-lg btn-block" disabled={busy}>
              Sign in <ArrowRight />
            </button>
          </form>

          <div className="demo-box">
            <p>
              <KeyRound size={15} /> Demo accounts — tap to fill
            </p>
            <div className="demo-list">
              {copy.demo.map((d) => (
                <button key={d[0]} type="button" onClick={() => fillDemo(d)}>
                  <strong>{d[0]}</strong> / {d[1]}
                </button>
              ))}
            </div>
          </div>

          <p className="auth-switch">
            Looking for something else? <Link to={copy.other.to}>{copy.other.label}</Link>
          </p>
        </div>
      </main>
    </div>
  )
}
