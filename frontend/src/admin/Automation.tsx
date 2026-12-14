import { useEffect, useState } from 'react'
import { Link, Navigate } from 'react-router'
import QRCode from 'qrcode'
import { api, fmtDate, fmtDateTime } from '../api'
import { ChristmasScene, Logo } from '../components/festive'
import type { EventT } from '../types'
import { Alert, Badge, Button, Card, useConfirm, type Tone } from '../components/ui'
import { useAdmin } from './AdminContext'

function useQr(text: string, size = 220) {
  const [src, setSrc] = useState<string | null>(null)
  useEffect(() => {
    QRCode.toDataURL(text, { width: size, margin: 1, color: { dark: '#14213d', light: '#ffffff' }, errorCorrectionLevel: 'M' })
      .then(setSrc).catch(() => setSrc(null))
  }, [text, size])
  return src
}

function CopyButton({ text, label }: { text: string; label: string }) {
  const [copied, setCopied] = useState(false)
  return (
    <Button variant="secondary" onClick={async () => {
      await navigator.clipboard.writeText(text)
      setCopied(true)
      setTimeout(() => setCopied(false), 1800)
    }}>{copied ? 'Copied' : label}</Button>
  )
}

export function announcement(e: EventT, url: string) {
  const lines = [
    `Secret Santa 2026 is here!`,
    ``,
    `Join the APIS Head Office gift exchange: one colleague, one gift, and a little mystery before Christmas.`,
    ``,
    `Register (2 minutes): ${url}`,
    e.registration_end ? `Last date: ${fmtDateTime(e.registration_end)}` : '',
    e.assignment_release_at ? `Your match arrives by email: ${fmtDateTime(e.assignment_release_at)}` : '',
    e.event_date ? `Gift exchange: ${fmtDate(e.event_date)}${e.venue ? `, ${e.venue}` : ''}` : '',
    e.gift_budget ? `Budget: ${e.gift_budget}` : '',
    ``,
    `Use your official email and click the confirmation link we send you.`,
    ``,
    `HR Team, APIS India Limited`,
  ]
  return lines.filter((l, i) => l !== '' || lines[i - 1] !== '').join('\n')
}

export function ShareLink() {
  const { event } = useAdmin()
  const url = event?.registration_url ?? `${window.location.origin}/register`
  const qr = useQr(url, 440)
  if (!event) return null
  const text = announcement(event, url)
  return (
    <Card title="Share with employees" className="mb-6">
      <div className="grid grid-cols-1 gap-6 md:grid-cols-[1fr_auto]">
        <div className="space-y-4">
          <p className="text-sm text-muted">One link for everyone. Each person fills it once; repeats by employee ID or email are blocked automatically.</p>
          <div className="flex flex-wrap items-center gap-2">
            <code className="min-w-0 flex-1 truncate rounded-lg border border-paper-200 bg-paper px-3 py-2 text-sm">{url}</code>
            <CopyButton text={url} label="Copy link" />
            <a className="text-sm font-semibold text-navy-700 underline decoration-dotted underline-offset-4" href="/register" target="_blank" rel="noreferrer">Open form</a>
          </div>
          <details className="group rounded-xl border border-paper-200 bg-paper/60">
            <summary className="flex cursor-pointer list-none items-center justify-between px-4 py-3 text-sm font-semibold text-ink">
              Announcement for email or WhatsApp
              <svg width="14" height="14" viewBox="0 0 14 14" className="transition group-open:rotate-180" aria-hidden="true"><path d="M3 5l4 4 4-4" stroke="currentColor" strokeWidth="1.8" fill="none" strokeLinecap="round" /></svg>
            </summary>
            <div className="space-y-3 px-4 pb-4">
              <pre className="whitespace-pre-wrap rounded-lg border border-paper-200 bg-white p-3 font-sans text-sm text-slate-700">{text}</pre>
              <div className="flex flex-wrap gap-2">
                <CopyButton text={text} label="Copy announcement" />
                <a className="inline-flex items-center rounded-lg border border-paper-200 bg-white px-4 py-2 text-sm font-semibold text-ink hover:bg-honey-50"
                   href={`https://wa.me/?text=${encodeURIComponent(text)}`} target="_blank" rel="noreferrer">Share on WhatsApp</a>
              </div>
            </div>
          </details>
        </div>
        <div className="flex flex-col items-center gap-2">
          {qr ? <img src={qr} alt="QR code for the registration form" className="h-36 w-36 rounded-xl border border-paper-200 p-1" /> : <div className="skeleton h-36 w-36 rounded-xl" />}
          <div className="flex gap-3 text-xs font-semibold">
            {qr && <a href={qr} download="secret-santa-qr.png" className="text-navy-700 underline decoration-dotted underline-offset-4">Download QR</a>}
            <Link to="/admin/poster" target="_blank" className="text-navy-700 underline decoration-dotted underline-offset-4">Print poster</Link>
          </div>
        </div>
      </div>
    </Card>
  )
}

/** A4 notice-board poster with the QR code. Opens in its own tab; the browser print dialog does the rest. */
export function Poster() {
  const { user, loading, event } = useAdmin()
  const url = event?.registration_url ?? `${window.location.origin}/register`
  const qr = useQr(url, 600)
  if (loading) return null
  if (!user) return <Navigate to="/admin/login" replace />
  return (
    <div className="min-h-full bg-slate-200 py-8 print:bg-white print:py-0">
      <style>{'@page { size: A4; margin: 0 } @media print { .no-print { display: none } }'}</style>
      <div className="no-print mx-auto mb-4 flex max-w-[210mm] justify-between">
        <span className="text-sm text-muted">A4 poster for the notice board.</span>
        <Button onClick={() => window.print()}>Print</Button>
      </div>
      <div className="relative mx-auto flex h-[297mm] w-[210mm] flex-col overflow-hidden night text-white shadow-2xl print:shadow-none" style={{ printColorAdjust: 'exact', WebkitPrintColorAdjust: 'exact' }}>
        <div className="relative flex flex-1 flex-col items-center px-[18mm] pt-[22mm] text-center">
          <Logo className="h-[22mm]" />
          <p className="mt-[9mm] rounded-full bg-white/10 px-[5mm] py-[1.5mm] text-[11pt] font-medium">Head Office, Christmas 2026</p>
          <h1 className="font-display mt-[5mm] text-[60pt]">Secret Santa <em className="text-honey-300">2026</em></h1>
          <p className="mt-[6mm] max-w-[140mm] text-[14pt] leading-snug text-white/80">One colleague, one gift, and a little mystery before Christmas.</p>
          <div className="mt-[10mm] rounded-[6mm] bg-white p-[5mm]">
            {qr && <img src={qr} alt="" className="h-[62mm] w-[62mm]" />}
          </div>
          <p className="mt-[5mm] text-[13pt] font-semibold">Scan to register &middot; 2 minutes</p>
          <p className="text-[10pt] text-white/60">{url}</p>
          {event && (
            <div className="mt-auto mb-[16mm] grid w-full grid-cols-3 gap-[4mm] text-left">
              {[
                ['Register by', fmtDateTime(event.registration_end)],
                ['Your match by email', fmtDateTime(event.assignment_release_at)],
                ['Gift exchange', fmtDate(event.event_date)],
              ].map(([k, v]) => (
                <div key={k} className="rounded-[4mm] border border-white/15 bg-white/5 p-[4mm]">
                  <div className="text-[9pt] font-medium text-white/65">{k}</div>
                  <div className="mt-[1mm] text-[12pt] font-semibold">{v}</div>
                </div>
              ))}
            </div>
          )}
        </div>
        <div className="pointer-events-none absolute -bottom-[14mm] -right-[18mm] w-[80mm] opacity-90"><ChristmasScene /></div>
      </div>
    </div>
  )
}

const STATE: Record<string, { tone: Tone; label: string }> = {
  done: { tone: 'green', label: 'Done' },
  scheduled: { tone: 'blue', label: 'Scheduled' },
  skipped: { tone: 'gray', label: 'Skipped' },
  failed: { tone: 'red', label: 'Failed' },
  off: { tone: 'gray', label: 'Off' },
  not_set: { tone: 'orange', label: 'Date not set' },
  manual: { tone: 'green', label: 'Done by HR' },
  passed: { tone: 'gray', label: 'Not needed' },
  paused: { tone: 'gray', label: 'Waiting: automation off' },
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
              <span className={`absolute -left-[31px] top-1 h-3.5 w-3.5 rounded-full border-2 border-white ${['done', 'manual'].includes(s.state) ? 'bg-pine-600' : s.state === 'failed' ? 'bg-holly-600' : 'bg-slate-300'}`} />
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <span className="font-medium">{s.label}</span>
                <Badge tone={st.tone}>{st.label}</Badge>
              </div>
              <div className="text-xs text-muted">
                {s.at ? fmtDateTime(s.at) : 'No date set'}
                {s.done_at && ` · ran ${fmtDateTime(s.done_at)}`}
                {s.detail && ` · ${s.detail}`}
              </div>
            </li>
          )
        })}
      </ol>
      {!armed && can.write && <p className="mt-4 text-xs text-muted">While automation is off you can run every step by hand from the other pages.</p>}
      {dialog}
    </Card>
  )
}
