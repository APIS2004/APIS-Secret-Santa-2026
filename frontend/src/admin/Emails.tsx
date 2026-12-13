import { useState, type FormEvent } from 'react'
import { api, download, fmtDateTime, fromLocalInput } from '../api'
import { Alert, Badge, Button, Card, Empty, humanize, inputCls, Modal, PageHeader, Spinner, statusTone, Table, td, useConfirm } from '../components/ui'
import { useFlash, useLoad } from '../hooks'
import type { EmailJob } from '../types'
import { useAdmin } from './AdminContext'

interface Stats { by_template: Record<string, Record<string, number>>; provider: string; redirect_to: string | null; from_address: string }
interface Campaign { id: number; campaign: string; label: string; run_at: string; status: string; result: string | null; executed_at: string | null }

export default function Emails() {
  const { event, user, can } = useAdmin()
  const eid = event?.id
  const [filter, setFilter] = useState({ status: '', template: '' })
  const stats = useLoad(() => api<Stats>(`/emails/stats${eid ? `?event_id=${eid}` : ''}`), [eid])
  const jobs = useLoad(() => {
    const p = new URLSearchParams()
    if (eid) p.set('event_id', String(eid))
    if (filter.status) p.set('status', filter.status)
    if (filter.template) p.set('template', filter.template)
    return api<EmailJob[]>(`/emails/jobs?${p}`)
  }, [eid, filter.status, filter.template])
  const camps = useLoad(() => (eid ? api<{ items: Campaign[]; available: Record<string, string> }>(`/events/${eid}/campaigns`) : Promise.resolve(null)), [eid])
  const flash = useFlash()
  const { ask, dialog } = useConfirm()
  const [testTo, setTestTo] = useState(user?.email ?? '')
  const [sched, setSched] = useState({ campaign: 'registration_reminder', run_at: '' })
  const [previewKey, setPreviewKey] = useState<string | null>(null)
  const preview = useLoad(() => (previewKey ? api<{ subject: string; html: string }>(`/emails/templates/${previewKey}/preview${eid ? `?event_id=${eid}` : ''}`) : Promise.resolve(null)), [previewKey, eid])

  const reloadAll = async () => { await Promise.all([stats.reload(), jobs.reload(), camps.reload()]) }

  if (!event) return <Empty>Create an event first.</Empty>

  async function sendTest(e: FormEvent) {
    e.preventDefault()
    try {
      const r = await api<{ job: EmailJob }>('/emails/test', { body: { to: testTo, event_id: eid } })
      if (r.job.status === 'accepted') flash.ok(`Test email accepted for delivery to ${testTo}.`)
      else flash.fail(`Test email ${r.job.status}: ${r.job.last_error ?? ''}`)
      await reloadAll()
    } catch (err) { flash.fail(err) }
  }

  async function schedule(e: FormEvent) {
    e.preventDefault()
    try {
      await api(`/events/${eid}/campaigns`, { body: { campaign: sched.campaign, run_at: fromLocalInput(sched.run_at) } })
      flash.ok('Campaign scheduled.')
      setSched({ ...sched, run_at: '' })
      await camps.reload()
    } catch (err) { flash.fail(err) }
  }

  const runNow = (campaign: string, label: string) => ask(label, 'Emails are queued now and sent by the background worker within a minute. Each person gets at most one email per run.', async () => {
    const r = await api<{ queued: number }>(`/events/${eid}/campaigns/run-now`, { body: { campaign } })
    flash.ok(`${r.queued ?? 0} emails queued.`)
    await reloadAll()
  }, 'Send')

  const templates = Object.keys(stats.data?.by_template ?? {})
  const s = stats.data

  return (
    <>
      <PageHeader title="Email automailer" subtitle="Queued, idempotent emails with automatic retries. Each employee receives individual messages." actions={
        <>
          <Button variant="secondary" onClick={reloadAll}>Refresh</Button>
          {can.write && <Button variant="secondary" onClick={() => download(`/reports/email.xlsx?event_id=${eid}`).catch(flash.fail)}>Email report</Button>}
        </>
      } />
      {flash.msg && <div className="mb-4"><Alert tone={flash.msg.tone}>{flash.msg.text}</Alert></div>}
      {s && (
        <div className="mb-4">
          <Alert tone={s.provider === 'smtp' && !s.redirect_to ? 'info' : 'warning'}>
            Provider: <strong>{s.provider}</strong> · From: {s.from_address}
            {s.provider === 'outbox' && ' · Development mode: emails are written to files, not sent.'}
            {s.redirect_to && <> · <strong>Test redirect on:</strong> all emails go to {s.redirect_to}.</>}
          </Alert>
        </div>
      )}

      <div className="mb-6 grid gap-6 xl:grid-cols-2">
        <Card title="Send now">
          <div className="space-y-3 text-sm">
            {[
              ['invitations', 'Send invitations', 'Eligible employees not yet invited. Needs registration open.'],
              ['registration_reminder', 'Registration reminder', 'Invited employees who have not registered.'],
              ['gift_reminder', 'Gift preparation reminder', 'Participants, after release.'],
              ['final_reminder', 'Final reminder', 'Participants, after release.'],
            ].map(([key, label, hint]) => (
              <div key={key} className="flex items-center justify-between gap-3">
                <div><div className="font-medium">{label}</div><div className="text-xs text-slate-500">{hint}</div></div>
                <Button variant="secondary" disabled={!can.write} onClick={() => runNow(key, label)}>Send</Button>
              </div>
            ))}
            <div className="text-xs text-slate-500">Assignment emails are sent from the Allocation & Release page.</div>
          </div>
        </Card>
        <Card title="Scheduled campaigns">
          {can.write && (
            <form onSubmit={schedule} className="mb-4 grid gap-3 md:grid-cols-3">
              <select className={inputCls} value={sched.campaign} onChange={(e) => setSched({ ...sched, campaign: e.target.value })} aria-label="Campaign">
                {Object.entries<string>(camps.data?.available ?? {}).map(([k, label]) => <option key={k} value={k}>{label}</option>)}
              </select>
              <input className={inputCls} type="datetime-local" required value={sched.run_at} onChange={(e) => setSched({ ...sched, run_at: e.target.value })} aria-label="Run at (IST)" />
              <Button type="submit">Schedule</Button>
            </form>
          )}
          {(camps.data?.items.length ?? 0) === 0 ? <p className="text-sm text-slate-500">Nothing scheduled.</p> : (
            <Table head={['When (IST)', 'Campaign', 'Status', '']}>
              {camps.data!.items.map((c) => (
                <tr key={c.id}>
                  <td className={td}>{fmtDateTime(c.run_at)}</td>
                  <td className={td}>{c.label}</td>
                  <td className={td}><Badge tone={statusTone(c.status)}>{humanize(c.status)}</Badge>{c.result && <div className="max-w-xs truncate text-xs text-slate-500" title={c.result}>{c.result}</div>}</td>
                  <td className={td}>{can.write && c.status === 'scheduled' && <button className="text-xs text-holly-600 underline" onClick={async () => { await api(`/events/${eid}/campaigns/${c.id}/cancel`, { method: 'POST' }).catch(flash.fail); await camps.reload() }}>Cancel</button>}</td>
                </tr>
              ))}
            </Table>
          )}
        </Card>
        <Card title="Test email & templates">
          {can.write && (
            <form onSubmit={sendTest} className="mb-4 flex gap-2">
              <input className={inputCls} type="email" required value={testTo} onChange={(e) => setTestTo(e.target.value)} aria-label="Test recipient" />
              <Button type="submit">Send test</Button>
            </form>
          )}
          <div className="flex flex-wrap gap-2">
            {['invitation', 'registration_reminder', 'registration_confirmation', 'assignment', 'gift_reminder', 'final_reminder', 'login_link', 'withdrawal_confirmation'].map((k) => (
              <Button key={k} variant="ghost" className="border border-paper-200" onClick={() => setPreviewKey(k)}>{humanize(k)}</Button>
            ))}
          </div>
          <p className="mt-2 text-xs text-slate-500">Previews use sample names, never real assignments.</p>
        </Card>
        <Card title="Delivery summary">
          {templates.length === 0 ? <p className="text-sm text-slate-500">No emails yet.</p> : (
            <Table head={['Template', 'Accepted', 'Pending', 'Failed', 'Cancelled']}>
              {templates.map((t) => {
                const r = s!.by_template[t]
                return (
                  <tr key={t}><td className={td}>{humanize(t)}</td><td className={td}>{r.accepted ?? 0}</td><td className={td}>{(r.pending ?? 0) + (r.sending ?? 0)}</td><td className={`${td} ${r.failed ? 'font-semibold text-holly-600' : ''}`}>{r.failed ?? 0}</td><td className={td}>{r.cancelled ?? 0}</td></tr>
                )
              })}
            </Table>
          )}
          {can.write && (
            <div className="mt-4 flex flex-wrap gap-2">
              <Button variant="secondary" onClick={() => ask('Retry failed emails', 'Failed non-assignment emails are queued again. Assignment emails are excluded: resend those individually after checking with the employee.', async () => {
                const r = await api<{ requeued: number }>('/emails/retry', { body: { event_id: eid } })
                flash.ok(`${r.requeued} emails re-queued.`)
                await reloadAll()
              }, 'Retry')}>Retry failed</Button>
              <Button variant="secondary" onClick={async () => { await api('/emails/process', { method: 'POST' }).catch(flash.fail); await reloadAll() }}>Process queue now</Button>
            </div>
          )}
        </Card>
      </div>

      <Card title="Email log">
        <div className="mb-3 flex flex-wrap gap-3">
          <select className={`${inputCls} max-w-xs`} value={filter.status} onChange={(e) => setFilter({ ...filter, status: e.target.value })} aria-label="Status filter">
            <option value="">All statuses</option>
            {['pending', 'sending', 'accepted', 'failed', 'cancelled'].map((x) => <option key={x} value={x}>{humanize(x)}</option>)}
          </select>
          <select className={`${inputCls} max-w-xs`} value={filter.template} onChange={(e) => setFilter({ ...filter, template: e.target.value })} aria-label="Template filter">
            <option value="">All templates</option>
            {templates.map((x) => <option key={x} value={x}>{humanize(x)}</option>)}
          </select>
        </div>
        {jobs.loading && !jobs.data ? <Spinner /> : (
          <Table head={['#', 'Template', 'To', 'Status', 'Attempts', 'Sent', 'Error', '']} empty={(jobs.data ?? []).length === 0}>
            {(jobs.data ?? []).map((j) => (
              <tr key={j.id}>
                <td className={td}>{j.id}</td>
                <td className={td}>{humanize(j.template)}</td>
                <td className={td}>{j.to_email}</td>
                <td className={td}><Badge tone={statusTone(j.status)}>{humanize(j.status)}</Badge></td>
                <td className={td}>{j.attempts}</td>
                <td className={td}>{fmtDateTime(j.sent_at)}</td>
                <td className={`${td} max-w-xs truncate text-xs text-holly-600`} title={j.last_error ?? ''}>{j.last_error}</td>
                <td className={td}>{can.write && j.status === 'pending' && <button className="text-xs text-holly-600 underline" onClick={async () => { await api(`/emails/jobs/${j.id}/cancel`, { method: 'POST' }).catch(flash.fail); await jobs.reload() }}>Cancel</button>}</td>
              </tr>
            ))}
          </Table>
        )}
      </Card>

      <Modal open={!!previewKey} title={preview.data?.subject ?? 'Preview'} onClose={() => setPreviewKey(null)}>
        {preview.data ? <iframe title="Email preview" sandbox="" className="h-[60vh] w-full rounded border" srcDoc={preview.data.html} /> : <Spinner />}
      </Modal>
      {dialog}
    </>
  )
}
