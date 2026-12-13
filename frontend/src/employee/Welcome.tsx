import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { api, fmtDate, fmtDateTime } from '../api'
import { Buzzy, BuzzySays } from '../components/buzzy'
import { Panel, Shell } from './EmployeePages'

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
}

export function usePublicEvent() {
  const [event, setEvent] = useState<PublicEvent | null | undefined>(undefined)
  useEffect(() => {
    api<{ event: PublicEvent | null }>('/public/event').then((r) => setEvent(r.event)).catch(() => setEvent(null))
  }, [])
  return event
}

export const istMidnight = (d: string | null) => (d ? `${d}T00:00:00+05:30` : null)

/** The four moments of the event, used on the welcome page and the personal page. */
export function Timeline({ event, current }: { event: PublicEvent | { registration_end: string | null; assignment_release_at: string | null; event_date: string | null }; current?: number }) {
  const steps = [
    { t: 'Join', d: event.registration_end ? `by ${fmtDateTime(event.registration_end)}` : 'Register with your employee ID', icon: '1' },
    { t: 'The draw', d: event.assignment_release_at ? fmtDateTime(event.assignment_release_at) : 'Done fairly, at random', icon: '2' },
    { t: 'Golden Gift', d: 'Open your page to see who you are buying for', icon: '3' },
    { t: 'Gift exchange', d: event.event_date ? fmtDate(event.event_date) : 'Christmas', icon: '4' },
  ]
  return (
    <ol className="grid gap-3 sm:grid-cols-4">
      {steps.map((s, i) => {
        const done = current !== undefined && i < current
        const now = current === i
        return (
          <li key={s.t} className={`relative rounded-2xl border p-4 transition ${now ? 'border-honey-500 bg-honey-50 shadow-[0_10px_30px_-18px_rgba(217,154,0,.8)]' : done ? 'border-pine-600/30 bg-pine-50' : 'border-paper-200 bg-white'}`}>
            <span className={`font-display flex h-8 w-8 items-center justify-center rounded-full text-sm font-semibold ${done ? 'bg-pine-600 text-white' : now ? 'bg-honey-500 text-navy-900' : 'bg-paper-200 text-navy-800'}`} aria-hidden="true">
              {done ? <svg width="14" height="14" viewBox="0 0 14 14"><path d="M3 7.5l2.5 2.5L11 4.5" stroke="currentColor" strokeWidth="2" fill="none" strokeLinecap="round" /></svg> : s.icon}
            </span>
            <p className="mt-3 font-semibold text-navy-900">{s.t}{now && <span className="sr-only"> (you are here)</span>}</p>
            <p className="mt-0.5 text-xs leading-relaxed text-slate-500">{s.d}</p>
          </li>
        )
      })}
    </ol>
  )
}

export const RULES = [
  { t: 'Keep it secret', d: 'Do not tell anyone who you are buying for, not even after the draw. The fun is in the surprise.' },
  { t: 'Stay within the budget', d: 'Thoughtful beats expensive. Stick to the amount HR has set.' },
  { t: 'Wrap and label it', d: "Wrap your gift and write your colleague's name on it, not yours." },
  { t: 'Drop it in time', d: 'Bring your gift to the collection point before the exchange so nobody is left out.' },
  { t: 'Be kind', d: 'Respect the "please avoid" notes. No gag gifts that could embarrass anyone.' },
]

export default function Welcome() {
  const event = usePublicEvent()
  const open = event?.registration_open

  return (
    <Shell wide countdownTo={istMidnight(event?.event_date ?? null)}
      lead="Every gift creates a little magic. Join the Head Office Secret Santa: we draw names at random, you surprise one colleague, and someone surprises you.">
      <div className="space-y-6">
        <Panel className="overflow-hidden">
          <div className="grid items-center gap-6 md:grid-cols-[1fr_auto]">
            <div>
              {event === undefined ? (
                <div className="space-y-3"><div className="skeleton h-7 w-2/3 rounded" /><div className="skeleton h-4 w-full rounded" /></div>
              ) : event === null ? (
                <>
                  <h2 className="font-display text-3xl font-semibold text-navy-900">The workshop is getting ready</h2>
                  <p className="mt-2 text-slate-600">Registration has not opened yet. HR will email everyone when it does.</p>
                </>
              ) : (
                <>
                  <p className="text-xs font-semibold uppercase tracking-[0.22em] text-holly-600">{open ? 'Registration is open' : 'Registration is closed'}</p>
                  <h2 className="font-display mt-1 text-3xl font-semibold text-navy-900 sm:text-4xl">{open ? 'Join in two minutes' : 'The draw is under way'}</h2>
                  <p className="mt-3 max-w-xl leading-relaxed text-slate-600">
                    {open ? 'Enter your employee ID, check your details, add a few gift hints and accept the rules. That is all.'
                      : 'Registered already? Open your personal page to see your status and, after the draw, your Golden Gift.'}
                  </p>
                  <div className="mt-6 flex flex-wrap gap-3">
                    {open && <Link to="/register" className="inline-flex items-center gap-2 rounded-xl bg-holly-600 px-6 py-3 font-semibold text-white shadow-[0_10px_24px_-12px_rgba(179,32,42,.9)] transition hover:bg-holly-700">Join Secret Santa</Link>}
                    <Link to="/santa" className="inline-flex items-center gap-2 rounded-xl border border-paper-200 bg-white px-6 py-3 font-semibold text-navy-800 transition hover:border-honey-300 hover:bg-honey-50">Open my page</Link>
                  </div>
                </>
              )}
            </div>
            <Buzzy mood={open ? 'wave' : 'wait'} size={150} className="mx-auto hidden md:block" />
          </div>
        </Panel>

        {event && (
          <Panel>
            <h3 className="font-display text-2xl font-semibold text-navy-900">How it works</h3>
            <div className="mt-5"><Timeline event={event} /></div>
            <dl className="mt-6 grid gap-3 text-sm sm:grid-cols-3">
              {[['Budget', event.gift_budget], ['Gift exchange', fmtDate(event.event_date)], ['Venue', event.venue]].filter(([, v]) => v && v !== '-').map(([k, v]) => (
                <div key={k} className="rounded-xl border border-paper-200 bg-paper p-4"><dt className="text-xs text-slate-500">{k}</dt><dd className="font-display mt-1 text-lg font-semibold text-navy-900">{v}</dd></div>
              ))}
            </dl>
            {event.instructions && <p className="mt-5 whitespace-pre-line text-sm leading-relaxed text-slate-700">{event.instructions}</p>}
          </Panel>
        )}

        <Panel>
          <div className="grid gap-6 md:grid-cols-[1fr_260px] md:items-start">
            <div>
              <h3 className="font-display text-2xl font-semibold text-navy-900">The Secret Santa rules</h3>
              <ul className="mt-4 space-y-3">
                {RULES.map((r, i) => (
                  <li key={r.t} className="flex gap-3">
                    <span className="font-display mt-0.5 text-lg font-semibold text-honey-600">{i + 1}</span>
                    <span><strong className="text-navy-900">{r.t}.</strong> <span className="text-slate-600">{r.d}</span></span>
                  </li>
                ))}
              </ul>
            </div>
            <BuzzySays mood="shush">Psst. The draw is random and nobody, not even HR, picks who you get.</BuzzySays>
          </div>
        </Panel>
      </div>
    </Shell>
  )
}
