import { motion } from 'motion/react'
import { EASE } from '../components/motion'
import { Panel } from './EmployeePages'

const STAGES = ['Bought', 'Wrapped', 'At the desk'] as const

/**
 * The gift wraps itself as it moves along: a plain box (stage 1), wrapped with a ribbon tied on (2),
 * then sitting on the HR desk (3). Each change replays its own short animation.
 */
export function WrapStages({ stage }: { stage: 1 | 2 | 3 }) {
  return (
    <div className="flex items-center gap-4" role="img" aria-label={`Gift progress: ${STAGES.slice(0, stage).join(', ')}`}>
      <svg key={stage} width="96" height="96" viewBox="0 0 100 100" aria-hidden="true" className="shrink-0 overflow-visible">
        {stage === 3 && <rect className="desk-slide" x="4" y="84" width="92" height="8" rx="3" fill="#8a5a2b" />}
        <g className={stage === 3 ? 'desk-slide' : ''}>
          <rect x="18" y="40" width="64" height="44" rx="4" fill={stage === 1 ? '#d9c6a3' : '#1d6b52'} />
          <rect x="14" y="30" width="72" height="14" rx="3" fill={stage === 1 ? '#c9b48c' : '#14523f'} />
          {stage === 1 && <path d="M30 56h40M30 66h28" stroke="#b39c70" strokeWidth="3" strokeLinecap="round" />}
          {stage >= 2 && (
            <>
              <g className={stage === 2 ? 'wrap-in' : ''}>
                <rect x="45" y="30" width="10" height="54" fill="#c8102e" />
                <rect x="18" y="56" width="64" height="9" fill="#c8102e" />
              </g>
              <g className={stage === 2 ? 'ribbon-tie' : ''}>
                <ellipse cx="40" cy="25" rx="11" ry="7" transform="rotate(-25 40 25)" fill="none" stroke="#c8102e" strokeWidth="5" />
                <ellipse cx="60" cy="25" rx="11" ry="7" transform="rotate(25 60 25)" fill="none" stroke="#c8102e" strokeWidth="5" />
                <circle cx="50" cy="29" r="5" fill="#a50d26" />
              </g>
            </>
          )}
        </g>
      </svg>
      <ol className="hidden space-y-1 text-[13px] sm:block" aria-hidden="true">
        {STAGES.map((s, i) => (
          <li key={s} className={`flex items-center gap-2 ${i < stage ? 'font-semibold text-ink' : 'text-muted'}`}>
            <i className={`h-2.5 w-2.5 rounded-full ${i < stage ? 'bg-pine-600' : 'ring-[1.5px] ring-paper-200'}`} />{s}
          </li>
        ))}
      </ol>
    </div>
  )
}

/** Exchange day: how many gifts have reached the HR desk. Counts only, never names. */
export function GiftDeskMeter({ desk }: { desk: { in: number; total: number } }) {
  const frac = desk.total ? desk.in / desk.total : 0
  const r = 34
  const c = 2 * Math.PI * r
  const all = desk.total > 0 && desk.in >= desk.total
  return (
    <Panel>
      <div className="flex flex-wrap items-center gap-6">
        <svg width="92" height="92" viewBox="0 0 92 92" className="-rotate-90 shrink-0" aria-hidden="true">
          <circle cx="46" cy="46" r={r} stroke="#e3e8e5" strokeWidth="10" fill="none" />
          <motion.circle cx="46" cy="46" r={r} stroke="#1d6b52" strokeWidth="10" fill="none" strokeLinecap="round" strokeDasharray={c}
            initial={{ strokeDashoffset: c }} animate={{ strokeDashoffset: c * (1 - frac) }} transition={{ duration: 1.2, ease: EASE, delay: .2 }} />
        </svg>
        <div className="min-w-0 flex-1" role="status">
          <p className="text-[13px] font-semibold uppercase tracking-wide text-muted">At the gift desk</p>
          <p className="font-display mt-1 text-3xl text-ink"><span className="tabular-nums">{desk.in}</span> of <span className="tabular-nums">{desk.total}</span> gifts are in</p>
          <p className="mt-1 text-[15px] text-muted">{all ? 'Every gift is here. See you at the exchange!' : 'Bring yours to the desk before the exchange so nobody is left out.'}</p>
        </div>
      </div>
    </Panel>
  )
}
