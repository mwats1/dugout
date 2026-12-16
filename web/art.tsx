import { useState } from 'react'
import { ArrowRight, Shuffle } from 'lucide-react'

export function Brand() {
  return (
    <div className="brand">
      <svg viewBox="0 0 56 54" aria-hidden="true">
        <path d="M28 52 2 26Q6 5 28 2Q50 5 54 26Z" fill="#ff9059" />
        <path d="m28 43-14-14 14-14 14 14z" fill="none" stroke="#143731" strokeWidth="4" />
        <circle cx="28" cy="29" r="4" fill="#fff5d8" />
      </svg>
      Dugout
    </div>
  )
}

const palettes = [
  ['#ffe3c4', '#ec632e', '#5b2716'],
  ['#d1ecd3', '#349961', '#123d30'],
  ['#dcdffd', '#7075d7', '#231c56'],
  ['#fce4ab', '#e8a13b', '#593500'],
  ['#cce9f5', '#438cb2', '#103148'],
  ['#fbdae6', '#d96787', '#531f37'],
]

export function Avatar({ name, index = 0, size = 38 }: { name: string; index?: number; size?: number }) {
  const [base, fill, ink] = palettes[index % palettes.length]
  const eyes = (
    <g fill={ink}>
      <ellipse cx="19.5" cy="25" rx="1.65" ry="2.6" />
      <ellipse cx="28.5" cy="25" rx="1.65" ry="2.6" />
    </g>
  )
  if (name === 'you')
    return (
      <svg width={size} height={size} className="avatar" viewBox="0 0 48 48" aria-hidden="true">
        <circle cx="24" cy="24" r="24" fill="#234b44" />
        <g transform="rotate(29 24 24)">
          <circle cx="24" cy="24" r="16" fill="#fff7e6" />
          <g fill="none" stroke="#cb664b" strokeWidth="1.8" strokeDasharray="1.6 2.2">
            <path d="M14 11q13 13 0 26M34 11q-13 13 0 26" />
          </g>
        </g>
      </svg>
    )
  return (
    <svg width={size} height={size} className="avatar" viewBox="0 0 48 48" aria-hidden="true">
      <circle cx="24" cy="24" r="24" fill={base} />
      <g fill={fill}>
        {index % 3 === 0 ? (
          <path d="M24 4l4 10 9-6-1 11 9 2-8 7 5 9-11-2-1 9-7-7-7 6-1-9-11 2 6-9-7-7 11-1-1-11 8 6z" />
        ) : index % 3 === 1 ? (
          <path d="M24 14C35-1 50 18 35 24c15 11-3 26-11 11-10 15-26-2-11-11C-1 15 15 0 24 14Z" />
        ) : (
          <path d="m6 29 8-18q2-5 6 0l5 7 5-5q3-4 6 2l7 16c2 6-12 9-20 9S2 37 6 29Z" />
        )}
      </g>
      {eyes}
      <path d="M21 30q3 3 6 0" fill="none" stroke={ink} strokeWidth="1.55" strokeLinecap="round" />
    </svg>
  )
}

/** The bleachers at dusk. All shapes are local, sized to the rail. */
export function Ballpark() {
  return (
    <svg
      className="park"
      aria-hidden="true"
      viewBox="0 0 260 198"
      fill="none"
      preserveAspectRatio="xMidYMax slice"
    >
      <defs>
        <linearGradient id="sky" x1="0" x2="0" y1="0" y2="1">
          <stop stopColor="#133530" />
          <stop offset="1" stopColor="#296054" />
        </linearGradient>
        <pattern id="crowd" width="8" height="7" patternUnits="userSpaceOnUse">
          <circle cx="2" cy="3" r=".85" fill="#8ab8a1" opacity=".5" />
          <circle cx="6" cy="6" r=".6" fill="#98b69a" opacity=".6" />
        </pattern>
      </defs>
      <path fill="url(#sky)" d="M0 0h260v198H0z" />
      <g fill="#99c0aa">
        <circle cx="27" cy="66" r="1" />
        <circle cx="208" cy="47" r="1" />
        <circle cx="180" cy="18" r=".8" />
        <circle cx="85" cy="38" r=".8" />
        <path d="m128 54 1-4 1 4 4 1-4 1-1 4-1-4-4-1zm96 14 1-3 1 3 3 1-3 1-1 3-1-3-3-1z" />
      </g>
      <circle cx="166" cy="97" r="29" fill="#f68f55" />
      <path stroke="#ffbb79" opacity=".65" d="M96 85h70m-66 4h50m22 10h52M28 99h65m16-4h30" />
      <g fill="#19453e">
        <path d="M0 114h24v-12h12V92h6v9h7v10h17V91h9v6h9v-7h10v5h5v6h6v-9h4V75h4v16h5v5h8v17h9v-9h7v5h21v-5h4V94h10v8h13V84h9v22h5V92h5v6h15v-7h6v23h30v60H0Z" />
        <path d="M0 98 63 118l77 11 82-17 38-13v99H0Z" fill="#102f2b" />
      </g>
      <g stroke="#6f9a84" strokeWidth="1.5">
        <path d="M45 122V64m-4 57V69m6 15 10-14M39 84l-8-14M218 115V80m-4 36V82m6 13 8-10m-15 10-6-10" />
      </g>
      {[0, 1].map((i) => (
        <g
          key={i}
          transform={i ? 'translate(203 71) scale(.82) rotate(-8)' : 'translate(29 51) rotate(8)'}
        >
          <rect width="32" height="16" fill="#356859" rx="1.5" />
          {Array.from({ length: 15 }, (_, k) => (
            <rect
              key={k}
              x={2 + (k % 5) * 6}
              y={2 + Math.floor(k / 5) * 4.7}
              width="3.6"
              height="2.9"
              rx=".6"
              fill="#ffe0a4"
              opacity={k % 4 === 1 ? 0.45 : 0.93}
            />
          ))}
        </g>
      ))}
      <path d="M82 129V62m52 74V81" stroke="#719d89" strokeWidth="1.4" />
      <path d="m83 63 19 6-19 5zm52 18 11 4-11 3z" fill="#f78f53" />
      <path d="M0 104q130 52 260 0v25q-130 50-260 0Z" fill="url(#crowd)" />
      <path d="M-5 101q135 56 270 0M-5 132q135 52 270 0" stroke="#5b8e78" strokeWidth="2" />
      <path d="M-5 139q135 49 270 0" stroke="#3b6d5e" strokeWidth="3" />
      <path d="M-8 148q135 44 276 0v50H-8Z" fill="#215145" />
      <path
        d="M-8 148q135 44 276 0M60 198l70-20 71 20m-112 0 41-12 40 12"
        stroke="#66917a"
        strokeWidth="1.3"
      />
      <path d="m106 196 24-6 24 6-8 2h-32z" fill="#926349" />
    </svg>
  )
}

function Sleeve({ n }: { n: number }) {
  const c = ['#264454', '#f8c24e', '#bc4535', '#82a2d4', '#ed9369'][n]
  return (
    <svg className="sleeve" viewBox="0 0 64 64" aria-hidden="true">
      <rect width="64" height="64" fill={c} />
      {n === 0 && (
        <>
          <circle cx="37" cy="27" r="17" fill="#ff8348" />
          <path d="M-4 61 16 20l12 25 9-9 11 12 8-15 19 34H-4" fill="#66a69c" />
          <path d="M-5 59 12 38l11 12 8-10 10 14 12-6 14 11v8H-4" fill="#143637" />
        </>
      )}
      {n === 1 && (
        <g fill="#a63c24">
          {Array.from({ length: 12 }, (_, i) => (
            <ellipse key={i} cx="32" cy="15" rx="5.5" ry="13" transform={`rotate(${i * 30} 32 32)`} />
          ))}
          <circle cx="32" cy="32" r="8" fill="#222f2e" />
        </g>
      )}
      {n === 2 && (
        <g fill="none" stroke="#ffdb9b" strokeWidth="3.4">
          {Array.from({ length: 8 }, (_, i) => (
            <path key={i} d={`M-5 ${12 + i * 7} q17 -21 34 -2t40 -3`} />
          ))}
        </g>
      )}
      {n === 3 && (
        <>
          <path d="M0 58 26 0H7L0 17M64 6 38 64h18l8-18" fill="#253c71" />
          <path d="m7 64 28-64h22L29 64Z" fill="#d1d8ee" />
          <circle cx="32" cy="32" r="16" fill="#273569" />
          <circle cx="32" cy="32" r="6" fill="#fc9262" />
        </>
      )}
      {n === 4 && (
        <g fill="#533554">
          <circle cx="20" cy="19" r="13" />
          <circle cx="45" cy="45" r="13" />
          <path d="M6 33H32V59Q6 59 6 33M58 32H33V6Q58 6 58 32" fill="#ffde9d" />
        </g>
      )}
    </svg>
  )
}
export function ShuffleLab() {
  const [queue, set] = useState([2, 0, 4, 1, 3, 2])
  const [count, setCount] = useState(0)
  function shuffle() {
    const last = queue.at(-1)!
    const next = [0, 1, 2, 3, 4]
    for (let i = 4; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1))
      ;[next[i], next[j]] = [next[j], next[i]]
    }
    if (next[0] === last) {
      const j = 1 + Math.floor(Math.random() * 4)
      ;[next[0], next[j]] = [next[j], next[0]]
    }
    set([last, ...next])
    setCount((c) => c + 1)
  }
  return (
    <div className="lab">
      <div className="labTracks" key={count}>
        <div>
          <small>Last</small>
          <Sleeve n={queue[0]} />
        </div>
        <ArrowRight size={15} />
        <div>
          <small>Up next</small>
          <div className="covers">
            {queue.slice(1).map((n) => (
              <Sleeve key={n} n={n} />
            ))}
          </div>
        </div>
      </div>
      <button type="button" onClick={shuffle} className="secondary shuffle" aria-label="Shuffle">
        <Shuffle size={15} /> Shuffle
      </button>
      <span className="sr" aria-live="polite">
        Previous track {queue[0] + 1}. Next track {queue[1] + 1}.
      </span>
    </div>
  )
}
