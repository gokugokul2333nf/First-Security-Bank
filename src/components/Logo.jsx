import { useId } from 'react'

/*
 * Mark: a white shield (security) holding three chat dots (the assistant),
 * on a soft blue gradient tile.
 */
export function LogoMark({ size = 38 }) {
  const id = useId().replace(/:/g, '')
  return (
    <svg className="logo-mark" width={size} height={size} viewBox="0 0 64 64" aria-hidden="true">
      <defs>
        <linearGradient id={`lg-${id}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#6E95FF" />
          <stop offset="0.55" stopColor="#2F5BE9" />
          <stop offset="1" stopColor="#2347C4" />
        </linearGradient>
      </defs>
      <rect width="64" height="64" rx="19" fill={`url(#lg-${id})`} />
      <path
        d="M32 13.5 46.5 19v11.6c0 9.6-6.1 16.4-14.5 20-8.4-3.6-14.5-10.4-14.5-20V19L32 13.5Z"
        fill="#FFFFFF"
      />
      <circle cx="25.6" cy="31" r="2.7" fill="#2F5BE9" />
      <circle cx="32" cy="31" r="2.7" fill="#2F5BE9" />
      <circle cx="38.4" cy="31" r="2.7" fill="#F6B23E" />
    </svg>
  )
}

export default function Logo({ light = false, compact = false }) {
  return (
    <span className={`logo${light ? ' logo-light' : ''}`}>
      <LogoMark />
      {!compact && (
        <span className="logo-text">
          <strong>First Security</strong>
          <small>Bank · Mitra AI</small>
        </span>
      )}
    </span>
  )
}
