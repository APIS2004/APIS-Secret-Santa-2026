import { useState } from 'react'
import { Navigate, NavLink, Outlet, useLocation } from 'react-router'
import { AnimatePresence, motion } from 'motion/react'
import { EASE } from '../components/motion'
import { Badge, humanize, Spinner, statusTone } from '../components/ui'
import { useAdmin } from './AdminContext'
import { Logo } from '../components/festive'
import { MilestoneHost } from './Milestone'
import { Tour } from './Tour'

/** Stroke icons (24px grid), drawn inline so the sidebar needs no icon font. */
const I: Record<string, string> = {
  home: 'M3 11l9-8 9 8M5 9.5V20h14V9.5',
  check: 'M9 11l3 3L22 4M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11',
  cog: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z',
  people: 'M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM23 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8',
  clipboard: 'M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2M9 2h6v4H9z',
  tick: 'M20 6 9 17l-5-5',
  shuffle: 'M16 3h5v5M4 20 21 3M21 16v5h-5M15 15l6 6M4 4l5 5',
  mail: 'M4 4h16v16H4zM22 6l-10 7L2 6',
  gift: 'M20 12v9H4v-9M2 7h20v5H2zM12 22V7M12 7c-2-5-7-4-5-1M12 7c2-5 7-4 5-1',
  megaphone: 'M3 11l18-8v18L3 13zM7 12v7',
  chat: 'M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z',
  chart: 'M3 3v18h18M8 17V11M13 17V7M18 17v-4',
  star: 'M12 3l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.4 6.8 19.1l1-5.8L3.5 9.2l5.9-.9z',
  shield: 'M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z',
  list: 'M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01',
  user: 'M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z',
}
function Icon({ name }: { name: string }) {
  return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="shrink-0"><path d={I[name]} /></svg>
}

const nav = [
  { to: '/admin', label: 'Dashboard', icon: 'home', end: true },
  { to: '/admin/readiness', label: 'Event Readiness', icon: 'check' },
  { group: 'Set up' },
  { to: '/admin/event', label: 'Event Settings', icon: 'cog' },
  { to: '/admin/employees', label: 'Employees', icon: 'people' },
  { group: 'People' },
  { to: '/admin/registrations', label: 'Registrations', icon: 'clipboard' },
  { to: '/admin/participants', label: 'Participant Approval', icon: 'tick' },
  { group: 'The draw' },
  { to: '/admin/assignments', label: 'Allocation & Release', icon: 'shuffle' },
  { to: '/admin/emails', label: 'Email Automailer', icon: 'mail' },
  { group: 'Christmas' },
  { to: '/admin/gifts', label: 'Gift Register', icon: 'gift' },
  { to: '/admin/announcements', label: 'Announcements', icon: 'megaphone' },
  { to: '/admin/chat', label: 'Chat & Wall', icon: 'chat' },
  { to: '/admin/insights', label: 'Insights', icon: 'chart' },
  { to: '/admin/feedback', label: 'Feedback', icon: 'star' },
] as ({ to: string; label: string; icon: string; end?: boolean } | { group: string })[]
const superNav = [
  { to: '/admin/users', label: 'HR Users', icon: 'shield' },
  { to: '/admin/audit', label: 'Audit Log', icon: 'list' },
]

const TOUR_NAV: Record<string, string> = { '/admin/event': 'share', '/admin/insights': 'insights' }

export default function AdminLayout() {
  const { user, loading, events, event, selectEvent, logout, can } = useAdmin()
  const [open, setOpen] = useState(false)
  const location = useLocation()

  if (loading) return <Spinner />
  if (!user) return <Navigate to="/admin/login" replace state={{ from: location.pathname }} />

  const link = ({ isActive }: { isActive: boolean }) =>
    `flex min-h-10 items-center gap-3 rounded-xl px-3 py-2 text-[14.5px] font-medium transition-colors ${isActive ? 'bg-navy-50 font-semibold text-ink' : 'text-muted hover:bg-paper hover:text-ink'}`

  return (
    <div className="flex min-h-full bg-paper">
      <aside className={`fixed inset-y-0 left-0 z-40 w-[264px] transform border-r border-paper-200 bg-white transition-transform duration-300 ease-[var(--ease-out-soft)] lg:sticky lg:top-0 lg:h-screen lg:translate-x-0 ${open ? 'translate-x-0 shadow-2xl' : '-translate-x-full'}`}>
        <div className="flex h-full flex-col">
          <div className="flex items-center gap-3 px-5 pb-4 pt-5">
            <Logo className="h-9" />
            <div className="border-l border-paper-200 pl-3">
              <div className="text-[15px] font-bold leading-tight tracking-tight text-ink">Secret Santa</div>
              <div className="text-xs text-muted">HR portal</div>
            </div>
          </div>
          <nav className="flex-1 space-y-0.5 overflow-y-auto px-3 pb-3" onClick={() => setOpen(false)}>
            {nav.map((n) => ('group' in n
              ? <div key={n.group} className="px-3 pb-1 pt-4 text-xs font-semibold text-slate-400">{n.group}</div>
              : <NavLink key={n.to} to={n.to} end={n.end} className={link} data-tour={TOUR_NAV[n.to]}><Icon name={n.icon} />{n.label}</NavLink>))}
            {can.superAdmin && (
              <>
                <div className="px-3 pb-1 pt-4 text-xs font-semibold text-slate-400">Administration</div>
                {superNav.map((n) => <NavLink key={n.to} to={n.to} className={link}><Icon name={n.icon} />{n.label}</NavLink>)}
              </>
            )}
            <NavLink to="/admin/account" className={link}><Icon name="user" />My Account</NavLink>
          </nav>
          <div className="border-t border-paper-200 p-4 text-sm">
            <div className="flex items-center gap-3">
              <span className="grid h-9 w-9 place-items-center rounded-full bg-navy-900 text-xs font-bold text-white">{user.name.split(' ').map((p) => p[0]).slice(0, 2).join('')}</span>
              <div className="min-w-0 flex-1"><div className="truncate font-semibold text-ink">{user.name}</div><div className="text-xs text-muted">{humanize(user.role)}</div></div>
              <button onClick={logout} className="rounded-lg px-2 py-1 text-xs font-semibold text-muted transition hover:bg-paper hover:text-ink">Sign out</button>
            </div>
          </div>
        </div>
      </aside>
      <AnimatePresence>
        {open && <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="fixed inset-0 z-30 bg-navy-950/40 backdrop-blur-[2px] lg:hidden" onClick={() => setOpen(false)} />}
      </AnimatePresence>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex min-h-16 items-center gap-3 border-b border-paper-200 bg-white/85 px-4 py-3 backdrop-blur-md lg:px-8">
          <button className="grid h-10 w-10 place-items-center rounded-xl ring-1 ring-paper-200 lg:hidden" onClick={() => setOpen(true)} aria-label="Open menu"><svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M2 4h12M2 8h12M2 12h12" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg></button>
          {events.length > 0 ? (
            <div className="flex min-w-0 items-center gap-3">
              <select
                className="max-w-[16rem] truncate rounded-xl border-[1.5px] border-paper-200 bg-white px-3 py-2 text-sm font-semibold text-ink transition hover:border-[#b8c4be]"
                value={event?.id ?? ''}
                onChange={(e) => selectEvent(Number(e.target.value))}
                aria-label="Select event"
              >
                {events.map((ev) => <option key={ev.id} value={ev.id}>{ev.name}</option>)}
              </select>
              {event && <Badge tone={statusTone(event.status)}>{humanize(event.status)}</Badge>}
            </div>
          ) : (
            <span className="text-sm text-muted">No event yet</span>
          )}
        </header>
        <main className="w-full flex-1 bg-paper p-4 lg:p-8">
          <motion.div key={location.pathname} className="mx-auto max-w-7xl" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: .35, ease: EASE }}>
            <Outlet />
          </motion.div>
        </main>
        <MilestoneHost />
        {location.pathname === '/admin' && <Tour userKey={user.email} />}
      </div>
    </div>
  )
}
