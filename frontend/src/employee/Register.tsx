import { useEffect, useState, type FormEvent } from 'react'
import { Link } from 'react-router'
import { api, fmtDate, fmtDateTime } from '../api'
import { Alert, Button, Field, inputCls, Spinner } from '../components/ui'
import { Panel, PreferenceFields, RequestLink, Shell, type Prefs } from './EmployeePages'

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
        body: { ...f, ...prefs, location: f.location || null, designation: f.designation || null, consent, website },
      })
      setDone(r)
      window.scrollTo({ top: 0, behavior: 'smooth' })
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Registration failed')
    } finally {
      setBusy(false)
    }
  }

  if (event === undefined) return <Shell><Spinner /></Shell>
  if (event === null)
    return <Shell><Panel><h1 className="text-xl font-semibold">Registration is not open yet</h1><p className="mt-2 text-sm text-slate-600">Please check back soon or contact the HR team.</p></Panel></Shell>

  const set = (k: keyof typeof blank) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value })
  const domainHint = event.allowed_email_domains.length ? `Use your official ${event.allowed_email_domains.map((d) => '@' + d).join(' or ')} address.` : undefined

  return (
    <Shell>
      <div className="space-y-5">
        <Panel>
          <h1 className="text-xl font-semibold">{event.name}</h1>
          <dl className="mt-4 grid grid-cols-2 gap-3 rounded-xl bg-[#faf8f5] p-4 text-sm">
            <dt className="text-slate-500">Gift exchange</dt><dd className="font-medium">{fmtDate(event.event_date)}</dd>
            {event.gift_budget && <><dt className="text-slate-500">Gift budget</dt><dd className="font-medium">{event.gift_budget}</dd></>}
            {event.venue && <><dt className="text-slate-500">Venue</dt><dd className="font-medium">{event.venue}</dd></>}
            <dt className="text-slate-500">Register by</dt><dd className="font-medium">{fmtDateTime(event.registration_end)}</dd>
            {event.assignment_release_at && <><dt className="text-slate-500">Assignments emailed</dt><dd className="font-medium">{fmtDateTime(event.assignment_release_at)}</dd></>}
          </dl>
          {event.instructions && <p className="mt-4 whitespace-pre-line text-sm text-slate-700">{event.instructions}</p>}
          <ol className="mt-4 list-decimal space-y-1 pl-5 text-sm text-slate-600">
            <li>Fill in this form once.</li>
            {event.require_email_verification && <li>Click the confirmation link we email you.</li>}
            <li>On {fmtDateTime(event.assignment_release_at) !== '-' ? fmtDateTime(event.assignment_release_at) : 'the assignment date'} you get an email with the colleague you are buying for.</li>
            <li>Bring your wrapped gift on {fmtDate(event.event_date)}.</li>
          </ol>
        </Panel>

        {done ? (
          <Panel>
            <Alert tone="success">{done.message}</Alert>
            {done.status === 'registered' && event.require_email_verification && (
              <p className="mt-3 text-sm text-slate-600">Did not get the email? Check your spam folder, or <Link to="/" className="underline">request a new link</Link>.</p>
            )}
          </Panel>
        ) : !event.registration_open ? (
          <Panel>
            <h2 className="text-lg font-semibold">Registration is closed</h2>
            <p className="mt-2 text-sm text-slate-600">Already registered? Get a link to view your details:</p>
            <div className="mt-3"><RequestLink /></div>
          </Panel>
        ) : (
          <Panel>
            <form onSubmit={submit} className="space-y-5">
              <h2 className="text-lg font-semibold">Your details</h2>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Employee ID"><input className={inputCls} required maxLength={64} value={f.employee_code} onChange={set('employee_code')} autoComplete="off" /></Field>
                <Field label="Full name"><input className={inputCls} required minLength={2} maxLength={200} value={f.name} onChange={set('name')} autoComplete="name" /></Field>
                <div className="sm:col-span-2">
                  <Field label="Official email" hint={domainHint}><input className={inputCls} type="email" required value={f.email} onChange={set('email')} autoComplete="email" /></Field>
                </div>
                <Field label="Department">
                  {event.departments.length ? (
                    <select className={inputCls} required value={f.department} onChange={set('department')}>
                      <option value="">Select</option>
                      {event.departments.map((d) => <option key={d}>{d}</option>)}
                    </select>
                  ) : <input className={inputCls} required maxLength={120} value={f.department} onChange={set('department')} />}
                </Field>
                <Field label="Designation (optional)"><input className={inputCls} maxLength={120} value={f.designation} onChange={set('designation')} /></Field>
                {event.locations.length > 1 && (
                  <Field label="Location">
                    <select className={inputCls} required value={f.location} onChange={set('location')}>
                      <option value="">Select</option>
                      {event.locations.map((d) => <option key={d}>{d}</option>)}
                    </select>
                  </Field>
                )}
              </div>
              <h2 className="pt-2 text-lg font-semibold">Help your Secret Santa</h2>
              <PreferenceFields v={prefs} set={(k, val) => setPrefs({ ...prefs, [k]: val })} />
              <div className="hidden" aria-hidden="true">
                <label>Website<input tabIndex={-1} autoComplete="off" value={website} onChange={(e) => setWebsite(e.target.value)} /></label>
              </div>
              <label className="flex items-start gap-3 text-sm">
                <input type="checkbox" className="mt-1" checked={consent} onChange={(e) => setConsent(e.target.checked)} required />
                <span>I want to take part. I understand my name, department and gift preferences will be shared with the colleague who is my Secret Santa.</span>
              </label>
              {error && <Alert tone="error">{error}</Alert>}
              <Button type="submit" variant="success" busy={busy} className="w-full sm:w-auto">Register</Button>
              <p className="text-xs text-slate-500">You can register only once. If you need to change something later, use the link we email you.</p>
            </form>
          </Panel>
        )}
      </div>
    </Shell>
  )
}
