import { useState } from 'react'
import { api, fmtDateTime } from '../api'
import { Alert, Badge, Button, Card, useConfirm, type Tone } from '../components/ui'
import { useAdmin } from './AdminContext'

export function ShareLink() {
  const url = `${window.location.origin}/register`
  const [copied, setCopied] = useState(false)
  return (
    <Card title="Registration link for employees" className="mb-6">
      <p className="mb-3 text-sm text-slate-600">Share this one link (email, WhatsApp group, notice board). Each employee fills it once; duplicates by employee ID or email are blocked automatically.</p>
      <div className="flex flex-wrap items-center gap-2">
        <code className="flex-1 truncate rounded-lg border border-paper-200 bg-paper px-3 py-2 text-sm">{url}</code>
        <Button variant="secondary" onClick={async () => {
          await navigator.clipboard.writeText(url)
          setCopied(true)
          setTimeout(() => setCopied(false), 2000)
        }}>{copied ? 'Copied' : 'Copy link'}</Button>
        <a className="text-sm font-medium text-navy-700 underline decoration-dotted underline-offset-4" href="/register" target="_blank" rel="noreferrer">Open form</a>
      </div>
    </Card>
  )
}

const STATE: Record<string, { tone: Tone; label: string }> = {
  done: { tone: 'green', label: 'Done' },
  scheduled: { tone: 'blue', label: 'Scheduled' },
  skipped: { tone: 'gray', label: 'Skipped' },
  failed: { tone: 'red', label: 'Failed' },
  off: { tone: 'gray', label: 'Off' },
  not_set: { tone: 'orange', label: 'Date not set' },
}

export function Automation({ onChanged, flashOk }: { onChanged: () => Promise<void>; flashOk: (s: string) => void }) {
  const { event, can } = useAdmin()
  const { ask, dialog } = useConfirm()
  if (!event) return null
  const armed = event.automation_enabled
  const canArm = can.write && !armed && event.status !== 'DRAFT' && event.schedule_problems.length === 0
    && !['EVENT_COMPLETED', 'ARCHIVED'].includes(event.status)

  return (
    <Card
      title={<span className="flex items-center gap-2">Automation {armed ? <Badge tone="green">Armed</Badge> : <Badge tone="gray">Off</Badge>}</span>}
      className="mb-6"
      actions={can.write && (armed ? (
        <Button variant="secondary" onClick={() => ask('Pause automation', 'Scheduled steps stop until you arm automation again. Nothing already sent is affected.', async () => {
          await api(`/events/${event.id}/automation/disarm`, { method: 'POST' }); await onChanged(); flashOk('Automation paused.')
        }, 'Pause')}>Pause</Button>
      ) : (
        <Button variant="success" disabled={!canArm} onClick={() => ask('Arm automation',
          <div className="space-y-2">
            <p>Arming is your HR approval for the whole schedule below. At each time the system will act on its own, including <strong>generating and emailing assignments</strong> at {fmtDateTime(event.assignment_release_at)}.</p>
            <p>Every step is checked first. If a check fails (for example too few confirmed participants), automation stops and HR is emailed. Dates can still be changed until each step runs.</p>
          </div>,
          async () => { await api(`/events/${event.id}/automation/arm`, { method: 'POST' }); await onChanged(); flashOk('Automation armed.') },
          'Arm automation', 'success')}>Arm automation</Button>
      ))}
    >
      {event.status === 'DRAFT' && <div className="mb-3"><Alert tone="info">Approve the event (Lifecycle above) before arming automation.</Alert></div>}
      {event.automation_error && <div className="mb-3"><Alert tone="error">Automation stopped: {event.automation_error}</Alert></div>}
      {event.schedule_problems.length > 0 && <div className="mb-3"><Alert tone="warning"><ul className="list-disc pl-5">{event.schedule_problems.map((p) => <li key={p}>{p}</li>)}</ul></Alert></div>}
      <ol className="relative space-y-4 border-l-2 border-paper-200 pl-6">
        {event.automation_plan.map((s) => {
          const st = STATE[s.state] ?? { tone: 'gray' as Tone, label: s.state }
          return (
            <li key={s.key} className="relative">
              <span className={`absolute -left-[31px] top-1 h-3.5 w-3.5 rounded-full border-2 border-white ${s.state === 'done' ? 'bg-pine-600' : s.state === 'failed' ? 'bg-holly-600' : 'bg-slate-300'}`} />
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <span className="font-medium">{s.label}</span>
                <Badge tone={st.tone}>{st.label}</Badge>
              </div>
              <div className="text-xs text-slate-500">
                {s.at ? fmtDateTime(s.at) : 'No date set'}
                {s.done_at && ` · ran ${fmtDateTime(s.done_at)}`}
                {s.detail && ` · ${s.detail}`}
              </div>
            </li>
          )
        })}
      </ol>
      {!armed && can.write && <p className="mt-4 text-xs text-slate-500">While automation is off you can run every step by hand from the other pages.</p>}
      {dialog}
    </Card>
  )
}
