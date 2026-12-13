import { useState, type FormEvent, type ReactNode } from 'react'
import { Link } from 'react-router'
import { api } from '../api'
import { BuzzySays, type Mood } from '../components/buzzy'
import { GiftOpen } from '../components/festive'
import { Alert, Button, Field, inputCls } from '../components/ui'
import { Panel, PreferenceFields, Shell, type Prefs } from './EmployeePages'
import { PhotoPicker } from './PhotoPicker'
import { RULES, istMidnight, usePublicEvent } from './Welcome'

interface Found {
  found: boolean
  require_master_match?: boolean
  employee_code?: string
  name?: string
  department?: string | null
  designation?: string | null
  email_masked?: string | null
  needs_email?: boolean
  eligible?: boolean
  reasons?: string[]
  registration_status?: string | null
  confirmed?: boolean
}

const STEPS = ['Find you', 'Your details', 'Gift hints', 'The rules']

function Progress({ step }: { step: number }) {
  return (
    <ol className="mb-8 grid grid-cols-4 gap-2" aria-label="Progress">
      {STEPS.map((s, i) => (
        <li key={s} aria-current={i === step ? 'step' : undefined}>
          <div className={`h-1.5 rounded-full transition-colors ${i <= step ? 'bg-honey-500' : 'bg-paper-200'}`} />
          <p className={`mt-2 text-[11px] font-semibold uppercase tracking-[0.12em] ${i === step ? 'text-navy-900' : 'text-slate-400'}`}>{s}</p>
        </li>
      ))}
    </ol>
  )
}

export default function Join() {
  const event = usePublicEvent()
  const [step, setStep] = useState(0)
  const [code, setCode] = useState('')
  const [me, setMe] = useState<Found | null>(null)
  const [manual, setManual] = useState({ name: '', email: '', department: '' })
  const [email, setEmail] = useState('')
  const [prefs, setPrefs] = useState<Prefs>({ gift_preference: '', interests: '', avoid: '', wishlist: '' })
  const [photo, setPhoto] = useState<string | null>(null)
  const [accepted, setAccepted] = useState(false)
  const [website, setWebsite] = useState('') // honeypot
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState<{ status: string; message: string } | null>(null)
  const [linkMsg, setLinkMsg] = useState<string | null>(null)

  const go = (n: number) => { setError(null); setStep(n); window.scrollTo({ top: 0, behavior: 'smooth' }) }

  async function find(e: FormEvent) {
    e.preventDefault()
    setBusy(true); setError(null); setLinkMsg(null)
    try {
      const r = await api<Found>('/public/lookup', { body: { employee_code: code } })
      setMe(r)
      if (r.found && r.eligible && r.registration_status !== 'registered') go(1)
    } catch (err) { setError(err instanceof Error ? err.message : String(err)) } finally { setBusy(false) }
  }

  async function sendLink() {
    setBusy(true)
    try {
      const r = await api<{ message: string; email_masked?: string }>('/portal/request-link', { body: { employee_code: code } })
      setLinkMsg(r.email_masked ? `Done. We have emailed a link to ${r.email_masked}.` : r.message)
    } catch (err) { setError(err instanceof Error ? err.message : String(err)) } finally { setBusy(false) }
  }

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true); setError(null)
    const unknown = !me?.found
    try {
      const r = await api<{ status: string; message: string }>('/public/register', {
        body: {
          employee_code: code, consent: accepted, website, gift_image: photo, ...prefs,
          email: unknown ? manual.email : me?.needs_email ? email : null,
          name: unknown ? manual.name : null, department: unknown ? manual.department : null,
        },
      })
      setDone(r)
      window.scrollTo({ top: 0, behavior: 'smooth' })
    } catch (err) { setError(err instanceof Error ? err.message : String(err)) } finally { setBusy(false) }
  }

  const say = (mood: Mood, text: ReactNode) => <div className="mb-6"><BuzzySays mood={mood}>{text}</BuzzySays></div>
  const firstName = me?.name ? me.name.split(' ')[0].charAt(0) + me.name.split(' ')[0].slice(1).toLowerCase() : ''

  if (event === undefined) return <Shell><Panel><div className="skeleton h-40 rounded-xl" /></Panel></Shell>
  if (event === null || !event.registration_open)
    return (
      <Shell lead="Secret Santa 2026">
        <Panel>
          {say('wait', event === null ? 'Registration has not opened yet. HR will email everyone when it does.' : 'Registration is closed. If you registered, your personal page has everything.')}
          <Link to="/santa" className="font-semibold text-navy-800 underline underline-offset-4">Open my page</Link>
        </Panel>
      </Shell>
    )

  if (done)
    return (
      <Shell countdownTo={istMidnight(event.event_date)}>
        <Panel className="text-center">
          <GiftOpen />
          <h2 className="font-display mt-2 text-3xl font-semibold text-navy-900">{done.status === 'registered' ? `Nearly there${firstName ? `, ${firstName}` : ''}!` : 'You are already registered'}</h2>
          <p className="mx-auto mt-3 max-w-md leading-relaxed text-slate-600">{done.message}</p>
          {done.status === 'registered' && event.require_email_verification && (
            <div className="mx-auto mt-6 max-w-md rounded-2xl border border-honey-300 bg-honey-50 p-4 text-left text-sm text-honey-800">
              <strong className="block text-navy-900">Last step: check your inbox</strong>
              Open the email from the HR team and press <em>Confirm my registration</em>. It also opens your personal Secret Santa page. Not there after a few minutes? Check spam or junk.
            </div>
          )}
        </Panel>
      </Shell>
    )

  return (
    <Shell countdownTo={istMidnight(event.event_date)} lead="Two minutes, four short steps. Buzzy will guide you.">
      <Panel>
        <Progress step={step} />

        {step === 0 && (
          <form onSubmit={find}>
            {say(busy ? 'think' : 'wave', <>Hi! I am <strong>Buzzy</strong>. Type your employee ID and I will find you in the HR records.</>)}
            <div className="flex flex-wrap items-end gap-3">
              <div className="min-w-[220px] flex-1">
                <Field label="Employee ID" hint="As on your ID card or salary slip, for example HO0123.">
                  <input className={`${inputCls} text-lg uppercase tracking-wider`} required maxLength={64} value={code} autoFocus autoComplete="off"
                    onChange={(e) => { setCode(e.target.value); setMe(null) }} />
                </Field>
              </div>
              <Button type="submit" busy={busy} className="px-6 py-3">Find me</Button>
            </div>
            {me && !me.found && (
              <div className="mt-6">
                {me.require_master_match ? (
                  <Alert tone="warning">We could not find <strong>{code.toUpperCase()}</strong> in the HR records. Check the ID, or contact the HR team and we will add you.</Alert>
                ) : (
                  <Alert tone="info">We could not find this ID in the HR records. You can still join: <button type="button" className="font-semibold underline" onClick={() => go(1)}>enter your details</button>.</Alert>
                )}
              </div>
            )}
            {me?.found && me.registration_status === 'registered' && (
              <div className="mt-6 space-y-3">
                <Alert tone="success">{firstName}, you are already registered{me.confirmed ? '' : ', but not confirmed yet'}. We can email you a link to your personal page.</Alert>
                {linkMsg ? <p className="text-sm font-semibold text-pine-700">{linkMsg}</p> : <Button type="button" variant="secondary" busy={busy} onClick={sendLink}>Email me my link</Button>}
              </div>
            )}
            {me?.found && !me.eligible && me.registration_status !== 'registered' && (
              <div className="mt-6"><Alert tone="warning">{firstName}, the HR records say you cannot join this event ({(me.reasons ?? []).join(', ').toLowerCase()}). If that is wrong, please contact HR.</Alert></div>
            )}
            {error && <div className="mt-4"><Alert tone="error">{error}</Alert></div>}
          </form>
        )}

        {step === 1 && (
          <form onSubmit={(e) => { e.preventDefault(); go(2) }}>
            {me?.found ? (
              <>
                {say('wave', <>Found you! Is this you, {firstName}?</>)}
                <div className="rounded-2xl border border-paper-200 bg-paper p-5">
                  <p className="font-display text-2xl font-semibold text-navy-900">{me.name}</p>
                  <p className="mt-1 text-sm text-slate-600">{[me.designation, me.department].filter(Boolean).join(' · ')}</p>
                  <p className="mt-3 text-xs uppercase tracking-[0.14em] text-slate-500">Employee ID <span className="font-semibold text-navy-900">{me.employee_code}</span></p>
                  {me.email_masked && <p className="mt-1 text-sm text-slate-600">Emails go to <strong className="text-navy-900">{me.email_masked}</strong></p>}
                </div>
                {me.needs_email && (
                  <div className="mt-5">
                    <Field label="Your email address" hint="HR does not have an email for you yet. We will send your confirmation and match here. HR will check it.">
                      <input className={inputCls} type="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" />
                    </Field>
                  </div>
                )}
                <p className="mt-4 text-xs text-slate-500">Something wrong in your details? Carry on, and tell HR so they can correct the records.</p>
              </>
            ) : (
              <>
                {say('think', 'Tell me a little about you.')}
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="Full name"><input className={inputCls} required minLength={2} maxLength={200} value={manual.name} onChange={(e) => setManual({ ...manual, name: e.target.value })} /></Field>
                  <Field label="Department">
                    {event.departments.length ? (
                      <select className={inputCls} required value={manual.department} onChange={(e) => setManual({ ...manual, department: e.target.value })}>
                        <option value="">Choose</option>{event.departments.map((d) => <option key={d}>{d}</option>)}
                      </select>
                    ) : <input className={inputCls} required value={manual.department} onChange={(e) => setManual({ ...manual, department: e.target.value })} />}
                  </Field>
                  <div className="sm:col-span-2">
                    <Field label="Work email" hint={event.allowed_email_domains.map((d) => '@' + d).join(' or ')}>
                      <input className={inputCls} type="email" required value={manual.email} onChange={(e) => setManual({ ...manual, email: e.target.value })} autoComplete="email" />
                    </Field>
                  </div>
                </div>
              </>
            )}
            <div className="mt-8 flex flex-wrap justify-between gap-3">
              <Button type="button" variant="secondary" onClick={() => go(0)}>{me?.found ? 'Not me' : 'Back'}</Button>
              <Button type="submit">{me?.found ? 'Yes, that is me' : 'Next'}</Button>
            </div>
          </form>
        )}

        {step === 2 && (
          <form onSubmit={(e) => { e.preventDefault(); go(3) }}>
            {say('think', 'What would make you smile? Only your Secret Santa will see this. A line or two is plenty.')}
            <PreferenceFields v={prefs} set={(k, val) => setPrefs({ ...prefs, [k]: val })} />
            <div className="mt-5"><PhotoPicker value={photo} onChange={setPhoto} /></div>
            <div className="mt-8 flex flex-wrap justify-between gap-3">
              <Button type="button" variant="secondary" onClick={() => go(1)}>Back</Button>
              <Button type="submit">Next</Button>
            </div>
          </form>
        )}

        {step === 3 && (
          <form onSubmit={submit}>
            {say('shush', 'Last step. A few promises that keep it fun for everyone.')}
            <ul className="space-y-3 rounded-2xl border border-paper-200 bg-paper p-5">
              {RULES.map((r) => (
                <li key={r.t} className="flex gap-3 text-sm leading-relaxed">
                  <svg className="mt-1 shrink-0 text-honey-600" width="14" height="14" viewBox="0 0 12 13" aria-hidden="true"><path d="M6 0l6 3.25v6.5L6 13 0 9.75v-6.5z" fill="currentColor" /></svg>
                  <span><strong className="text-navy-900">{r.t}.</strong> <span className="text-slate-600">{r.d}</span></span>
                </li>
              ))}
              {event.gift_budget && <li className="pl-7 text-sm font-semibold text-navy-900">Budget: {event.gift_budget}</li>}
            </ul>
            <label className="mt-5 flex cursor-pointer items-start gap-3 rounded-2xl border border-paper-200 bg-white p-4 text-sm leading-relaxed transition hover:border-honey-300">
              <input type="checkbox" className="mt-1 h-4 w-4 accent-[#b3202a]" checked={accepted} onChange={(e) => setAccepted(e.target.checked)} required />
              <span>I accept the rules and I am in. I understand my name, department and gift hints will be shared with the colleague who becomes my Secret Santa.</span>
            </label>
            <div className="hidden" aria-hidden="true"><label>Website<input tabIndex={-1} autoComplete="off" value={website} onChange={(e) => setWebsite(e.target.value)} /></label></div>
            {error && <div className="mt-4"><Alert tone="error">{error}</Alert></div>}
            <div className="mt-8 flex flex-wrap justify-between gap-3">
              <Button type="button" variant="secondary" onClick={() => go(2)}>Back</Button>
              <Button type="submit" variant="success" busy={busy} className="px-7 py-3 text-base">Count me in</Button>
            </div>
          </form>
        )}
      </Panel>
    </Shell>
  )
}
