import { useState } from 'react'
import { api, download, fmtDateTime } from '../api'
import { Alert, Badge, Button, Card, Empty, humanize, inputCls, Modal, PageHeader, Spinner, statusTone, Table, td, useConfirm } from '../components/ui'
import { useFlash, useLoad, usePoll } from '../hooks'
import type { RegistrationRow } from '../types'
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
    ask(`Resend invitation to ${r.name}`, 'A new personal link will be emailed. Earlier unused links stay valid until they expire.', async () => {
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
                <td className={`${td} font-medium`}>{r.name}<div className="text-xs font-normal text-slate-500">{r.email}</div></td>
                <td className={td}>{r.department}</td>
                <td className={td}>
                  <Badge tone={statusTone(r.status)}>{humanize(r.status)}</Badge>
                  {r.approved && <span className="ml-1"><Badge tone="purple">Approved</Badge></span>}
                  {r.ineligible_reasons.length > 0 && <div className="text-xs text-holly-600">{r.ineligible_reasons.join(', ')}</div>}
                </td>
                <td className={td}>{r.email_verified ? <Badge tone="green">Confirmed</Badge> : r.status === 'registered' ? <Badge tone="orange">Waiting</Badge> : '-'}</td>
                <td className={td}>{r.has_wishlist ? <button className="text-xs font-medium text-navy-700 underline decoration-dotted underline-offset-4" onClick={() => setDetail(r)}>View</button> : '-'}</td>
                <td className={td}>{fmtDateTime(r.registered_at)}</td>
                <td className={`${td} space-x-2 text-xs`}>
                  {editable && r.status !== 'registered' && r.ineligible_reasons.length === 0 && <button className="font-medium text-pine-600 underline" onClick={() => act(r, 'register', 'Register')}>Register</button>}
                  {editable && r.status === 'registered' && <button className="font-medium text-holly-600 underline" onClick={() => act(r, 'withdraw', 'Withdraw')}>Withdraw</button>}
                  {editable && r.status !== 'ineligible' && <button className="font-medium text-slate-600 underline" onClick={() => act(r, 'mark_ineligible', 'Mark ineligible')}>Ineligible</button>}
                  {can.write && event.status === 'REGISTRATION_OPEN' && r.status === 'invited' && <button className="font-medium text-navy-700 underline decoration-dotted underline-offset-4" onClick={() => resend(r)}>Resend invite</button>}
                </td>
              </tr>
            ))}
          </Table>
        )}
      </Card>
      <Modal open={!!detail} title={detail ? `${detail.name} (${detail.employee_code})` : ''} onClose={() => setDetail(null)}>
        {detail && (
          <dl className="space-y-3 text-sm">
            <div><dt className="text-slate-500">Department</dt><dd>{detail.department}{detail.designation ? ` · ${detail.designation}` : ''}</dd></div>
            <div><dt className="text-slate-500">Would like</dt><dd className="whitespace-pre-line">{detail.gift_preference || '-'}</dd></div>
            <div><dt className="text-slate-500">Interests</dt><dd className="whitespace-pre-line">{detail.interests || '-'}</dd></div>
            <div><dt className="text-slate-500">Please avoid</dt><dd className="whitespace-pre-line">{detail.avoid || '-'}</dd></div>
            <div><dt className="text-slate-500">Wishlist</dt><dd className="whitespace-pre-line">{detail.wishlist || '-'}</dd></div>
            <div><dt className="text-slate-500">Signed up via</dt><dd>{detail.source === 'self' ? 'Registration link' : humanize(detail.source)} · {fmtDateTime(detail.registered_at)}</dd></div>
          </dl>
        )}
      </Modal>
      {dialog}
    </>
  )
}
