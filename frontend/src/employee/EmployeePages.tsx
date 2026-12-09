import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router'
import { api, ApiError, fmtDate, fmtDateTime, setCsrf } from '../api'
import { Alert, Button, Field, inputCls, Spinner } from '../components/ui'

export function Shell({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-full bg-[#f4f1ec]">
      <header className="bg-gradient-to-br from-red-800 via-red-700 to-green-700 text-white">
        <div className="mx-auto max-w-2xl px-5 py-8">
          <div className="text-xs uppercase tracking-[0.2em] opacity-85">APIS India Limited</div>
          <div className="mt-1 text-3xl font-bold">Secret Santa 2026</div>
          <div className="mt-1 text-sm opacity-90">Head Office Christmas gift exchange</div>
        </div>
      </header>
      <main className="mx-auto max-w-2xl px-5 py-8">{children}</main>
      <footer className="pb-8 text-center text-xs text-slate-500">Questions? Contact the APIS HR Team.</footer>
    </div>
  )
}

export function Panel({ children }: { children: ReactNode }) {
  return <div className="rounded-2xl border border-[#e5e0d8] bg-white p-6 shadow-sm">{children}</div>
}

export function RequestLink({ intro }: { intro?: ReactNode }) {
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
        <form onSubmit={submit} className="flex flex-col gap-2 sm:flex-row">
          <input className={inputCls} type="email" required placeholder="you@apisindia.com" value={email} onChange={(e) => setEmail(e.target.value)} aria-label="Official email" />
          <Button type="submit" variant="success" busy={busy} className="shrink-0">Email me a link</Button>
        </form>
      )}
      {err && <Alert tone="error">{err}</Alert>}
    </div>
  )
}

export function Home() {
  return (
    <Shell>
      <Panel>
        <h1 className="text-xl font-semibold">Welcome</h1>
        <p className="mt-2 text-sm text-slate-600">New here? Sign up once with your details and gift preferences.</p>
        <Link to="/register" className="mt-4 inline-flex rounded-lg bg-green-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-green-800">Register for Secret Santa</Link>
        <hr className="my-6 border-[#eee7dd]" />
        <h2 className="font-semibold">Already registered?</h2>
        <p className="mt-1 text-sm text-slate-600">Enter your official email and we will send you a link to view or update your details.</p>
        <div className="mt-3"><RequestLink /></div>
      </Panel>
      <p className="mt-6 text-center text-xs text-slate-400"><Link to="/admin" className="underline">HR portal</Link></p>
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
          <h1 className="text-xl font-semibold">Please sign in</h1>
          <div className="mt-4"><RequestLink intro={<p className="text-sm text-slate-600">Enter your official email and we will send you a sign-in link.</p>} /></div>
        </Panel>
      </Shell>
    )
  if (!me) return <Shell>{msg ? <Alert tone={msg.tone}>{msg.text}</Alert> : <Spinner />}</Shell>

  const reg = me.registration
  const registered = reg?.status === 'registered'
  const ev = me.event

  return (
    <Shell>
      <div className="space-y-5">
        <Panel>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h1 className="text-xl font-semibold">Hello {me.employee.name}</h1>
              <p className="text-sm text-slate-500">{me.employee.department} · {me.employee.email}</p>
            </div>
            <button className="text-xs text-slate-500 underline" onClick={async () => { await api('/portal/logout', { method: 'POST' }).catch(() => undefined); setState('signedout') }}>Sign out</button>
          </div>
          <dl className="mt-4 grid grid-cols-2 gap-3 rounded-xl bg-[#faf8f5] p-4 text-sm">
            <dt className="text-slate-500">Gift exchange</dt><dd className="font-medium">{fmtDate(ev.event_date)}</dd>
            {ev.gift_budget && <><dt className="text-slate-500">Gift budget</dt><dd className="font-medium">{ev.gift_budget}</dd></>}
            {ev.venue && <><dt className="text-slate-500">Venue</dt><dd className="font-medium">{ev.venue}</dd></>}
            <dt className="text-slate-500">Registration closes</dt><dd className="font-medium">{fmtDateTime(ev.registration_end)}</dd>
          </dl>
          {ev.instructions && <p className="mt-4 whitespace-pre-line text-sm text-slate-700">{ev.instructions}</p>}
        </Panel>

        {msg && <Alert tone={msg.tone}>{msg.text}</Alert>}

        {me.assignment ? (
          <Panel>
            <h2 className="text-lg font-semibold">Your Secret Santa assignment</h2>
            <div className="my-4 rounded-xl border-2 border-dashed border-red-700 p-6 text-center">
              <div className="text-sm text-slate-500">You are buying a gift for</div>
              <div className="mt-1 text-2xl font-bold text-red-800">{me.assignment.recipient_name}</div>
              {me.assignment.recipient_department && <div className="text-sm text-slate-500">{me.assignment.recipient_department}</div>}
            </div>
            <dl className="space-y-2 text-sm">
              {me.assignment.recipient_gift_preference && <div><dt className="font-medium">Would like</dt><dd className="text-slate-700">{me.assignment.recipient_gift_preference}</dd></div>}
              {me.assignment.recipient_interests && <div><dt className="font-medium">Interests</dt><dd className="whitespace-pre-line text-slate-700">{me.assignment.recipient_interests}</dd></div>}
              {me.assignment.recipient_wishlist && <div><dt className="font-medium">Wishlist</dt><dd className="whitespace-pre-line text-slate-700">{me.assignment.recipient_wishlist}</dd></div>}
              {me.assignment.recipient_avoid && <div><dt className="font-medium text-red-700">Please avoid</dt><dd className="whitespace-pre-line text-red-800">{me.assignment.recipient_avoid}</dd></div>}
            </dl>
            <p className="mt-4 text-sm text-slate-600">Keep your identity secret and make this Christmas special!</p>
          </Panel>
        ) : (
          <Panel>
            <h2 className="text-lg font-semibold">Your participation</h2>
            {!me.eligible && !registered ? (
              <p className="mt-2 text-sm text-slate-600">Our records show you are not eligible for this event. If this is wrong, please contact HR.</p>
            ) : reg?.status === 'ineligible' ? (
              <p className="mt-2 text-sm text-slate-600">HR has marked your registration as not eligible. Please contact HR if this is wrong.</p>
            ) : (
              <>
                <p className="mt-2 text-sm">
                  Status:{' '}
                  {registered ? <strong className="text-green-700">Registered</strong> : reg?.status === 'withdrawn' ? <strong>Withdrawn</strong> : <strong>Not registered yet</strong>}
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
      <Field label="What kind of gift would you like?" hint="E.g. books, desk accessories, plants, gadgets, snacks.">
        <input className={inputCls} maxLength={500} value={v.gift_preference} onChange={(e) => set('gift_preference', e.target.value)} />
      </Field>
      <Field label="Your interests and hobbies" hint="Helps your Secret Santa choose something you will enjoy.">
        <textarea className={inputCls} rows={2} maxLength={2000} value={v.interests} onChange={(e) => set('interests', e.target.value)} />
      </Field>
      <Field label="Please avoid" hint="Allergies, dietary needs or things you do not like.">
        <textarea className={inputCls} rows={2} maxLength={2000} value={v.avoid} onChange={(e) => set('avoid', e.target.value)} />
      </Field>
      <Field label="Wishlist (optional)" hint="A few specific ideas within the budget.">
        <textarea className={inputCls} rows={2} maxLength={2000} value={v.wishlist} onChange={(e) => set('wishlist', e.target.value)} />
      </Field>
    </div>
  )
}
