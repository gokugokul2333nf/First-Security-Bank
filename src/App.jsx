import { useEffect } from 'react'
import { Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { isAdminSessionValid, useAuth } from './lib/auth.jsx'
import Home from './pages/public/Home.jsx'
import Login from './pages/public/Login.jsx'
import NotFound from './pages/public/NotFound.jsx'
import AdminLayout from './pages/admin/AdminLayout.jsx'
import Dashboard from './pages/admin/Dashboard.jsx'
import CustomerForm from './pages/admin/CustomerForm.jsx'
import CustomerList from './pages/admin/CustomerList.jsx'
import QaManager from './pages/admin/QaManager.jsx'
import Unanswered from './pages/admin/Unanswered.jsx'
import FraudAlerts from './pages/admin/FraudAlerts.jsx'
import UserHome from './pages/user/UserHome.jsx'

function ScrollToTop() {
  const { pathname } = useLocation()
  useEffect(() => {
    window.scrollTo(0, 0)
  }, [pathname])
  return null
}

function RequireAdmin({ children }) {
  const { session } = useAuth()
  const location = useLocation()
  if (!isAdminSessionValid(session)) return <Navigate to="/admin/login" replace state={{ from: location.pathname }} />
  return children
}

function RequireUser({ children }) {
  const { session } = useAuth()
  if (session?.role !== 'user') return <Navigate to="/login" replace />
  return children
}

export default function App() {
  return (
    <>
      <ScrollToTop />
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/login" element={<Login mode="user" />} />
        <Route path="/admin/login" element={<Login mode="admin" />} />
        <Route
          path="/admin"
          element={
            <RequireAdmin>
              <AdminLayout />
            </RequireAdmin>
          }
        >
          <Route index element={<Dashboard />} />
          <Route path="customers" element={<CustomerList />} />
          <Route path="customers/new" element={<CustomerForm />} />
          <Route path="customers/:id/edit" element={<CustomerForm />} />
          <Route path="qa" element={<QaManager />} />
          <Route path="unanswered" element={<Unanswered />} />
          <Route path="alerts" element={<FraudAlerts />} />
        </Route>
        <Route
          path="/app"
          element={
            <RequireUser>
              <UserHome />
            </RequireUser>
          }
        />
        <Route path="*" element={<NotFound />} />
      </Routes>
    </>
  )
}
