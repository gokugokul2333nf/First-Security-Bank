import { useEffect, useState } from 'react'
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import {
  DatabaseBackup,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageCircleQuestion,
  MessagesSquare,
  ShieldAlert,
  UserPlus,
  Users,
  X,
} from 'lucide-react'
import Logo from '../../components/Logo.jsx'
import { ConfirmDialog } from '../../components/Modal.jsx'
import { useToast } from '../../components/Toast.jsx'
import { isAdminSessionValid, useAuth } from '../../lib/auth.jsx'
import { resetDemoData, useDb } from '../../lib/db.js'

const TITLES = {
  '/admin': 'Overview',
  '/admin/customers/new': 'Customer registration',
  '/admin/customers': 'Customer list',
  '/admin/qa': 'Questions & answers',
  '/admin/unanswered': 'Unanswered queries',
  '/admin/alerts': 'Fraud alerts',
}

export default function AdminLayout() {
  const db = useDb()
  const { session, logout } = useAuth()
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const toast = useToast()
  const [drawer, setDrawer] = useState(false)
  const [confirm, setConfirm] = useState(null)

  const openUnanswered = db.unanswered.filter((u) => !u.resolved).length
  const openAlerts = db.alerts.filter((a) => !a.reviewed).length
  const title = TITLES[pathname] ?? (pathname.endsWith('/edit') ? 'Update customer' : 'Admin')

  useEffect(() => {
    if (!isAdminSessionValid(session)) {
      navigate('/admin/login', { replace: true, state: { message: 'Your admin access has changed. Please sign in again.' } })
      logout()
    }
  }, [db, session, logout, navigate])

  const doLogout = () => {
    logout()
    navigate('/admin/login', { replace: true })
  }

  const links = [
    { to: '/admin', end: true, icon: LayoutDashboard, label: 'Overview' },
    { to: '/admin/customers/new', icon: UserPlus, label: 'Customer registration' },
    { to: '/admin/customers', end: true, icon: Users, label: 'Customer list' },
    { to: '/admin/qa', icon: MessagesSquare, label: 'Questions & answers' },
    { to: '/admin/unanswered', icon: MessageCircleQuestion, label: 'Unanswered queries', count: openUnanswered },
    { to: '/admin/alerts', icon: ShieldAlert, label: 'Fraud alerts', count: openAlerts },
  ]

  return (
    <div className="shell">
      <aside className={`sidebar${drawer ? ' open' : ''}`}>
        <div className="sidebar-top">
          <Link to="/admin" aria-label="Admin overview">
            <Logo />
          </Link>
          <button type="button" className="icon-btn sidebar-close" onClick={() => setDrawer(false)} aria-label="Close menu">
            <X />
          </button>
        </div>
        <p className="sidebar-label">Admin menu</p>
        <nav className="sidebar-nav">
          {links.map(({ to, end, icon: Icon, label, count }) => (
            <NavLink key={to} to={to} end={end} onClick={() => setDrawer(false)} className={({ isActive }) => (isActive ? 'active' : undefined)}>
              <Icon />
              <span>{label}</span>
              {count > 0 && <em className="nav-count">{count}</em>}
            </NavLink>
          ))}
        </nav>
        <div className="sidebar-foot">
          <button type="button" onClick={() => setConfirm('reset')}>
            <DatabaseBackup /> Reset demo data
          </button>
          <button type="button" onClick={() => setConfirm('logout')}>
            <LogOut /> Logout
          </button>
        </div>
      </aside>
      {drawer && <div className="sidebar-scrim" onClick={() => setDrawer(false)} />}

      <div className="shell-main">
        <header className="topbar">
          <button type="button" className="icon-btn menu-btn" onClick={() => setDrawer(true)} aria-label="Open menu">
            <Menu />
          </button>
          <h1>{title}</h1>
          <div className="topbar-user">
            <span className="avatar">{(session?.name?.[0] ?? 'A').toUpperCase()}</span>
            <span className="topbar-name">
              <strong>{session?.name}</strong>
              <small>Administrator</small>
            </span>
          </div>
        </header>
        <main className="page">
          <Outlet />
        </main>
      </div>

      {confirm === 'logout' && (
        <ConfirmDialog
          title="Log out?"
          message="You will need to sign in again to manage customers and the question set."
          confirmLabel="Log out"
          onCancel={() => setConfirm(null)}
          onConfirm={doLogout}
        />
      )}
      {confirm === 'reset' && (
        <ConfirmDialog
          title="Reset demo data?"
          message="This restores the sample customers, transactions and questions, and removes everything you have added or changed. This cannot be undone."
          confirmLabel="Reset data"
          danger
          onCancel={() => setConfirm(null)}
          onConfirm={() => {
            resetDemoData()
            setConfirm(null)
            toast.success('Demo data restored.')
            if (session?.userId === 'admin') navigate('/admin')
          }}
        />
      )}
    </div>
  )
}
