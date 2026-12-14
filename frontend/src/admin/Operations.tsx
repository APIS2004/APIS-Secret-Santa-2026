import { useRef, useState, type FormEvent } from 'react'
import { api, fmtDate, fmtDateTime } from '../api'
import { Alert, Badge, Button, Card, Empty, Field, inputCls, PageHeader, Spinner, Stat, Table, td, useConfirm } from '../components/ui'
import { useFlash, useLoad } from '../hooks'
import { useAdmin } from './AdminContext'
import { WhatsAppButton } from '../components/share'
import type { EventT } from '../types'

function NoEvent() {
  return <Empty>Create an event first (Event Settings).</Empty>
}

// Readiness checklist --------------------------------------------------------------------------

interface Task { id: number; title: string; category: string | null; owner: string | null; due_date: string | null; status: string; notes: string | null; overdue: boolean }
interface TaskList { items: Task[]; done: number; total: number; overdue: number }

const STATUS_LABEL: Record<string, string> = { todo: 'To do', doing: 'In progress', done: 'Done', blocked: 'Blocked' }
const STATUS_TONE: Record<string, 'gray' | 'blue' | 'green' | 'red'> = { todo: 'gray', doing: 'blue', done: 'green', blocked: 'red' }

export function Readiness() {
  const { event, can } = useAdmin()
  const flash = useFlash()
  const { data, loading, reload, setData } = useLoad(() => (event ? api<TaskList>(`/events/${event.id}/tasks`) : Promise.resolve(null)), [event?.id])
  const [adding, setAdding] = useState({ title: '', category: '', owner: '', due_date: '' })
  const [editing, setEditing] = useState<number | null>(null)
  if (!event) return <><PageHeader title="Event readiness" /><NoEvent /></>

  async function patch(t: Task, body: Partial<Task>) {
    try {
      const r = await api<Task>(`/events/${event!.id}/tasks/${t.id}`, { method: 'PUT', body })
      setData((d) => d && { ...d, items: d.items.map((x) => (x.id === t.id ? r : x)), done: d.items.filter((x) => (x.id === t.id ? r : x).status === 'done').length })
    } catch (e) { flash.fail(e) }
  }
  async function add(e: FormEvent) {
    e.preventDefault()
    try {
      await api(`/events/${event!.id}/tasks`, { body: { ...adding, due_date: adding.due_date || null, owner: adding.owner || null, category: adding.category || null } })
      setAdding({ title: '', category: '', owner: '', due_date: '' })
      await reload()
    } catch (err) { flash.fail(err) }
  }

  const groups = new Map<string, Task[]>()
  for (const t of data?.items ?? []) groups.set(t.category ?? 'Other', [...(groups.get(t.category ?? 'Other') ?? []), t])
  const pct = data && data.total ? Math.round((data.done / data.total) * 100) : 0

  return (
    <>
      <PageHeader title="Event readiness" subtitle="Everything that has to happen for a smooth Secret Santa, with an owner and a due date. Edit freely: these are suggestions." />
      {flash.msg && <div className="mb-4"><Alert tone={flash.msg.tone}>{flash.msg.text}</Alert></div>}
      {loading && !data ? <Spinner /> : data && (
        <>
          <div className="mb-6 grid gap-4 sm:grid-cols-3">
            <Stat label="Ready" value={`${pct}%`} hint={`${data.done} of ${data.total} done`} tone="green" />
            <Stat label="Overdue" value={data.overdue} tone={data.overdue ? 'red' : 'navy'} />
            <Stat label="Still to do" value={data.total - data.done} />
          </div>
          <div className="mb-6 h-2 overflow-hidden rounded-full bg-paper-200"><div className="h-full rounded-full bg-pine-600 transition-all" style={{ width: `${pct}%` }} /></div>
          <div className="space-y-6">
            {[...groups.entries()].map(([cat, tasks]) => (
              <Card key={cat} title={`${cat} (${tasks.filter((t) => t.status === 'done').length}/${tasks.length})`}>
                <ul className="divide-y divide-paper-200">
                  {tasks.map((t) => (
                    <li key={t.id} className="py-3">
                      <div className="flex flex-wrap items-center gap-3">
                        <input type="checkbox" aria-label={`Done: ${t.title}`} className="h-4 w-4 accent-[#1f6a43]" checked={t.status === 'done'} disabled={!can.write}
                          onChange={(e) => patch(t, { status: e.target.checked ? 'done' : 'todo' })} />
                        <span className={`min-w-[220px] flex-1 ${t.status === 'done' ? 'text-slate-400 line-through' : 'font-medium text-ink'}`}>{t.title}</span>
                        <Badge tone={STATUS_TONE[t.status]}>{STATUS_LABEL[t.status]}</Badge>
                        <span className="w-24 text-xs text-muted">{t.owner || 'No owner'}</span>
                        <span className={`w-28 text-xs ${t.overdue ? 'font-semibold text-holly-600' : 'text-muted'}`}>{t.due_date ? `Due ${fmtDate(t.due_date)}` : 'No date'}</span>
                        {can.write && <button className="text-xs font-medium text-navy-700 underline decoration-dotted underline-offset-4" onClick={() => setEditing(editing === t.id ? null : t.id)}>{editing === t.id ? 'Close' : 'Edit'}</button>}
                      </div>
                      {t.notes && editing !== t.id && <p className="mt-1 pl-7 text-xs text-muted">{t.notes}</p>}
                      {editing === t.id && <TaskEditor t={t} onSave={async (b) => { await patch(t, b); setEditing(null) }} onDelete={async () => {
                        try { await api(`/events/${event.id}/tasks/${t.id}`, { method: 'DELETE' }); setEditing(null); await reload() } catch (e) { flash.fail(e) }
                      }} />}
                    </li>
                  ))}
                </ul>
              </Card>
            ))}
          </div>
          {can.write && (
            <Card title="Add a task" className="mt-6">
              <form onSubmit={add} className="grid grid-cols-1 gap-3 md:grid-cols-[2fr_1fr_1fr_1fr_auto] md:items-end">
                <Field label="Task"><input className={inputCls} required minLength={2} value={adding.title} onChange={(e) => setAdding({ ...adding, title: e.target.value })} /></Field>
                <Field label="Group"><input className={inputCls} list="task-groups" value={adding.category} onChange={(e) => setAdding({ ...adding, category: e.target.value })} /></Field>
                <Field label="Owner"><input className={inputCls} value={adding.owner} onChange={(e) => setAdding({ ...adding, owner: e.target.value })} /></Field>
                <Field label="Due"><input className={inputCls} type="date" value={adding.due_date} onChange={(e) => setAdding({ ...adding, due_date: e.target.value })} /></Field>
                <Button type="submit">Add</Button>
                <datalist id="task-groups">{[...groups.keys()].map((g) => <option key={g} value={g} />)}</datalist>
              </form>
            </Card>
          )}
        </>
      )}
    </>
  )
}

function TaskEditor({ t, onSave, onDelete }: { t: Task; onSave: (b: Partial<Task>) => Promise<void>; onDelete: () => Promise<void> }) {
  const [f, setF] = useState({ title: t.title, owner: t.owner ?? '', due_date: t.due_date ?? '', status: t.status, notes: t.notes ?? '' })
  return (
    <form className="mt-3 grid gap-3 rounded-xl border border-paper-200 bg-paper p-4 md:grid-cols-4" onSubmit={(e) => { e.preventDefault(); onSave({ ...f, due_date: f.due_date || null, owner: f.owner || null, notes: f.notes || null }) }}>
      <div className="md:col-span-4"><Field label="Task"><input className={inputCls} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></Field></div>
      <Field label="Owner"><input className={inputCls} value={f.owner} onChange={(e) => setF({ ...f, owner: e.target.value })} /></Field>
      <Field label="Due"><input className={inputCls} type="date" value={f.due_date} onChange={(e) => setF({ ...f, due_date: e.target.value })} /></Field>
      <Field label="Status"><select className={inputCls} value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })}>{Object.entries(STATUS_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
      <div />
      <div className="md:col-span-4"><Field label="Notes"><textarea className={inputCls} rows={2} value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></Field></div>
      <div className="flex gap-2 md:col-span-4"><Button type="submit">Save</Button><Button type="button" variant="danger" onClick={onDelete}>Delete task</Button></div>
    </form>
  )
}

// Gift register --------------------------------------------------------------------------------

interface GiftRow { employee_id: number; employee_code: string; name: string; department: string | null; gift_ready: boolean; gift_ready_at: string | null; gift_dropped: boolean; gift_dropped_at: string | null }
interface GiftList { items: GiftRow[]; total: number; ready: number; dropped: number }

/** After the exchange HR may let every participant see who their own Secret Santa was. */
function RevealSantas() {
  const { event, can, refreshEvents } = useAdmin()
  const { ask, dialog } = useConfirm()
  const flash = useFlash()
  if (!event || !['ASSIGNMENTS_RELEASED', 'EVENT_COMPLETED'].includes(event.status)) return null
  const revealed = !!event.santas_revealed_at
  const set = (on: boolean) => ask(on ? 'Reveal Secret Santas' : 'Hide the reveal',
    on ? 'Every participant will be able to see who their own Secret Santa was on their personal page. Nobody sees anyone else\'s pair. Do this after the gifts are exchanged.'
      : 'Participants will no longer see who their Secret Santa was.',
    async () => {
      await api(`/events/${event.id}/reveal-santas`, { body: { revealed: on } })
      await refreshEvents()
      flash.ok(on ? 'Secret Santas revealed.' : 'Reveal hidden.')
    }, on ? 'Reveal Secret Santas' : 'Hide the reveal', on ? 'success' : 'secondary')
  return (
    <div className="mb-6">
      {dialog}
      <Card title="The big reveal">
        {flash.msg && <div className="mb-3"><Alert tone={flash.msg.tone}>{flash.msg.text}</Alert></div>}
        <div className="flex flex-wrap items-center justify-between gap-4 text-sm text-muted">
          <p className="max-w-2xl">
            {revealed ? <>Revealed on {fmtDateTime(event.santas_revealed_at)}. Each participant can see who their own Secret Santa was.</>
              : event.can_reveal_santas ? 'Once the gifts are exchanged, let each participant see who their Secret Santa was. Only their own Santa, on their own page.'
              : `Available from the gift exchange day${event.event_date ? ` (${fmtDate(event.event_date)})` : ''}.`}
          </p>
          {can.write && (revealed
            ? <Button variant="secondary" onClick={() => set(false)}>Hide the reveal</Button>
            : <Button variant="success" disabled={!event.can_reveal_santas} onClick={() => set(true)}>Reveal Secret Santas</Button>)}
        </div>
      </Card>
    </div>
  )
}

interface WithdrawResult { changed: number; emails: number; gift_was_dropped: boolean; needs_approval: boolean }

export function Gifts() {
  const { event, can, refreshEvents } = useAdmin()
  const flash = useFlash()
  const { ask, dialog } = useConfirm()
  const why = useRef('')
  const [q, setQ] = useState('')
  const [filter, setFilter] = useState<'all' | 'missing' | 'dropped'>('all')
  const { data, loading, setData, reload } = useLoad(() => (event ? api<GiftList>(`/events/${event.id}/gifts`) : Promise.resolve(null)), [event?.id])
  if (!event) return <><PageHeader title="Gift register" /><NoEvent /></>

  async function mark(r: GiftRow, dropped: boolean) {
    try {
      await api(`/events/${event!.id}/gifts/${r.employee_id}`, { body: { dropped } })
      setData((d) => {
        if (!d) return d
        const items = d.items.map((x) => (x.employee_id === r.employee_id ? { ...x, gift_dropped: dropped, gift_ready: dropped || x.gift_ready, gift_dropped_at: dropped ? new Date().toISOString() : null } : x))
        return { ...d, items, ready: items.filter((x) => x.gift_ready).length, dropped: items.filter((x) => x.gift_dropped).length }
      })
    } catch (e) { flash.fail(e) }
  }
  const canRemove = can.write && ['ASSIGNMENTS_GENERATED', 'ASSIGNMENTS_RELEASED'].includes(event.status)
  function removeFromDraw(r: GiftRow) {
    why.current = ''
    ask(`Remove ${r.name} from the draw`, (
      <div className="space-y-3">
        <p>Use this when someone can no longer take part after the draw. Only the one or two colleagues affected get a new match{event!.status === 'ASSIGNMENTS_RELEASED' ? ', and a new email' : '; the draw then needs approving again'}. Everyone else keeps theirs.</p>
        <Field label="Reason" hint="At least 10 characters. Recorded in the audit log.">
          <textarea className={inputCls} rows={2} maxLength={500} onChange={(e) => { why.current = e.target.value }} />
        </Field>
      </div>
    ), async () => {
      const res = await api<WithdrawResult>(`/events/${event!.id}/participants/${r.employee_id}/withdraw-after-draw`, { body: { reason: why.current } })
      await reload()
      await refreshEvents()
      flash.ok(`${r.name} removed. ${res.changed} colleague${res.changed === 1 ? '' : 's'} re-matched${res.emails ? ' and emailed' : ''}.`
        + (res.needs_approval ? ' The draw needs approving again.' : '')
        + (res.gift_was_dropped ? ' A re-matched Santa had already handed in a gift: please return it to them.' : ''))
    }, 'Remove from draw', 'danger')
  }
  const items = (data?.items ?? []).filter((r) => (filter === 'missing' ? !r.gift_dropped : filter === 'dropped' ? r.gift_dropped : true))
    .filter((r) => !q || `${r.name} ${r.employee_code} ${r.department}`.toLowerCase().includes(q.toLowerCase()))
  return (
    <>
      <PageHeader title="Gift register" subtitle="Track gifts from each Secret Santa. This list shows givers only, never who they are giving to." />
      {flash.msg && <div className="mb-4"><Alert tone={flash.msg.tone}>{flash.msg.text}</Alert></div>}
      {dialog}
      <RevealSantas />
      {loading && !data ? <Spinner /> : data && (
        <>
          {data.total === 0 && <Alert tone="info">The register fills in once participants are approved.</Alert>}
          <div className="mb-6 grid gap-4 sm:grid-cols-3">
            <Stat label="Santas" value={data.total} />
            <Stat label="Say gift is ready" value={data.ready} hint="Marked by the employee" tone="orange" />
            <Stat label="Received at the desk" value={data.dropped} hint={`${data.total - data.dropped} still to come`} tone="green" />
          </div>
          <Card>
            <div className="mb-4 flex flex-wrap gap-3">
              <input className={`${inputCls} w-64`} placeholder="Search name, ID, department" value={q} onChange={(e) => setQ(e.target.value)} />
              <select className={`${inputCls} w-52`} value={filter} onChange={(e) => setFilter(e.target.value as typeof filter)} aria-label="Filter">
                <option value="all">Everyone</option><option value="missing">Not received yet</option><option value="dropped">Received</option>
              </select>
            </div>
            <Table head={['Code', 'Secret Santa', 'Department', 'Employee says', 'At the desk', '']} empty={items.length === 0}>
              {items.map((r) => (
                <tr key={r.employee_id} className="hover:bg-paper">
                  <td className={td}>{r.employee_code}</td>
                  <td className={`${td} font-medium`}>{r.name}</td>
                  <td className={td}>{r.department}</td>
                  <td className={td}>{r.gift_ready ? <Badge tone="orange">Ready</Badge> : <span className="text-slate-400">-</span>}</td>
                  <td className={td}>{r.gift_dropped ? <Badge tone="green">Received {fmtDateTime(r.gift_dropped_at)}</Badge> : <span className="text-slate-400">Not yet</span>}</td>
                  <td className={td}>
                    <div className="flex items-center justify-end gap-3">
                      {can.write && (r.gift_dropped
                        ? <button className="text-xs text-muted underline" onClick={() => mark(r, false)}>Undo</button>
                        : <Button variant="success" onClick={() => mark(r, true)}>Mark received</Button>)}
                      {canRemove && <button className="text-xs text-holly-600 underline" onClick={() => removeFromDraw(r)}>Remove from draw</button>}
                    </div>
                  </td>
                </tr>
              ))}
            </Table>
          </Card>
        </>
      )}
    </>
  )
}

// WhatsApp reminders ---------------------------------------------------------------------------

/** Ready-made reminder texts. HR taps the button and picks the group in WhatsApp: no paid API, nothing automatic. */
export function reminderTexts(e: EventT, origin: string) {
  const sign = '\n\nHR Team, APIS India Limited'
  const when = [e.event_date ? fmtDate(e.event_date) : '', e.event_time ?? '', e.venue ? `at ${e.venue}` : ''].filter(Boolean).join(', ')
  return [
    e.registration_end && { key: 'closing', title: 'Registration closing', text: `Last call for Secret Santa 2026! Registration closes ${fmtDateTime(e.registration_end)}. It takes 2 minutes: ${e.registration_url}${sign}` },
    { key: 'match', title: 'Check your match', text: `Secret Santa matches are out! Open the email from HR, or your personal page: ${origin}/santa (use your employee ID). Keep it secret!${sign}` },
    e.event_date && { key: 'gift', title: 'Gift reminder', text: `Friendly reminder: please wrap your Secret Santa gift${e.gift_budget ? ` (budget ${e.gift_budget})` : ''}, write your colleague's name on it and drop it at the HR desk before the exchange on ${fmtDate(e.event_date)}.${sign}` },
    e.event_date && { key: 'day', title: 'Exchange day', text: `Today is Secret Santa day! Gift exchange: ${when}. See you there!${sign}` },
  ].filter(Boolean) as { key: string; title: string; text: string }[]
}

function WhatsAppReminders({ event }: { event: EventT }) {
  const items = reminderTexts(event, window.location.origin)
  return (
    <Card title="Reminders for WhatsApp groups" className="mb-6">
      <p className="mb-4 text-sm text-muted">Emails still go out automatically. For WhatsApp, tap a reminder and choose the group yourself. Never post matches or names.</p>
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        {items.map((r) => (
          <div key={r.key} className="flex flex-col justify-between gap-3 rounded-xl bg-paper p-4">
            <div><p className="font-semibold text-ink">{r.title}</p><p className="mt-1 line-clamp-3 whitespace-pre-line text-sm text-muted">{r.text}</p></div>
            <WhatsAppButton text={r.text} label="Send on WhatsApp" className="self-start" />
          </div>
        ))}
      </div>
    </Card>
  )
}

// Announcements --------------------------------------------------------------------------------

interface Ann { id: number; title: string; body: string | null; published: boolean; created_at: string }

export function Announcements() {
  const { event, can } = useAdmin()
  const flash = useFlash()
  const { data, loading, reload } = useLoad(() => (event ? api<Ann[]>(`/events/${event.id}/announcements`) : Promise.resolve(null)), [event?.id])
  const [f, setF] = useState({ title: '', body: '' })
  const [busy, setBusy] = useState(false)
  if (!event) return <><PageHeader title="Announcements" /><NoEvent /></>
  return (
    <>
      <PageHeader title="Announcements" subtitle="Short notices shown at the top of every participant's personal page (for example, where the gift desk is)." />
      {flash.msg && <div className="mb-4"><Alert tone={flash.msg.tone}>{flash.msg.text}</Alert></div>}
      {can.write && (
        <Card title="New announcement" className="mb-6">
          <form className="space-y-3" onSubmit={async (e) => {
            e.preventDefault(); setBusy(true)
            try { await api(`/events/${event.id}/announcements`, { body: f }); setF({ title: '', body: '' }); flash.ok('Published.'); await reload() } catch (err) { flash.fail(err) } finally { setBusy(false) }
          }}>
            <Field label="Headline"><input className={inputCls} required minLength={2} maxLength={200} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} placeholder="Gift desk opens on 22 December" /></Field>
            <Field label="Details" hint="Optional"><textarea className={inputCls} rows={3} maxLength={4000} value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} /></Field>
            <Button type="submit" busy={busy}>Publish</Button>
          </form>
        </Card>
      )}
      <WhatsAppReminders event={event} />
      {loading && !data ? <Spinner /> : !data?.length ? <Empty>No announcements yet.</Empty> : (
        <div className="space-y-3">
          {data.map((a) => (
            <Card key={a.id}>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="font-semibold text-ink">{a.title} {!a.published && <Badge tone="gray">Hidden</Badge>}</p>
                  {a.body && <p className="mt-1 whitespace-pre-line text-sm text-muted">{a.body}</p>}
                  <p className="mt-1 text-xs text-slate-400">{fmtDateTime(a.created_at)}</p>
                </div>
                {can.write && (
                  <div className="flex gap-2">
                    <Button variant="secondary" onClick={async () => { try { await api(`/events/${event.id}/announcements/${a.id}`, { method: 'PUT', body: { title: a.title, body: a.body, published: !a.published } }); await reload() } catch (e) { flash.fail(e) } }}>{a.published ? 'Hide' : 'Show'}</Button>
                    <Button variant="danger" onClick={async () => { try { await api(`/events/${event.id}/announcements/${a.id}`, { method: 'DELETE' }); await reload() } catch (e) { flash.fail(e) } }}>Delete</Button>
                  </div>
                )}
              </div>
            </Card>
          ))}
        </div>
      )}
    </>
  )
}
