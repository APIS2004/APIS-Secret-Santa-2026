import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useSearchParams } from 'react-router'
import { api, exchangeAt, fmtDate, fmtDateTime } from '../api'
import { Alert, Button, Field, inputCls } from '../components/ui'
import { Bee, Countdown, Logo, Snow, SuccessCheck, celebrate } from '../components/festive'
import { snowDensity } from '../components/motion'
import { VLink } from '../components/transitions'

export function Shell({ children, lead, countdownTo, countdownLabel, wide, hero, kicker, title, actions, compact, snowTo }: {
  children: ReactNode
  lead?: ReactNode
  countdownTo?: string | null
  /** The gift exchange start, for snow that gets heavier as it nears (defaults to countdownTo). */
  snowTo?: string | null
  countdownLabel?: string
  wide?: boolean
  /** Illustration shown beside the title on large screens. */
  hero?: ReactNode
  /** Short status line above the title, with a live dot. */
  kicker?: ReactNode
  title?: ReactNode
  actions?: ReactNode
  /** Task pages (join, personal page): a shorter header on phones so the form or status card is on the first screen. */
  compact?: boolean
}) {
  const target = countdownTo ? new Date(countdownTo) : null
  const onMyPage = typeof window !== 'undefined' && window.location.pathname.startsWith('/santa')
  return (
    <div className="flex min-h-full flex-col bg-white">
      <header className="night relative overflow-hidden text-white">
        <Snow density={snowDensity((snowTo ?? countdownTo) ? new Date((snowTo ?? countdownTo)!) : null)} />
        <div className="relative mx-auto max-w-6xl px-5 sm:px-8">
          <div className="flex items-center justify-between gap-4 py-5">
            <a href="/" className="rounded-lg transition hover:opacity-90" aria-label="APIS Secret Santa home"><Logo className="h-11 sm:h-12" /></a>
            {!onMyPage && (
              <VLink to="/santa" className="inline-flex min-h-10 items-center rounded-full px-4 text-sm font-semibold text-white ring-1 ring-white/25 transition hover:bg-white/10">My page</VLink>
            )}
          </div>
          <div className={`grid items-center gap-10 ${compact ? 'pb-16 pt-1 sm:pb-28' : 'pb-28 pt-4'} sm:pt-8 ${hero ? 'lg:grid-cols-[1.05fr_.95fr] lg:pb-32' : ''}`}>
            <div>
              {kicker && (
                <span className="rise inline-flex items-center gap-2 rounded-full bg-white/10 px-3.5 py-1.5 text-sm font-medium text-white ring-1 ring-white/15 backdrop-blur-sm">
                  <i className="live-dot h-2 w-2 rounded-full bg-[#5ee19a]" />{kicker}
                </span>
              )}
              <h1 className={`rise rise-1 font-display ${compact ? 'mt-3 text-[36px]' : 'mt-5 text-[44px]'} text-white sm:mt-5 sm:text-[60px] lg:text-[72px]`}>
                {title ?? <>Secret Santa <em className="text-honey-300">2026</em></>}
              </h1>
              {lead && <p className={`rise rise-2 ${compact ? 'mt-3 text-base' : 'mt-5 text-lg'} max-w-xl sm:mt-5 sm:text-lg leading-relaxed text-white/80`}>{lead}</p>}
              {actions && <div className="rise rise-3 mt-8 flex flex-wrap gap-3">{actions}</div>}
              {target && target.getTime() > Date.now() && (
                <div className={`rise rise-4 mt-9 ${compact ? 'hidden sm:block' : ''}`}><Countdown to={target} label={countdownLabel ?? 'to the gift exchange'} /></div>
              )}
            </div>
            {hero && <div className="rise rise-2 mx-auto hidden w-full max-w-[540px] lg:block">{hero}</div>}
          </div>
        </div>
        <svg className="absolute inset-x-0 bottom-[-1px] h-12 w-full" viewBox="0 0 1440 60" preserveAspectRatio="none" aria-hidden="true">
          <path d="M0 30c240 30 480 30 720 10s480-30 720 0v20H0Z" fill="#fff" />
        </svg>
      </header>
      <main className={`relative mx-auto -mt-16 w-full flex-1 ${wide ? 'max-w-6xl' : 'max-w-3xl'} px-5 pb-16 sm:px-8`}>{children}</main>
      <footer className="border-t border-paper-200 bg-paper">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-3 px-5 py-8 text-center text-sm text-muted sm:flex-row sm:px-8 sm:text-left">
          <div className="flex items-center gap-2"><Bee size={26} hat={false} /><span>Organised by the HR team, APIS India Limited.</span></div>
          <span>Questions or changes? Please contact HR.</span>
        </div>
      </footer>
    </div>
  )
}

/** Primary call to action on the dark header (a link styled as a button). */
export const ctaCls = 'group inline-flex min-h-12 items-center gap-2 rounded-full bg-holly-600 px-7 text-[15px] font-semibold text-white shadow-[0_14px_30px_-12px_rgba(200,16,46,.9)] transition duration-200 hover:-translate-y-0.5 hover:bg-holly-700 active:scale-[.97]'
export const ghostCls = 'inline-flex min-h-12 items-center gap-2 rounded-full px-7 text-[15px] font-semibold text-white ring-1 ring-white/30 transition hover:bg-white/10'
export const softCls = 'inline-flex min-h-11 items-center gap-2 rounded-full bg-white px-5 text-sm font-semibold text-ink ring-1 ring-inset ring-paper-200 transition hover:bg-paper'
export function Arrow() {
  return <span aria-hidden="true" className="transition-transform duration-200 group-hover:translate-x-1">&rarr;</span>
}

export function Panel({ children, className = '', dark = false }: { children: ReactNode; className?: string; dark?: boolean }) {
  return (
    <div className={`rise rounded-3xl p-6 ring-1 sm:p-9 ${dark ? 'night text-white ring-navy-800' : 'bg-white ring-paper-200'} shadow-[0_30px_60px_-34px_rgba(13,59,46,.4)] ${className}`}>
      {children}
    </div>
  )
}

/** A friendly hint while typing; the server makes the final check. */
function linkCheck(raw: string): { ok: boolean; msg: string } {
  const v = raw.trim()
  if (/\s/.test(v)) return { ok: false, msg: 'A web address has no spaces. Paste the link from your browser.' }
  try {
    const u = new URL(/^[a-z]+:\/\//i.test(v) ? v : `https://${v}`)
    if (!/^https?:$/.test(u.protocol) || !u.hostname.includes('.')) throw new Error()
    return { ok: true, msg: `Link to ${u.hostname.replace(/^www\./, '')}` }
  } catch {
    return { ok: false, msg: 'That does not look like a web address yet.' }
  }
}

export type Prefs = { gift_preference: string; interests: string; avoid: string; wishlist: string; wishlist_links: string[] }

export const emptyPrefs: Prefs = { gift_preference: '', interests: '', avoid: '', wishlist: '', wishlist_links: [] }

export function PreferenceFields({ v, set }: { v: Prefs; set: <K extends keyof Prefs>(k: K, val: Prefs[K]) => void }) {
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
            }} className={`inline-flex min-h-10 items-center gap-1.5 rounded-full px-4 text-sm font-semibold transition duration-200 active:scale-95 ${on ? 'bg-navy-900 text-white shadow-[0_8px_18px_-10px_rgba(13,59,46,.9)]' : 'bg-white text-ink ring-1 ring-inset ring-[#cfd8d3] hover:ring-navy-600'}`} aria-pressed={on}>{on && <svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" stroke="currentColor" strokeWidth="3" fill="none" strokeLinecap="round" /></svg>}{c}</button>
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
      <fieldset>
        <legend className="text-sm font-semibold text-ink">Gift idea links</legend>
        <p className="mt-1 text-[13px] text-muted">Optional. Up to three shop links, so your Secret Santa can see exactly what you mean.</p>
        <div className="mt-2 space-y-2">
          {/* Always one empty box after the last filled one (up to three), so no link is ever hidden. */}
          {[0, 1, 2].slice(0, Math.min(3, v.wishlist_links.reduce((last, l, i) => (l.trim() ? i : last), -1) + 2)).map((i) => {
            const val = v.wishlist_links[i] ?? ''
            const check = linkCheck(val)
            return (
              <div key={i}>
                <div className="relative">
                  <input type="text" inputMode="url" autoCapitalize="none" autoCorrect="off" spellCheck={false} maxLength={500} className={`${inputCls} pr-11`}
                    aria-label={`Gift idea link ${i + 1}`} aria-describedby={val ? `link-hint-${i}` : undefined} placeholder="https://www.example.com/the-thing-i-would-love"
                    value={val} onChange={(e) => { const next = [...v.wishlist_links]; next[i] = e.target.value; set('wishlist_links', next) }} />
                  {val && (
                    <button type="button" aria-label={`Remove link ${i + 1}`} className="absolute right-1.5 top-1/2 grid h-8 w-8 -translate-y-1/2 place-items-center rounded-full text-muted hover:bg-paper hover:text-ink"
                      onClick={() => set('wishlist_links', v.wishlist_links.filter((_, n) => n !== i))}>
                      <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><path d="M3 3l8 8M11 3l-8 8" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg>
                    </button>
                  )}
                </div>
                {val && <p id={`link-hint-${i}`} className={`mt-1 text-[13px] ${check.ok ? 'text-pine-700' : 'text-amber-700'}`}>{check.msg}</p>}
              </div>
            )
          })}
        </div>
      </fieldset>
    </div>
  )
}

export function CalendarLink() {
  return (
    <a href="/api/v1/public/event.ics" download className={softCls}>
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
    api<ConfirmResult>('/public/confirm', { body: { token } }).then((r) => { setRes(r); if (r.status === 'confirmed') celebrate({ big: true }) }).catch((e) => setError(e instanceof Error ? e.message : 'This link could not be used.'))
  }, [token])
  return (
    <Shell countdownTo={exchangeAt(res?.event.event_date)}>
      <Panel className="text-center">
        {error ? (
          <>
            <h2 className="font-display text-3xl text-ink">That link did not work</h2>
            <p className="mx-auto mt-3 max-w-md text-muted">{error}</p>
            <p className="mt-4 text-sm text-muted">Registered already? Enter your employee ID on the <a className="font-semibold underline" href="/register">registration page</a> and we will resend your email.</p>
          </>
        ) : !res ? (
          <div className="mx-auto max-w-xs space-y-3 py-6"><div className="skeleton mx-auto h-24 w-24 rounded-full" /><div className="skeleton h-5 rounded" /><div className="skeleton h-4 rounded" /></div>
        ) : (
          <>
            <SuccessCheck />
            <h2 className="font-display mt-5 text-4xl text-ink">{res.status === 'confirmed' ? `You're in the draw, ${res.name}` : `Already confirmed, ${res.name}`}</h2>
            <p className="mx-auto mt-3 max-w-md leading-relaxed text-muted">
              Your email is confirmed. {res.event.assignment_release_at ? <>On <strong className="text-ink">{fmtDateTime(res.event.assignment_release_at)}</strong> your Golden Gift unlocks: the colleague you are buying for.</> : 'After the draw your Golden Gift unlocks: the colleague you are buying for.'} We will email you when it is ready.
            </p>
            <dl className="mx-auto mt-7 grid max-w-lg gap-3 text-left text-sm sm:grid-cols-3">
              {[['Gift exchange', fmtDate(res.event.event_date)], ['Budget', res.event.gift_budget], ['Venue', res.event.venue]].filter(([, v]) => v && v !== '-').map(([k, v]) => (
                <div key={k} className="rounded-2xl bg-paper p-4"><dt className="text-[13px] text-muted">{k}</dt><dd className="mt-0.5 font-semibold text-ink">{v}</dd></div>
              ))}
            </dl>
            <div className="mt-7 flex flex-wrap justify-center gap-3">
              <a href="/santa" className={ctaCls}>Open my Secret Santa page <Arrow /></a>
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
      <legend className="mb-2 text-sm font-semibold text-ink">{label}</legend>
      <div className="flex gap-2">
        {[true, false].map((v) => (
          <button key={String(v)} type="button" aria-pressed={f[k] === v} onClick={() => setF({ ...f, [k]: v })}
            className={`min-h-10 rounded-full px-6 text-sm font-semibold transition active:scale-95 ${f[k] === v ? 'bg-navy-900 text-white' : 'bg-white text-ink ring-1 ring-inset ring-[#cfd8d3] hover:ring-navy-600'}`}>{v ? 'Yes' : 'No'}</button>
        ))}
      </div>
    </fieldset>
  )

  return (
    <Shell lead="Thank you for being part of it. Two minutes of feedback helps us plan next year.">
      <Panel>
        {error ? <Alert tone="error">{error}</Alert> : !info ? <div className="skeleton h-40 rounded-xl" /> : done ? (
          <div className="py-4 text-center">
            <SuccessCheck />
            <h2 className="font-display mt-5 text-4xl text-ink">Thank you, {info.name}</h2>
            <p className="mt-3 text-muted">Your feedback is saved. Merry Christmas from the HR team.</p>
          </div>
        ) : (
          <form className="space-y-6" onSubmit={async (e) => {
            e.preventDefault()
            setBusy(true)
            try { await api('/public/feedback', { body: { token, ...f } }); setDone(true); celebrate() } catch (e2) { setError(e2 instanceof Error ? e2.message : String(e2)) } finally { setBusy(false) }
          }}>
            <h2 className="font-display text-4xl text-ink">How was it, {info.name}?</h2>
            <fieldset>
              <legend className="mb-2 text-sm font-semibold text-ink">Your overall experience</legend>
              <div className="flex gap-1" role="radiogroup">
                {[1, 2, 3, 4, 5].map((n) => (
                  <button key={n} type="button" role="radio" aria-checked={f.rating === n} aria-label={`${n} of 5`} onClick={() => setF({ ...f, rating: n })}
                    className="p-1 transition hover:scale-110">
                    <svg width="34" height="34" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.5l2.9 6 6.6.8-4.9 4.5 1.3 6.5L12 17l-5.9 3.3 1.3-6.5L2.5 9.3l6.6-.8z" fill={f.rating && n <= f.rating ? '#f5b800' : '#eef2f0'} stroke={f.rating && n <= f.rating ? '#c98f00' : '#cfd8d3'} /></svg>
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
