import { Link } from 'react-router-dom'
import Logo from '../../components/Logo.jsx'

export default function NotFound() {
  return (
    <div className="notfound">
      <Logo />
      <h1>Page not found</h1>
      <p className="muted">The page you are looking for doesn’t exist or has moved.</p>
      <Link className="btn" to="/">
        Back to home
      </Link>
    </div>
  )
}
