import { Link } from 'react-router'
import { api, fmtDate, fmtDateTime } from '../api'
import { Alert, Badge, Card, Empty, PageHeader, Spinner, Stat } from '../components/ui'
import { useLoad, usePoll } from '../hooks'
import type { Dashboard as D, RegistrationRow } from '../types'
import { useAdmin } from './AdminContext'

const STEPS: { status: string; label: string; next: string; to: string }[] = [
  { status: 'DRAFT', label: 'Draft', next: 'Review event settings and approve the event.', to: '/admin/event' },
  { status: 'APPROVED', label: 'Approved', next: 'Set the dates and arm automation, then share the registration link.', to: '/admin/event' },
  { status: 'REGISTRATION_OPEN', label: 'Registration open', next: 'Share the registration link and watch sign-ups live.', to: '/admin/registrations' },
  { status: 'REGISTRATION_CLOSED', label: 'Registration closed', next: 'Validate and approve the participant list.', to: '/admin/participants' },
  { status: 'PARTICIPANTS_APPROVED', label: 'Participants approved', next: 'Generate assignments.', to: '/admin/assignments' },
  { status: 'ASSIGNMENTS_GENERATED', label: 'Assignments generated', next: 'Review validation, approve, then release.', to: '/admin/assignments' },
  { status: 'ASSIGNMENTS_RELEASED', label: 'Released', next: 'Monitor email delivery and schedule reminders.', to: '/admin/emails' },
  { status: 'EVENT_COMPLETED', label: 'Completed', next: 'Review feedback and the final report.', to: '/admin/feedback' },
]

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
  const idx = STEPS.findIndex((s) => s.status === ev.status)
  const step = STEPS[idx]
  const maxDept = Math.max(1, ...data.departments.map((d) => d.eligible))

  return (
    <>
      <PageHeader title="Dashboard" subtitle={`${ev.name} · Gift exchange ${fmtDate(ev.event_date)}`} />

      {(!ev.automation_enabled && ['DRAFT', 'APPROVED', 'REGISTRATION_OPEN'].includes(ev.status)) && (
        <Setup items={[
          { label: 'Create the event', done: true },
          { label: 'Approve it', hint: 'Event Settings, Lifecycle.', done: ev.status !== 'DRAFT', to: '/admin/event' },
          { label: 'Fix the schedule', hint: ev.schedule_problems.join(' ') || 'All dates are in order.', done: ev.schedule_problems.length === 0, to: '/admin/event' },
          { label: 'Arm automation', hint: 'Then every step runs on its date.', done: ev.automation_enabled, to: '/admin/event' },
        ]} />
      )}
      {ev.automation_error && <div className="mb-6"><Alert tone="error">Automation stopped: {ev.automation_error} <Link to="/admin/event" className="font-semibold underline">Fix and re-arm</Link></Alert></div>}

      <Card className="mb-6">
        <ol className="flex flex-wrap gap-y-3">
          {STEPS.map((s, i) => (
            <li key={s.status} className="flex items-center">
              <span className={`flex h-7 w-7 items-center justify-center rounded-full text-xs font-bold ${i < idx ? 'bg-pine-600 text-white' : i === idx ? 'bg-navy-700 text-white' : 'bg-slate-200 text-slate-500'}`}>{i < idx ? '✓' : i + 1}</span>
              <span className={`ml-2 mr-4 text-xs ${i === idx ? 'font-semibold text-navy-800' : 'text-slate-500'}`}>{s.label}</span>
            </li>
          ))}
        </ol>
        {step && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg bg-navy-50 px-4 py-3 text-sm">
            <span><strong>Next:</strong> {step.next}</span>
            <Link to={step.to} className="font-medium text-navy-700 underline decoration-dotted underline-offset-4">Go</Link>
          </div>
        )}
      </Card>

      <div className="mb-6 grid gap-6 lg:grid-cols-[1fr_380px]">
        <NextUp ev={ev} />
        <RecentSignups eventId={ev.id} />
      </div>

      <div className="mb-6 grid grid-cols-2 gap-4 md:grid-cols-4 xl:grid-cols-7">
        <Stat label="Eligible" value={data.eligible} hint={`${data.employees_total} in master`} />
        <Stat label="Invited" value={data.invited} />
        <Stat label="Registered" value={data.registered} tone="green" hint={`${data.participation_rate}% participation`} />
        <Stat label="Pending" value={data.pending} tone="orange" />
        <Stat label="Withdrawn" value={data.withdrawn} />
        <Stat label="Emails accepted" value={data.emails.accepted} tone="green" hint={`${data.emails.acceptance_rate}% of ${data.emails.submitted}`} />
        <Stat label="Email failures" value={data.emails.failed} tone={data.emails.failed ? 'red' : 'navy'} hint={`${data.emails.pending} queued`} />
      </div>

      <div className="grid gap-6 xl:grid-cols-2">
        <Card title="Department participation">
          {data.departments.length === 0 ? <Empty>No eligible employees.</Empty> : (
            <div className="space-y-3">
              {data.departments.map((d) => (
                <div key={d.department}>
                  <div className="mb-1 flex justify-between text-xs"><span className="font-medium">{d.department}</span><span className="text-slate-500">{d.registered} / {d.eligible}</span></div>
                  <div className="h-2.5 rounded-full bg-slate-100" style={{ width: `${(d.eligible / maxDept) * 100}%` }}>
                    <div className="h-2.5 rounded-full bg-pine-600" style={{ width: `${d.eligible ? (d.registered / d.eligible) * 100 : 0}%` }} />
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
        <Card title="Assignments & email">
          <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
            <dt className="text-slate-500">Approved participants</dt><dd className="font-medium">{data.approved_participants}</dd>
            <dt className="text-slate-500">Assignment version</dt><dd className="font-medium">{data.assignments.version || '-'}</dd>
            <dt className="text-slate-500">Mapping validation</dt>
            <dd className="font-medium">{data.assignments.version ? (data.assignments.valid ? <span className="text-pine-600">Valid ({data.assignments.count})</span> : <span className="text-holly-600">Problems</span>) : '-'}</dd>
            <dt className="text-slate-500">Released</dt><dd className="font-medium">{fmtDateTime(ev.released_at)}</dd>
            <dt className="text-slate-500">Registration closes</dt><dd className="font-medium">{fmtDateTime(ev.registration_end)}</dd>
            <dt className="text-slate-500">Feedback responses</dt><dd className="font-medium">{data.feedback.responses}{data.feedback.average_rating ? ` (avg ${data.feedback.average_rating}/5)` : ''}</dd>
          </dl>
          <p className="mt-4 text-xs text-slate-500">"Accepted" means the mail server accepted the message. It does not confirm inbox delivery.</p>
        </Card>
        {data.registration_trend.length > 0 && (
          <Card title="Registrations per day" className="xl:col-span-2">
            <div className="flex h-32 items-end gap-2">
              {data.registration_trend.map((t) => {
                const max = Math.max(...data.registration_trend.map((x) => x.count))
                return (
                  <div key={t.date} className="flex flex-1 flex-col items-center gap-1">
                    <span className="text-xs text-slate-600">{t.count}</span>
                    <div className="w-full max-w-12 rounded-t bg-navy-600" style={{ height: `${(t.count / max) * 90}px` }} />
                    <span className="text-[10px] text-slate-500">{t.date.slice(5)}</span>
                  </div>
                )
              })}
            </div>
          </Card>
        )}
      </div>
    </>
  )
}

function Setup({ items }: { items: { label: string; hint?: string; done: boolean; to?: string }[] }) {
  const next = items.findIndex((i) => !i.done)
  return (
    <section className="honeycomb relative mb-6 overflow-hidden rounded-2xl border border-honey-300 bg-honey-50 p-5 sm:p-6">
      <div className="mb-4 flex items-center justify-between">
        <h2 className="font-display text-xl font-semibold text-navy-900">Get Secret Santa running</h2>
        <span className="text-sm font-semibold text-honey-800">{items.filter((i) => i.done).length} of {items.length} done</span>
      </div>
      <ol className="grid gap-3 md:grid-cols-4">
        {items.map((it, i) => (
          <li key={it.label} className={`rounded-xl border bg-white p-4 transition ${i === next ? 'border-honey-500 shadow-[0_10px_24px_-16px_rgba(122,83,0,.6)]' : 'border-paper-200'}`}>
            <div className="flex items-center gap-2">
              <span className={`grid h-6 w-6 place-items-center rounded-full text-[11px] font-bold ${it.done ? 'bg-pine-600 text-white' : i === next ? 'bg-honey-500 text-navy-900' : 'bg-paper-200 text-slate-500'}`}>{it.done ? '✓' : i + 1}</span>
              <span className={`text-sm font-semibold ${it.done ? 'text-slate-500 line-through decoration-slate-300' : 'text-navy-900'}`}>{it.label}</span>
            </div>
            {it.hint && !it.done && <p className="mt-2 text-xs leading-relaxed text-slate-600">{it.hint}</p>}
            {it.to && i === next && <Link to={it.to} className="mt-3 inline-block text-xs font-semibold text-navy-700 underline decoration-dotted underline-offset-4">Do this now</Link>}
          </li>
        ))}
      </ol>
    </section>
  )
}

function NextUp({ ev }: { ev: NonNullable<D['event']> }) {
  const next = ev.automation_plan.find((p) => p.state === 'scheduled')
  const done = ev.automation_plan.filter((p) => ['done', 'skipped'].includes(p.state)).length
  return (
    <section className="relative overflow-hidden rounded-2xl bg-navy-900 p-6 text-white">
      <div className="honeycomb absolute inset-0 opacity-70" />
      <div className="relative">
        <div className="flex items-center justify-between">
          <p className="text-xs font-semibold uppercase tracking-[0.22em] text-honey-300">Control centre</p>
          <span className={`inline-flex items-center gap-2 rounded-full px-3 py-1 text-xs font-semibold ${ev.automation_enabled ? 'bg-pine-600/90' : 'bg-white/10'}`}>
            <span className={`h-2 w-2 rounded-full ${ev.automation_enabled ? 'live-dot bg-white' : 'bg-navy-300'}`} />
            {ev.automation_enabled ? 'Automation running' : 'Automation off'}
          </span>
        </div>
        {next ? (
          <>
            <p className="mt-4 text-sm text-navy-100">Next automatic step</p>
            <p className="font-display mt-1 text-2xl font-semibold">{next.label}</p>
            <p className="mt-1 text-honey-300">{next.at_ist}</p>
          </>
        ) : (
          <p className="font-display mt-4 text-2xl font-semibold">{ev.status === 'EVENT_COMPLETED' ? 'All done. Merry Christmas!' : 'No step scheduled'}</p>
        )}
        <div className="mt-5 h-1.5 overflow-hidden rounded-full bg-white/10">
          <div className="h-full rounded-full bg-honey-500 transition-[width] duration-700" style={{ width: `${(done / Math.max(1, ev.automation_plan.length)) * 100}%` }} />
        </div>
        <p className="mt-2 text-xs text-navy-300">{done} of {ev.automation_plan.length} steps complete</p>
        <div className="mt-5 flex flex-wrap gap-2 text-sm">
          <Link to="/admin/event" className="rounded-lg bg-white/10 px-3 py-1.5 font-semibold hover:bg-white/20">Schedule</Link>
          <Link to="/admin/registrations" className="rounded-lg bg-white/10 px-3 py-1.5 font-semibold hover:bg-white/20">Registrations</Link>
          <Link to="/admin/emails" className="rounded-lg bg-white/10 px-3 py-1.5 font-semibold hover:bg-white/20">Emails</Link>
          <a href="/admin/poster" target="_blank" rel="noreferrer" className="rounded-lg bg-white/10 px-3 py-1.5 font-semibold hover:bg-white/20">Poster</a>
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
      {items.length === 0 ? <p className="text-sm text-slate-500">Nobody yet. Share the link from Event Settings.</p> : (
        <ul className="space-y-3">
          {items.map((r) => (
            <li key={r.id} className="rise flex items-center gap-3 text-sm">
              <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-honey-100 text-xs font-bold text-honey-800">{r.name.split(' ').map((p) => p[0]).slice(0, 2).join('')}</span>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-semibold text-navy-900">{r.name}</span>
                <span className="text-xs text-slate-500">{r.department} · {fmtDateTime(r.registered_at)}</span>
              </span>
              {r.email_verified ? <Badge tone="green">Confirmed</Badge> : <Badge tone="orange">Waiting</Badge>}
            </li>
          ))}
        </ul>
      )}
    </Card>
  )
}
