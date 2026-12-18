import { useState } from 'react'
import { Link } from 'react-router-dom'
import {
  ArrowRight,
  AudioLines,
  BadgePercent,
  Briefcase,
  CreditCard,
  Globe2,
  HandCoins,
  Landmark,
  LockKeyhole,
  MapPin,
  Menu,
  MessageSquareText,
  Mic,
  RotateCcw,
  ScanSearch,
  ShieldCheck,
  Sprout,
  Tags,
  TrendingUp,
  Umbrella,
  Wallet,
  X,
  Zap,
} from 'lucide-react'
import Logo from '../../components/Logo.jsx'
import { useAuth } from '../../lib/auth.jsx'

const YEAR = new Date().getFullYear()

const NAV = [
  ['About', '#about'],
  ['Offers', '#offers'],
  ['Assistant', '#assistant'],
  ['How it works', '#how'],
  ['Locate us', '#locate'],
]

const OFFERS = [
  { icon: CreditCard, title: 'RuPay Card Offers', text: '10% cashback on groceries and a free lounge visit every quarter.', tag: 'Debit' },
  { icon: Briefcase, title: 'Corporate Credit Card', text: 'Interest-free credit for 50 days and expense reports for teams.', tag: 'Business' },
  { icon: Wallet, title: 'Master Card Offer', text: 'Zero forex mark-up for your first three international trips.', tag: 'Travel' },
  { icon: HandCoins, title: 'Loan Offer', text: 'Personal loans from 10.75% p.a. with same-day approval.', tag: 'Loans' },
]

const SERVICES = [
  { icon: Wallet, label: 'Personal' },
  { icon: Briefcase, label: 'Business' },
  { icon: Globe2, label: 'NRI' },
  { icon: Sprout, label: 'Agriculture' },
  { icon: TrendingUp, label: 'Investor Corner' },
  { icon: Umbrella, label: 'Insurance' },
  { icon: Landmark, label: 'Loan Repayment' },
]

const FEATURES = [
  { icon: MessageSquareText, title: 'Ask in plain words', text: 'No menus or fixed formats. Type the way you talk and the assistant works out what you need.' },
  { icon: Mic, title: 'Speak instead of typing', text: 'Tap the mic and ask out loud. Replies can be read back to you as well.' },
  { icon: Zap, title: 'Act, not just answer', text: 'Check your balance, see recent transactions, transfer money or block a lost card from the chat.' },
  { icon: ShieldCheck, title: 'Safe by design', text: 'Only signed-in customers reach their accounts, and every transfer waits for your confirmation.' },
]

const STEPS = [
  { icon: AudioLines, title: 'Context recognition', text: 'Your voice is turned into text, or your typed message is captured as is.' },
  { icon: ScanSearch, title: 'Preprocessing', text: 'The message is cleaned, split into words, filler words removed and each word reduced to its root.' },
  { icon: Tags, title: 'Intent classification', text: 'The roots are compared with banking actions and the bank’s question set to find what you want.' },
  { icon: BadgePercent, title: 'Entity extraction', text: 'Details like amounts and account numbers are picked out so the request can be completed.' },
  { icon: RotateCcw, title: 'Context reset', text: 'When you say goodbye, the conversation closes and its memory is cleared.' },
]

export default function Home() {
  const [open, setOpen] = useState(false)
  const { session } = useAuth()
  const portal = session?.role === 'admin' ? '/admin' : session?.role === 'user' ? '/app' : null

  return (
    <div className="public">
      <header className="site-header">
        <div className="container site-header-inner">
          <Link to="/" aria-label="First Security Bank home">
            <Logo />
          </Link>
          <nav className={`site-nav${open ? ' open' : ''}`} aria-label="Main">
            {NAV.map(([label, href]) => (
              <a key={href} href={href} onClick={() => setOpen(false)}>
                {label}
              </a>
            ))}
            <div className="site-nav-actions">
              {portal ? (
                <Link className="btn" to={portal}>
                  Go to {session.role === 'admin' ? 'dashboard' : 'my account'} <ArrowRight />
                </Link>
              ) : (
                <>
                  <Link className="btn btn-ghost btn-sm" to="/admin/login">
                    Admin login
                  </Link>
                  <Link className="btn btn-sm" to="/login">
                    <LockKeyhole /> Customer login
                  </Link>
                </>
              )}
            </div>
          </nav>
          <button
            type="button"
            className="icon-btn nav-toggle"
            onClick={() => setOpen((o) => !o)}
            aria-label={open ? 'Close menu' : 'Open menu'}
            aria-expanded={open}
          >
            {open ? <X /> : <Menu />}
          </button>
        </div>
      </header>

      <main>
        <section className="hero">
          <div className="container hero-grid">
            <div className="hero-copy">
              <p className="eyebrow">AI banking assistant · 24×7</p>
              <h1>
                Banking that <em>answers back.</em>
              </h1>
              <p className="hero-lede">
                Meet Mitra, First Security Bank’s assistant. Ask about your balance, send money, block a lost card or
                get answers on loans and deposits — by typing or simply speaking.
              </p>
              <div className="hero-ctas">
                <Link className="btn btn-lg" to={portal ?? '/login'}>
                  {portal ? 'Open my workspace' : 'Sign in to chat'} <ArrowRight />
                </Link>
                <a className="btn btn-ghost btn-lg" href="#how">
                  See how it works
                </a>
              </div>
              <dl className="hero-stats">
                <div>
                  <dt>24×7</dt>
                  <dd>Always available</dd>
                </div>
                <div>
                  <dt>&lt; 1s</dt>
                  <dd>Typical reply time</dd>
                </div>
                <div>
                  <dt>20+</dt>
                  <dd>Banking topics covered</dd>
                </div>
              </dl>
            </div>

            <div className="hero-visual" aria-hidden="true">
              <div className="mock-chat">
                <div className="mock-head">
                  <span className="mock-avatar">M</span>
                  <div>
                    <strong>Mitra</strong>
                    <small>
                      <i /> Online
                    </small>
                  </div>
                </div>
                <div className="mock-body">
                  <p className="mock-msg user">What’s my balance?</p>
                  <div className="mock-msg bot">
                    Your available balance is
                    <span className="mock-balance">₹97,676.50</span>
                  </div>
                  <p className="mock-msg user">Send ₹1,000 to account 12345</p>
                  <div className="mock-msg bot">
                    Please confirm: send <b>₹1,000.00</b> to Dhinesh Kumar.
                    <span className="mock-chips">
                      <span>Confirm</span>
                      <span>Cancel</span>
                    </span>
                  </div>
                </div>
                <div className="mock-input">
                  <span>Ask anything…</span>
                  <span className="mock-mic">
                    <Mic size={16} />
                  </span>
                </div>
              </div>
              <div className="hero-ring" />
            </div>
          </div>
        </section>

        <section id="offers" className="section">
          <div className="container">
            <div className="section-head">
              <div>
                <p className="eyebrow">Exclusive offers</p>
                <h2>Made for the way you bank</h2>
              </div>
              <p className="muted">Ask the assistant about any offer to know eligibility and charges.</p>
            </div>
            <div className="offer-grid">
              {OFFERS.map(({ icon: Icon, title, text, tag }) => (
                <article key={title} className="offer">
                  <span className="offer-icon">
                    <Icon />
                  </span>
                  <span className="offer-tag">{tag}</span>
                  <h3>{title}</h3>
                  <p>{text}</p>
                </article>
              ))}
            </div>
          </div>
        </section>

        <section id="about" className="section section-alt">
          <div className="container about-grid">
            <div>
              <p className="eyebrow">About us</p>
              <h2>A full-service commercial bank, now one message away</h2>
            </div>
            <div className="about-copy">
              <p>
                First Security Bank provides a complete range of products, services and technology-driven digital
                offerings for retail, MSME and corporate customers. Through its subsidiary FS Securities it also offers
                investment banking, merchant banking and brokerage services.
              </p>
              <p>
                Headquartered in Mumbai with a pan-India presence, the bank built Mitra so customers get help the moment
                they need it, instead of waiting in a branch queue for routine questions.
              </p>
              <ul className="service-list">
                {SERVICES.map(({ icon: Icon, label }) => (
                  <li key={label}>
                    <Icon /> {label}
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </section>

        <section id="assistant" className="section">
          <div className="container">
            <div className="section-head">
              <div>
                <p className="eyebrow">The assistant</p>
                <h2>Help that understands you</h2>
              </div>
            </div>
            <div className="feature-grid">
              {FEATURES.map(({ icon: Icon, title, text }) => (
                <article key={title} className="feature">
                  <Icon />
                  <h3>{title}</h3>
                  <p>{text}</p>
                </article>
              ))}
            </div>
          </div>
        </section>

        <section id="how" className="section section-dark">
          <div className="container">
            <div className="section-head">
              <div>
                <p className="eyebrow">How it works</p>
                <h2>From your words to an answer in five steps</h2>
              </div>
            </div>
            <ol className="steps">
              {STEPS.map(({ icon: Icon, title, text }, i) => (
                <li key={title}>
                  <span className="step-num">{String(i + 1).padStart(2, '0')}</span>
                  <Icon />
                  <h3>{title}</h3>
                  <p>{text}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section className="section cta-band">
          <div className="container cta-inner">
            <div>
              <h2>Ready to try it?</h2>
              <p className="muted">Sign in with your net banking user name to start a conversation.</p>
            </div>
            <div className="hero-ctas">
              <Link className="btn btn-lg" to={portal ?? '/login'}>
                Customer login <ArrowRight />
              </Link>
              <Link className="btn btn-ghost btn-lg" to="/admin/login">
                Admin login
              </Link>
            </div>
          </div>
        </section>
      </main>

      <footer id="locate" className="site-footer">
        <div className="container footer-grid">
          <div>
            <Logo light />
            <p className="footer-note">Banking help, any hour of the day.</p>
          </div>
          <div>
            <h4>Locate us</h4>
            <p>
              <MapPin size={15} /> Head office, Nariman Point, Mumbai 400 021
            </p>
            <p>Branches open Mon–Sat, 10:00 AM – 4:00 PM</p>
          </div>
          <div>
            <h4>Quick links</h4>
            <p>
              <Link to="/login">Customer login</Link>
            </p>
            <p>
              <Link to="/admin/login">Admin login</Link>
            </p>
          </div>
        </div>
        <div className="container footer-base">
          <span>© {YEAR} First Security Bank · AI Chatbot for Banking Modules</span>
          <span>BCA project · Dr. G. R. Damodaran College of Science, Coimbatore</span>
        </div>
      </footer>
    </div>
  )
}
