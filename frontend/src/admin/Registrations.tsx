import { useState } from 'react'
import { api, download, fmtDateTime } from '../api'
import { Alert, Badge, Button, Card, Empty, Field, humanize, inputCls, Modal, PageHeader, Spinner, statusTone, Table, td, useConfirm } from '../components/ui'
import { useFlash, useLoad, usePoll } from '../hooks'
import type { RegistrationRow } from '../types'
import { LinkList } from '../components/links'
import { useAdmin } from './AdminContext'

const EDITABLE = ['APPROVED', 'REGISTRATION_OPEN', 'REGISTRATION_CLOSED']

export default function Registrations() {
  const { event, can } = useAdmin()
  const [status, setStatus] = useState('')
  const [q, setQ] = useState('')
  const { data, loading, reload } = useLoad(
    () => (event ? api<{ items: RegistrationRow[] }>(`/events/${event.id}/registrations${status ? `?status=${status}` : ''}`) : Promise.resolve({ items: [] })),
    [event?.id, status],
  )
  const flash = useFlash()
  const { ask, dialog } = useConfirm()
  const [detail, setDetail] = useState<RegistrationRow | null>(null)
  usePoll(reload, 10000, !!event && ['REGISTRATION_OPEN', 'APPROVED', 'REGISTRATION_CLOSED'].includes(event.status))

  if (!event) return <Empty>Create an event first.</Empty>
  const editable = can.write && EDITABLE.includes(event.status)
  const unconfirmed = (data?.items ?? []).filter((r) => r.status === 'registered' && !r.email_verified).length
  const items = (data?.items ?? []).filter((r) => !q || `${r.name} ${r.employee_code} ${r.email}`.toLowerCase().includes(q.toLowerCase()))
  const counts = (data?.items ?? []).reduce<Record<string, number>>((acc, r) => ({ ...acc, [r.status]: (acc[r.status] ?? 0) + 1 }), {})

  const act = (r: RegistrationRow, action: string, label: string) =>
    ask(`${label}: ${r.name}`, `This is an HR-side change, recorded in the audit log. Use it when ${r.name} asks HR directly.`, async () => {
      await api(`/events/${event.id}/employees/${r.employee_id}/registration`, { body: { action } })
      flash.ok(`${label} done for ${r.name}.`)
      await reload()
    }, label)

  const resend = (r: RegistrationRow) =>
    ask(`Resend invitation to ${r.name}`, 'The invitation with the registration link is emailed again.', async () => {
      const res = await api<{ queued: number }>(`/events/${event.id}/invitations`, { body: { resend: true, employee_ids: [r.employee_id] } })
      flash.ok(res.queued ? 'Invitation queued.' : 'Nothing queued.')
      await reload()
    }, 'Resend')

  return (
    <>
      <PageHeader
        title="Registrations"
        subtitle={<span className="inline-flex items-center gap-2">{event.status === 'REGISTRATION_OPEN' && <span className="inline-flex items-center gap-1 text-pine-600"><span className="h-2 w-2 animate-pulse rounded-full bg-pine-600" />Live</span>} Updates every 10 seconds while registration is running.</span>}
        actions={can.write && (
          <>
            {event.status === 'REGISTRATION_OPEN' && event.require_email_verification && unconfirmed > 0 && (
              <Button variant="secondary" onClick={() => ask('Remind unconfirmed colleagues',
                `${unconfirmed} ${unconfirmed === 1 ? 'person has' : 'people have'} registered but not clicked their confirmation link. Send each a reminder with a fresh link? (At most once an hour.)`,
                async () => { const r = await api<{ queued: number }>(`/events/${event.id}/registrations/remind-unconfirmed`, { method: 'POST' }); flash.ok(r.queued ? `${r.queued} reminders queued.` : 'Already reminded this hour.') },
                'Send reminders')}>Remind {unconfirmed} unconfirmed</Button>
            )}
            <Button variant="secondary" onClick={() => download(`/events/${event.id}/registrations/export`).catch(flash.fail)}>Export</Button>
          </>
        )}
      />
      {flash.msg && <div className="mb-4"><Alert tone={flash.msg.tone}>{flash.msg.text}</Alert></div>}
      <Card>
        <div className="mb-4 flex flex-wrap gap-3">
          <input className={`${inputCls} max-w-xs`} placeholder="Search" value={q} onChange={(e) => setQ(e.target.value)} />
          <select className={`${inputCls} max-w-xs`} value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status">
            <option value="">All statuses</option>
            {['invited', 'registered', 'withdrawn', 'ineligible'].map((s) => <option key={s} value={s}>{humanize(s)}</option>)}
          </select>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            {Object.entries(counts).map(([k, v]) => <Badge key={k} tone={statusTone(k)}>{humanize(k)}: {v}</Badge>)}
          </div>
        </div>
        {loading && !data ? <Spinner /> : (
          <Table head={['Code', 'Name', 'Department', 'Status', 'Email confirmed', 'Preferences', 'Registered', 'Actions']} empty={items.length === 0}>
            {items.map((r) => (
              <tr key={r.id} className="hover:bg-paper">
                <td className={td}>{r.employee_code}</td>
                <td className={`${td} font-medium`}>{r.name}<div className="text-xs font-normal text-muted">{r.email}</div></td>
                <td className={td}>{r.department}</td>
                <td className={td}>
                  <Badge tone={statusTone(r.status)}>{humanize(r.status)}</Badge>
                  {r.approved && <span className="ml-1"><Badge tone="purple">Approved</Badge></span>}
                  {r.ineligible_reasons.length > 0 && <div className="text-xs text-holly-600">{r.ineligible_reasons.join(', ')}</div>}
                </td>
                <td className={td}>{r.email_verified ? <Badge tone="green">Confirmed</Badge> : r.status === 'registered' ? <Badge tone="orange">Waiting</Badge> : '-'}</td>
                <td className={td}><button className="inline-flex items-center gap-1.5 text-xs font-semibold text-navy-700 underline decoration-dotted underline-offset-4" onClick={() => setDetail(r)}>{r.has_image && <svg width="13" height="13" viewBox="0 0 24 24" aria-label="has photo"><rect x="3" y="5" width="18" height="14" rx="3" fill="none" stroke="currentColor" strokeWidth="2" /><circle cx="9" cy="10" r="2" fill="currentColor" /></svg>}{r.has_wishlist ? 'Open' : 'Details'}</button></td>
                <td className={td}>{fmtDateTime(r.registered_at)}</td>
                <td className={`${td} space-x-2 text-xs`}>
                  {editable && r.status !== 'registered' && r.ineligible_reasons.length === 0 && <button className="font-medium text-pine-600 underline" onClick={() => act(r, 'register', 'Register')}>Register</button>}
                  {editable && r.status === 'registered' && <button className="font-medium text-holly-600 underline" onClick={() => act(r, 'withdraw', 'Withdraw')}>Withdraw</button>}
                  {editable && r.status !== 'ineligible' && <button className="font-medium text-muted underline" onClick={() => act(r, 'mark_ineligible', 'Mark ineligible')}>Ineligible</button>}
                  {can.write && event.status === 'REGISTRATION_OPEN' && r.status === 'invited' && <button className="font-medium text-navy-700 underline decoration-dotted underline-offset-4" onClick={() => resend(r)}>Resend invite</button>}
                </td>
              </tr>
            ))}
          </Table>
        )}
      </Card>
      <Modal open={!!detail} title={detail ? `${detail.name} (${detail.employee_code})` : ''} onClose={() => setDetail(null)}>
        {detail && <RegistrationDetail eventId={event.id} r={detail} editable={can.write && !['ASSIGNMENTS_RELEASED', 'EVENT_COMPLETED', 'ARCHIVED'].includes(event.status)}
          onSaved={async (msg) => { flash.ok(msg); setDetail(null); await reload() }} />}
      </Modal>
      {dialog}
    </>
  )
}

function RegistrationDetail({ eventId, r, editable, onSaved }: { eventId: number; r: RegistrationRow; editable: boolean; onSaved: (msg: string) => Promise<void> }) {
  const [edit, setEdit] = useState(false)
  const [f, setF] = useState({ name: r.name, department: r.department ?? '', gift_preference: r.gift_preference ?? '', interests: r.interests ?? '', avoid: r.avoid ?? '', wishlist: r.wishlist ?? '' })
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  async function save(extra: Record<string, unknown> = {}, msg = `Saved changes for ${r.name}.`) {
    setBusy(true); setErr(null)
    try { await api(`/events/${eventId}/registrations/${r.id}`, { method: 'PUT', body: edit ? { ...f, ...extra } : extra }); await onSaved(msg) }
    catch (e) { setErr(e instanceof Error ? e.message : String(e)) } finally { setBusy(false) }
  }
  const row = (k: string, v: string | null) => <div><dt className="text-[13px] font-medium text-muted">{k}</dt><dd className="mt-0.5 whitespace-pre-line text-ink">{v || '-'}</dd></div>
  return (
    <div className="space-y-4 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={statusTone(r.status)}>{humanize(r.status)}</Badge>
        {r.status === 'registered' && (r.email_verified ? <Badge tone="green">Email confirmed</Badge> : <Badge tone="orange">Waiting for confirmation</Badge>)}
        <span className="text-xs text-muted">{r.source === 'self' ? 'Registration link' : humanize(r.source)} · {fmtDateTime(r.registered_at)}</span>
      </div>
      {r.has_image && (
        <a href={`/api/v1/events/${eventId}/registrations/${r.id}/image`} target="_blank" rel="noreferrer" className="block">
          <img src={`/api/v1/events/${eventId}/registrations/${r.id}/image`} alt={`Gift idea from ${r.name}`} className="max-h-64 w-full rounded-xl border border-paper-200 bg-paper object-contain" />
        </a>
      )}
      {!edit ? (
        <dl className="grid gap-3 sm:grid-cols-2">
          {row('Email', r.email)}
          {row('Department', [r.department, r.designation].filter(Boolean).join(' · '))}
          {row('Would like', r.gift_preference)}
          {row('Interests', r.interests)}
          <div className="sm:col-span-2">{row('Please avoid', r.avoid)}</div>
          <div className="sm:col-span-2">{row('Wishlist', r.wishlist)}</div>
          {r.wishlist_links?.length > 0 && <div className="sm:col-span-2"><p className="mb-2 text-[13px] text-muted">Gift idea links</p><LinkList links={r.wishlist_links} /></div>}
        </dl>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Name"><input className={inputCls} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
          <Field label="Department"><input className={inputCls} value={f.department} onChange={(e) => setF({ ...f, department: e.target.value })} /></Field>
          <div className="sm:col-span-2"><Field label="Would like"><input className={inputCls} value={f.gift_preference} onChange={(e) => setF({ ...f, gift_preference: e.target.value })} /></Field></div>
          <div className="sm:col-span-2"><Field label="Interests"><textarea className={inputCls} rows={2} value={f.interests} onChange={(e) => setF({ ...f, interests: e.target.value })} /></Field></div>
          <div className="sm:col-span-2"><Field label="Please avoid"><textarea className={inputCls} rows={2} value={f.avoid} onChange={(e) => setF({ ...f, avoid: e.target.value })} /></Field></div>
          <div className="sm:col-span-2"><Field label="Wishlist"><textarea className={inputCls} rows={2} value={f.wishlist} onChange={(e) => setF({ ...f, wishlist: e.target.value })} /></Field></div>
        </div>
      )}
      {err && <Alert tone="error">{err}</Alert>}
      {editable && (
        <div className="flex flex-wrap gap-2 border-t border-paper-200 pt-4">
          {edit ? (
            <>
              <Button busy={busy} onClick={() => save()}>Save</Button>
              <Button variant="secondary" onClick={() => setEdit(false)}>Cancel</Button>
            </>
          ) : (
            <>
              <Button variant="secondary" onClick={() => setEdit(true)}>Edit details</Button>
              {r.status === 'registered' && !r.email_verified && (
                <Button variant="secondary" busy={busy} onClick={() => save({ mark_confirmed: true }, `${r.name} is now confirmed.`)}>Mark as confirmed</Button>
              )}
              {r.has_image && <Button variant="ghost" busy={busy} onClick={() => save({ remove_image: true }, 'Photo removed.')}>Remove photo</Button>}
            </>
          )}
        </div>
      )}
      {!editable && <p className="text-xs text-muted">Details are locked once assignments have been emailed.</p>}
    </div>
  )
}
