import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useSearchParams } from 'react-router'
import { api, fmtDate, fmtDateTime } from '../api'
import { Alert, Button, Field, inputCls } from '../components/ui'
import { Bee, Countdown, FlyingBee, GiftOpen, Logo, Snow, StringLights } from '../components/festive'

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
          <a href="/" className="rise inline-block rounded-full transition hover:scale-[1.02]" aria-label="APIS Secret Santa home">
            <Logo className="h-12 sm:h-14" />
          </a>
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
        <p>Organised by the HR team, APIS India Limited. Questions or changes? Please contact HR.</p>
      </footer>
    </div>
  )
}

export function Panel({ children, className = '', dark = false }: { children: ReactNode; className?: string; dark?: boolean }) {
  return (
    <div className={`rise rounded-3xl border p-6 ${dark ? 'border-navy-800 bg-navy-900 text-white' : 'border-paper-200 bg-white'} shadow-[0_1px_0_rgba(20,33,61,.04),0_24px_48px_-28px_rgba(20,33,61,.35)] sm:p-8 ${className}`}>
      {children}
    </div>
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

export function CalendarLink() {
  return (
    <a href="/api/v1/public/event.ics" download className="inline-flex items-center gap-2 rounded-lg border border-paper-200 bg-white px-3 py-2 text-sm font-semibold text-navy-800 transition hover:border-honey-300 hover:bg-honey-50">
      <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><rect x="2" y="3" width="12" height="11" rx="2" fill="none" stroke="currentColor" strokeWidth="1.5" /><path d="M2 6.5h12M5.5 1.5v3M10.5 1.5v3" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" /></svg>
      Add the exchange to my calendar
    </a>
  )
}


type ConfirmResult = { status: 'confirmed' | 'already_confirmed'; name: string; event: { name: string; event_date: string | null; assignment_release_at: string | null; gift_budget: string | null; venue: string | null } }

/** Opened from the confirmation email. One click, no login. */
export function Confirm() {
  const [params] = useSearchParams()
  const token = params.get('token')
  const [res, setRes] = useState<ConfirmResult | null>(null)
  const [error, setError] = useState<string | null>(null)
  const started = useRef(false)
  useEffect(() => {
    if (started.current) return
    started.current = true
    if (!token) { setError('This link is incomplete. Please open it again from your email.'); return }
    window.history.replaceState(null, '', '/confirm')
    api<ConfirmResult>('/public/confirm', { body: { token } }).then(setRes).catch((e) => setError(e instanceof Error ? e.message : 'This link could not be used.'))
  }, [token])
  return (
    <Shell countdownTo={res?.event.event_date ? `${res.event.event_date}T00:00:00+05:30` : null}>
      <Panel className="text-center">
        {error ? (
          <>
            <h2 className="font-display text-2xl font-semibold text-navy-900">That link did not work</h2>
            <p className="mx-auto mt-2 max-w-md text-sm text-slate-600">{error}</p>
            <p className="mt-4 text-sm text-slate-600">Registered already? Enter your employee ID on the <a className="font-semibold underline" href="/register">registration page</a> and we will resend your email.</p>
          </>
        ) : !res ? (
          <div className="mx-auto max-w-xs space-y-3 py-6"><div className="skeleton mx-auto h-24 w-24 rounded-full" /><div className="skeleton h-5 rounded" /><div className="skeleton h-4 rounded" /></div>
        ) : (
          <>
            <GiftOpen />
            <h2 className="font-display mt-2 text-3xl font-semibold text-navy-900">{res.status === 'confirmed' ? `You're in the draw, ${res.name}` : `Already confirmed, ${res.name}`}</h2>
            <p className="mx-auto mt-3 max-w-md text-sm leading-relaxed text-slate-600">
              Your email is confirmed. {res.event.assignment_release_at ? <>On <strong className="text-navy-900">{fmtDateTime(res.event.assignment_release_at)}</strong> your Golden Gift unlocks: the colleague you are buying for.</> : 'After the draw your Golden Gift unlocks: the colleague you are buying for.'} We will email you when it is ready.
            </p>
            <dl className="mx-auto mt-6 grid max-w-sm grid-cols-2 gap-3 text-left text-sm">
              {[['Gift exchange', fmtDate(res.event.event_date)], ['Budget', res.event.gift_budget], ['Venue', res.event.venue]].filter(([, v]) => v && v !== '-').map(([k, v]) => (
                <div key={k} className="rounded-xl border border-paper-200 bg-paper p-3"><dt className="text-xs text-slate-500">{k}</dt><dd className="font-semibold text-navy-900">{v}</dd></div>
              ))}
            </dl>
            <div className="mt-6 flex flex-wrap justify-center gap-3">
              <a href="/santa" className="inline-flex items-center rounded-xl bg-holly-600 px-6 py-3 font-semibold text-white transition hover:bg-holly-700">Open my Secret Santa page</a>
              {res.event.event_date && <CalendarLink />}
            </div>
          </>
        )}
      </Panel>
    </Shell>
  )
}

/** Opened from the feedback email after the exchange. One click, no login. */
export function FeedbackPage() {
  const [params] = useSearchParams()
  const [token] = useState(() => params.get('token') ?? '')
  const [info, setInfo] = useState<{ name: string; event_name: string; submitted: boolean } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState(false)
  const [busy, setBusy] = useState(false)
  const [f, setF] = useState<{ rating: number | null; exchanged_gift: boolean | null; budget_ok: boolean | null; participate_next_year: boolean | null; comments: string }>({ rating: null, exchanged_gift: null, budget_ok: null, participate_next_year: null, comments: '' })
  useEffect(() => {
    if (!token) { setError('This link is incomplete.'); return }
    window.history.replaceState(null, '', '/feedback')
    api<typeof info>(`/public/feedback?token=${encodeURIComponent(token)}`).then((r) => { setInfo(r); setDone(!!r?.submitted) }).catch((e) => setError(e instanceof Error ? e.message : 'Link not valid'))
  }, [token])

  const choice = (k: 'exchanged_gift' | 'budget_ok' | 'participate_next_year', label: string) => (
    <fieldset>
      <legend className="mb-2 text-sm font-semibold text-navy-900">{label}</legend>
      <div className="flex gap-2">
        {[true, false].map((v) => (
          <button key={String(v)} type="button" aria-pressed={f[k] === v} onClick={() => setF({ ...f, [k]: v })}
            className={`rounded-full border px-5 py-1.5 text-sm font-semibold transition ${f[k] === v ? 'border-navy-800 bg-navy-800 text-white' : 'border-[#ddd3c0] bg-white text-navy-800 hover:border-honey-500'}`}>{v ? 'Yes' : 'No'}</button>
        ))}
      </div>
    </fieldset>
  )

  return (
    <Shell lead="Thank you for being part of it. Two minutes of feedback helps us plan next year.">
      <Panel>
        {error ? <Alert tone="error">{error}</Alert> : !info ? <div className="skeleton h-40 rounded-xl" /> : done ? (
          <div className="py-4 text-center">
            <GiftOpen />
            <h2 className="font-display mt-2 text-3xl font-semibold text-navy-900">Thank you, {info.name}</h2>
            <p className="mt-2 text-sm text-slate-600">Your feedback is saved. Merry Christmas from the HR team.</p>
          </div>
        ) : (
          <form className="space-y-6" onSubmit={async (e) => {
            e.preventDefault()
            setBusy(true)
            try { await api('/public/feedback', { body: { token, ...f } }); setDone(true) } catch (e2) { setError(e2 instanceof Error ? e2.message : String(e2)) } finally { setBusy(false) }
          }}>
            <h2 className="font-display text-2xl font-semibold text-navy-900">How was it, {info.name}?</h2>
            <fieldset>
              <legend className="mb-2 text-sm font-semibold text-navy-900">Your overall experience</legend>
              <div className="flex gap-1" role="radiogroup">
                {[1, 2, 3, 4, 5].map((n) => (
                  <button key={n} type="button" role="radio" aria-checked={f.rating === n} aria-label={`${n} of 5`} onClick={() => setF({ ...f, rating: n })}
                    className="p-1 transition hover:scale-110">
                    <svg width="34" height="34" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.5l2.9 6 6.6.8-4.9 4.5 1.3 6.5L12 17l-5.9 3.3 1.3-6.5L2.5 9.3l6.6-.8z" fill={f.rating && n <= f.rating ? '#f5b800' : '#f1e9da'} stroke={f.rating && n <= f.rating ? '#d99a00' : '#ddd3c0'} /></svg>
                  </button>
                ))}
              </div>
            </fieldset>
            {choice('exchanged_gift', 'Did you exchange your gift?')}
            {choice('budget_ok', 'Was the budget about right?')}
            {choice('participate_next_year', 'Would you join again next year?')}
            <Field label="Anything we should do differently?"><textarea className={inputCls} rows={3} maxLength={3000} value={f.comments} onChange={(e) => setF({ ...f, comments: e.target.value })} /></Field>
            <Button type="submit" variant="success" busy={busy}>Send feedback</Button>
          </form>
        )}
      </Panel>
    </Shell>
  )
}
