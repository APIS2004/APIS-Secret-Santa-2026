import { useEffect, useState, type FormEvent } from 'react'
import { api, fromLocalInput, toLocalInput } from '../api'
import { Alert, Badge, Button, Card, Field, humanize, inputCls, PageHeader, statusTone, useConfirm } from '../components/ui'
import { useFlash } from '../hooks'
import type { EventT } from '../types'
import { useAdmin } from './AdminContext'
import { Automation, ShareLink } from './Automation'
import { milestone } from './Milestone'

const LOCKED_AFTER = ['PARTICIPANTS_APPROVED', 'ASSIGNMENTS_GENERATED', 'ASSIGNMENTS_RELEASED', 'EVENT_COMPLETED', 'ARCHIVED']

const ACTION_INFO: Record<string, { label: string; body: string; variant?: 'primary' | 'success' | 'danger' | 'secondary' }> = {
  approve: { label: 'Approve event', body: 'Confirms the event configuration has HR approval. Registration can be opened next.', variant: 'success' },
  unapprove: { label: 'Back to draft', body: 'Returns the event to draft for further changes.', variant: 'secondary' },
  open_registration: { label: 'Open registration', body: 'Employees with a valid link can register until the registration end time.', variant: 'success' },
  close_registration: { label: 'Close registration', body: 'Employees can no longer register, withdraw or change their wishlist.', variant: 'danger' },
  complete: { label: 'Mark event completed', body: 'Marks the gift exchange as done. Feedback stays open.', variant: 'primary' },
  archive: { label: 'Archive event', body: 'Archives the event. It becomes read-only.', variant: 'secondary' },
}

const blank = {
  name: 'APIS Secret Santa 2026', event_date: '2026-12-25', event_time: '', registration_start: '2026-12-10T10:00', registration_end: '2026-12-14T18:00', assignment_date: '2026-12-17',
  gift_budget: '', venue: '', instructions: '', eligible_locations: 'Head Office', active_statuses: 'Active',
  allow_mutual_pairs: false, avoid_same_department: false, require_separate_approver: true,
  allowed_email_domains: 'apisindia.com', departments: '', require_email_verification: true, require_master_match: false,
  assignment_release_at: '2026-12-17T11:00', send_gift_reminder: true, gift_reminder_days: 3, send_final_reminder: true,
  send_event_day_email: true, send_feedback_request: true,
}
type Form = typeof blank

function toForm(e: EventT): Form {
  return {
    name: e.name, event_date: e.event_date ?? '', event_time: e.event_time ?? '', registration_start: toLocalInput(e.registration_start),
    registration_end: toLocalInput(e.registration_end), assignment_date: e.assignment_date ?? '', gift_budget: e.gift_budget ?? '',
    venue: e.venue ?? '', instructions: e.instructions ?? '', eligible_locations: e.eligible_locations, active_statuses: e.active_statuses,
    allow_mutual_pairs: e.allow_mutual_pairs, avoid_same_department: e.avoid_same_department, require_separate_approver: e.require_separate_approver,
    allowed_email_domains: e.allowed_email_domains, departments: e.departments ?? '', require_email_verification: e.require_email_verification,
    require_master_match: e.require_master_match, assignment_release_at: toLocalInput(e.assignment_release_at),
    send_gift_reminder: e.send_gift_reminder, gift_reminder_days: e.gift_reminder_days, send_final_reminder: e.send_final_reminder,
    send_event_day_email: e.send_event_day_email, send_feedback_request: e.send_feedback_request,
  }
}

export default function EventSettings() {
  const { event, refreshEvents, selectEvent, can } = useAdmin()
  // 'New event' was clicked; with no event at all the page also shows the create form.
  // Derived, so an event list that loads after the first render still shows the event.
  const [newEvent, setNewEvent] = useState(false)
  const creating = newEvent || !event
  const [form, setForm] = useState<Form>(event ? toForm(event) : blank)
  const [busy, setBusy] = useState(false)
  const flash = useFlash()
  const { ask, dialog } = useConfirm()

  useEffect(() => {
    if (event && !creating) setForm(toForm(event))
  }, [event, creating])

  const locked = !creating && event ? LOCKED_AFTER.includes(event.status) : false
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm((f) => ({ ...f, [k]: v }))

  async function save(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    const payload: Record<string, unknown> = {
      ...form,
      event_date: form.event_date || null,
      assignment_date: form.assignment_date || null,
      registration_start: fromLocalInput(form.registration_start),
      registration_end: fromLocalInput(form.registration_end),
      assignment_release_at: fromLocalInput(form.assignment_release_at),
      gift_reminder_days: Number(form.gift_reminder_days) || 3,
    }
    if (locked) {
      for (const k of ['eligible_locations', 'active_statuses', 'allow_mutual_pairs', 'avoid_same_department', 'require_separate_approver', 'registration_start', 'registration_end',
        'require_email_verification', 'require_master_match', 'allowed_email_domains']) delete payload[k]
    }
    try {
      if (creating || !event) {
        const created = await api<EventT>('/events', { body: payload })
        await refreshEvents()
        selectEvent(created.id)
        setNewEvent(false)
        flash.ok('Event created.')
      } else {
        await api<EventT>(`/events/${event.id}`, { method: 'PUT', body: payload })
        await refreshEvents()
        flash.ok('Settings saved.')
      }
    } catch (err) {
      flash.fail(err)
    } finally {
      setBusy(false)
    }
  }

  const ro = !can.write

  return (
    <>
      <PageHeader
        title={creating ? 'Create event' : 'Event settings'}
        subtitle={!creating && event ? <>Status: <Badge tone={statusTone(event.status)}>{humanize(event.status)}</Badge></> : 'Configure the Secret Santa event without changing code.'}
        actions={can.write && !creating && <Button variant="secondary" onClick={() => { setNewEvent(true); setForm(blank) }}>New event</Button>}
      />
      {flash.msg && <div className="mb-4"><Alert tone={flash.msg.tone}>{flash.msg.text}</Alert></div>}

      {!creating && event && can.write && event.available_actions.some((a) => ACTION_INFO[a]) && (
        <Card title="Lifecycle" className="mb-6">
          <div className="flex flex-wrap gap-2">
            {event.available_actions.filter((a) => ACTION_INFO[a]).map((a) => (
              <Button key={a} variant={ACTION_INFO[a].variant} onClick={() => ask(ACTION_INFO[a].label, ACTION_INFO[a].body, async () => {
                await api(`/events/${event.id}/actions/${a}`, { method: 'POST' })
                await refreshEvents()
                flash.ok(`${ACTION_INFO[a].label}: done.`)
                if (a === 'close_registration') milestone({
                  stamp: 'Registration closed', text: 'Nobody else can join. Next: approve the participants.',
                  undo: { label: 'Undo', run: async () => { await api(`/events/${event.id}/actions/open_registration`, { method: 'POST' }); await refreshEvents() } },
                })
                if (a === 'complete') milestone({ stamp: 'Event complete', text: 'Thank you, HR team. Feedback stays open for everyone.' })
              }, ACTION_INFO[a].label, ACTION_INFO[a].variant)}>
                {ACTION_INFO[a].label}
              </Button>
            ))}
          </div>
          <p className="mt-3 text-xs text-muted">Participant approval, assignment generation and release have their own pages with validation checks.</p>
        </Card>
      )}

      {!creating && event && <ShareLink />}
      {!creating && event && <Automation onChanged={refreshEvents} flashOk={flash.ok} />}

      <form onSubmit={save}>
        <Card title="Event details" actions={can.write && <Button type="submit" busy={busy}>{creating ? 'Create event' : 'Save changes'}</Button>}>
          <fieldset disabled={ro} className="grid grid-cols-1 gap-5 md:grid-cols-2">
            <Field label="Event name"><input className={inputCls} required value={form.name} onChange={(e) => set('name', e.target.value)} /></Field>
            <Field label="Gift exchange date"><input className={inputCls} type="date" value={form.event_date} onChange={(e) => set('event_date', e.target.value)} /></Field>
            <Field label="Registration opens (IST)"><input className={inputCls} type="datetime-local" disabled={locked} value={form.registration_start} onChange={(e) => set('registration_start', e.target.value)} /></Field>
            <Field label="Registration closes (IST)" hint="Registration is refused after this time even if still marked open."><input className={inputCls} type="datetime-local" disabled={locked} value={form.registration_end} onChange={(e) => set('registration_end', e.target.value)} /></Field>
            <Field label="Assignments emailed at (IST)" hint="With automation armed, assignments are generated, checked and emailed at this time.">
              <input className={inputCls} type="datetime-local" value={form.assignment_release_at} onChange={(e) => set('assignment_release_at', e.target.value)} />
            </Field>
            <Field label="Gift budget" hint="Shown in emails, e.g. Rs 300 to Rs 500 (pending HR approval)."><input className={inputCls} value={form.gift_budget} onChange={(e) => set('gift_budget', e.target.value)} /></Field>
            <Field label="Venue"><input className={inputCls} value={form.venue} onChange={(e) => set('venue', e.target.value)} /></Field>
            <Field label="Exchange time" hint="Shown on the event-day page, for example 4:00 pm."><input className={inputCls} maxLength={40} value={form.event_time} onChange={(e) => set('event_time', e.target.value)} /></Field>
            <div className="md:col-span-2">
              <Field label="Instructions for employees"><textarea className={inputCls} rows={3} value={form.instructions} onChange={(e) => set('instructions', e.target.value)} /></Field>
            </div>
          </fieldset>
        </Card>
        <Card title="Eligibility & allocation rules" className="mt-6">
          {locked && <div className="mb-4"><Alert tone="warning">These rules are locked because participants are already approved.</Alert></div>}
          <fieldset disabled={ro || locked} className="grid grid-cols-1 gap-5 md:grid-cols-2">
            <Field label="Eligible location values" hint="Comma-separated, exactly as they appear in the HR master (case-insensitive).">
              <input className={inputCls} value={form.eligible_locations} onChange={(e) => set('eligible_locations', e.target.value)} />
            </Field>
            <Field label="Active employment status values" hint="Comma-separated, e.g. Active, Confirmed.">
              <input className={inputCls} value={form.active_statuses} onChange={(e) => set('active_statuses', e.target.value)} />
            </Field>
            <label className="flex items-start gap-3 text-sm">
              <input type="checkbox" className="mt-1" checked={form.allow_mutual_pairs} onChange={(e) => set('allow_mutual_pairs', e.target.checked)} />
              <span><span className="font-medium">Allow mutual pairs</span><br /><span className="text-muted">If off, nobody is paired both ways (A gives to B and B gives to A). Needs at least 3 participants.</span></span>
            </label>
            <label className="flex items-start gap-3 text-sm">
              <input type="checkbox" className="mt-1" checked={form.avoid_same_department} onChange={(e) => set('avoid_same_department', e.target.checked)} />
              <span><span className="font-medium">Avoid same-department pairs</span><br /><span className="text-muted">Pending HR decision. Allocation fails if one department is more than half of participants.</span></span>
            </label>
            <label className="flex items-start gap-3 text-sm md:col-span-2">
              <input type="checkbox" className="mt-1" checked={form.require_separate_approver} onChange={(e) => set('require_separate_approver', e.target.checked)} />
              <span><span className="font-medium">A second HR admin must approve the draw</span><br /><span className="text-muted">The person who generates the draw cannot approve it. Automatic release waits for this approval. Turn off only if a single HR admin runs the event.</span></span>
            </label>
          </fieldset>
        </Card>
        <Card title="Registration form" className="mt-6">
          <fieldset disabled={ro || locked} className="grid grid-cols-1 gap-5 md:grid-cols-2">
            <Field label="Allowed email domains" hint="Comma-separated. Only these addresses can register, e.g. apisindia.com.">
              <input className={inputCls} value={form.allowed_email_domains} onChange={(e) => set('allowed_email_domains', e.target.value)} />
            </Field>
            <Field label="Department choices" hint="Comma-separated list shown as a dropdown. Leave empty for free text.">
              <input className={inputCls} value={form.departments} onChange={(e) => set('departments', e.target.value)} />
            </Field>
            <label className="flex items-start gap-3 text-sm">
              <input type="checkbox" className="mt-1" checked={form.require_email_verification} onChange={(e) => set('require_email_verification', e.target.checked)} />
              <span><span className="font-medium">Require email confirmation</span><br /><span className="text-muted">Recommended. Only people who click the emailed link enter the draw, so nobody can sign up a colleague.</span></span>
            </label>
            <label className="flex items-start gap-3 text-sm">
              <input type="checkbox" className="mt-1" checked={form.require_master_match} onChange={(e) => set('require_master_match', e.target.checked)} />
              <span><span className="font-medium">Only employees in the imported HR master</span><br /><span className="text-muted">Turn on after importing the employee master to reject unknown employee IDs.</span></span>
            </label>
          </fieldset>
        </Card>
        <Card title="Automatic emails" className="mt-6">
          <fieldset disabled={ro} className="grid gap-4 text-sm md:grid-cols-2">
            <label className="flex items-center gap-3"><input type="checkbox" checked={form.send_gift_reminder} onChange={(e) => set('send_gift_reminder', e.target.checked)} />
              Gift reminder <input className={`${inputCls} w-16`} type="number" min={1} max={14} value={form.gift_reminder_days} onChange={(e) => set('gift_reminder_days', Number(e.target.value))} /> days before, 10:00 IST</label>
            <label className="flex items-center gap-3"><input type="checkbox" checked={form.send_final_reminder} onChange={(e) => set('send_final_reminder', e.target.checked)} /> Final reminder the day before, 10:00 IST</label>
            <label className="flex items-center gap-3"><input type="checkbox" checked={form.send_event_day_email} onChange={(e) => set('send_event_day_email', e.target.checked)} /> Event-day email, 09:00 IST</label>
            <label className="flex items-center gap-3"><input type="checkbox" checked={form.send_feedback_request} onChange={(e) => set('send_feedback_request', e.target.checked)} /> Feedback request and final HR report, 17:00 IST</label>
          </fieldset>
        </Card>
      </form>
      {dialog}
    </>
  )
}
