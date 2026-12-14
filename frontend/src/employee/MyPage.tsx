import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { useNavigate, useSearchParams } from 'react-router'
import { ApiError, api, fmtDate, fmtDateTime, setCsrf } from '../api'
import { Buzzy, BuzzySays } from '../components/buzzy'
import { motion } from 'motion/react'
import { EASE } from '../components/motion'
import { GoldenBox, celebrate } from '../components/festive'
import { Alert, Button, Field, inputCls } from '../components/ui'
import { CalendarLink, Panel, PreferenceFields, Shell, type Prefs } from './EmployeePages'
import { PhotoPicker } from './PhotoPicker'
import { LinkList } from '../components/links'
import { SantaChat } from './SantaChat'
import { ThankYouWall } from './Wall'
import { ShareCardButton, SoundToggle, buzz, playChime } from '../components/delight'
import { GIFT_VT } from '../components/transitions'
import { DUR, reducedMotion } from '../components/motion'
import { GiftDeskMeter, WrapStages } from './GiftProgress'
import { RULES, RuleIcon, Timeline, exchangeStart } from './Welcome'

const h3 = 'font-display text-3xl text-ink'

/** Ring that fills as the draw gets closer (over the last 14 days), with days and hours inside. */
function DrawRing({ to }: { to: string }) {
  const ms = Math.max(0, new Date(to).getTime() - Date.now())
  const days = Math.floor(ms / 86400000)
  const hours = Math.floor((ms % 86400000) / 3600000)
  const frac = Math.min(1, Math.max(0.04, 1 - ms / (14 * 86400000)))
  const c = 2 * Math.PI * 74
  return (
    <div className="relative mx-auto h-[170px] w-[170px]" role="img" aria-label={`${days} days ${hours} hours until the draw`}>
      <svg width="170" height="170" viewBox="0 0 170 170" className="-rotate-90">
        <circle cx="85" cy="85" r="74" stroke="#e3e8e5" strokeWidth="12" fill="none" />
        <motion.circle cx="85" cy="85" r="74" stroke="#1d6b52" strokeWidth="12" fill="none" strokeLinecap="round" strokeDasharray={c}
          initial={{ strokeDashoffset: c }} animate={{ strokeDashoffset: c * (1 - frac) }} transition={{ duration: 1.6, ease: EASE, delay: .3 }} />
      </svg>
      <div className="absolute inset-0 grid place-content-center text-center">
        <b className="font-display block whitespace-nowrap text-[34px] text-ink">{days}d {hours}h</b>
        <span className="mx-auto mt-1 block max-w-[100px] text-[13px] leading-tight text-muted">to the draw</span>
      </div>
    </div>
  )
}

interface Me {
  employee: { name: string; first_name: string; department: string | null; employee_code: string; email_masked: string | null }
  event: { name: string; status: string; event_date: string | null; event_time: string | null; registration_end: string | null; assignment_release_at: string | null; gift_budget: string | null; venue: string | null; instructions: string | null; released_at: string | null }
  stage: 'not_registered' | 'confirm_email' | 'waiting' | 'revealed' | 'not_in_draw' | 'completed'
  registration_open: boolean
  can_edit_wishes: boolean
  can_withdraw: boolean
  registration: null | { status: string; confirmed: boolean; gift_preference: string | null; interests: string | null; avoid: string | null; wishlist: string | null; wishlist_links: string[]; has_image: boolean; gift_ready: boolean; gift_dropped: boolean }
  assignment_available: boolean
  /** 'today' on the gift exchange day, 'after' once it has passed (IST); only after the draw is out. */
  event_day: 'today' | 'after' | null
  /** HR has revealed Secret Santas and this person had one. */
  santa_revealed: boolean
  /** Anonymous Santa chat: off, open, or closed (read-only after the event). */
  chat: 'off' | 'open' | 'closed'
  /** Thank-you wall is open (exchange day onwards, participants only). */
  wall: boolean
  /** Exchange day only: gifts handed in at the HR desk, as counts. */
  gift_desk: { in: number; total: number } | null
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
  wishlist_links: string[]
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
        <div className="min-w-[200px] flex-1"><Field label="Employee ID"><input className={`${inputCls} min-h-12 font-semibold tracking-wider`} required value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} /></Field></div>
        <Button type="submit" busy={busy} className="min-h-12">Email me my link</Button>
      </div>
      {msg && <Alert tone="success">{msg}</Alert>}
      <p className="text-sm text-muted">Not registered yet? <a className="font-semibold underline" href="/register">Join here</a>.</p>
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

  // The live draw moment: once the countdown to the draw is over, check every 20 seconds (for up to 10 minutes).
  const [arrived, setArrived] = useState(false)
  const releaseAt = me?.stage === 'waiting' ? me.event.assignment_release_at : null
  useEffect(() => {
    if (!releaseAt) return
    const at = new Date(releaseAt).getTime()
    if (Date.now() - at > 10 * 60_000) return
    let timer = 0
    const check = () => {
      if (Date.now() < at) { timer = window.setTimeout(check, Math.min(at - Date.now() + 500, 60_000)); return }
      if (Date.now() - at > 10 * 60_000) return
      api<Me>('/portal/me').then((r) => {
        if (r.stage === 'revealed') { setArrived(true); setMe(r) } else timer = window.setTimeout(check, 20_000)
      }).catch(() => { timer = window.setTimeout(check, 20_000) })
    }
    timer = window.setTimeout(check, Math.max(0, at - Date.now()) + 500)
    return () => window.clearTimeout(timer)
  }, [releaseAt])

  if (error) return <Shell><Panel><Alert tone="error">{error}</Alert></Panel></Shell>
  if (me === undefined) return <Shell><Panel><div className="skeleton h-48 rounded-xl" /></Panel></Shell>
  if (me === null) return <Shell title="My Secret Santa page" lead="Your personal page: your status, your gift hints and, after the draw, your Golden Gift."><Panel><RequestLink /></Panel></Shell>

  const ev = me.event
  const countdownTo = me.stage === 'waiting' && ev.assignment_release_at ? ev.assignment_release_at : exchangeStart(ev)
  return (
    <Shell wide compact countdownTo={countdownTo} snowTo={exchangeStart(ev)} countdownLabel={me.stage === 'waiting' && ev.assignment_release_at ? 'to the draw' : 'to the gift exchange'}
      title={<>Hello {me.employee.first_name}</>}
      kicker={{ not_registered: 'Not registered', confirm_email: 'Almost in: confirm your email', waiting: 'You are in the draw', not_in_draw: 'Not in this year\'s draw', revealed: 'Your Golden Gift is open', completed: 'Thank you for taking part' }[me.stage]}
      lead="This is your own Secret Santa page. Only you can see it.">
      <div className="space-y-6">
        {/* The card that matters right now comes first (Golden Gift, waiting room, event day); context follows. */}
        {me.event_day === 'today' && (me.stage === 'revealed' || me.stage === 'completed') && <EventDay me={me} />}
        {me.santa_revealed && <SantaReveal me={me} />}
        {me.gift_desk && <GiftDeskMeter desk={me.gift_desk} />}
        <StageView me={me} reload={load} setMe={setMe} arrived={arrived} />
        {me.wall && <ThankYouWall />}
        {me.chat !== 'off' && <SantaChat />}
        {me.announcements.length > 0 && (
          <Panel>
            <div className="flex items-center gap-3"><RuleIcon d="M3 11l18-8v18L3 13zM7 12v7" /><h3 className="text-lg font-semibold text-ink">From the HR team</h3></div>
            <ul className="mt-4 space-y-3">
              {me.announcements.map((a, i) => (
                <motion.li key={a.id} className="rounded-2xl bg-paper p-4" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * .06 }}>
                  <p className="font-semibold text-ink">{a.title}</p>{a.body && <p className="mt-1 whitespace-pre-line text-[15px] text-muted">{a.body}</p>}<p className="mt-2 text-xs text-slate-400">{fmtDateTime(a.created_at)}</p>
                </motion.li>
              ))}
            </ul>
          </Panel>
        )}
        <Panel>
          <h3 className="text-lg font-semibold text-ink">Your journey</h3>
          <div className="mt-7"><Timeline event={ev} current={STAGE_STEP[me.stage]} /></div>
        </Panel>
        <Details me={me} />
        <div className="flex justify-center">
          <button className="rounded-full px-4 py-2 text-sm font-semibold text-muted transition hover:bg-paper hover:text-ink" onClick={async () => { await api('/portal/logout', { method: 'POST' }); setCsrf(null); setMe(null) }}>Sign out on this device</button>
        </div>
      </div>
    </Shell>
  )
}

function StageView({ me, reload, setMe, arrived }: { me: Me; reload: () => void; setMe: (m: Me) => void; arrived?: boolean }) {
  switch (me.stage) {
    case 'not_registered':
      return (
        <Panel>
          <BuzzySays mood="think">{me.registration?.status === 'withdrawn' ? 'You have withdrawn from this year\'s Secret Santa.' : 'You are not registered for this event.'} {me.registration_open ? <>Changed your mind? <a href="/register" className="font-semibold underline">Join here</a>.</> : 'Registration has closed.'}</BuzzySays>
        </Panel>
      )
    case 'confirm_email':
      return <Panel><BuzzySays mood="deliver">One more thing: please press <strong>Confirm my registration</strong> in the email we sent to {me.employee.email_masked}.</BuzzySays></Panel>
    case 'waiting':
      return (
        <>
          <Panel>
            <div className="grid items-center gap-8 md:grid-cols-[auto_1fr]">
              {ev(me).assignment_release_at && new Date(ev(me).assignment_release_at!).getTime() > Date.now()
                ? <DrawRing to={ev(me).assignment_release_at!} />
                : <Buzzy mood="wait" size={150} className="mx-auto" />}
              <div>
                <span className="inline-flex items-center gap-2 rounded-full bg-pine-50 px-3 py-1 text-sm font-semibold text-pine-700"><i className="h-2 w-2 rounded-full bg-pine-600" />You are in the draw</span>
                <h2 className="font-display mt-3 text-4xl text-ink">The waiting room</h2>
                <p className="mt-3 text-[17px] leading-relaxed text-muted">
                  {ev(me).assignment_release_at
                    ? <>Names are drawn at random. Your Golden Gift unlocks on <strong className="text-ink">{fmtDateTime(ev(me).assignment_release_at)}</strong>, and we will email you the moment it is ready.</>
                    : 'Names are drawn at random after registration closes. We will email you the moment your Golden Gift is ready.'}
                </p>
                {ev(me).event_date && <div className="mt-5"><CalendarLink /></div>}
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
      return <Revealed me={me} setMe={setMe} arrived={arrived} />
    case 'completed':
      return (
        <>
          <Panel><div className="grid items-center gap-6 md:grid-cols-[auto_1fr]"><Buzzy mood="wave" size={130} className="mx-auto" /><div><h2 className="font-display text-4xl text-ink">That's a wrap!</h2><p className="mt-3 text-lg text-muted">Thank you for making Christmas at APIS a little more magical.</p></div></div></Panel>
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
    <Panel dark className="relative overflow-hidden">
      <div className="grid items-center gap-6 md:grid-cols-[1fr_auto]">
        <div>
          <span className="inline-flex items-center gap-2 rounded-full bg-white/10 px-3.5 py-1.5 text-sm font-medium ring-1 ring-white/15"><i className="live-dot h-2 w-2 rounded-full bg-[#5ee19a]" />Gift exchange day</span>
          <h2 className="font-display mt-4 text-5xl sm:text-6xl">Today is the day, {me.employee.first_name}!</h2>
          <div className="mt-6 flex flex-wrap gap-3">
            {e.event_time && <div className="rounded-2xl bg-white/10 px-5 py-3.5 ring-1 ring-white/10"><p className="text-sm text-white/70">Time</p><p className="text-2xl font-bold text-honey-300">{e.event_time}</p></div>}
            {e.venue && <div className="rounded-2xl bg-white/10 px-5 py-3.5 ring-1 ring-white/10"><p className="text-sm text-white/70">Where</p><p className="text-2xl font-bold text-honey-300">{e.venue}</p></div>}
          </div>
          <ul className="mt-7 space-y-3" aria-label="Before the exchange">
            {checks.map(([t, ok], i) => (
              <motion.li key={t} className="flex items-start gap-3 text-[15px]" initial={{ opacity: 0, x: -10 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: .3 + i * .1 }}>
                <span aria-hidden="true" className={`grid h-6 w-6 shrink-0 place-items-center rounded-full ${ok ? 'bg-[#5ee19a] text-navy-950' : 'ring-[1.5px] ring-white/40'}`}>
                  {ok && <svg width="13" height="13" viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5" stroke="currentColor" strokeWidth="3.2" fill="none" strokeLinecap="round" /></svg>}
                </span>
                <span className={ok ? 'text-white' : 'text-white/70'}>{t}<span className="sr-only">{ok ? ' (done)' : ' (to do)'}</span></span>
              </motion.li>
            ))}
          </ul>
          {!r?.gift_dropped && <p className="mt-5 rounded-xl bg-honey-300/15 px-4 py-3 text-sm text-honey-300">Your gift has not reached the desk yet. Please hand it in before the exchange so nobody is left out.</p>}
        </div>
        <Buzzy mood="cheer" size={170} className="buzzy-dance mx-auto" />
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
          <span className="inline-flex rounded-full bg-holly-50 px-3 py-1 text-sm font-semibold text-holly-700">The big reveal</span>
          {santa ? (
            <motion.div initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: .5 }}>
              <p className="mt-3 text-muted">Your Secret Santa was</p>
              <h2 className="font-display mt-1 text-5xl text-ink">{santa.santa_name}</h2>
              <p className="mt-2 text-muted">{[santa.santa_designation, santa.santa_department].filter(Boolean).join(', ')}</p>
              <p className="mt-4 text-[15px] text-muted">Why not stop by and say thank you, {me.employee.first_name}?</p>
            </motion.div>
          ) : (
            <>
              <h2 className="font-display mt-3 text-4xl text-ink">Who was your Secret Santa?</h2>
              <p className="mt-2 text-muted">The HR team has opened the reveal. Only you can see your own Santa.</p>
              {error && <div className="mt-3"><Alert tone="error">{error}</Alert></div>}
              <div className="mt-4">
                <Button busy={busy} onClick={async () => {
                  setBusy(true)
                  try { setSanta(await api<MySanta>('/portal/my-santa')); celebrate() } catch (e) { setError(e instanceof Error ? e.message : String(e)) } finally { setBusy(false) }
                }}>Reveal my Secret Santa</Button>
              </div>
            </>
          )}
        </div>
      </div>
    </Panel>
  )
}

function Revealed({ me, setMe, quiet, arrived }: { me: Me; setMe: (m: Me) => void; quiet?: boolean; arrived?: boolean }) {
  const reduced = reducedMotion()
  const seenKey = `gg-opened-${me.employee.employee_code}`
  // The envelope arrives when the draw lands while the page is open, and on the first visit after it.
  const [envelope, setEnvelope] = useState(() => !quiet && !reduced && (!!arrived || !localStorage.getItem(seenKey)))
  useEffect(() => {
    if (!envelope) return
    buzz([30, 60, 30])
    const t = window.setTimeout(() => setEnvelope(false), 2800)
    return () => window.clearTimeout(t)
  }, [envelope])
  const [match, setMatch] = useState<Match | null>(null)
  const [phase, setPhase] = useState<'closed' | 'opening' | 'open'>(() => (quiet || localStorage.getItem(seenKey) ? 'open' : 'closed'))
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (phase === 'open' && !match) api<Match>('/portal/assignment').then(setMatch).catch((e) => setError(e instanceof Error ? e.message : String(e)))
  }, [phase, match])

  const open = (skip = false) => {
    localStorage.setItem(seenKey, '1')
    if (skip) { setPhase('open'); return }
    setPhase('opening')
    buzz([20, 50, 20])
    playChime(0.85)
    setTimeout(() => buzz([40, 40, 90]), 850)
    api<Match>('/portal/assignment').then(setMatch).catch((e) => setError(e instanceof Error ? e.message : String(e)))
    setTimeout(() => celebrate({ y: 0.45, big: true }), 850)
    // Reduced motion: no confetti or lid; the box glows, then the name fades in.
    setTimeout(() => setPhase('open'), reduced ? DUR.reveal * 1000 : 1500)
  }

  if (envelope && phase === 'closed')
    return (
      <Panel dark className="relative overflow-hidden py-12 text-center">
        <span className="inline-flex items-center gap-2 rounded-full bg-white/10 px-3.5 py-1.5 text-sm font-medium ring-1 ring-white/15"><i className="live-dot h-2 w-2 rounded-full bg-[#5ee19a]" />The draw is done</span>
        <h2 className="font-display mt-4 text-5xl sm:text-6xl">Special delivery!</h2>
        <p className="mt-3 text-lg text-white/75" role="status">Buzzy is bringing your match.</p>
        <div className="env-fly env-out relative mx-auto mt-8 h-56 w-72" aria-hidden="true">
          <svg viewBox="0 0 240 160" className="h-full w-full drop-shadow-[0_24px_30px_rgba(0,0,0,.35)]">
            <rect x="10" y="20" width="220" height="130" rx="10" fill="#fff8e6" />
            <path d="M10 140 L120 70 L230 140" fill="none" stroke="#e6d6ac" strokeWidth="3" />
            <path className="env-flap" d="M10 22 L120 100 L230 22 Z" fill="#f3e3b8" stroke="#e6d6ac" strokeWidth="3" />
            <circle cx="120" cy="96" r="17" fill="#c8102e" /><path d="M112 96h16M120 88v16" stroke="#ffd45a" strokeWidth="3" strokeLinecap="round" />
          </svg>
          <div className="absolute -right-10 -top-14"><Buzzy mood="excited" size={92} /></div>
        </div>
      </Panel>
    )

  if (phase !== 'open')
    return (
      <Panel dark className="relative overflow-hidden py-12 text-center">
        <span className="inline-flex items-center gap-2 rounded-full bg-white/10 px-3.5 py-1.5 text-sm font-medium ring-1 ring-white/15"><i className="live-dot h-2 w-2 rounded-full bg-[#5ee19a]" />Your match is ready</span>
        <h2 className="font-display mt-4 text-5xl sm:text-6xl">Your Golden Gift</h2>
        <p className="mt-3 text-lg text-white/75">{phase === 'opening' ? 'Opening...' : 'Tap the gift to see who you are surprising this Christmas.'}</p>
        <button type="button" onClick={() => open()} disabled={phase === 'opening'} aria-label="Open my Golden Gift"
          className={`relative mx-auto mt-6 grid h-72 w-72 cursor-pointer place-items-center rounded-full focus-visible:outline-offset-8 ${phase === 'opening' ? 'gift-opening' : ''}`}>
          <span className="gg-rays pointer-events-none absolute -inset-12 opacity-70" aria-hidden="true" />
          {/* The bob is on the artwork, not the button, so the tap target stays still. */}
          <span style={GIFT_VT} className={`relative block transition-transform duration-300 hover:scale-105 ${phase === 'opening' ? 'rm-glow' : 'gift-idle'}`}><GoldenBox size={230} /></span>
        </button>
        <div className="pointer-events-none absolute bottom-10 right-[8%] hidden sm:block" aria-hidden="true"><Buzzy mood={phase === 'opening' ? 'cheer' : 'excited'} size={96} enter /></div>
        <div className="mt-4 flex flex-wrap justify-center gap-2">
          <button type="button" className="rounded-full px-4 py-2 text-sm font-semibold text-white/70 transition hover:bg-white/10 hover:text-white" onClick={() => open(true)}>Skip the animation</button>
          <SoundToggle className="inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-sm font-semibold text-white/70 transition hover:bg-white/10 hover:text-white" />
        </div>
      </Panel>
    )

  return (
    <>
      <Panel className="card-up overflow-hidden">
        {error ? <Alert tone="error">{error}</Alert> : !match ? <div className="skeleton h-40 rounded-xl" /> : (
          <div className="grid gap-8 md:grid-cols-[1fr_240px]">
            <div>
              <p className="text-[15px] font-semibold text-holly-600">You are the Secret Santa for</p>
              <h2 className="font-display name-in mt-2 text-5xl text-ink sm:text-6xl">{match.recipient_name}</h2>
              <p className="mt-2 text-lg text-muted">{[match.recipient_designation, match.recipient_department].filter(Boolean).join(', ')}</p>
              <dl className="mt-7 grid gap-3 sm:grid-cols-2">
                {([['Would enjoy', match.gift_preference], ['Interests', match.interests], ['Wishlist', match.wishlist], ['Budget', ev(me).gift_budget]] as const).filter(([, v]) => v).map(([k, v], i) => (
                  <motion.div key={k} className="rounded-2xl bg-paper p-4" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: .25 + i * .08 }}>
                    <dt className="text-[13px] text-muted">{k}</dt><dd className="mt-0.5 whitespace-pre-line font-semibold text-ink">{v}</dd>
                  </motion.div>
                ))}
                {match.avoid && (
                  <motion.div className="rounded-2xl bg-holly-50 p-4 ring-1 ring-holly-600/15 sm:col-span-2" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: .6 }}>
                    <dt className="text-[13px] font-semibold text-holly-700">Please avoid</dt><dd className="mt-0.5 whitespace-pre-line font-semibold text-ink">{match.avoid}</dd>
                  </motion.div>
                )}
                {match.wishlist_links.length > 0 && (
                  <motion.div className="sm:col-span-2" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: .7 }}>
                    <dt className="mb-2 text-[13px] text-muted">Gift ideas they linked</dt><dd><LinkList links={match.wishlist_links} /></dd>
                  </motion.div>
                )}
                {!match.gift_preference && !match.interests && !match.wishlist && !match.avoid && !match.wishlist_links.length && <p className="text-muted sm:col-span-2">No hints this time. A thoughtful surprise it is!</p>}
              </dl>
            </div>
            <div className="space-y-4">
              {match.has_image && <figure><img src="/api/v1/portal/assignment/image" alt={`Gift idea shared by ${match.recipient_name}`} className="w-full rounded-2xl object-cover ring-1 ring-paper-200" /><figcaption className="mt-1.5 text-[13px] text-muted">A gift idea they shared</figcaption></figure>}
              <BuzzySays mood="shush" size={70}>Keep it secret!</BuzzySays>
              <ShareCardButton firstName={me.employee.first_name} eventName={ev(me).name}
                className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-full bg-white px-4 text-sm font-semibold text-ink ring-1 ring-inset ring-paper-200 transition hover:bg-paper disabled:opacity-60" />
              <p className="text-center text-xs text-muted">The card never shows who you are giving to.</p>
            </div>
          </div>
        )}
      </Panel>
      {!quiet && <GiftReady me={me} setMe={setMe} />}
    </>
  )
}

function GiftReady({ me, setMe }: { me: Me; setMe: (m: Me) => void }) {
  const [busy, setBusy] = useState(false)
  const ready = me.registration?.gift_ready
  return (
    <Panel>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <WrapStages stage={me.registration?.gift_dropped ? 3 : ready ? 2 : 1} />
        <div className="min-w-0 flex-1">
          <h3 className={h3}>{me.registration?.gift_dropped ? 'Gift received at the desk' : ready ? 'Gift ready. Well done!' : 'Got your gift?'}</h3>
          <p className="mt-2 text-[15px] text-muted">
            {me.registration?.gift_dropped ? 'HR has your gift. See you at the exchange!' : ready ? 'Remember to drop it at the collection point before the exchange.'
              : <>Once it is bought and wrapped, let us know. {ev(me).gift_budget && <>Budget: <strong className="text-ink">{ev(me).gift_budget}</strong>.</>}</>}
          </p>
        </div>
        {!me.registration?.gift_dropped && (
          <Button variant={ready ? 'secondary' : 'success'} busy={busy} onClick={async () => {
            setBusy(true)
            try { setMe(await api<Me>('/portal/gift-ready', { body: { ready: !ready } })); if (!ready) celebrate() } finally { setBusy(false) }
          }}>{ready ? 'Not ready after all' : 'My gift is ready'}</Button>
        )}
      </div>
    </Panel>
  )
}

function WishesEditor({ me, setMe }: { me: Me; setMe: (m: Me) => void }) {
  const r = me.registration!
  const [v, setV] = useState<Prefs>({ gift_preference: r.gift_preference ?? '', interests: r.interests ?? '', avoid: r.avoid ?? '', wishlist: r.wishlist ?? '', wishlist_links: r.wishlist_links ?? [] })
  const [photo, setPhoto] = useState<string | null>(null)
  const [removePhoto, setRemovePhoto] = useState(false)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  const [ok, setOk] = useState(true)
  const [open, setOpen] = useState(false)
  async function save(e: FormEvent) {
    e.preventDefault(); setBusy(true); setMsg(null)
    try {
      setMe(await api<Me>('/portal/wishes', { method: 'PUT', body: { ...v, wishlist_links: v.wishlist_links.filter((l) => l.trim()), gift_image: photo, remove_image: removePhoto } }))
      setMsg('Saved. Your Secret Santa will see these.'); setOk(true); setPhoto(null); setRemovePhoto(false); setOpen(false)
    } catch (err) { setMsg(err instanceof Error ? err.message : String(err)); setOk(false) } finally { setBusy(false) }
  }
  return (
    <Panel>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className={h3}>Your gift hints</h3>
          <p className="mt-1 text-[15px] text-muted">You can change these until the draw is sent out.</p>
        </div>
        {!open && <Button variant="secondary" onClick={() => setOpen(true)}>Edit hints</Button>}
      </div>
      {!open ? (
        <dl className="mt-5 grid gap-3 text-[15px] sm:grid-cols-2">
          {([['Would enjoy', r.gift_preference], ['Interests', r.interests], ['Please avoid', r.avoid], ['Wishlist', r.wishlist]] as const).map(([k, val]) => (
            <div key={k} className={`rounded-2xl p-4 ${k === 'Please avoid' && val ? 'bg-holly-50' : 'bg-paper'}`}><dt className="text-[13px] text-muted">{k}</dt><dd className="mt-0.5 whitespace-pre-line font-semibold text-ink">{val || <span className="font-normal text-slate-400">Not added</span>}</dd></div>
          ))}
          {r.wishlist_links?.length > 0 && <div className="rounded-2xl bg-paper p-4 sm:col-span-2"><dt className="mb-2 text-[13px] text-muted">Gift idea links</dt><dd><LinkList links={r.wishlist_links} /></dd></div>}
          {r.has_image && <div className="rounded-2xl bg-paper p-4 sm:col-span-2"><dt className="text-[13px] text-muted">Gift picture</dt><dd className="mt-2"><img src="/api/v1/portal/my-image" alt="Your gift picture" className="h-28 rounded-lg object-cover" /></dd></div>}
        </dl>
      ) : (
        <form className="mt-5" onSubmit={save}>
          <PreferenceFields v={v} set={(k, val) => setV({ ...v, [k]: val })} />
          <div className="mt-4"><PhotoPicker value={photo} onChange={(p) => { setPhoto(p); if (p) setRemovePhoto(false) }} /></div>
          {r.has_image && !photo && (
            <label className="mt-3 flex items-center gap-2 text-sm text-muted"><input type="checkbox" checked={removePhoto} onChange={(e) => setRemovePhoto(e.target.checked)} /> Remove my current picture</label>
          )}
          <div className="mt-5 flex flex-wrap items-center gap-3">
            <Button type="submit" variant="success" busy={busy}>Save hints</Button>
            <Button type="button" variant="secondary" onClick={() => setOpen(false)}>Close</Button>
          </div>
        </form>
      )}
      {msg && <div className="mt-4"><Alert tone={ok ? 'success' : 'error'}>{msg}</Alert></div>}
    </Panel>
  )
}

function Withdraw({ setMe }: { setMe: (m: Me) => void }) {
  const [sure, setSure] = useState(false)
  const [busy, setBusy] = useState(false)
  return (
    <div className="text-center text-sm text-muted">
      {!sure ? <button className="rounded-full px-4 py-2 font-semibold transition hover:bg-paper hover:text-ink" onClick={() => setSure(true)}>I can no longer take part</button> : (
        <span className="inline-flex flex-wrap items-center justify-center gap-3 rounded-2xl bg-paper p-4">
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
          <h3 className={h3}>The details</h3>
          <dl className="mt-4 divide-y divide-paper-200 text-[15px]">
            {rows.map(([k, v]) => <div key={k} className="flex flex-col gap-0.5 py-3 sm:flex-row sm:justify-between sm:gap-4"><dt className="text-muted">{k}</dt><dd className="font-semibold text-ink sm:text-right">{v}</dd></div>)}
          </dl>
          {e.instructions && <p className="mt-4 whitespace-pre-line rounded-2xl bg-paper p-4 text-[15px] text-ink">{e.instructions}</p>}
          {e.event_date && <div className="mt-5"><CalendarLink /></div>}
        </div>
        <div>
          <h3 className={h3}>The rules</h3>
          <ul className="mt-4 space-y-4">{RULES.map((r) => <li key={r.t} className="flex gap-3.5"><RuleIcon d={r.icon} /><span className="text-[15px] leading-relaxed"><strong className="block text-ink">{r.t}</strong><span className="text-muted">{r.d}</span></span></li>)}</ul>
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
      <legend className="mb-2 text-sm font-semibold text-ink">{label}</legend>
      <div className="flex gap-2">{[true, false].map((v) => (
        <button key={String(v)} type="button" aria-pressed={f[k] === v} onClick={() => setF({ ...f, [k]: v })}
          className={`min-h-10 rounded-full px-6 text-sm font-semibold transition active:scale-95 ${f[k] === v ? 'bg-navy-900 text-white' : 'bg-white text-ink ring-1 ring-inset ring-[#cfd8d3] hover:ring-navy-600'}`}>{v ? 'Yes' : 'No'}</button>
      ))}</div>
    </fieldset>
  )
  return (
    <Panel>
      <form className="space-y-5" onSubmit={async (e) => { e.preventDefault(); setBusy(true); try { await api('/portal/feedback', { body: f }); celebrate(); reload() } finally { setBusy(false) } }}>
        <h3 className={h3}>How was it?</h3>
        <div className="flex gap-1" role="radiogroup" aria-label="Overall rating">
          {[1, 2, 3, 4, 5].map((n) => (
            <button key={n} type="button" role="radio" aria-checked={f.rating === n} aria-label={`${n} of 5`} onClick={() => setF({ ...f, rating: n })} className="p-1 transition hover:scale-110">
              <svg width="32" height="32" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.5l2.9 6 6.6.8-4.9 4.5 1.3 6.5L12 17l-5.9 3.3 1.3-6.5L2.5 9.3l6.6-.8z" fill={f.rating && n <= f.rating ? '#f5b800' : '#eef2f0'} stroke={f.rating && n <= f.rating ? '#c98f00' : '#cfd8d3'} /></svg>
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
