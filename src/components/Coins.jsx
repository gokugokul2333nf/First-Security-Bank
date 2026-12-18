/** Stack of gold coins drawn in SVG (decorative), echoing the reference's 3D coins. */
const COINS = [
  [60, 92, 0],
  [57, 80, -2],
  [62, 68, 2],
  [58, 56, -1],
  [61, 44, 1],
]

export default function Coins({ className = '' }) {
  return (
    <svg className={className} viewBox="0 0 120 120" aria-hidden="true" focusable="false">
      <circle cx="60" cy="62" r="54" fill="rgba(255,255,255,0.14)" />
      <circle cx="98" cy="24" r="6" fill="rgba(255,255,255,0.22)" />
      <circle cx="18" cy="96" r="4" fill="rgba(255,255,255,0.22)" />
      {COINS.map(([cx, cy, tilt], i) => (
        <g key={i} transform={`rotate(${tilt} ${cx} ${cy})`}>
          <rect x={cx - 28} y={cy} width="56" height="9" fill="#dc9420" />
          <ellipse cx={cx} cy={cy + 9} rx="28" ry="8" fill="#c98315" />
          <ellipse cx={cx} cy={cy} rx="28" ry="8" fill="#f8bf4a" />
          <ellipse cx={cx} cy={cy} rx="19" ry="5" fill="none" stroke="#ffdc84" strokeWidth="2" />
        </g>
      ))}
    </svg>
  )
}
