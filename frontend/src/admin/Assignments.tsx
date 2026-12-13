import { useRef, useState } from 'react'
import { api, download, fmtDateTime } from '../api'
import { Alert, Button, Card, Empty, Field, inputCls, PageHeader, Spinner, Stat, Table, td, useConfirm } from '../components/ui'
import { useFlash, useLoad } from '../hooks'
import type { AssignmentValidation } from '../types'
import { useAdmin } from './AdminContext'

interface PreviewRow { santa_id: number; santa_code: string; santa_name: string; santa_department: string | null; recipient_code: string; recipient_name: string; recipient_department: string | null }

export default function Assignments() {
  const { event, refreshEvents, can } = useAdmin()
  const { data: v, loading, reload } = useLoad(
    () => (event ? api<AssignmentValidation>(`/events/${event.id}/assignments/validation`) : Promise.resolve(null)),
    [event?.id, event?.status, event?.assignment_version],
  )
  const [preview, setPreview] = useState<PreviewRow[] | null>(null)
  const flash = useFlash()
  const { ask, dialog } = useConfirm()
  const reason = useRef('')
  const reasonBox = (what: string) => (
    <div className="space-y-3">
      <p>{what} Your name and the reason are recorded in the audit log.</p>
      <Field label="Why do you need it?" hint="At least 10 characters, for example: Riya cannot find her match email.">
        <textarea className={inputCls} rows={2} maxLength={300} onChange={(e) => { reason.current = e.target.value }} />
      </Field>
    </div>
  )
  if (!event) return <Empty>Create an event first.</Empty>
  if (loading && !v) return <Spinner />

  const s = event.status
  const after = async (msg: string) => {
    await refreshEvents()
    await reload()
    setPreview(null)
    flash.ok(msg)
  }

  return (
    <>
      <PageHeader title="Allocation & release" subtitle="Generating and releasing are separate steps. Nothing is emailed until you release." />
      {flash.msg && <div className="mb-4"><Alert tone={flash.msg.tone}>{flash.msg.text}</Alert></div>}

      {!['PARTICIPANTS_APPROVED', 'ASSIGNMENTS_GENERATED', 'ASSIGNMENTS_RELEASED', 'EVENT_COMPLETED', 'ARCHIVED'].includes(s) && (
        <div className="mb-6"><Alert tone="info">Approve the participant list first (Participant Approval page).</Alert></div>
      )}

      <div className="mb-6 grid grid-cols-2 gap-4 md:grid-cols-4">
        <Stat label="Version" value={v?.version || '-'} />
        <Stat label="Assignments" value={v?.count ?? 0} hint={`${v?.participants ?? 0} approved participants`} />
        <Stat label="Self-assignments" value={v?.self_assignments ?? 0} tone={v?.self_assignments ? 'red' : 'green'} />
        <Stat label="Duplicate recipients" value={v?.duplicate_recipients ?? 0} tone={v?.duplicate_recipients ? 'red' : 'green'} />
      </div>

      <Card title="Steps" className="mb-6">
        <ol className="space-y-4 text-sm">
          <li className="flex flex-wrap items-center justify-between gap-3">
            <span><strong>1. Generate</strong> a random mapping for approved participants{event.allow_mutual_pairs ? '' : ' (no mutual pairs)'}{event.avoid_same_department ? ', avoiding same-department pairs' : ''}. You can regenerate until release.</span>
            {can.write && ['PARTICIPANTS_APPROVED', 'ASSIGNMENTS_GENERATED'].includes(s) && (
              <Button onClick={() => ask(s === 'ASSIGNMENTS_GENERATED' ? 'Regenerate assignments' : 'Generate assignments',
                s === 'ASSIGNMENTS_GENERATED' ? 'The current unreleased mapping is replaced and any release approval is cleared.' : 'A new random mapping is created and validated. Nothing is emailed.',
                async () => { await api(`/events/${event.id}/assignments/generate`, { method: 'POST' }); await after('Assignments generated and validated.') },
                s === 'ASSIGNMENTS_GENERATED' ? 'Regenerate' : 'Generate')}>{s === 'ASSIGNMENTS_GENERATED' ? 'Regenerate' : 'Generate'}</Button>
            )}
          </li>
          <li className="flex flex-wrap items-center justify-between gap-3">
            <span>
              <strong>2. Validate & approve.</strong>{' '}
              {event.require_separate_approver && <span className="text-slate-500">Approval must come from a different HR admin than the one who generated it. </span>}
              {v?.version ? (v.valid ? <span className="text-pine-600">Mapping is valid.</span> : <span className="text-holly-600">{v.problems.join('; ')}</span>) : 'No mapping yet.'}
              {event.assignments_approved_at && <span className="text-pine-600"> Approved {fmtDateTime(event.assignments_approved_at)}.</span>}
            </span>
            <span className="flex gap-2">
              {can.write && s === 'ASSIGNMENTS_GENERATED' && !event.assignments_approved_at && (
                <Button variant="success" disabled={!v?.valid} onClick={() => ask('Approve release', 'Confirms HR approval of this mapping for release.',
                  async () => { await api(`/events/${event.id}/assignments/approve`, { method: 'POST' }); await after('Release approved.') }, 'Approve', 'success')}>Approve</Button>
              )}
              {can.write && s === 'ASSIGNMENTS_GENERATED' && (
                <Button variant="secondary" onClick={() => ask('Discard mapping', 'Deletes this unreleased mapping and returns to "participants approved".',
                  async () => { await api(`/events/${event.id}/assignments/discard`, { method: 'POST' }); await after('Mapping discarded.') }, 'Discard', 'danger')}>Discard</Button>
              )}
            </span>
          </li>
          <li className="flex flex-wrap items-center justify-between gap-3">
            <span><strong>3. Release.</strong> Each participant gets one individual email with only their own colleague. After release the mapping is locked.{event.released_at && <span className="text-pine-600"> Released {fmtDateTime(event.released_at)}.</span>}</span>
            {can.write && s === 'ASSIGNMENTS_GENERATED' && (
              <Button variant="danger" disabled={!event.assignments_approved_at} onClick={() => ask('Release assignments',
                <><strong>{v?.count}</strong> assignment emails will be queued and sent. This cannot be undone and the mapping can no longer be regenerated.</>,
                async () => { const r = await api<{ queued: number }>(`/events/${event.id}/assignments/release`, { method: 'POST' }); await after(`Released. ${r.queued} emails queued.`) },
                'Release now', 'danger')}>Release</Button>
            )}
          </li>
        </ol>
      </Card>

      <Card title="Confidential mapping" actions={can.viewAssignments && v?.version ? (
        <>
          {!preview && <Button variant="secondary" onClick={() => { reason.current = ''; ask('View confidential mapping', reasonBox('This shows who gives to whom.'), async () => {
            const r = await api<{ items: PreviewRow[] }>(`/events/${event.id}/assignments/preview?reason=${encodeURIComponent(reason.current)}`)
            setPreview(r.items)
          }, 'View mapping') }}>View mapping</Button>}
          {preview && <Button variant="secondary" onClick={() => setPreview(null)}>Hide</Button>}
          <Button variant="secondary" onClick={() => { reason.current = ''; ask('Export confidential report', reasonBox('For the event-day manual fallback only. Store the file securely and delete it after the event.'), async () => {
            await download(`/events/${event.id}/assignments/export?reason=${encodeURIComponent(reason.current)}`)
          }, 'Export') }}>Export (fallback)</Button>
        </>
      ) : undefined}>
        {!can.viewAssignments ? (
          <p className="text-sm text-slate-500">You are not authorised to view the mapping. A Super Admin can grant this permission.</p>
        ) : !preview ? (
          <p className="text-sm text-slate-500">Hidden. Only open this when needed; every view is audited.</p>
        ) : (
          <Table head={['Santa', 'Department', 'Gives to', 'Department', '']}>
            {preview.map((p) => (
              <tr key={p.santa_code}>
                <td className={td}>{p.santa_name} <span className="text-xs text-slate-500">{p.santa_code}</span></td>
                <td className={td}>{p.santa_department}</td>
                <td className={td}>{p.recipient_name} <span className="text-xs text-slate-500">{p.recipient_code}</span></td>
                <td className={td}>{p.recipient_department}</td>
                <td className={td}>{can.write && ['ASSIGNMENTS_RELEASED', 'EVENT_COMPLETED'].includes(s) && (
                  <button className="text-xs font-medium text-navy-700 underline decoration-dotted underline-offset-4" onClick={() => ask(`Resend to ${p.santa_name}`, 'Use only when the participant confirms they did not receive the email.', async () => {
                    await api(`/events/${event.id}/assignments/${p.santa_id}/resend`, { method: 'POST' })
                    flash.ok('Resend queued.')
                  }, 'Resend')}>Resend email</button>
                )}</td>
              </tr>
            ))}
          </Table>
        )}
      </Card>
      {dialog}
    </>
  )
}
