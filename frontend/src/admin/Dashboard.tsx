import { Link } from 'react-router'
import { motion } from 'motion/react'
import { EASE } from '../components/motion'
import { api, fmtDate, fmtDateTime, istToday } from '../api'
import { Alert, Badge, Card, Empty, PageHeader, Spinner, Stat } from '../components/ui'
import { useLoad, usePoll } from '../hooks'
import type { Dashboard as D, RegistrationRow } from '../types'
import { useAdmin } from './AdminContext'

/**
 * The event lifecycle as HR sees it. Most stages are the stored status; "Draw approved" and
 * "Exchange day" are read from the approval and the date, so every screen agrees.
 */
const STEPS: { label: string; next: string; to: string }[] = [
  { label: 'Draft', next: 'Review the event settings and approve the event.', to: '/admin/event' },
  { label: 'Approved', next: 'Open registration (or arm automation to open it on its date), then share the link.', to: '/admin/event' },
  { label: 'Registration open', next: 'Share the registration link and watch sign-ups.', to: '/admin/registrations' },
  { label: 'Registration closed', next: 'Check and approve the participant list.', to: '/admin/participants' },
  { label: 'Participants approved', next: 'Generate the draw.', to: '/admin/assignments' },
  { label: 'Draw generated', next: 'A second HR admin reviews and approves the draw.', to: '/admin/assignments' },
  { label: 'Draw approved', next: 'Release the draw: each participant gets one private email.', to: '/admin/assignments' },
  { label: 'Released', next: 'Watch email delivery and collect gifts at the desk.', to: '/admin/gifts' },
  { label: 'Exchange day', next: 'Run the exchange, open the Santa reveal, then mark the event completed.', to: '/admin/gifts' },
  { label: 'Completed', next: 'Read the feedback and close the year.', to: '/admin/feedback' },
]

export function stageIndex(ev: { status: string; assignments_approved_at: string | null; event_date: string | null }) {
  switch (ev.status) {
    case 'DRAFT': return 0
    case 'APPROVED': return 1
    case 'REGISTRATION_OPEN': return 2
    case 'REGISTRATION_CLOSED': return 3
    case 'PARTICIPANTS_APPROVED': return 4
    case 'ASSIGNMENTS_GENERATED': return ev.assignments_approved_at ? 6 : 5
    case 'ASSIGNMENTS_RELEASED': return ev.event_date && ev.event_date <= istToday() ? 8 : 7
    default: return 9
  }
}

export default function Dashboard() {
  const { event } = useAdmin()
  const { data, loading, error, reload } = useLoad(() => api<D>(`/reports/dashboard${event ? `?event_id=${event.id}` : ''}`), [event?.id, event?.status])
  usePoll(reload, 15000)

  if (loading && !data) return <Spinner />
  if (error) return <Alert tone="error">{error}</Alert>
  if (!data) return null
  if (!data.event)
    return (
      <>
        <PageHeader title="Welcome" subtitle="Four steps and the system runs the rest of Secret Santa for you." />
        <Setup items={[
          { label: 'Create the event', hint: 'Dates for 2026 are filled in already; add the budget and venue.', done: false, to: '/admin/event' },
          { label: 'Approve it', hint: 'Confirms the details are final.', done: false },
          { label: 'Arm automation', hint: 'Registration opens and closes, matches and reminders go out on their dates.', done: false },
          { label: 'Share the link', hint: 'Copy the announcement, or print the QR poster for the notice board.', done: false },
        ]} />
      </>
    )

  const ev = data.event
  const idx = stageIndex(ev)
  const step = idx < STEPS.length - 1 || ev.status === 'EVENT_COMPLETED' ? STEPS[idx] : undefined
  const maxDept = Math.max(1, ...data.departments.map((d) => d.eligible))

  return (
    <>
      <PageHeader title="Dashboard" subtitle={`${ev.name}. Gift exchange ${fmtDate(ev.event_date)}`} />

      {(!ev.automation_enabled && ['DRAFT', 'APPROVED', 'REGISTRATION_OPEN'].includes(ev.status)) && (
        <Setup items={[
          { label: 'Create the event', done: true },
          { label: 'Approve it', hint: 'Event Settings, Lifecycle.', done: ev.status !== 'DRAFT', to: '/admin/event' },
          { label: 'Fix the schedule', hint: ev.schedule_problems.join(' ') || 'All dates are in order.', done: ev.schedule_problems.length === 0, to: '/admin/event' },
          { label: 'Arm automation', hint: 'Then every step runs on its date.', done: ev.automation_enabled, to: '/admin/event' },
        ]} />
      )}
      {ev.automation_error && <div className="mb-6"><Alert tone="error">Automation stopped: {ev.automation_error} <Link to="/admin/event" className="font-semibold underline">Fix and re-arm</Link></Alert></div>}

      <div data-tour="next"><Card className="mb-6">
        <div className="mb-4 flex items-baseline justify-between gap-3">
          <h2 className="text-base font-semibold text-ink">Event progress</h2>
          <span className="text-sm text-muted">Stage {idx + 1} of {STEPS.length}</span>
        </div>
        <div className="relative h-2 overflow-hidden rounded-full bg-paper-200">
          <motion.div className="absolute inset-y-0 left-0 rounded-full bg-navy-600" initial={{ width: 0 }} animate={{ width: `${((idx + 1) / STEPS.length) * 100}%` }} transition={{ duration: 1, ease: EASE }} />
        </div>
        <ol className="mt-4 grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-5">
          {STEPS.map((s, i) => (
            <li key={s.label} className={`flex items-center gap-2 text-[13px] ${i === idx ? 'font-semibold text-ink' : i < idx ? 'text-pine-700' : 'text-slate-400'}`}>
              <span className={`grid h-5 w-5 shrink-0 place-items-center rounded-full text-[10px] font-bold ${i < idx ? 'bg-pine-600 text-white' : i === idx ? 'bg-holly-600 text-white' : 'bg-paper-200 text-muted'}`}>
                {i < idx ? <svg width="10" height="10" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" stroke="currentColor" strokeWidth="3.5" fill="none" strokeLinecap="round" /></svg> : i + 1}
              </span>
              {s.label}
            </li>
          ))}
        </ol>
        {/* The control centre already shows the HR step unless an automatic step is coming up; never say it twice. */}
        {step && ev.automation_enabled && ev.automation_plan.some((p) => p.state === 'scheduled') && (
          <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-navy-50 px-4 py-3 text-[15px]">
            <span><strong className="text-ink">Next:</strong> <span className="text-ink/80">{step.next}</span></span>
            <Link to={step.to} className="group inline-flex min-h-9 items-center gap-1.5 rounded-full bg-navy-900 px-4 text-sm font-semibold text-white transition hover:bg-navy-800">Go <span aria-hidden="true" className="transition-transform group-hover:translate-x-0.5">&rarr;</span></Link>
          </div>
        )}
      </Card></div>

      <div className="mb-6 grid grid-cols-1 gap-6 lg:grid-cols-[1fr_380px]">
        <NextUp ev={ev} manualNext={step} />
        <RecentSignups eventId={ev.id} />
      </div>

      <div className="mb-6 grid grid-cols-2 gap-4 md:grid-cols-4 2xl:grid-cols-7">
        <Stat label="Eligible" value={data.eligible} hint={`${data.employees_total} in master`} />
        <Stat label="Invited" value={data.invited} />
        <Stat label="Registered" value={data.registered} tone="green" hint={`${data.participation_rate}% participation`} />
        <Stat label="Pending" value={data.pending} tone="orange" />
        <Stat label="Withdrawn" value={data.withdrawn} />
        <Stat label="Emails accepted" value={data.emails.accepted} tone="green" hint={`${data.emails.acceptance_rate}% of ${data.emails.submitted}`} />
        <Stat label="Email failures" value={data.emails.failed} tone={data.emails.failed ? 'red' : 'navy'} hint={`${data.emails.pending} queued`} />
      </div>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        <Card title="Department participation">
          {data.departments.length === 0 ? <Empty>No eligible employees.</Empty> : (
            <div className="space-y-4">
              {data.departments.map((d, i) => (
                <div key={d.department}>
                  <div className="mb-1.5 flex justify-between text-sm"><span className="font-medium text-ink">{d.department}</span><span className="tabular-nums text-muted">{d.registered} of {d.eligible}</span></div>
                  <div className="h-2.5 rounded-full bg-paper-200" style={{ width: `${(d.eligible / maxDept) * 100}%` }}>
                    <motion.div className="h-2.5 rounded-full bg-navy-600" initial={{ width: 0 }} animate={{ width: `${d.eligible ? (d.registered / d.eligible) * 100 : 0}%` }} transition={{ duration: .9, delay: .1 + i * .05, ease: EASE }} />
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
        <Card title="Assignments & email">
          <dl className="grid grid-cols-2 gap-x-4 gap-y-3.5 text-[14.5px] [&>dd]:font-semibold [&>dd]:text-ink">
            <dt className="text-muted">Approved participants</dt><dd className="font-medium">{data.approved_participants}</dd>
            <dt className="text-muted">Assignment version</dt><dd className="font-medium">{data.assignments.version || '-'}</dd>
            <dt className="text-muted">Mapping validation</dt>
            <dd className="font-medium">{data.assignments.version ? (data.assignments.valid ? <span className="text-pine-600">Valid ({data.assignments.count})</span> : <span className="text-holly-600">Problems</span>) : '-'}</dd>
            <dt className="text-muted">Released</dt><dd className="font-medium">{fmtDateTime(ev.released_at)}</dd>
            <dt className="text-muted">Registration closes</dt><dd className="font-medium">{fmtDateTime(ev.registration_end)}</dd>
            <dt className="text-muted">Feedback responses</dt><dd className="font-medium">{data.feedback.responses}{data.feedback.average_rating ? ` (avg ${data.feedback.average_rating}/5)` : ''}</dd>
          </dl>
          <p className="mt-5 rounded-xl bg-paper px-4 py-3 text-[13px] text-muted">"Accepted" means the mail server accepted the message. It does not confirm inbox delivery.</p>
        </Card>
        {data.registration_trend.length > 0 && (
          <Card title="Registrations per day" className="xl:col-span-2">
            <div className="flex h-44 items-end gap-2 border-b border-paper-200 pb-0">
              {data.registration_trend.map((t, i) => {
                const max = Math.max(...data.registration_trend.map((x) => x.count))
                const last = i === data.registration_trend.length - 1
                return (
                  <div key={t.date} className="group flex h-full flex-1 flex-col items-center justify-end gap-1.5">
                    <span className="text-xs font-semibold tabular-nums text-ink opacity-70 transition group-hover:opacity-100">{t.count}</span>
                    <motion.div className={`w-full max-w-12 rounded-t-lg ${last ? 'bg-holly-600' : 'bg-navy-600 group-hover:bg-navy-700'}`}
                      initial={{ height: 0 }} animate={{ height: `${(t.count / max) * 120}px` }} transition={{ duration: .8, delay: i * .04, ease: EASE }} />
                  </div>
                )
              })}
            </div>
            <div className="mt-2 flex gap-2">{data.registration_trend.map((t) => <span key={t.date} className="flex-1 text-center text-[11px] text-muted">{fmtDate(t.date).split(' ').slice(0, 2).join(' ')}</span>)}</div>
          </Card>
        )}
      </div>
    </>
  )
}

function Setup({ items }: { items: { label: string; hint?: string; done: boolean; to?: string }[] }) {
  const next = items.findIndex((i) => !i.done)
  return (
    <section className="mb-6 rounded-2xl bg-white p-5 ring-1 ring-paper-200 sm:p-6">
      <div className="mb-4 flex items-center justify-between gap-3">
        <h2 className="text-lg font-semibold text-ink">Get Secret Santa running</h2>
        <span className="rounded-full bg-paper px-3 py-1 text-sm font-semibold text-ink">{items.filter((i) => i.done).length} of {items.length} done</span>
      </div>
      <ol className="grid grid-cols-1 gap-3 md:grid-cols-4">
        {items.map((it, i) => (
          <motion.li key={it.label} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * .07 }}
            className={`rounded-xl p-4 ring-1 transition ${i === next ? 'bg-holly-50/60 ring-holly-600/30' : it.done ? 'bg-pine-50/60 ring-pine-600/15' : 'bg-white ring-paper-200'}`}>
            <div className="flex items-center gap-2.5">
              <span className={`grid h-7 w-7 shrink-0 place-items-center rounded-full text-xs font-bold ${it.done ? 'bg-pine-600 text-white' : i === next ? 'bg-holly-600 text-white' : 'bg-paper-200 text-muted'}`}>
                {it.done ? <svg width="12" height="12" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" stroke="currentColor" strokeWidth="3.5" fill="none" strokeLinecap="round" /></svg> : i + 1}
              </span>
              <span className={`text-[15px] font-semibold ${it.done ? 'text-muted' : 'text-ink'}`}>{it.label}</span>
            </div>
            {it.hint && !it.done && <p className="mt-2 text-[13px] leading-relaxed text-muted">{it.hint}</p>}
            {it.to && i === next && <Link to={it.to} className="group mt-3 inline-flex items-center gap-1 text-sm font-semibold text-holly-700">Do this now <span aria-hidden="true" className="transition-transform group-hover:translate-x-0.5">&rarr;</span></Link>}
          </motion.li>
        ))}
      </ol>
    </section>
  )
}

function NextUp({ ev, manualNext }: { ev: NonNullable<D['event']>; manualNext?: { label: string; next: string; to: string } }) {
  const armed = ev.automation_enabled
  const finished = ['EVENT_COMPLETED', 'ARCHIVED'].includes(ev.status)
  // Only a step that will really run by itself is shown as "next automatic step".
  const next = armed && !finished ? ev.automation_plan.find((p) => p.state === 'scheduled') : undefined
  const counted = ev.automation_plan.filter((p) => ['done', 'skipped', 'manual', 'passed'].includes(p.state)).length
  return (
    <section className="night relative overflow-hidden rounded-2xl p-6 text-white">
      <div className="relative">
        <div className="flex items-center justify-between gap-3">
          <p className="text-[15px] font-semibold text-white">Control centre</p>
          <span className={`inline-flex items-center gap-2 rounded-full px-3 py-1 text-xs font-semibold ring-1 ring-white/15 ${armed ? 'bg-white/10' : 'bg-white/5 text-white/70'}`}>
            <span className={`h-2 w-2 rounded-full ${armed ? 'live-dot bg-[#5ee19a]' : 'bg-white/40'}`} />
            {armed ? 'Automation running' : 'Automation off'}
          </span>
        </div>
        {finished ? (
          <p className="font-display mt-5 text-[34px]">All done. Merry Christmas!</p>
        ) : next ? (
          <>
            <p className="mt-5 text-sm text-white/65">Next automatic step</p>
            <p className="font-display mt-1 text-[34px]">{next.label}</p>
            <p className="mt-1 font-semibold text-honey-300">{next.at_ist}</p>
          </>
        ) : manualNext ? (
          <>
            <p className="mt-5 text-sm text-white/65">{armed ? 'Waiting for HR' : 'Next step for HR'}</p>
            <p className="font-display mt-1 text-[30px] leading-tight">{manualNext.next}</p>
            <Link to={manualNext.to} className="group mt-3 inline-flex items-center gap-1.5 font-semibold text-honey-300">Go there <span aria-hidden="true" className="transition-transform group-hover:translate-x-0.5">&rarr;</span></Link>
          </>
        ) : null}
        <div className="mt-5 h-1.5 overflow-hidden rounded-full bg-white/10">
          <motion.div className="h-full rounded-full bg-honey-400" initial={{ width: 0 }} animate={{ width: `${(counted / Math.max(1, ev.automation_plan.length)) * 100}%` }} transition={{ duration: 1, ease: EASE }} />
        </div>
        <p className="mt-2 text-xs text-white/60">{counted} of {ev.automation_plan.length} scheduled steps behind us</p>
        <div className="mt-5 flex flex-wrap gap-2 text-sm">
          <Link to="/admin/event" className="inline-flex min-h-9 items-center rounded-full bg-white/10 px-4 font-semibold ring-1 ring-white/10 transition hover:bg-white/20">Schedule</Link>
          <Link to="/admin/registrations" className="inline-flex min-h-9 items-center rounded-full bg-white/10 px-4 font-semibold ring-1 ring-white/10 transition hover:bg-white/20">Registrations</Link>
          <Link to="/admin/emails" className="inline-flex min-h-9 items-center rounded-full bg-white/10 px-4 font-semibold ring-1 ring-white/10 transition hover:bg-white/20">Emails</Link>
          <a href="/admin/poster" target="_blank" rel="noreferrer" className="inline-flex min-h-9 items-center rounded-full bg-white/10 px-4 font-semibold ring-1 ring-white/10 transition hover:bg-white/20">Poster</a>
        </div>
      </div>
    </section>
  )
}

function RecentSignups({ eventId }: { eventId: number }) {
  const { data, reload } = useLoad(() => api<{ items: RegistrationRow[] }>(`/events/${eventId}/registrations`), [eventId])
  usePoll(reload, 10000)
  const items = (data?.items ?? []).filter((r) => r.registered_at).sort((a, b) => (b.registered_at ?? '').localeCompare(a.registered_at ?? '')).slice(0, 6)
  return (
    <Card title={<span className="flex items-center gap-2">Latest sign-ups <span className="live-dot h-2 w-2 rounded-full bg-pine-600" /></span>}>
      {items.length === 0 ? <p className="text-sm text-muted">Nobody yet. Share the link from Event Settings.</p> : (
        <ul className="space-y-3">
          {items.map((r) => (
            <motion.li key={r.id} layout initial={{ opacity: 0, x: 12 }} animate={{ opacity: 1, x: 0 }} className="flex items-center gap-3 text-sm">
              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-navy-50 text-xs font-bold text-navy-700">{r.name.split(' ').map((p) => p[0]).slice(0, 2).join('')}</span>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-semibold text-ink">{r.name}</span>
                <span className="text-xs text-muted">{r.department}, {fmtDateTime(r.registered_at)}</span>
              </span>
              {r.email_verified ? <Badge tone="green">Confirmed</Badge> : <Badge tone="orange">Waiting</Badge>}
            </motion.li>
          ))}
        </ul>
      )}
    </Card>
  )
}
