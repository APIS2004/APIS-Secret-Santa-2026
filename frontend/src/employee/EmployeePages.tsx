import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router'
import { api, ApiError, fmtDate, fmtDateTime, setCsrf } from '../api'
import { Alert, Button, Field, inputCls, Spinner } from '../components/ui'
import { Bee, Countdown, FlyingBee, Logo, Snow, StringLights } from '../components/festive'

export function Shell({ children, lead, countdownTo, countdownLabel, wide }: {
  children: ReactNode
  lead?: ReactNode
  countdownTo?: string | null
  countdownLabel?: string
  wide?: boolean
}) {
  const target = countdownTo ? new Date(countdownTo) : null
  return (
    <div className="paper-grain min-h-full">
      <header className="relative overflow-hidden bg-navy-900 text-white">
        <div className="honeycomb absolute inset-0" />
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_20%_0%,rgba(245,184,0,.18),transparent_55%),radial-gradient(ellipse_at_90%_100%,rgba(179,32,42,.28),transparent_50%)]" />
        <Snow />
        <StringLights />
        <FlyingBee path="M-80 210 C 160 60, 380 250, 620 130 S 1020 30, 1500 170" duration={24} />
        <FlyingBee path="M1500 90 C 1200 220, 900 40, 640 180 S 180 120, -100 60" duration={31} delay={9} size={30} />
        <div className={`relative mx-auto ${wide ? 'max-w-5xl' : 'max-w-3xl'} px-5 pb-24 pt-14 sm:pt-16`}>
          <Link to="/" className="rise inline-block rounded-full transition hover:scale-[1.02]" aria-label="APIS Secret Santa home">
            <Logo className="h-12 sm:h-14" />
          </Link>
          <p className="rise rise-1 mt-6 text-xs font-semibold uppercase tracking-[0.28em] text-honey-300">Head Office &middot; Christmas 2026</p>
          <h1 className="rise rise-2 font-display mt-2 text-4xl font-semibold leading-[1.05] sm:text-6xl">
            Secret Santa <span className="italic text-honey-400">2026</span>
          </h1>
          {lead && <p className="rise rise-3 mt-4 max-w-xl text-base leading-relaxed text-navy-100">{lead}</p>}
          {target && target.getTime() > Date.now() && (
            <div className="rise rise-4 mt-8"><Countdown to={target} label={countdownLabel ?? 'to the gift exchange'} /></div>
          )}
        </div>
        <svg className="absolute inset-x-0 bottom-[-1px] h-10 w-full text-paper" viewBox="0 0 1200 40" preserveAspectRatio="none" aria-hidden="true">
          <path d="M0 40V22c60-8 90 6 150 2s80-16 140-14 90 14 150 12 70-18 130-16 100 16 160 14 80-14 140-12 90 12 150 10 60-12 130-8V40z" fill="currentColor" />
        </svg>
      </header>
      <main className={`relative mx-auto -mt-12 ${wide ? 'max-w-5xl' : 'max-w-3xl'} px-5 pb-12`}>{children}</main>
      <footer className="mx-auto flex max-w-3xl flex-col items-center gap-2 px-5 pb-10 text-center text-xs text-slate-500">
        <Bee size={26} hat={false} />
        <p>Organised by the HR team, APIS India Limited. Questions? Write to HR.</p>
      </footer>
    </div>
  )
}

export function Panel({ children, className = '' }: { children: ReactNode; className?: string }) {
  return (
    <div className={`rise rounded-3xl border border-paper-200 bg-white p-6 shadow-[0_1px_0_rgba(20,33,61,.04),0_24px_48px_-28px_rgba(20,33,61,.35)] sm:p-8 ${className}`}>
      {children}
    </div>
  )
}

export function RequestLink({ intro, stack }: { intro?: ReactNode; stack?: boolean }) {
  const [email, setEmail] = useState('')
  const [msg, setMsg] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setErr(null)
    try {
      const r = await api<{ message: string }>('/portal/request-link', { body: { email } })
      setMsg(r.message)
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : 'Something went wrong')
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="space-y-3">
      {intro}
      {msg ? <Alert tone="success">{msg}</Alert> : (
        <form onSubmit={submit} className={`flex flex-col gap-2 ${stack ? '' : 'sm:flex-row'}`}>
          <input className={inputCls} type="email" required placeholder="name@apisindia.com" value={email} onChange={(e) => setEmail(e.target.value)} aria-label="Official email" />
          <Button type="submit" variant="primary" busy={busy} className="shrink-0 py-2.5">Email me a link</Button>
        </form>
      )}
      {err && <Alert tone="error">{err}</Alert>}
    </div>
  )
}

export function Home() {
  const [ev, setEv] = useState<{ event_date: string | null; registration_open: boolean; registration_end: string | null } | null>(null)
  useEffect(() => { api<{ event: typeof ev }>('/public/event').then((r) => setEv(r.event)).catch(() => setEv(null)) }, [])
  return (
    <Shell
      lead="One colleague, one gift, and a little mystery before Christmas. Sign up once; we will email you who you are buying for."
      countdownTo={ev?.event_date ? `${ev.event_date}T00:00:00+05:30` : null}
    >
      <div className="grid gap-5 sm:grid-cols-5">
        <Panel className="sm:col-span-3">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-holly-600">New this year</p>
          <h2 className="font-display mt-2 text-2xl font-semibold text-navy-900">Join the gift exchange</h2>
          <p className="mt-2 text-sm leading-relaxed text-slate-600">
            {ev?.registration_open
              ? <>Registration is open{ev.registration_end ? <> until <strong className="text-navy-900">{fmtDateTime(ev.registration_end)}</strong></> : null}. It takes about two minutes.</>
              : 'Registration opens soon. Keep an eye on your inbox.'}
          </p>
          <Link
            to="/register"
            className="group mt-6 inline-flex items-center gap-3 rounded-xl bg-holly-600 px-5 py-3 text-sm font-semibold text-white shadow-[inset_0_-2px_0_rgba(0,0,0,.22)] transition hover:bg-holly-700"
          >
            Register now
            <svg width="16" height="16" viewBox="0 0 16 16" className="transition-transform group-hover:translate-x-1" aria-hidden="true"><path d="M3 8h9M8 4l4 4-4 4" stroke="currentColor" strokeWidth="2" fill="none" strokeLinecap="round" strokeLinejoin="round" /></svg>
          </Link>
        </Panel>
        <Panel className="rise-2 sm:col-span-2">
          <h2 className="font-display text-lg font-semibold text-navy-900">Already signed up?</h2>
          <p className="mt-1 text-sm text-slate-600">We will email you a private link to see or change your details.</p>
          <div className="mt-4"><RequestLink stack /></div>
        </Panel>
      </div>
      <ol className="rise rise-3 mt-8 grid gap-4 text-sm sm:grid-cols-4">
        {[
          ['Sign up', 'Tell us what you like and what to avoid.'],
          ['Confirm', 'Click the link we send to your work email.'],
          ['Get your match', 'An email tells you whose Santa you are.'],
          ['Exchange', 'Bring your wrapped gift on the day.'],
        ].map(([t, d], i) => (
          <li key={t} className="relative rounded-2xl border border-paper-200 bg-white/70 p-4">
            <span className="font-display text-3xl font-semibold text-honey-500">{i + 1}</span>
            <div className="mt-1 font-semibold text-navy-900">{t}</div>
            <div className="mt-0.5 text-slate-600">{d}</div>
          </li>
        ))}
      </ol>
      <p className="mt-8 text-center text-xs text-slate-400"><Link to="/admin" className="underline decoration-dotted underline-offset-4 hover:text-navy-700">HR portal</Link></p>
    </Shell>
  )
}

export function Join() {
  const [params] = useSearchParams()
  const token = params.get('token')
  const navigate = useNavigate()
  const [error, setError] = useState<string | null>(null)
  const started = useRef(false)
  useEffect(() => {
    if (started.current) return
    started.current = true
    if (!token) {
      setError('This link is incomplete.')
      return
    }
    // Remove the token from the address bar and history straight away.
    window.history.replaceState(null, '', '/join')
    api<{ csrf_token: string; verified_now: boolean }>('/portal/session', { body: { token } })
      .then((r) => {
        setCsrf(r.csrf_token)
        navigate('/me', { replace: true, state: { verified: r.verified_now } })
      })
      .catch((e) => setError(e instanceof Error ? e.message : 'Link could not be used.'))
  }, [token, navigate])
  return (
    <Shell>
      <Panel>
        {!error ? <Spinner /> : (
          <div className="space-y-4">
            <Alert tone="error">{error}</Alert>
            <RequestLink intro={<p className="text-sm text-slate-600">Enter your official email to get a new sign-in link.</p>} />
          </div>
        )}
      </Panel>
    </Shell>
  )
}

interface Me {
  employee: { name: string; email: string; department: string | null; employee_code: string }
  event: { name: string; event_date: string | null; registration_end: string | null; assignment_date: string | null; gift_budget: string | null; venue: string | null; instructions: string | null; status: string }
  eligible: boolean
  registration_open: boolean
  registration: { status: string; wishlist: string | null; gift_preference: string | null; interests: string | null; avoid: string | null; registered_at: string | null; email_verified: boolean } | null
  assignment: { recipient_name: string; recipient_department: string | null; recipient_wishlist: string | null; recipient_gift_preference: string | null; recipient_interests: string | null; recipient_avoid: string | null } | null
  feedback_open: boolean
  feedback_submitted: boolean
  csrf_token: string
}

export function MyPage() {
  const [me, setMe] = useState<Me | null>(null)
  const [state, setState] = useState<'loading' | 'signedout' | 'ready'>('loading')
  const [wishlist, setWishlist] = useState('')
  const [pref, setPref] = useState('')
  const [interests, setInterests] = useState('')
  const [avoid, setAvoid] = useState('')
  const [busy, setBusy] = useState(false)
  const justVerified = (useLocation().state as { verified?: boolean } | null)?.verified
  const [msg, setMsg] = useState<{ tone: 'success' | 'error'; text: string } | null>(
    justVerified ? { tone: 'success', text: 'Your registration is confirmed. You are in the draw!' } : null,
  )

  const apply = (r: Me) => {
    setCsrf(r.csrf_token)
    setMe(r)
    setWishlist(r.registration?.wishlist ?? '')
    setPref(r.registration?.gift_preference ?? '')
    setInterests(r.registration?.interests ?? '')
    setAvoid(r.registration?.avoid ?? '')
    setState('ready')
  }

  useEffect(() => {
    api<Me>('/portal/me').then(apply).catch((e) => {
      if (e instanceof ApiError && e.status === 401) setState('signedout')
      else setMsg({ tone: 'error', text: String(e.message ?? e) })
    })
  }, [])

  async function act(path: string, body?: unknown, ok?: string) {
    setBusy(true)
    setMsg(null)
    try {
      apply(await api<Me>(path, { method: 'POST', body }))
      if (ok) setMsg({ tone: 'success', text: ok })
    } catch (e) {
      setMsg({ tone: 'error', text: e instanceof Error ? e.message : String(e) })
    } finally {
      setBusy(false)
    }
  }

  if (state === 'signedout')
    return (
      <Shell>
        <Panel>
          <h1 className="font-display text-2xl font-semibold text-navy-900">Please sign in</h1>
          <div className="mt-4"><RequestLink intro={<p className="text-sm text-slate-600">Enter your official email and we will send you a sign-in link.</p>} /></div>
        </Panel>
      </Shell>
    )
  if (!me) return <Shell>{msg ? <Alert tone={msg.tone}>{msg.text}</Alert> : <Spinner />}</Shell>

  const reg = me.registration
  const registered = reg?.status === 'registered'
  const ev = me.event

  return (
    <Shell countdownTo={ev.event_date ? `${ev.event_date}T00:00:00+05:30` : null}>
      <div className="space-y-5">
        <Panel>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.2em] text-holly-600">Your page</p>
              <h1 className="font-display mt-1 text-3xl font-semibold text-navy-900">Hello, {me.employee.name.split(' ')[0]}</h1>
              <p className="text-sm text-slate-500">{me.employee.department} · {me.employee.email}</p>
            </div>
            <button className="text-xs text-slate-500 underline" onClick={async () => { await api('/portal/logout', { method: 'POST' }).catch(() => undefined); setState('signedout') }}>Sign out</button>
          </div>
          <dl className="mt-5 grid grid-cols-2 gap-x-4 gap-y-2 rounded-2xl border border-paper-200 bg-paper p-4 text-sm">
            <dt className="text-slate-500">Gift exchange</dt><dd className="font-medium">{fmtDate(ev.event_date)}</dd>
            {ev.gift_budget && <><dt className="text-slate-500">Gift budget</dt><dd className="font-medium">{ev.gift_budget}</dd></>}
            {ev.venue && <><dt className="text-slate-500">Venue</dt><dd className="font-medium">{ev.venue}</dd></>}
            <dt className="text-slate-500">Registration closes</dt><dd className="font-medium">{fmtDateTime(ev.registration_end)}</dd>
          </dl>
          {ev.instructions && <p className="mt-4 whitespace-pre-line text-sm text-slate-700">{ev.instructions}</p>}
          {ev.event_date && <div className="mt-4"><CalendarLink /></div>}
        </Panel>

        {msg && <Alert tone={msg.tone}>{msg.text}</Alert>}

        {(registered || me.assignment) && (
          <Journey steps={[
            { label: 'Signed up', done: true },
            { label: 'Email confirmed', done: !!reg?.email_verified || !!me.assignment },
            { label: 'Match sent', done: !!me.assignment, when: ev.assignment_date ? fmtDate(ev.assignment_date) : undefined },
            { label: 'Gift exchange', done: false, when: fmtDate(ev.event_date) },
          ]} />
        )}

        {me.assignment ? (
          <Panel>
            <h2 className="font-display text-2xl font-semibold text-navy-900">Your Secret Santa match</h2>
            <GiftTag name={me.assignment.recipient_name} department={me.assignment.recipient_department} />
            <dl className="space-y-2 text-sm">
              {me.assignment.recipient_gift_preference && <div><dt className="font-medium">Would like</dt><dd className="text-slate-700">{me.assignment.recipient_gift_preference}</dd></div>}
              {me.assignment.recipient_interests && <div><dt className="font-medium">Interests</dt><dd className="whitespace-pre-line text-slate-700">{me.assignment.recipient_interests}</dd></div>}
              {me.assignment.recipient_wishlist && <div><dt className="font-medium">Wishlist</dt><dd className="whitespace-pre-line text-slate-700">{me.assignment.recipient_wishlist}</dd></div>}
              {me.assignment.recipient_avoid && <div><dt className="font-medium text-holly-700">Please avoid</dt><dd className="whitespace-pre-line text-holly-700">{me.assignment.recipient_avoid}</dd></div>}
            </dl>
            <p className="mt-5 border-t border-paper-200 pt-4 text-sm text-slate-600">Keep it secret until the exchange. Wrap the gift and write their name on it.</p>
          </Panel>
        ) : (
          <Panel>
            <h2 className="font-display text-xl font-semibold text-navy-900">Your participation</h2>
            {!me.eligible && !registered ? (
              <p className="mt-2 text-sm text-slate-600">Our records show you are not eligible for this event. If this is wrong, please contact HR.</p>
            ) : reg?.status === 'ineligible' ? (
              <p className="mt-2 text-sm text-slate-600">HR has marked your registration as not eligible. Please contact HR if this is wrong.</p>
            ) : (
              <>
                <p className="mt-2 text-sm">
                  Status:{' '}
                  {registered ? <strong className="text-pine-600">Registered</strong> : reg?.status === 'withdrawn' ? <strong>Withdrawn</strong> : <strong>Not registered yet</strong>}
                </p>
                {me.registration_open ? (
                  <div className="mt-4 space-y-4">
                    <PreferenceFields v={{ gift_preference: pref, interests, avoid, wishlist }} set={(k, v) => ({ gift_preference: setPref, interests: setInterests, avoid: setAvoid, wishlist: setWishlist })[k](v)} />
                    <div className="flex flex-wrap gap-2">
                      <Button variant="success" busy={busy} onClick={() => act('/portal/register', { wishlist, gift_preference: pref, interests, avoid }, registered ? 'Your details are saved.' : 'You are registered! A confirmation email is on its way.')}>
                        {registered ? 'Save my details' : 'Join Secret Santa'}
                      </Button>
                      {registered && <Button variant="secondary" busy={busy} onClick={() => { if (confirm('Withdraw from Secret Santa?')) act('/portal/withdraw', undefined, 'You have withdrawn.') }}>Withdraw</Button>}
                    </div>
                  </div>
                ) : (
                  <p className="mt-3 text-sm text-slate-600">
                    {registered ? `Registration is closed. You will receive your assignment by email${ev.assignment_date ? ` around ${fmtDate(ev.assignment_date)}` : ''}.` : 'Registration is not open right now.'}
                  </p>
                )}
              </>
            )}
          </Panel>
        )}

        {me.feedback_open && <FeedbackForm submitted={me.feedback_submitted} />}
      </div>
    </Shell>
  )
}

function FeedbackForm({ submitted }: { submitted: boolean }) {
  const [done, setDone] = useState(submitted)
  const [f, setF] = useState<{ rating: number | null; exchanged_gift: boolean | null; budget_ok: boolean | null; participate_next_year: boolean | null; comments: string }>({ rating: null, exchanged_gift: null, budget_ok: null, participate_next_year: null, comments: '' })
  const [err, setErr] = useState<string | null>(null)
  if (done) return <Panel><p className="text-sm text-slate-600">Thank you for your feedback!</p></Panel>
  const yn = (k: 'exchanged_gift' | 'budget_ok' | 'participate_next_year', label: string) => (
    <fieldset className="text-sm">
      <legend className="mb-1 font-medium">{label}</legend>
      {[true, false].map((v) => (
        <label key={String(v)} className="mr-4 inline-flex items-center gap-1"><input type="radio" name={k} checked={f[k] === v} onChange={() => setF({ ...f, [k]: v })} /> {v ? 'Yes' : 'No'}</label>
      ))}
    </fieldset>
  )
  return (
    <Panel>
      <h2 className="text-lg font-semibold">Feedback (optional)</h2>
      <form className="mt-4 space-y-4" onSubmit={async (e) => {
        e.preventDefault()
        try {
          await api('/portal/feedback', { body: f })
          setDone(true)
        } catch (e2) { setErr(e2 instanceof Error ? e2.message : String(e2)) }
      }}>
        <fieldset className="text-sm">
          <legend className="mb-1 font-medium">How was your overall Secret Santa experience?</legend>
          {[1, 2, 3, 4, 5].map((n) => <label key={n} className="mr-3 inline-flex items-center gap-1"><input type="radio" name="rating" checked={f.rating === n} onChange={() => setF({ ...f, rating: n })} /> {n}</label>)}
        </fieldset>
        {yn('exchanged_gift', 'Did you successfully exchange your gift?')}
        {yn('budget_ok', 'Was the gift budget appropriate?')}
        {yn('participate_next_year', 'Would you participate next year?')}
        <Field label="What improvements would you suggest?"><textarea className={inputCls} rows={3} maxLength={3000} value={f.comments} onChange={(e) => setF({ ...f, comments: e.target.value })} /></Field>
        {err && <Alert tone="error">{err}</Alert>}
        <Button type="submit" variant="success">Submit feedback</Button>
      </form>
    </Panel>
  )
}

export type Prefs = { gift_preference: string; interests: string; avoid: string; wishlist: string }

export function PreferenceFields({ v, set }: { v: Prefs; set: (k: keyof Prefs, val: string) => void }) {
  return (
    <div className="space-y-4">
      <Field label="What would you enjoy?">
        <input className={inputCls} maxLength={500} value={v.gift_preference} onChange={(e) => set('gift_preference', e.target.value)} placeholder="A paperback, a desk plant, good tea..." />
      </Field>
      <div className="flex flex-wrap gap-2" aria-label="Quick picks">
        {['Books', 'Desk plant', 'Tea or coffee', 'Stationery', 'Sweets', 'Gadgets', 'Home decor', 'Surprise me'].map((c) => {
          const on = v.gift_preference.split(/,\s*/).includes(c)
          return (
            <button key={c} type="button" onClick={() => {
              const list = v.gift_preference.split(/,\s*/).filter(Boolean)
              set('gift_preference', (on ? list.filter((x) => x !== c) : [...list, c]).join(', ').slice(0, 500))
            }} className={`rounded-full border px-3 py-1 text-xs font-semibold transition ${on ? 'border-navy-800 bg-navy-800 text-white' : 'border-[#ddd3c0] bg-white text-navy-800 hover:border-honey-500 hover:bg-honey-50'}`} aria-pressed={on}>{c}</button>
          )
        })}
      </div>
      <Field label="Hobbies and interests">
        <textarea className={inputCls} rows={2} maxLength={2000} value={v.interests} onChange={(e) => set('interests', e.target.value)} placeholder="Cricket on weekends, cooking, old Hindi songs" />
      </Field>
      <Field label="Please avoid" hint="Allergies, food you don't eat, or things you have too many of.">
        <textarea className={inputCls} rows={2} maxLength={2000} value={v.avoid} onChange={(e) => set('avoid', e.target.value)} placeholder="No chocolate (allergy), no more mugs please" />
      </Field>
      <Field label="Wishlist" hint="Optional. A couple of specific ideas within the budget.">
        <textarea className={inputCls} rows={2} maxLength={2000} value={v.wishlist} onChange={(e) => set('wishlist', e.target.value)} />
      </Field>
    </div>
  )
}

/** The match, written on a gift tag. Hidden until tapped so nobody reads it over your shoulder. */
function GiftTag({ name, department }: { name: string; department: string | null }) {
  const [shown, setShown] = useState(false)
  return (
    <div className="my-6 flex justify-center">
      <button
        type="button"
        onClick={() => setShown(true)}
        className="group relative w-full max-w-sm -rotate-1 rounded-[18px_18px_18px_18px] border border-[#e3d3ae] bg-[#fffaf0] px-8 pb-7 pt-10 text-center shadow-[0_18px_40px_-22px_rgba(20,33,61,.5)] transition hover:rotate-0"
        aria-label={shown ? `You are buying for ${name}` : 'Show my match'}
      >
        <span className="absolute left-1/2 top-3 h-4 w-4 -translate-x-1/2 rounded-full border-2 border-[#d6c7a6] bg-paper" />
        <svg className="absolute -top-8 left-1/2 h-10 w-24 -translate-x-1/2" viewBox="0 0 96 40" aria-hidden="true">
          <path d="M48 38C40 20 20 14 6 2M48 38C56 20 76 14 90 2" stroke="#b3202a" strokeWidth="2.2" fill="none" />
        </svg>
        <div className="text-[11px] font-semibold uppercase tracking-[0.24em] text-slate-500">To</div>
        <div className={`font-display mt-1 text-3xl font-semibold text-holly-700 transition duration-500 ${shown ? '' : 'select-none blur-md'}`}>{name}</div>
        {department && <div className={`mt-1 text-sm text-slate-500 transition duration-500 ${shown ? '' : 'blur-sm'}`}>{department}</div>}
        <div className="mt-4 text-[11px] font-semibold uppercase tracking-[0.24em] text-slate-500">From</div>
        <div className="font-display text-lg italic text-navy-800">your Secret Santa</div>
        {!shown && <span className="absolute inset-x-0 bottom-2 text-xs font-semibold text-navy-700 group-hover:underline">Tap to reveal</span>}
      </button>
    </div>
  )
}

export function CalendarLink() {
  return (
    <a href="/api/v1/public/event.ics" download className="inline-flex items-center gap-2 rounded-lg border border-paper-200 bg-white px-3 py-2 text-sm font-semibold text-navy-800 transition hover:border-honey-300 hover:bg-honey-50">
      <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><rect x="2" y="3" width="12" height="11" rx="2" fill="none" stroke="currentColor" strokeWidth="1.5" /><path d="M2 6.5h12M5.5 1.5v3M10.5 1.5v3" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" /></svg>
      Add the exchange to my calendar
    </a>
  )
}

function Journey({ steps }: { steps: { label: string; done: boolean; when?: string }[] }) {
  const current = steps.findIndex((s) => !s.done)
  return (
    <ol className="rise grid grid-cols-4 gap-2 rounded-3xl border border-paper-200 bg-white px-4 py-5 sm:px-6" aria-label="Your progress">
      {steps.map((s, i) => (
        <li key={s.label} className="relative flex flex-col items-center text-center">
          {i > 0 && <span className={`absolute right-1/2 top-4 h-0.5 w-full -translate-y-1/2 ${s.done || i === current ? 'bg-honey-500' : 'bg-paper-200'}`} style={{ marginRight: '1rem', width: 'calc(100% - 2rem)' }} />}
          <span className={`relative z-10 grid h-8 w-8 place-items-center rounded-full text-xs font-bold transition ${s.done ? 'bg-pine-600 text-white' : i === current ? 'bg-honey-500 text-navy-900 ring-4 ring-honey-100' : 'bg-paper-200 text-slate-500'}`}>
            {s.done ? <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><path d="M3 7.5l2.5 2.5L11 4.5" stroke="currentColor" strokeWidth="2" fill="none" strokeLinecap="round" strokeLinejoin="round" /></svg> : i + 1}
          </span>
          <span className={`mt-2 text-xs font-semibold ${i === current ? 'text-navy-900' : 'text-slate-600'}`}>{s.label}</span>
          {s.when && <span className="text-[11px] text-slate-500">{s.when}</span>}
        </li>
      ))}
    </ol>
  )
}
