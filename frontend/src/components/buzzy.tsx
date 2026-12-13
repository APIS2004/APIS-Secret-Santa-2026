import type { ReactNode } from 'react'

/**
 * Buzzy, the APIS Christmas bee: one consistent character in a Santa hat and a golden scarf.
 * Drawn separately from the APIS logo (the logo itself is never redrawn or altered).
 *
 * Moods change only the face and pose, so Buzzy always looks like the same character:
 *  wave    greets on the welcome page and the first form step
 *  think   while looking something up or waiting for the employee to choose
 *  wait    in the waiting room before the draw (holding a gift)
 *  cheer   on success and in the Golden Gift reveal
 *  shush   keep-it-secret reminders
 *  sleep   after the event
 *  deliver carries the envelope when an email has just been sent (confirm your email)
 *  excited flutters beside a countdown or the closed Golden Gift (anticipation)
 * `enter` adds a one-time fly-in from the left (the entrance), used once per screen, never in a loop.
 * Every animation is CSS and stops for reduced motion or when the tab is hidden.
 */
export type Mood = 'wave' | 'think' | 'wait' | 'cheer' | 'shush' | 'sleep' | 'deliver' | 'excited'

const NAVY = '#14213d'

export function Buzzy({ mood = 'wave', size = 120, className = '', enter = false }: { mood?: Mood; size?: number; className?: string; enter?: boolean }) {
  const eyesClosed = mood === 'sleep'
  return (
    <svg width={size} height={size} viewBox="0 0 120 120" role="img" aria-label="Buzzy, the APIS Christmas bee"
      className={`buzzy buzzy-${mood} overflow-visible ${enter ? 'buzzy-enter' : ''} ${className}`}>
      <ellipse cx="58" cy="112" rx="30" ry="4" fill={NAVY} opacity=".12" className="buzzy-shadow" />
      <g className="buzzy-float">
        {/* wings */}
        <g opacity=".9">
          <ellipse className="bee-wing" cx="46" cy="34" rx="13" ry="20" fill="#e8f3ff" stroke="#9fb6d6" strokeWidth="1.5" />
          <ellipse className="bee-wing" cx="64" cy="36" rx="11" ry="17" fill="#f2f8ff" stroke="#9fb6d6" strokeWidth="1.5" style={{ animationDelay: '.035s' }} />
        </g>
        {/* stinger and body */}
        <path d="M14 70 4 73l10 4" fill={NAVY} />
        <ellipse cx="50" cy="72" rx="36" ry="25" fill="#f5b800" stroke={NAVY} strokeWidth="2.5" />
        <path d="M36 49c-3 13-3 32 0 46M52 47.5c-3 15-3 34 0 49M67 51c-2.6 12-2.6 30 0 42" stroke={NAVY} strokeWidth="6.5" fill="none" />
        {/* arm: waves, cheers, shushes or holds a gift */}
        {mood === 'wave' && <path className="buzzy-arm" d="M76 70q14-6 18-22" stroke={NAVY} strokeWidth="3" fill="none" strokeLinecap="round" />}
        {mood === 'cheer' && <path className="buzzy-arm" d="M74 66q10-14 8-30" stroke={NAVY} strokeWidth="3" fill="none" strokeLinecap="round" />}
        {mood === 'think' && <path d="M80 76q10 2 12-8" stroke={NAVY} strokeWidth="3" fill="none" strokeLinecap="round" />}
        {mood === 'shush' && <path d="M82 82q12-4 13-22" stroke={NAVY} strokeWidth="3" fill="none" strokeLinecap="round" />}
        {mood === 'deliver' && (
          <g className="buzzy-gift">
            <rect x="70" y="76" width="26" height="17" rx="2" fill="#fff" stroke={NAVY} strokeWidth="1.5" />
            <path d="M70.8 77l12.2 9 12.2-9" stroke={NAVY} strokeWidth="1.5" fill="none" strokeLinejoin="round" />
            <circle cx="83" cy="86" r="3" fill="#b3202a" />
          </g>
        )}
        {mood === 'excited' && (
          <g className="buzzy-sparkle" fill="#f8c51f" stroke={NAVY} strokeWidth="1">
            <path d="M108 20l2 5 5 2-5 2-2 5-2-5-5-2 5-2z" /><path d="M20 30l1.4 3.4 3.4 1.4-3.4 1.4L20 39.6l-1.4-3.4-3.4-1.4 3.4-1.4z" />
          </g>
        )}
        {mood === 'wait' && (
          <g className="buzzy-gift">
            <rect x="72" y="74" width="22" height="18" rx="2.5" fill="#b3202a" stroke={NAVY} strokeWidth="1.5" />
            <rect x="81" y="74" width="4" height="18" fill="#f8c51f" />
            <path d="M83 74c-4-7-11-5-7-1M83 74c4-7 11-5 7-1" stroke="#f8c51f" strokeWidth="2.5" fill="none" strokeLinecap="round" />
          </g>
        )}
        {/* head */}
        <circle cx="90" cy="56" r="17" fill="#f8c51f" stroke={NAVY} strokeWidth="2.5" />
        {/* golden scarf with a cranberry stripe */}
        <path d="M76 66q14 9 28 0l2 6q-16 10-32 0z" fill="#e7ad36" stroke={NAVY} strokeWidth="1.5" />
        <path d="M95 70l4 16 6-2-3-15z" fill="#e7ad36" stroke={NAVY} strokeWidth="1.5" />
        <path d="M97 77l5-1" stroke="#a52f45" strokeWidth="2" />
        {/* face */}
        {eyesClosed ? (
          <path d="M91 53q3 2 6 0" stroke={NAVY} strokeWidth="2" fill="none" strokeLinecap="round" />
        ) : (
          <g className="buzzy-eyes">
            <circle cx="95" cy="53" r="3.6" fill={NAVY} />
            <circle cx="96.2" cy="51.8" r="1.2" fill="#fff" />
          </g>
        )}
        {mood === 'cheer' && <path d="M89 60q6 6 11 0z" fill={NAVY} />}
        {mood === 'excited' && <ellipse cx="94" cy="61.5" rx="3" ry="3.4" fill={NAVY} />}
        {(mood === 'wave' || mood === 'wait' || mood === 'deliver') && <path d="M90 61q4 3 8 0" stroke={NAVY} strokeWidth="2" fill="none" strokeLinecap="round" />}
        {mood === 'think' && <path d="M91 62h6" stroke={NAVY} strokeWidth="2" strokeLinecap="round" />}
        {mood === 'shush' && <><circle cx="94" cy="61" r="2" fill={NAVY} /><path d="M95 66v-9" stroke={NAVY} strokeWidth="3" strokeLinecap="round" /></>}
        {mood === 'sleep' && <text x="104" y="38" fontSize="11" fontWeight="700" fill={NAVY} className="buzzy-z">z</text>}
        <circle cx="86" cy="60" r="3" fill="#e5484d" opacity=".35" />
        {/* antennae */}
        <path d="M84 41q-2-10-9-13M93 40q2-10 9-12" stroke={NAVY} strokeWidth="2" fill="none" strokeLinecap="round" />
        <circle cx="74" cy="27" r="2.6" fill={NAVY} /><circle cx="103" cy="27.5" r="2.6" fill={NAVY} />
        {/* Santa hat */}
        <g transform="rotate(16 90 40)">
          <path d="M74 42 90 16l16 26z" fill="#b3202a" />
          <rect x="72" y="39.5" width="36" height="7" rx="3.5" fill="#fff" />
          <circle cx="90" cy="16" r="4.2" fill="#fff" />
        </g>
      </g>
    </svg>
  )
}

/** Buzzy with a speech bubble, the guide's voice on every employee screen. */
export function BuzzySays({ mood = 'wave', children, size = 96 }: { mood?: Mood; children: ReactNode; size?: number }) {
  return (
    <div className="flex items-end gap-3">
      <Buzzy mood={mood} size={size} className="shrink-0" />
      <div className="pop relative mb-4 rounded-2xl rounded-bl-md bg-paper px-4 py-3 text-[15px] leading-relaxed text-ink ring-1 ring-paper-200">
        {children}
      </div>
    </div>
  )
}
