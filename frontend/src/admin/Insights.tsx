import { api } from '../api'
import { Card, Empty, PageHeader, Spinner, Stat } from '../components/ui'
import { useLoad } from '../hooks'
import { useAdmin } from './AdminContext'

interface Row { label: string; count: number; pct: number }
interface InsightsT {
  event: { id: number; name: string; status: string } | null
  funnel: Row[]
  hints: Row[]
  no_hints: number
  median_hours_to_confirm: number | null
  registrations_by_hour: { hour: number; count: number }[]
  engagement: { chat_messages: number; chat_threads: number; draw_size: number; wall_notes: number }
  feedback: { responses: number; average_rating: number | null; ratings: { stars: number; count: number }[]; budget_ok_pct: number; exchanged_pct: number; next_year_pct: number }
}

/** One series per chart: a single brand hue, values written on the bars, a tooltip on hover, the numbers also in text. */
function Bars({ rows, unit }: { rows: Row[]; unit: string }) {
  return (
    <ul className="space-y-2.5">
      {rows.map((r) => (
        <li key={r.label} className="grid grid-cols-[8.5rem_1fr_4.5rem] items-center gap-3 text-sm" title={`${r.label}: ${r.count} (${r.pct}% of ${unit})`}>
          <span className="truncate text-ink">{r.label}</span>
          <span className="h-3 rounded-full bg-paper"><span className="block h-3 rounded-full bg-navy-800 transition-[width] duration-700" style={{ width: `${Math.max(r.count ? 2 : 0, r.pct)}%` }} /></span>
          <span className="text-right tabular-nums text-muted"><strong className="text-ink">{r.count}</strong> · {r.pct}%</span>
        </li>
      ))}
    </ul>
  )
}

export default function Insights() {
  const { event } = useAdmin()
  const { data, loading } = useLoad(() => (event ? api<InsightsT>(`/reports/insights?event_id=${event.id}`) : Promise.resolve(null)), [event?.id])
  if (!event) return <><PageHeader title="Insights" /><Empty>Create an event first (Event Settings).</Empty></>
  if (loading && !data) return <><PageHeader title="Insights" /><Spinner /></>
  if (!data?.event) return <><PageHeader title="Insights" /><Empty>No data yet.</Empty></>
  const maxHour = Math.max(1, ...data.registrations_by_hour.map((h) => h.count))
  const busiest = data.registrations_by_hour.reduce((a, b) => (b.count > a.count ? b : a))
  const fb = data.feedback
  return (
    <>
      <PageHeader title="Insights" subtitle="Counts only, never names. Built from the app's own data; nothing is sent to an outside service." />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-4">
        <Stat label="In the draw" value={data.engagement.draw_size} />
        <Stat label="Median time to confirm email" value={data.median_hours_to_confirm == null ? '-' : data.median_hours_to_confirm < 1 ? 'Under 1 h' : `${data.median_hours_to_confirm} h`} />
        <Stat label="Chat conversations" value={data.engagement.chat_threads} hint={`${data.engagement.chat_messages} messages`} />
        <Stat label="Thank-you notes" value={data.engagement.wall_notes} />
      </div>
      <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card title="Journey funnel (% of eligible employees)"><Bars rows={data.funnel} unit="eligible employees" /></Card>
        <Card title="Gift hints people gave (% of registered)">
          <Bars rows={data.hints} unit="registered people" />
          <p className="mt-4 text-sm text-muted">{data.no_hints ? <><strong className="text-ink">{data.no_hints}</strong> registered {data.no_hints === 1 ? 'person has' : 'people have'} no hints yet. An announcement reminding everyone to add hints may help their Santas.</> : 'Everyone registered has added at least one hint.'}</p>
        </Card>
        <Card title="When people register (IST, hour of day)">
          {busiest.count === 0 ? <Empty>No registrations yet.</Empty> : (
            <>
              <div className="flex h-32 items-end gap-[2px]" role="img" aria-label={`Busiest hour ${busiest.hour}:00 with ${busiest.count} registrations`}>
                {data.registrations_by_hour.map((h) => (
                  <div key={h.hour} className="group relative flex h-full flex-1 items-end" title={`${String(h.hour).padStart(2, '0')}:00 - ${h.count}`}>
                    <div className={`w-full rounded-t ${h.hour === busiest.hour ? 'bg-navy-800' : 'bg-navy-800/35'} group-hover:bg-navy-700`} style={{ height: `${h.count ? Math.max(4, (h.count / maxHour) * 100) : 0}%` }} />
                  </div>
                ))}
              </div>
              <div className="mt-1 flex justify-between text-[11px] text-muted"><span>00</span><span>06</span><span>12</span><span>18</span><span>23</span></div>
              <p className="mt-3 text-sm text-muted">Busiest hour: <strong className="text-ink">{String(busiest.hour).padStart(2, '0')}:00</strong> ({busiest.count}). A good time to send reminders.</p>
            </>
          )}
        </Card>
        <Card title="Feedback">
          {!fb.responses ? <Empty>{['ASSIGNMENTS_RELEASED', 'EVENT_COMPLETED'].includes(data.event.status) ? 'No feedback yet.' : 'No feedback yet. It opens after the draw.'}</Empty> : (
            <>
              <p className="text-sm text-muted"><strong className="text-ink">{fb.responses}</strong> responses{fb.average_rating ? <>, average <strong className="text-ink">{fb.average_rating}/5</strong></> : null}</p>
              <div className="mt-4"><Bars rows={fb.ratings.slice().reverse().map((r) => ({ label: `${r.stars} star${r.stars > 1 ? 's' : ''}`, count: r.count, pct: Math.round((r.count / fb.responses) * 100) }))} unit="responses" /></div>
              <dl className="mt-4 grid grid-cols-3 gap-3 text-center text-sm">
                {([['Budget was right', fb.budget_ok_pct], ['Gift exchanged', fb.exchanged_pct], ['Join next year', fb.next_year_pct]] as const).map(([k, v]) => (
                  <div key={k} className="rounded-xl bg-paper p-3"><dt className="text-muted">{k}</dt><dd className="mt-1 text-xl font-semibold text-ink">{v}%</dd></div>
                ))}
              </dl>
            </>
          )}
        </Card>
      </div>
    </>
  )
}
