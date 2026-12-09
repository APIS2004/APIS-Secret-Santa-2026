import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { api, fmtDate, fmtDateTime } from '../api'
import { Alert, Button, Field, inputCls } from '../components/ui'
import { GiftOpen } from '../components/festive'
import { CalendarLink, Panel, PreferenceFields, Shell, type Prefs } from './EmployeePages'
import { PhotoPicker } from './PhotoPicker'

interface PublicEvent {
  name: string
  event_date: string | null
  registration_end: string | null
  assignment_release_at: string | null
  gift_budget: string | null
  venue: string | null
  instructions: string | null
  status: string
  registration_open: boolean
  allowed_email_domains: string[]
  departments: string[]
  locations: string[]
  require_email_verification: boolean
}

const blank = { employee_code: '', name: '', email: '', department: '', designation: '', location: '' }

export default function Register() {
  const [event, setEvent] = useState<PublicEvent | null | undefined>(undefined)
  const [f, setF] = useState(blank)
  const [prefs, setPrefs] = useState<Prefs>({ gift_preference: '', interests: '', avoid: '', wishlist: '' })
  const [photo, setPhoto] = useState<string | null>(null)
  const [consent, setConsent] = useState(false)
  const [website, setWebsite] = useState('') // honeypot
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState<{ status: string; message: string } | null>(null)

  useEffect(() => {
    api<{ event: PublicEvent | null }>('/public/event').then((r) => setEvent(r.event)).catch(() => setEvent(null))
  }, [])

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      const r = await api<{ status: string; message: string }>('/public/register', {
        body: { ...f, ...prefs, gift_image: photo, location: f.location || null, designation: f.designation || null, consent, website },
      })
      setDone(r)
      window.scrollTo({ top: 0, behavior: 'smooth' })
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Registration failed')
    } finally {
      setBusy(false)
    }
  }

  if (event === undefined) return <Shell><Panel><div className="space-y-3"><div className="skeleton h-6 w-1/2 rounded" /><div className="skeleton h-4 w-3/4 rounded" /><div className="skeleton h-4 w-2/3 rounded" /></div></Panel></Shell>
  if (event === null)
    return (
      <Shell lead="The HR team is getting things ready.">
        <Panel>
          <h2 className="font-display text-2xl font-semibold text-navy-900">Registration is not open yet</h2>
          <p className="mt-2 text-sm text-slate-600">You will get an email when it opens. Please check back soon.</p>
        </Panel>
      </Shell>
    )

  const set = (k: keyof typeof blank) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value })
  const domainHint = event.allowed_email_domains.length ? `Your official ${event.allowed_email_domains.map((d) => '@' + d).join(' or ')} address.` : undefined
  const countdown = event.event_date ? `${event.event_date}T00:00:00+05:30` : null

  const facts = (
    <aside className="rise rise-2 space-y-4 lg:sticky lg:top-6">
      <div className="overflow-hidden rounded-3xl border border-paper-200 bg-white shadow-[0_24px_48px_-28px_rgba(20,33,61,.35)]">
        <div className="honeycomb bg-honey-50 px-6 py-5">
          <p className="text-[11px] font-semibold uppercase tracking-[0.22em] text-honey-800">The details</p>
          <p className="font-display mt-1 text-xl font-semibold text-navy-900">{event.name}</p>
        </div>
        <dl className="divide-y divide-paper-200 px-6 text-sm">
          {[
            ['Gift exchange', fmtDate(event.event_date)],
            ['Budget', event.gift_budget],
            ['Venue', event.venue],
            ['Register by', fmtDateTime(event.registration_end)],
            ['Matches emailed', event.assignment_release_at ? fmtDateTime(event.assignment_release_at) : null],
          ].filter(([, v]) => v && v !== '-').map(([k, v]) => (
            <div key={k} className="flex justify-between gap-4 py-3"><dt className="text-slate-500">{k}</dt><dd className="text-right font-semibold text-navy-900">{v}</dd></div>
          ))}
        </dl>
      </div>
      {event.instructions && <p className="whitespace-pre-line rounded-2xl border border-paper-200 bg-white/70 p-5 text-sm leading-relaxed text-slate-700">{event.instructions}</p>}
    </aside>
  )

  return (
    <Shell wide countdownTo={countdown} lead="Fill this in once. We will match everyone at random and email you the colleague you are buying for.">
      <div className="grid items-start gap-6 lg:grid-cols-[1fr_320px]">
        {done ? (
          <Panel className="text-center">
            <GiftOpen />
            <h2 className="font-display mt-2 text-3xl font-semibold text-navy-900">{done.status === 'registered' ? "You're on the list" : "You're already registered"}</h2>
            <p className="mx-auto mt-3 max-w-md text-sm leading-relaxed text-slate-600">{done.message}</p>
            {done.status === 'registered' && event.require_email_verification && (
              <div className="mx-auto mt-6 max-w-md rounded-2xl border border-honey-300 bg-honey-50 p-4 text-left text-sm text-honey-800">
                <strong className="block text-navy-900">One more step</strong>
                Open the email from the HR team and click <em>Confirm my registration</em>. Not there? Check spam, or submit this form again with the same details and we will resend it.
              </div>
            )}
            {event.event_date && <div className="mt-6 flex justify-center"><CalendarLink /></div>}
          </Panel>
        ) : !event.registration_open ? (
          <Panel>
            <h2 className="font-display text-2xl font-semibold text-navy-900">Registration is closed</h2>
            <p className="mt-2 text-sm text-slate-600">Thank you to everyone who signed up. If you registered, your match will arrive by email. For any change, please contact the HR team.</p>
          </Panel>
        ) : (
          <Panel>
            <form onSubmit={submit} className="space-y-8" noValidate={false}>
              <Section n={1} title="About you" note="So we can find you and email your match.">
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="Employee ID"><input className={inputCls} required maxLength={64} value={f.employee_code} onChange={set('employee_code')} autoComplete="off" placeholder="e.g. APIS1024" /></Field>
                  <Field label="Full name"><input className={inputCls} required minLength={2} maxLength={200} value={f.name} onChange={set('name')} autoComplete="name" /></Field>
                  <div className="sm:col-span-2">
                    <Field label="Work email" hint={domainHint}><input className={inputCls} type="email" required value={f.email} onChange={set('email')} autoComplete="email" placeholder="name@apisindia.com" /></Field>
                  </div>
                  <Field label="Department">
                    {event.departments.length ? (
                      <select className={inputCls} required value={f.department} onChange={set('department')}>
                        <option value="">Choose your department</option>
                        {event.departments.map((d) => <option key={d}>{d}</option>)}
                      </select>
                    ) : <input className={inputCls} required maxLength={120} value={f.department} onChange={set('department')} />}
                  </Field>
                  <Field label="Designation" hint="Optional"><input className={inputCls} maxLength={120} value={f.designation} onChange={set('designation')} /></Field>
                  {event.locations.length > 1 && (
                    <Field label="Location">
                      <select className={inputCls} required value={f.location} onChange={set('location')}>
                        <option value="">Choose</option>
                        {event.locations.map((d) => <option key={d}>{d}</option>)}
                      </select>
                    </Field>
                  )}
                </div>
              </Section>
              <Section n={2} title="Gift hints" note="Only your Secret Santa sees these. A line or two is plenty.">
                <PreferenceFields v={prefs} set={(k, val) => setPrefs({ ...prefs, [k]: val })} />
                <div className="mt-4"><PhotoPicker value={photo} onChange={setPhoto} /></div>
              </Section>
              <div className="hidden" aria-hidden="true">
                <label>Website<input tabIndex={-1} autoComplete="off" value={website} onChange={(e) => setWebsite(e.target.value)} /></label>
              </div>
              <div className="space-y-5 border-t border-paper-200 pt-6">
                <label className="flex cursor-pointer items-start gap-3 rounded-2xl border border-paper-200 bg-paper p-4 text-sm leading-relaxed transition hover:border-honey-300">
                  <input type="checkbox" className="mt-1 h-4 w-4 accent-[#b3202a]" checked={consent} onChange={(e) => setConsent(e.target.checked)} required />
                  <span>Count me in. I understand my name, department and gift hints will be shared with the colleague who becomes my Secret Santa.</span>
                </label>
                {error && <Alert tone="error">{error}</Alert>}
                <div className="flex flex-wrap items-center gap-4">
                  <Button type="submit" variant="success" busy={busy} className="px-7 py-3 text-base">Register</Button>
                  <p className="text-xs text-slate-500">One registration per person. For changes later, contact the HR team.</p>
                </div>
              </div>
            </form>
          </Panel>
        )}
        {facts}
      </div>
    </Shell>
  )
}

function Section({ n, title, note, children }: { n: number; title: string; note: string; children: ReactNode }) {
  return (
    <fieldset>
      <legend className="mb-5 flex items-baseline gap-3">
        <span className="font-display text-3xl font-semibold leading-none text-honey-500">{n}</span>
        <span>
          <span className="font-display block text-xl font-semibold text-navy-900">{title}</span>
          <span className="block text-sm text-slate-500">{note}</span>
        </span>
      </legend>
      {children}
    </fieldset>
  )
}
