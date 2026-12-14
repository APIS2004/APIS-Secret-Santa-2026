import { useEffect, useState } from 'react'
import { VLink, GIFT_VT } from '../components/transitions'
import { api, exchangeAt, fmtDate, fmtDateTime } from '../api'
import { motion } from 'motion/react'
import { EASE } from '../components/motion'
import { Buzzy, BuzzySays } from '../components/buzzy'
import { ChristmasScene } from '../components/festive'
import { BuzzyStory } from '../components/story'
import { Arrow, Panel, Shell, ctaCls, ghostCls, softCls } from './EmployeePages'

export interface PublicEvent {
  name: string
  event_date: string | null
  registration_start: string | null
  registration_end: string | null
  assignment_release_at: string | null
  gift_budget: string | null
  venue: string | null
  instructions: string | null
  status: string
  registration_open: boolean
  allowed_email_domains: string[]
  departments: string[]
  locations: string[]
  require_email_verification: boolean
  require_master_match: boolean
  event_time: string | null
  released_at: string | null
  registration_url: string
}

export function usePublicEvent() {
  const [event, setEvent] = useState<PublicEvent | null | undefined>(undefined)
  useEffect(() => {
    api<{ event: PublicEvent | null }>('/public/event').then((r) => setEvent(r.event)).catch(() => setEvent(null))
  }, [])
  return event
}

/** When the gift exchange starts (IST). Every countdown and date on the employee pages uses this. */
export const exchangeStart = (e: { event_date: string | null; event_time?: string | null } | null | undefined) => exchangeAt(e?.event_date, e?.event_time)

const STEP_ICONS = [
  'M5 12l5 5L20 7',
  'M16 3h5v5M4 20 21 3M21 16v5h-5M15 15l6 6M4 4l5 5',
  'M20 12v9H4v-9M2 7h20v5H2zM12 22V7M12 7c-2-5-7-4-5-1M12 7c2-5 7-4 5-1',
  'M12 3l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.4 6.8 19.1l1-5.8L3.5 9.2l5.9-.9z',
]

/** The four moments of the event, used on the welcome page and the personal page. */
type TimelineEvent = { registration_end: string | null; assignment_release_at: string | null; released_at?: string | null; event_date: string | null; event_time?: string | null }

export function Timeline({ event, current }: { event: TimelineEvent; current?: number }) {
  // Once the draw is out, show when it actually happened (HR may release before the planned time).
  const draw = event.released_at ? `Done ${fmtDateTime(event.released_at)}` : event.assignment_release_at ? fmtDateTime(event.assignment_release_at) : 'Done fairly, at random'
  const exchange = event.event_date ? [fmtDate(event.event_date), event.event_time].filter((x) => x && x !== '-').join(', ') : 'Christmas'
  const steps = [
    { t: 'Join', d: event.registration_end ? `Open until ${fmtDateTime(event.registration_end)}` : 'Register with your employee ID' },
    { t: 'The draw', d: draw },
    { t: 'Golden Gift', d: 'Open your page to see who you are buying for' },
    { t: 'Gift exchange', d: exchange },
  ]
  const fill = current === undefined ? 0 : Math.min(1, current / (steps.length - 1))
  return (
    <ol className="relative grid gap-6 sm:grid-cols-4 sm:gap-4">
      <span className="absolute left-[10%] right-[10%] top-7 hidden h-[3px] rounded-full bg-paper-200 sm:block" aria-hidden="true">
        <motion.span className="block h-full origin-left rounded-full bg-navy-600" initial={{ scaleX: 0 }} whileInView={{ scaleX: fill }} viewport={{ once: true }} transition={{ duration: 1.2, ease: EASE, delay: .2 }} />
      </span>
      {steps.map((s, i) => {
        const done = current !== undefined && i < current
        const now = current === i
        return (
          <motion.li key={s.t} className="relative flex gap-4 sm:block sm:text-center"
            initial={{ opacity: 0, y: 16 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true }} transition={{ duration: .5, delay: i * .1, ease: EASE }}>
            <span className={`relative z-10 grid h-14 w-14 shrink-0 place-items-center rounded-full ring-[6px] ring-white transition sm:mx-auto ${done ? 'bg-navy-600 text-white' : now ? 'bg-holly-600 text-white shadow-[0_0_0_10px_rgba(200,16,46,.12)]' : 'bg-paper text-navy-700'}`} aria-hidden="true">
              <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d={done ? STEP_ICONS[0] : STEP_ICONS[i]} /></svg>
            </span>
            <div>
              <p className="mt-1 text-[17px] font-semibold text-ink sm:mt-4">{s.t}{now && <span className="sr-only"> (you are here)</span>}</p>
              <p className="mt-1 text-sm leading-relaxed text-muted">{s.d}</p>
            </div>
          </motion.li>
        )
      })}
    </ol>
  )
}

export const RULES = [
  { t: 'Keep it secret', d: 'Do not tell anyone who you are buying for, not even after the draw. The fun is in the surprise.', icon: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM3 3l18 18' },
  { t: 'Stay within the budget', d: 'Thoughtful beats expensive. Stick to the amount HR has set.', icon: 'M6 3h12M6 8h12M6 3c6 0 6 10 0 10h3l7 8' },
  { t: 'Wrap and label it', d: "Wrap your gift and write your colleague's name on it, not yours.", icon: 'M20 12v9H4v-9M2 7h20v5H2zM12 22V7' },
  { t: 'Drop it in time', d: 'Bring your gift to the collection point before the exchange so nobody is left out.', icon: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7v5l3 2' },
  { t: 'Be kind', d: 'Respect the "please avoid" notes. No gag gifts that could embarrass anyone.', icon: 'M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1-1.1a5.5 5.5 0 0 0-7.8 7.8L12 21l8.8-8.6a5.5 5.5 0 0 0 0-7.8z' },
]

export function RuleIcon({ d }: { d: string }) {
  return (
    <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-navy-50 text-navy-700" aria-hidden="true">
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d={d} /></svg>
    </span>
  )
}

const reveal = { initial: { opacity: 0, y: 24 }, whileInView: { opacity: 1, y: 0 }, viewport: { once: true, margin: '-60px' }, transition: { duration: .6, ease: EASE } }

export default function Welcome() {
  const event = usePublicEvent()
  const open = event?.registration_open
  const facts = event ? [['Gift exchange', fmtDate(event.event_date)], ['Budget', event.gift_budget], ['Venue', event.venue]].filter(([, v]) => v && v !== '-') : []

  return (
    <Shell wide hero={<div style={GIFT_VT}><ChristmasScene /></div>} countdownTo={exchangeStart(event)}
      kicker={event ? (open ? (event.registration_end ? `Registration is open until ${fmtDate(event.registration_end)}` : 'Registration is open') : 'Registration is closed') : undefined}
      lead="Draw a colleague's name, find them something thoughtful, and swap gifts at the Head Office Christmas exchange. It takes two minutes to join."
      actions={event && (
        <>
          {open && <VLink to="/register" className={ctaCls}>Join Secret Santa <Arrow /></VLink>}
          <VLink to="/santa" className={ghostCls}>Open my page</VLink>
        </>
      )}>
      <div className="space-y-8">
        <Panel className="overflow-hidden">
          <div className="grid items-center gap-8 md:grid-cols-[1fr_auto]">
            <div>
              {event === undefined ? (
                <div className="space-y-3"><div className="skeleton h-8 w-2/3 rounded-lg" /><div className="skeleton h-4 w-full rounded" /><div className="skeleton h-4 w-4/5 rounded" /></div>
              ) : event === null ? (
                <>
                  <h2 className="font-display text-4xl text-ink">The workshop is getting ready</h2>
                  <p className="mt-3 text-lg text-muted">Registration has not opened yet. HR will email everyone when it does.</p>
                </>
              ) : (
                <>
                  <h2 className="font-display text-4xl text-ink sm:text-5xl">{open ? 'Join in two minutes' : 'The draw is under way'}</h2>
                  <p className="mt-4 max-w-xl text-lg leading-relaxed text-muted">
                    {open ? 'Enter your employee ID, check your details, add a few gift hints and accept the rules. That is all.'
                      : 'Registered already? Open your personal page to see your status and, after the draw, your Golden Gift.'}
                  </p>
                  {facts.length > 0 && (
                    <dl className="mt-7 grid gap-3 sm:grid-cols-3">
                      {facts.map(([k, v], i) => (
                        <motion.div key={k} className="rounded-2xl bg-paper p-4" initial={{ opacity: 0, y: 10 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true }} transition={{ delay: .1 + i * .08 }}>
                          <dt className="text-[13px] text-muted">{k}</dt><dd className="mt-0.5 text-lg font-semibold text-ink">{v}</dd>
                        </motion.div>
                      ))}
                    </dl>
                  )}
                  <div className="mt-7 flex flex-wrap gap-3">
                    {open && <VLink to="/register" className={ctaCls}>Join Secret Santa <Arrow /></VLink>}
                    <VLink to="/santa" className={softCls}>Open my page</VLink>
                  </div>
                </>
              )}
            </div>
            <Buzzy mood={open ? 'wave' : 'wait'} size={160} className="mx-auto hidden md:block" enter />
          </div>
        </Panel>

        <motion.div {...reveal}><BuzzyStory /></motion.div>

        {event && (
          <motion.section {...reveal} className="rounded-3xl bg-white p-6 ring-1 ring-paper-200 sm:p-9">
            <h3 className="font-display text-4xl text-ink">How it works</h3>
            <p className="mt-2 text-muted">Four steps from now to Christmas.</p>
            <div className="mt-9"><Timeline event={event} current={open ? 0 : 1} /></div>
            {event.instructions && <p className="mt-8 whitespace-pre-line rounded-2xl bg-paper p-5 leading-relaxed text-ink">{event.instructions}</p>}
          </motion.section>
        )}

        <motion.section {...reveal} className="grid gap-8 rounded-3xl bg-white p-6 ring-1 ring-paper-200 sm:p-9 lg:grid-cols-[1fr_300px] lg:items-start">
          <div>
            <h3 className="font-display text-4xl text-ink">The Secret Santa rules</h3>
            <ul className="mt-6 grid gap-x-8 gap-y-5 sm:grid-cols-2">
              {RULES.map((r, i) => (
                <motion.li key={r.t} className="flex gap-4" initial={{ opacity: 0, x: -12 }} whileInView={{ opacity: 1, x: 0 }} viewport={{ once: true }} transition={{ delay: i * .07, duration: .45 }}>
                  <RuleIcon d={r.icon} />
                  <span><strong className="block text-ink">{r.t}</strong><span className="text-[15px] leading-relaxed text-muted">{r.d}</span></span>
                </motion.li>
              ))}
            </ul>
          </div>
          <div className="rounded-2xl bg-navy-50 p-5">
            <BuzzySays mood="shush" size={84}>Psst. The draw is random and nobody, not even HR, picks who you get.</BuzzySays>
          </div>
        </motion.section>
      </div>
    </Shell>
  )
}
