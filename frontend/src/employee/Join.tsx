import { useState, type FormEvent, type ReactNode } from 'react'
import { VLink } from '../components/transitions'
import { motion } from 'motion/react'
import { EASE } from '../components/motion'
import { api } from '../api'
import { Buzzy, BuzzySays, type Mood } from '../components/buzzy'
import { SuccessCheck, celebrate } from '../components/festive'
import { Alert, Button, Field, inputCls } from '../components/ui'
import { WhatsAppButton, ShareOrCopy } from '../components/share'
import { Arrow, Panel, PreferenceFields, Shell, ctaCls, emptyPrefs, type Prefs } from './EmployeePages'
import { PhotoPicker } from './PhotoPicker'
import { RULES, RuleIcon, exchangeStart, usePublicEvent } from './Welcome'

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
    <div className="mb-8">
      <div className="mb-3 flex items-baseline justify-between text-sm">
        <span className="font-semibold text-ink">Step {step + 1} of {STEPS.length}</span>
        <span className="text-muted">{STEPS[step]}</span>
      </div>
      <ol className="grid grid-cols-4 gap-2" aria-label="Progress">
        {STEPS.map((s, i) => (
          <li key={s} aria-current={i === step ? 'step' : undefined} className="h-1.5 overflow-hidden rounded-full bg-paper-200">
            <span className="sr-only">{s}</span>
            <motion.span className="block h-full rounded-full bg-navy-600" initial={false} animate={{ width: i <= step ? '100%' : '0%' }} transition={{ duration: .5, ease: EASE }} />
          </li>
        ))}
      </ol>
    </div>
  )
}

/** Slides each step in from the side it is coming from (no exit animation, so the old step never lingers). */
function StepPane({ id, dir, children }: { id: number; dir: number; children: ReactNode }) {
  return (
    <motion.div key={id} initial={{ opacity: 0, x: dir * 36 }} animate={{ opacity: 1, x: 0 }}
      transition={{ duration: .32, ease: EASE }}>
      {children}
    </motion.div>
  )
}

function initials(name: string) {
  return name.split(/\s+/).filter(Boolean).map((p) => p[0]).slice(0, 2).join('').toUpperCase()
}

export default function Join() {
  const event = usePublicEvent()
  const [step, setStep] = useState(0)
  const [dir, setDir] = useState(1)
  const [shake, setShake] = useState(0)
  const [code, setCode] = useState('')
  const [me, setMe] = useState<Found | null>(null)
  const [manual, setManual] = useState({ name: '', email: '', department: '' })
  const [email, setEmail] = useState('')
  const [prefs, setPrefs] = useState<Prefs>(emptyPrefs)
  const [photo, setPhoto] = useState<string | null>(null)
  const [accepted, setAccepted] = useState(false)
  const [website, setWebsite] = useState('') // honeypot
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState<{ status: string; message: string } | null>(null)
  const [linkMsg, setLinkMsg] = useState<string | null>(null)

  // Bring the form card (not the page top) into view, so on a phone the next step is on screen.
  const toCard = () => requestAnimationFrame(() => document.getElementById('join-card')?.scrollIntoView({ behavior: 'smooth', block: 'start' }))
  const go = (n: number) => { setError(null); setDir(n >= step ? 1 : -1); setStep(n); toCard() }

  async function find(e: FormEvent) {
    e.preventDefault()
    setBusy(true); setError(null); setLinkMsg(null)
    try {
      const r = await api<Found>('/public/lookup', { body: { employee_code: code } })
      setMe(r)
      if (r.found && r.eligible && r.registration_status !== 'registered') go(1)
      else if (!r.found) setShake((k) => k + 1)
    } catch (err) { setShake((k) => k + 1); setError(err instanceof Error ? err.message : String(err)) } finally { setBusy(false) }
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
          employee_code: code, consent: accepted, website, gift_image: photo, ...prefs, wishlist_links: prefs.wishlist_links.filter((l) => l.trim()),
          email: unknown ? manual.email : me?.needs_email ? email : null,
          name: unknown ? manual.name : null, department: unknown ? manual.department : null,
        },
      })
      setDone(r)
      if (r.status === 'registered') celebrate({ big: true })
      toCard()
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
          <VLink to="/santa" className={ctaCls}>Open my page <Arrow /></VLink>
        </Panel>
      </Shell>
    )

  // Only the public form link: no names, no personal data.
  const inviteText = `I just joined APIS Secret Santa 2026! One colleague, one gift, a little mystery before Christmas. It takes 2 minutes: ${event.registration_url || `${window.location.origin}/register`}`

  if (done)
    return (
      <Shell compact countdownTo={exchangeStart(event)}>
        <div id="join-card" className="scroll-mt-4" />
        <Panel className="text-center">
          <SuccessCheck />
          <h2 className="font-display mt-5 text-4xl text-ink sm:text-5xl">{done.status === 'registered' ? `Nearly there${firstName ? `, ${firstName}` : ''}!` : 'You are already registered'}</h2>
          <p className="mx-auto mt-3 max-w-md text-lg leading-relaxed text-muted">{done.message}</p>
          {done.status === 'registered' && event.require_email_verification && (
            <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: .6 }}
              className="mx-auto mt-7 flex max-w-md gap-4 rounded-2xl bg-paper p-5 text-left text-[15px] leading-relaxed text-ink ring-1 ring-paper-200">
              <Buzzy mood="deliver" size={64} className="shrink-0" enter />
              <div>
              <strong className="block">Last step: check your inbox</strong>
              Open the email from the HR team and press <em>Confirm my registration</em>. It also opens your personal Secret Santa page. Not there after a few minutes? Check spam or junk.
              </div>
            </motion.div>
          )}
          {done.status === 'registered' && (
            <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: .9 }} className="mx-auto mt-6 max-w-md">
              <p className="text-[15px] text-muted">More colleagues, more fun. Invite your team:</p>
              <div className="mt-3 flex flex-wrap justify-center gap-2">
                <WhatsAppButton text={inviteText} label="Invite on WhatsApp" />
                <ShareOrCopy text={inviteText} title="APIS Secret Santa 2026" label="Copy invite" />
              </div>
            </motion.div>
          )}
        </Panel>
      </Shell>
    )

  return (
    <Shell compact countdownTo={exchangeStart(event)} title={<>Join Secret Santa</>} lead="Two minutes, four short steps. Buzzy will guide you.">
      <div id="join-card" className="scroll-mt-4" />
      <Panel>
        <Progress step={step} />

        {step === 0 && (
          <StepPane key={0} id={0} dir={dir}>
          <form onSubmit={find}>
            {say(busy || (me && !me.found) ? 'think' : me?.found ? 'cheer' : 'wave', <>Hi! I am <strong>Buzzy</strong>. Type your employee ID and I will find you in the HR records.</>)}
            <div className="flex flex-wrap items-end gap-3">
              <div className="min-w-[220px] flex-1">
                <Field label="Employee ID" hint="As on your ID card or salary slip, for example HO0123.">
                  <input key={shake} className={`${inputCls} min-h-13 text-lg font-semibold tracking-wider ${shake ? 'shake' : ''}`} required maxLength={64} value={code} autoFocus autoComplete="off" autoCapitalize="characters" spellCheck={false} enterKeyHint="search"
                    onChange={(e) => { setCode(e.target.value.toUpperCase()); setMe(null) }} />
                </Field>
              </div>
              <Button type="submit" busy={busy} className="mb-7 min-h-12 px-7">Find me</Button>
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
          </StepPane>
        )}

        {step === 1 && (
          <StepPane key={1} id={1} dir={dir}>
          <form onSubmit={(e) => { e.preventDefault(); go(2) }}>
            {me?.found ? (
              <>
                {say('wave', <>Found you! Is this you, {firstName}?</>)}
                <div className="rounded-2xl bg-paper p-5 ring-1 ring-paper-200">
                  <div className="flex items-center gap-4">
                    <motion.span initial={{ scale: .5, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ type: 'spring', stiffness: 400, damping: 18, delay: .1 }}
                      className="grid h-16 w-16 shrink-0 place-items-center rounded-full bg-navy-900 text-xl font-bold text-white" aria-hidden="true">{initials(me.name ?? '')}</motion.span>
                    <div className="min-w-0">
                      <p className="font-display text-3xl text-ink">{me.name}</p>
                      <p className="mt-1 text-[15px] text-muted">{[me.designation, me.department].filter(Boolean).join(', ')}</p>
                    </div>
                  </div>
                  <dl className="mt-5 grid gap-3 sm:grid-cols-2">
                    <div className="rounded-xl bg-white p-3.5 ring-1 ring-paper-200"><dt className="text-[13px] text-muted">Employee ID</dt><dd className="font-semibold text-ink">{me.employee_code}</dd></div>
                    {me.email_masked && <div className="rounded-xl bg-white p-3.5 ring-1 ring-paper-200"><dt className="text-[13px] text-muted">We will email</dt><dd className="truncate font-semibold text-ink">{me.email_masked}</dd></div>}
                  </dl>
                </div>
                {me.needs_email && (
                  <div className="mt-5">
                    <Field label="Your email address" hint="HR does not have an email for you yet. We will send your confirmation and match here. HR will check it.">
                      <input className={inputCls} type="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" />
                    </Field>
                  </div>
                )}
                <p className="mt-4 text-[13px] text-muted">Something wrong in your details? Carry on, and tell HR so they can correct the records.</p>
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
              <Button type="submit" variant="success">{me?.found ? 'Yes, that is me' : 'Next'}</Button>
            </div>
          </form>
          </StepPane>
        )}

        {step === 2 && (
          <StepPane key={2} id={2} dir={dir}>
          <form onSubmit={(e) => { e.preventDefault(); go(3) }}>
            {say('think', 'What would make you smile? Only your Secret Santa will see this. A line or two is plenty.')}
            <PreferenceFields v={prefs} set={(k, val) => setPrefs({ ...prefs, [k]: val })} />
            <div className="mt-5"><PhotoPicker value={photo} onChange={setPhoto} /></div>
            <div className="mt-8 flex flex-wrap justify-between gap-3">
              <Button type="button" variant="secondary" onClick={() => go(1)}>Back</Button>
              <Button type="submit">Next</Button>
            </div>
          </form>
          </StepPane>
        )}

        {step === 3 && (
          <StepPane key={3} id={3} dir={dir}>
          <form onSubmit={submit}>
            {say('shush', 'Last step. A few promises that keep it fun for everyone.')}
            <ul className="space-y-4">
              {RULES.map((r, i) => (
                <motion.li key={r.t} className="flex gap-4" initial={{ opacity: 0, x: 14 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: .05 + i * .06 }}>
                  <RuleIcon d={r.icon} />
                  <span className="text-[15px] leading-relaxed"><strong className="block text-ink">{r.t}</strong><span className="text-muted">{r.d}</span></span>
                </motion.li>
              ))}
            </ul>
            {event.gift_budget && <p className="mt-5 rounded-xl bg-honey-50 px-4 py-3 text-[15px] font-semibold text-honey-800">Budget: {event.gift_budget}</p>}
            <label className={`mt-5 flex cursor-pointer items-start gap-3 rounded-2xl p-4 text-[15px] leading-relaxed ring-1 transition ${accepted ? 'bg-pine-50 ring-pine-600/30' : 'bg-white ring-paper-200 hover:ring-navy-600'}`}>
              <input type="checkbox" className="mt-1 h-5 w-5 shrink-0 accent-[#c8102e]" checked={accepted} onChange={(e) => setAccepted(e.target.checked)} required />
              <span>I accept the rules and I am in. I understand my name, department and gift hints will be shared with the colleague who becomes my Secret Santa.</span>
            </label>
            <div className="hidden" aria-hidden="true"><label>Website<input tabIndex={-1} autoComplete="off" value={website} onChange={(e) => setWebsite(e.target.value)} /></label></div>
            {error && <div className="mt-4"><Alert tone="error">{error}</Alert></div>}
            <div className="mt-8 flex flex-wrap justify-between gap-3">
              <Button type="button" variant="secondary" onClick={() => go(2)}>Back</Button>
              <Button type="submit" variant="success" busy={busy} className="min-h-12 px-8 text-base">Count me in</Button>
            </div>
          </form>
          </StepPane>
        )}
      </Panel>
    </Shell>
  )
}
