import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { useNavigate, useSearchParams } from 'react-router'
import { ApiError, api, fmtDate, fmtDateTime, setCsrf } from '../api'
import { Buzzy, BuzzySays } from '../components/buzzy'
import { Countdown } from '../components/festive'
import { Alert, Button, Field, inputCls } from '../components/ui'
import { CalendarLink, Panel, PreferenceFields, Shell, type Prefs } from './EmployeePages'
import { PhotoPicker } from './PhotoPicker'
import { RULES, Timeline, istMidnight } from './Welcome'

interface Me {
  employee: { name: string; first_name: string; department: string | null; employee_code: string; email_masked: string | null }
  event: { name: string; status: string; event_date: string | null; event_time: string | null; registration_end: string | null; assignment_release_at: string | null; gift_budget: string | null; venue: string | null; instructions: string | null }
  stage: 'not_registered' | 'confirm_email' | 'waiting' | 'revealed' | 'not_in_draw' | 'completed'
  registration_open: boolean
  can_edit_wishes: boolean
  can_withdraw: boolean
  registration: null | { status: string; confirmed: boolean; gift_preference: string | null; interests: string | null; avoid: string | null; wishlist: string | null; has_image: boolean; gift_ready: boolean; gift_dropped: boolean }
  assignment_available: boolean
  /** 'today' on the gift exchange day, 'after' once it has passed (IST); only after the draw is out. */
  event_day: 'today' | 'after' | null
  /** HR has revealed Secret Santas and this person had one. */
  santa_revealed: boolean
  feedback_open: boolean
  feedback_submitted: boolean
  announcements: { id: number; title: string; body: string | null; created_at: string }[]
  csrf_token: string
}

interface MySanta {
  santa_name: string
  santa_department: string | null
  santa_designation: string | null
}

interface Match {
  recipient_name: string
  recipient_department: string | null
  recipient_designation: string | null
  gift_preference: string | null
  interests: string | null
  wishlist: string | null
  avoid: string | null
  has_image: boolean
}

/** Opened from any email: swaps the personal link for a session, then shows the page. */
export function OpenLink() {
  const [params] = useSearchParams()
  const nav = useNavigate()
  const [error, setError] = useState<string | null>(null)
  const started = useRef(false)
  useEffect(() => {
    if (started.current) return
    started.current = true
    const token = params.get('token')
    window.history.replaceState(null, '', '/santa/open')
    if (!token) { setError('This link is incomplete. Please open it again from your email.'); return }
    api<{ csrf_token: string }>('/portal/session', { body: { token } })
      .then((r) => { setCsrf(r.csrf_token); nav('/santa', { replace: true }) })
      .catch((e) => setError(e instanceof Error ? e.message : 'This link could not be used.'))
  }, [params, nav])
  return (
    <Shell>
      <Panel>
        {error ? <><Alert tone="error">{error}</Alert><div className="mt-6"><RequestLink /></div></> : <BuzzySays mood="think">Opening your page...</BuzzySays>}
      </Panel>
    </Shell>
  )
}

function RequestLink() {
  const [code, setCode] = useState('')
  const [msg, setMsg] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  return (
    <form className="space-y-4" onSubmit={async (e) => {
      e.preventDefault(); setBusy(true)
      try {
        const r = await api<{ message: string; email_masked?: string }>('/portal/request-link', { body: { employee_code: code } })
        setMsg(r.email_masked ? `Sent. Check ${r.email_masked} for your link (it can take a minute).` : r.message)
      } catch (err) { setMsg(err instanceof Error ? err.message : String(err)) } finally { setBusy(false) }
    }}>
      <BuzzySays mood="wave">Your page opens from the link in your Secret Santa emails. Lost it? Enter your employee ID and I will send a fresh one.</BuzzySays>
      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-[200px] flex-1"><Field label="Employee ID"><input className={`${inputCls} uppercase`} required value={code} onChange={(e) => setCode(e.target.value)} /></Field></div>
        <Button type="submit" busy={busy}>Email me my link</Button>
      </div>
      {msg && <p className="text-sm font-semibold text-pine-700" role="status">{msg}</p>}
      <p className="text-xs text-slate-500">Not registered yet? <a className="font-semibold underline" href="/register">Join here</a>.</p>
    </form>
  )
}

const STAGE_STEP: Record<Me['stage'], number> = { not_registered: 0, confirm_email: 0, waiting: 1, not_in_draw: 1, revealed: 3, completed: 4 }

export default function MyPage() {
  const [me, setMe] = useState<Me | null | undefined>(undefined)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(() => {
    api<Me>('/portal/me').then((r) => { setCsrf(r.csrf_token); setMe(r) }).catch((e) => {
      if (e instanceof ApiError && e.status === 401) setMe(null)
      else setError(e instanceof Error ? e.message : String(e))
    })
  }, [])
  useEffect(load, [load])

  if (error) return <Shell><Panel><Alert tone="error">{error}</Alert></Panel></Shell>
  if (me === undefined) return <Shell><Panel><div className="skeleton h-48 rounded-xl" /></Panel></Shell>
  if (me === null) return <Shell lead="Your personal Secret Santa page."><Panel><RequestLink /></Panel></Shell>

  const ev = me.event
  const countdownTo = me.stage === 'waiting' && ev.assignment_release_at ? ev.assignment_release_at : istMidnight(ev.event_date)
  return (
    <Shell wide countdownTo={countdownTo} countdownLabel={me.stage === 'waiting' && ev.assignment_release_at ? 'to the draw' : 'to the gift exchange'}
      lead={<>Hello <strong className="text-white">{me.employee.first_name}</strong>. This is your own page: only you can see it.</>}>
      <div className="space-y-6">
        <Panel><Timeline event={ev} current={STAGE_STEP[me.stage]} /></Panel>
        {me.announcements.length > 0 && (
          <Panel>
            <h3 className="text-xs font-semibold uppercase tracking-[0.2em] text-holly-600">From the HR team</h3>
            <ul className="mt-3 divide-y divide-paper-200">
              {me.announcements.map((a) => (
                <li key={a.id} className="py-3"><p className="font-semibold text-navy-900">{a.title}</p>{a.body && <p className="mt-1 whitespace-pre-line text-sm text-slate-600">{a.body}</p>}<p className="mt-1 text-xs text-slate-400">{fmtDateTime(a.created_at)}</p></li>
              ))}
            </ul>
          </Panel>
        )}
        {me.event_day === 'today' && (me.stage === 'revealed' || me.stage === 'completed') && <EventDay me={me} />}
        {me.santa_revealed && <SantaReveal me={me} />}
        <StageView me={me} reload={load} setMe={setMe} />
        <Details me={me} />
        <div className="flex justify-center">
          <button className="text-xs font-semibold text-slate-500 underline underline-offset-4" onClick={async () => { await api('/portal/logout', { method: 'POST' }); setCsrf(null); setMe(null) }}>Sign out on this device</button>
        </div>
      </div>
    </Shell>
  )
}

function StageView({ me, reload, setMe }: { me: Me; reload: () => void; setMe: (m: Me) => void }) {
  switch (me.stage) {
    case 'not_registered':
      return (
        <Panel>
          <BuzzySays mood="think">{me.registration?.status === 'withdrawn' ? 'You have withdrawn from this year\'s Secret Santa.' : 'You are not registered for this event.'} {me.registration_open ? <>Changed your mind? <a href="/register" className="font-semibold underline">Join here</a>.</> : 'Registration has closed.'}</BuzzySays>
        </Panel>
      )
    case 'confirm_email':
      return <Panel><BuzzySays mood="think">One more thing: please press <strong>Confirm my registration</strong> in the email we sent to {me.employee.email_masked}.</BuzzySays></Panel>
    case 'waiting':
      return (
        <>
          <Panel>
            <div className="grid items-center gap-6 md:grid-cols-[auto_1fr]">
              <Buzzy mood="wait" size={150} className="mx-auto" />
              <div>
                <p className="text-xs font-semibold uppercase tracking-[0.2em] text-pine-700">You are in the draw</p>
                <h2 className="font-display mt-1 text-3xl font-semibold text-navy-900">The waiting room</h2>
                <p className="mt-2 leading-relaxed text-slate-600">
                  {ev(me).assignment_release_at
                    ? <>Names are drawn at random. Your Golden Gift unlocks on <strong className="text-navy-900">{fmtDateTime(ev(me).assignment_release_at)}</strong>, and we will email you the moment it is ready.</>
                    : 'Names are drawn at random after registration closes. We will email you the moment your Golden Gift is ready.'}
                </p>
                {ev(me).assignment_release_at && new Date(ev(me).assignment_release_at!).getTime() > Date.now() && (
                  <div className="mt-5 inline-block rounded-2xl bg-navy-900 px-5 py-4"><Countdown to={new Date(ev(me).assignment_release_at!)} label="until your Golden Gift" /></div>
                )}
              </div>
            </div>
          </Panel>
          {me.can_edit_wishes && <WishesEditor me={me} setMe={setMe} />}
          {me.can_withdraw && <Withdraw setMe={setMe} />}
        </>
      )
    case 'not_in_draw':
      return <Panel><BuzzySays mood="think">The draw is done, but you are not in it this year. If you think this is a mistake, please contact the HR team.</BuzzySays></Panel>
    case 'revealed':
      return <Revealed me={me} setMe={setMe} />
    case 'completed':
      return (
        <>
          <Panel><div className="grid items-center gap-6 md:grid-cols-[auto_1fr]"><Buzzy mood="sleep" size={130} className="mx-auto" /><div><h2 className="font-display text-3xl font-semibold text-navy-900">That's a wrap!</h2><p className="mt-2 text-slate-600">Thank you for making Christmas at APIS a little more magical.</p></div></div></Panel>
          {me.assignment_available && <Revealed me={me} setMe={setMe} quiet />}
          {me.feedback_open && <FeedbackCard me={me} reload={reload} />}
        </>
      )
  }
}

const ev = (me: Me) => me.event

/** The gift exchange day: where and when, and a short checklist so nobody is left without a gift. */
function EventDay({ me }: { me: Me }) {
  const e = me.event
  const r = me.registration
  const checks: [string, boolean][] = [
    ['Gift wrapped, with your colleague\'s name on it (not yours)', !!r?.gift_ready || !!r?.gift_dropped],
    ['Gift handed in at the collection point', !!r?.gift_dropped],
    ['Secret kept until the reveal', true],
  ]
  return (
    <Panel className="event-day relative overflow-hidden bg-navy-900 text-white">
      <div className="grid items-center gap-6 md:grid-cols-[1fr_auto]">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.25em] text-honey-300">Gift exchange day</p>
          <h2 className="font-display mt-2 text-4xl font-semibold sm:text-5xl">Today is the day, {me.employee.first_name}!</h2>
          <div className="mt-5 flex flex-wrap gap-3">
            {e.event_time && <div className="rounded-2xl bg-white/10 px-4 py-3"><p className="text-xs uppercase tracking-[0.18em] text-navy-100">Time</p><p className="font-display text-2xl font-semibold text-honey-300">{e.event_time}</p></div>}
            {e.venue && <div className="rounded-2xl bg-white/10 px-4 py-3"><p className="text-xs uppercase tracking-[0.18em] text-navy-100">Where</p><p className="font-display text-2xl font-semibold text-honey-300">{e.venue}</p></div>}
          </div>
          <ul className="mt-6 space-y-2" aria-label="Before the exchange">
            {checks.map(([t, ok]) => (
              <li key={t} className="flex items-start gap-3 text-sm">
                <span aria-hidden="true" className={`mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full text-[11px] font-bold ${ok ? 'bg-pine-600 text-white' : 'border border-white/40 text-transparent'}`}>✓</span>
                <span className={ok ? 'text-white' : 'text-navy-100'}>{t}<span className="sr-only">{ok ? ' (done)' : ' (to do)'}</span></span>
              </li>
            ))}
          </ul>
          {!r?.gift_dropped && <p className="mt-4 text-sm text-honey-300">Your gift has not reached the desk yet. Please hand it in before the exchange so nobody is left out.</p>}
        </div>
        <Buzzy mood="cheer" size={170} className="mx-auto" />
      </div>
    </Panel>
  )
}

/** After the exchange, once HR turns it on: who was my Secret Santa. Opened by a tap, never shown by surprise. */
function SantaReveal({ me }: { me: Me }) {
  const [santa, setSanta] = useState<MySanta | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  return (
    <Panel className="card-up">
      <div className="grid items-center gap-6 md:grid-cols-[auto_1fr]">
        <Buzzy mood={santa ? 'cheer' : 'think'} size={120} className="mx-auto" />
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.22em] text-holly-600">The big reveal</p>
          {santa ? (
            <>
              <p className="mt-1 text-slate-600">Your Secret Santa was</p>
              <h2 className="font-display mt-1 text-4xl font-semibold text-navy-900">{santa.santa_name}</h2>
              <p className="mt-1 text-slate-600">{[santa.santa_designation, santa.santa_department].filter(Boolean).join(' · ')}</p>
              <p className="mt-4 text-sm text-slate-600">Why not stop by and say thank you, {me.employee.first_name}?</p>
            </>
          ) : (
            <>
              <h2 className="font-display mt-1 text-3xl font-semibold text-navy-900">Who was your Secret Santa?</h2>
              <p className="mt-2 text-slate-600">The HR team has opened the reveal. Only you can see your own Santa.</p>
              {error && <div className="mt-3"><Alert tone="error">{error}</Alert></div>}
              <div className="mt-4">
                <Button busy={busy} onClick={async () => {
                  setBusy(true)
                  try { setSanta(await api<MySanta>('/portal/my-santa')) } catch (e) { setError(e instanceof Error ? e.message : String(e)) } finally { setBusy(false) }
                }}>Reveal my Secret Santa</Button>
              </div>
            </>
          )}
        </div>
      </div>
    </Panel>
  )
}

function Revealed({ me, setMe, quiet }: { me: Me; setMe: (m: Me) => void; quiet?: boolean }) {
  const reduced = typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
  const seenKey = `gg-opened-${me.employee.employee_code}`
  const [match, setMatch] = useState<Match | null>(null)
  const [phase, setPhase] = useState<'closed' | 'opening' | 'open'>(() => (quiet || localStorage.getItem(seenKey) ? 'open' : 'closed'))
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (phase === 'open' && !match) api<Match>('/portal/assignment').then(setMatch).catch((e) => setError(e instanceof Error ? e.message : String(e)))
  }, [phase, match])

  const open = (skip = false) => {
    localStorage.setItem(seenKey, '1')
    if (skip || reduced) { setPhase('open'); return }
    setPhase('opening')
    api<Match>('/portal/assignment').then(setMatch).catch((e) => setError(e instanceof Error ? e.message : String(e)))
    setTimeout(() => setPhase('open'), 1300)
  }

  if (phase !== 'open')
    return (
      <Panel className="overflow-hidden bg-navy-900 text-center text-white">
        <p className="text-xs font-semibold uppercase tracking-[0.25em] text-honey-300">Your match is ready</p>
        <h2 className="font-display mt-2 text-3xl font-semibold sm:text-4xl">Your Golden Gift</h2>
        <button type="button" onClick={() => open()} disabled={phase === 'opening'} aria-label="Open my Golden Gift"
          className={`relative mx-auto mt-6 block h-56 w-56 ${phase === 'opening' ? 'gift-opening' : ''}`}>
          {/* The shake is on the artwork, not the button, so the tap target stays still. */}
          <span className={`block h-full w-full ${phase === 'opening' ? '' : 'gift-idle'}`}><GoldenGiftArt /></span>
        </button>
        <p className="mt-4 text-navy-100">{phase === 'opening' ? 'Opening...' : 'Tap the gift to see who you are surprising this Christmas.'}</p>
        <button type="button" className="mt-3 text-xs font-semibold text-navy-100/80 underline underline-offset-4" onClick={() => open(true)}>Skip the animation</button>
      </Panel>
    )

  return (
    <>
      <Panel className="card-up overflow-hidden">
        {error ? <Alert tone="error">{error}</Alert> : !match ? <div className="skeleton h-40 rounded-xl" /> : (
          <div className="grid gap-6 md:grid-cols-[1fr_220px]">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.22em] text-holly-600">You are the Secret Santa for</p>
              <h2 className="font-display mt-2 text-4xl font-semibold text-navy-900 sm:text-5xl">{match.recipient_name}</h2>
              <p className="mt-1 text-slate-600">{[match.recipient_designation, match.recipient_department].filter(Boolean).join(' · ')}</p>
              <dl className="mt-6 space-y-3 text-sm">
                {([['Would enjoy', match.gift_preference], ['Interests', match.interests], ['Wishlist', match.wishlist]] as const).filter(([, v]) => v).map(([k, v]) => (
                  <div key={k}><dt className="text-xs font-semibold uppercase tracking-[0.14em] text-slate-500">{k}</dt><dd className="mt-0.5 whitespace-pre-line text-navy-900">{v}</dd></div>
                ))}
                {match.avoid && <div className="rounded-xl border border-holly-600/20 bg-holly-50 p-3"><dt className="text-xs font-semibold uppercase tracking-[0.14em] text-holly-700">Please avoid</dt><dd className="mt-0.5 whitespace-pre-line text-navy-900">{match.avoid}</dd></div>}
                {!match.gift_preference && !match.interests && !match.wishlist && !match.avoid && <p className="text-slate-500">No hints this time. A thoughtful surprise it is!</p>}
              </dl>
            </div>
            <div className="space-y-4">
              {match.has_image && <figure><img src="/api/v1/portal/assignment/image" alt={`Gift idea shared by ${match.recipient_name}`} className="w-full rounded-2xl border border-paper-200 object-cover" /><figcaption className="mt-1 text-xs text-slate-500">A gift idea they shared</figcaption></figure>}
              <BuzzySays mood="shush" size={70}>Keep it secret!</BuzzySays>
            </div>
          </div>
        )}
      </Panel>
      {!quiet && <GiftReady me={me} setMe={setMe} />}
    </>
  )
}

function GoldenGiftArt() {
  return (
    <svg viewBox="0 0 200 200" className="h-full w-full overflow-visible" aria-hidden="true">
      <g className="gg-glow" opacity="0">
        <g className="gg-rays">{Array.from({ length: 12 }, (_, i) => <path key={i} d="M100 100 L96 0 L104 0 Z" fill="#f8c51f" opacity=".35" transform={`rotate(${i * 30} 100 100)`} />)}</g>
        <circle cx="100" cy="100" r="46" fill="#fff3c4" opacity=".7" />
      </g>
      <rect x="45" y="92" width="110" height="80" rx="6" fill="#e7ad36" stroke="#c98719" strokeWidth="3" />
      <rect x="92" y="92" width="16" height="80" fill="#a52f45" />
      <path d="M45 120h110" stroke="#c98719" strokeWidth="2" opacity=".5" />
      <g className="gg-lid">
        <rect x="36" y="72" width="128" height="24" rx="5" fill="#f5b800" stroke="#c98719" strokeWidth="3" />
        <rect x="92" y="72" width="16" height="24" fill="#a52f45" />
        <path d="M100 72c-14-26-40-22-28-4M100 72c14-26 40-22 28-4" stroke="#a52f45" strokeWidth="7" fill="none" strokeLinecap="round" />
      </g>
      <path d="M30 60l3 6 6 3-6 3-3 6-3-6-6-3 6-3zM168 44l2 4 4 2-4 2-2 4-2-4-4-2 4-2zM160 150l2 4 4 2-4 2-2 4-2-4-4-2 4-2z" fill="#fff3c4" />
    </svg>
  )
}

function GiftReady({ me, setMe }: { me: Me; setMe: (m: Me) => void }) {
  const [busy, setBusy] = useState(false)
  const ready = me.registration?.gift_ready
  return (
    <Panel>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h3 className="font-display text-2xl font-semibold text-navy-900">{me.registration?.gift_dropped ? 'Gift received at the desk' : ready ? 'Gift ready. Well done!' : 'Got your gift?'}</h3>
          <p className="mt-1 text-sm text-slate-600">
            {me.registration?.gift_dropped ? 'HR has your gift. See you at the exchange!' : ready ? 'Remember to drop it at the collection point before the exchange.'
              : <>Once it is bought and wrapped, let us know. {ev(me).gift_budget && <>Budget: <strong className="text-navy-900">{ev(me).gift_budget}</strong>.</>}</>}
          </p>
        </div>
        {!me.registration?.gift_dropped && (
          <Button variant={ready ? 'secondary' : 'success'} busy={busy} onClick={async () => {
            setBusy(true)
            try { setMe(await api<Me>('/portal/gift-ready', { body: { ready: !ready } })) } finally { setBusy(false) }
          }}>{ready ? 'Not ready after all' : 'My gift is ready'}</Button>
        )}
      </div>
    </Panel>
  )
}

function WishesEditor({ me, setMe }: { me: Me; setMe: (m: Me) => void }) {
  const r = me.registration!
  const [v, setV] = useState<Prefs>({ gift_preference: r.gift_preference ?? '', interests: r.interests ?? '', avoid: r.avoid ?? '', wishlist: r.wishlist ?? '' })
  const [photo, setPhoto] = useState<string | null>(null)
  const [removePhoto, setRemovePhoto] = useState(false)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  const [open, setOpen] = useState(false)
  async function save(e: FormEvent) {
    e.preventDefault(); setBusy(true); setMsg(null)
    try {
      setMe(await api<Me>('/portal/wishes', { method: 'PUT', body: { ...v, gift_image: photo, remove_image: removePhoto } }))
      setMsg('Saved. Your Secret Santa will see these.'); setPhoto(null); setRemovePhoto(false)
    } catch (err) { setMsg(err instanceof Error ? err.message : String(err)) } finally { setBusy(false) }
  }
  return (
    <Panel>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="font-display text-2xl font-semibold text-navy-900">Your gift hints</h3>
          <p className="text-sm text-slate-600">You can change these until the draw is sent out.</p>
        </div>
        {!open && <Button variant="secondary" onClick={() => setOpen(true)}>Edit hints</Button>}
      </div>
      {!open ? (
        <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-2">
          {([['Would enjoy', r.gift_preference], ['Interests', r.interests], ['Please avoid', r.avoid], ['Wishlist', r.wishlist]] as const).map(([k, val]) => (
            <div key={k} className="rounded-xl border border-paper-200 bg-paper p-3"><dt className="text-xs text-slate-500">{k}</dt><dd className="mt-0.5 whitespace-pre-line text-navy-900">{val || '—'}</dd></div>
          ))}
          {r.has_image && <div className="rounded-xl border border-paper-200 bg-paper p-3 sm:col-span-2"><dt className="text-xs text-slate-500">Gift picture</dt><dd className="mt-2"><img src="/api/v1/portal/my-image" alt="Your gift picture" className="h-28 rounded-lg object-cover" /></dd></div>}
        </dl>
      ) : (
        <form className="mt-5" onSubmit={save}>
          <PreferenceFields v={v} set={(k, val) => setV({ ...v, [k]: val })} />
          <div className="mt-4"><PhotoPicker value={photo} onChange={(p) => { setPhoto(p); if (p) setRemovePhoto(false) }} /></div>
          {r.has_image && !photo && (
            <label className="mt-3 flex items-center gap-2 text-sm text-slate-600"><input type="checkbox" checked={removePhoto} onChange={(e) => setRemovePhoto(e.target.checked)} /> Remove my current picture</label>
          )}
          <div className="mt-5 flex flex-wrap items-center gap-3">
            <Button type="submit" variant="success" busy={busy}>Save hints</Button>
            <Button type="button" variant="secondary" onClick={() => setOpen(false)}>Close</Button>
          </div>
        </form>
      )}
      {msg && <p className="mt-3 text-sm font-semibold text-pine-700" role="status">{msg}</p>}
    </Panel>
  )
}

function Withdraw({ setMe }: { setMe: (m: Me) => void }) {
  const [sure, setSure] = useState(false)
  const [busy, setBusy] = useState(false)
  return (
    <div className="text-center text-sm text-slate-500">
      {!sure ? <button className="underline underline-offset-4" onClick={() => setSure(true)}>I can no longer take part</button> : (
        <span className="inline-flex flex-wrap items-center justify-center gap-3">
          Withdraw from Secret Santa? You can join again while registration is open.
          <Button variant="danger" busy={busy} onClick={async () => { setBusy(true); try { setMe(await api<Me>('/portal/withdraw', { method: 'POST' })) } finally { setBusy(false) } }}>Withdraw</Button>
          <Button variant="secondary" onClick={() => setSure(false)}>Keep me in</Button>
        </span>
      )}
    </div>
  )
}

function Details({ me }: { me: Me }) {
  const e = me.event
  const rows: [string, ReactNode][] = ([['Gift exchange', [fmtDate(e.event_date), e.event_time].filter((x) => x && x !== '-').join(', ')], ['Budget', e.gift_budget], ['Venue', e.venue]] as [string, string | null][])
    .filter(([, v]) => v && v !== '-') as [string, ReactNode][]
  return (
    <Panel>
      <div className="grid gap-6 md:grid-cols-2">
        <div>
          <h3 className="font-display text-xl font-semibold text-navy-900">The details</h3>
          <dl className="mt-3 divide-y divide-paper-200 text-sm">
            {rows.map(([k, v]) => <div key={k} className="flex justify-between gap-4 py-2.5"><dt className="text-slate-500">{k}</dt><dd className="text-right font-semibold text-navy-900">{v}</dd></div>)}
          </dl>
          {e.instructions && <p className="mt-3 whitespace-pre-line text-sm text-slate-600">{e.instructions}</p>}
          {e.event_date && <div className="mt-4"><CalendarLink /></div>}
        </div>
        <div>
          <h3 className="font-display text-xl font-semibold text-navy-900">The rules</h3>
          <ul className="mt-3 space-y-2 text-sm text-slate-600">{RULES.map((r) => <li key={r.t}><strong className="text-navy-900">{r.t}.</strong> {r.d}</li>)}</ul>
        </div>
      </div>
    </Panel>
  )
}

function FeedbackCard({ me, reload }: { me: Me; reload: () => void }) {
  const [f, setF] = useState<{ rating: number | null; exchanged_gift: boolean | null; budget_ok: boolean | null; participate_next_year: boolean | null; comments: string }>({ rating: null, exchanged_gift: null, budget_ok: null, participate_next_year: null, comments: '' })
  const [busy, setBusy] = useState(false)
  if (me.feedback_submitted) return <Panel><BuzzySays mood="cheer">Thank you for your feedback! Merry Christmas from the HR team.</BuzzySays></Panel>
  const choice = (k: 'exchanged_gift' | 'budget_ok' | 'participate_next_year', label: string) => (
    <fieldset>
      <legend className="mb-2 text-sm font-semibold text-navy-900">{label}</legend>
      <div className="flex gap-2">{[true, false].map((v) => (
        <button key={String(v)} type="button" aria-pressed={f[k] === v} onClick={() => setF({ ...f, [k]: v })}
          className={`rounded-full border px-5 py-1.5 text-sm font-semibold transition ${f[k] === v ? 'border-navy-800 bg-navy-800 text-white' : 'border-[#ddd3c0] bg-white text-navy-800 hover:border-honey-500'}`}>{v ? 'Yes' : 'No'}</button>
      ))}</div>
    </fieldset>
  )
  return (
    <Panel>
      <form className="space-y-5" onSubmit={async (e) => { e.preventDefault(); setBusy(true); try { await api('/portal/feedback', { body: f }); reload() } finally { setBusy(false) } }}>
        <h3 className="font-display text-2xl font-semibold text-navy-900">How was it?</h3>
        <div className="flex gap-1" role="radiogroup" aria-label="Overall rating">
          {[1, 2, 3, 4, 5].map((n) => (
            <button key={n} type="button" role="radio" aria-checked={f.rating === n} aria-label={`${n} of 5`} onClick={() => setF({ ...f, rating: n })} className="p-1 transition hover:scale-110">
              <svg width="32" height="32" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.5l2.9 6 6.6.8-4.9 4.5 1.3 6.5L12 17l-5.9 3.3 1.3-6.5L2.5 9.3l6.6-.8z" fill={f.rating && n <= f.rating ? '#f5b800' : '#f1e9da'} stroke={f.rating && n <= f.rating ? '#d99a00' : '#ddd3c0'} /></svg>
            </button>
          ))}
        </div>
        {choice('exchanged_gift', 'Did you exchange your gift?')}
        {choice('budget_ok', 'Was the budget about right?')}
        {choice('participate_next_year', 'Would you join again next year?')}
        <Field label="Anything we should do differently?"><textarea className={inputCls} rows={3} maxLength={3000} value={f.comments} onChange={(e) => setF({ ...f, comments: e.target.value })} /></Field>
        <Button type="submit" variant="success" busy={busy}>Send feedback</Button>
      </form>
    </Panel>
  )
}
