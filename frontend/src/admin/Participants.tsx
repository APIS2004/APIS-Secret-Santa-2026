import { api, fmtDateTime } from '../api'
import { Alert, Button, Card, Empty, PageHeader, Spinner, Stat, Table, td, useConfirm } from '../components/ui'
import { useFlash, useLoad } from '../hooks'
import type { ValidationReport } from '../types'
import { useAdmin } from './AdminContext'

export default function Participants() {
  const { event, refreshEvents, can } = useAdmin()
  const { data, loading, reload } = useLoad(
    () => (event ? api<ValidationReport>(`/events/${event.id}/participants/validation`) : Promise.resolve(null)),
    [event?.id, event?.status],
  )
  const flash = useFlash()
  const { ask, dialog } = useConfirm()
  if (!event) return <Empty>Create an event first.</Empty>
  if (loading && !data) return <Spinner />
  if (!data) return null

  const canApprove = can.write && event.status === 'REGISTRATION_CLOSED'
  const canRevoke = can.write && event.status === 'PARTICIPANTS_APPROVED'

  return (
    <>
      <PageHeader title="Participant validation & approval" subtitle="Only approved participants enter the allocation engine." />
      {flash.msg && <div className="mb-4"><Alert tone={flash.msg.tone}>{flash.msg.text}</Alert></div>}
      <div className="mb-6 grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-6">
        <Stat label="Eligible employees" value={data.eligible_employees} />
        <Stat label="Invitations sent" value={data.invited} />
        <Stat label="Registered" value={data.registered} tone="green" />
        <Stat label="Withdrawn" value={data.withdrawn} />
        <Stat label="Ineligible registrations" value={data.ineligible_registrations.length} tone={data.ineligible_registrations.length ? 'red' : 'navy'} />
        <Stat label="Final participants" value={data.final_participants} tone="green" hint={`Minimum ${data.minimum_required}`} />
      </div>

      <Card title="Validation result" className="mb-6" actions={
        <>
          {canApprove && (
            <Button variant="success" disabled={!data.ok} onClick={() => ask('Approve participant list',
              <>Approve <strong>{data.final_participants}</strong> participants for allocation? Registration stays closed and eligibility rules are locked.</>,
              async () => { await api(`/events/${event.id}/participants/approve`, { method: 'POST' }); await refreshEvents(); await reload(); flash.ok('Participants approved.') },
              'Approve participants', 'success')}>Approve participants</Button>
          )}
          {canRevoke && (
            <Button variant="secondary" onClick={() => ask('Revoke approval', 'Returns the event to "registration closed" so the list can be corrected.',
              async () => { await api(`/events/${event.id}/participants/revoke`, { method: 'POST' }); await refreshEvents(); await reload(); flash.ok('Approval revoked.') },
              'Revoke')}>Revoke approval</Button>
          )}
        </>
      }>
        {event.status === 'REGISTRATION_OPEN' && <div className="mb-3"><Alert tone="info">Close registration (Event Settings) before approving participants.</Alert></div>}
        {event.participants_approved_at && <div className="mb-3"><Alert tone="success">Participants approved on {fmtDateTime(event.participants_approved_at)}.</Alert></div>}
        {data.blocking.length === 0 ? (
          <Alert tone="success">All checks passed: no duplicates, inactive employees, wrong locations or missing emails among registered participants.</Alert>
        ) : (
          <Alert tone="error"><ul className="list-disc pl-5">{data.blocking.map((b) => <li key={b}>{b}</li>)}</ul></Alert>
        )}
        {data.unverified.length > 0 && (
          <div className="mt-4">
            <Alert tone="warning">{data.unverified.length} registered employee(s) have not confirmed their email and are excluded: {data.unverified.map((u) => u.name).join(', ')}.</Alert>
          </div>
        )}
        {data.ineligible_registrations.length > 0 && (
          <div className="mt-4">
            <div className="mb-2 flex items-center justify-between">
              <h3 className="text-sm font-semibold">Registered but no longer eligible</h3>
              {can.write && ['REGISTRATION_OPEN', 'REGISTRATION_CLOSED'].includes(event.status) && (
                <Button variant="danger" onClick={() => ask('Mark ineligible', 'These registrations will be excluded from allocation.',
                  async () => { await api(`/events/${event.id}/participants/mark-ineligible`, { method: 'POST' }); await reload(); flash.ok('Marked ineligible.') },
                  'Mark ineligible', 'danger')}>Mark all ineligible</Button>
              )}
            </div>
            <Table head={['Code', 'Name', 'Reasons']}>
              {data.ineligible_registrations.map((r) => (
                <tr key={r.registration_id}><td className={td}>{r.employee_code}</td><td className={td}>{r.name}</td><td className={`${td} text-holly-600`}>{r.reasons.join(', ')}</td></tr>
              ))}
            </Table>
          </div>
        )}
      </Card>
      {dialog}
    </>
  )
}
