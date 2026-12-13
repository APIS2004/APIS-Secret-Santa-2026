import { useState } from 'react'
import { Navigate, NavLink, Outlet, useLocation } from 'react-router'
import { Badge, humanize, Spinner, statusTone } from '../components/ui'
import { useAdmin } from './AdminContext'
import { Logo } from '../components/festive'

const nav = [
  { to: '/admin', label: 'Dashboard', end: true },
  { to: '/admin/readiness', label: 'Event Readiness' },
  { group: 'Set up' },
  { to: '/admin/event', label: 'Event Settings' },
  { to: '/admin/employees', label: 'Employees' },
  { group: 'People' },
  { to: '/admin/registrations', label: 'Registrations' },
  { to: '/admin/participants', label: 'Participant Approval' },
  { group: 'The draw' },
  { to: '/admin/assignments', label: 'Allocation & Release' },
  { to: '/admin/emails', label: 'Email Automailer' },
  { group: 'Christmas' },
  { to: '/admin/gifts', label: 'Gift Register' },
  { to: '/admin/announcements', label: 'Announcements' },
  { to: '/admin/feedback', label: 'Feedback' },
] as ({ to: string; label: string; end?: boolean } | { group: string })[]
const superNav = [
  { to: '/admin/users', label: 'HR Users' },
  { to: '/admin/audit', label: 'Audit Log' },
]

export default function AdminLayout() {
  const { user, loading, events, event, selectEvent, logout, can } = useAdmin()
  const [open, setOpen] = useState(false)
  const location = useLocation()

  if (loading) return <Spinner />
  if (!user) return <Navigate to="/admin/login" replace state={{ from: location.pathname }} />

  const link = ({ isActive }: { isActive: boolean }) =>
    `relative block rounded-lg px-3 py-2 text-sm transition-colors ${isActive ? 'bg-white/[.08] font-semibold text-white before:absolute before:inset-y-2 before:left-0 before:w-[3px] before:rounded-full before:bg-honey-500' : 'text-navy-100 hover:bg-white/[.06] hover:text-white'}`

  return (
    <div className="flex min-h-full">
      <aside className={`fixed inset-y-0 left-0 z-40 w-64 transform overflow-hidden bg-navy-900 text-white transition-transform lg:sticky lg:top-0 lg:h-screen lg:translate-x-0 ${open ? 'translate-x-0' : '-translate-x-full'}`}>
        <div className="honeycomb pointer-events-none absolute inset-0 opacity-50" />
        <div className="relative flex h-full flex-col">
          <div className="flex items-center gap-3 border-b border-white/10 px-5 py-5">
            <Logo className="h-9" />
            <div>
              <div className="font-display text-lg font-semibold leading-tight">Secret Santa</div>
              <div className="text-[11px] uppercase tracking-[0.2em] text-honey-300">HR portal</div>
            </div>
          </div>
          <nav className="flex-1 space-y-1 overflow-y-auto p-3" onClick={() => setOpen(false)}>
            {nav.map((n) => ('group' in n
              ? <div key={n.group} className="px-3 pb-1 pt-4 text-xs uppercase tracking-wide text-navy-100/70">{n.group}</div>
              : <NavLink key={n.to} to={n.to} end={n.end} className={link}>{n.label}</NavLink>))}
            {can.superAdmin && (
              <>
                <div className="px-3 pb-1 pt-4 text-xs uppercase tracking-wide text-navy-100/70">Administration</div>
                {superNav.map((n) => <NavLink key={n.to} to={n.to} className={link}>{n.label}</NavLink>)}
              </>
            )}
            <NavLink to="/admin/account" className={link}>My Account</NavLink>
          </nav>
          <div className="border-t border-white/10 p-4 text-sm">
            <div className="flex items-center gap-2"><span className="grid h-8 w-8 place-items-center rounded-full bg-honey-500 text-xs font-bold text-navy-900">{user.name.split(' ').map((p) => p[0]).slice(0, 2).join('')}</span><div className="min-w-0"><div className="truncate font-medium">{user.name}</div><div className="text-[11px] text-navy-300">{humanize(user.role)}</div></div></div>
            <button onClick={logout} className="mt-3 text-xs font-medium text-navy-100 underline decoration-dotted underline-offset-4 hover:text-white">Sign out</button>
          </div>
        </div>
      </aside>
      {open && <div className="fixed inset-0 z-30 bg-black/40 lg:hidden" onClick={() => setOpen(false)} />}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex items-center gap-3 border-b border-paper-200 bg-paper/85 px-4 py-3 backdrop-blur lg:px-8">
          <button className="rounded-md border border-paper-200 bg-white p-2 lg:hidden" onClick={() => setOpen(true)} aria-label="Open menu"><svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M2 4h12M2 8h12M2 12h12" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg></button>
          {events.length > 0 ? (
            <div className="flex min-w-0 items-center gap-3">
              <select
                className="max-w-[16rem] truncate rounded-lg border border-[#ddd3c0] bg-white px-2 py-1.5 text-sm font-medium text-navy-900"
                value={event?.id ?? ''}
                onChange={(e) => selectEvent(Number(e.target.value))}
                aria-label="Select event"
              >
                {events.map((ev) => <option key={ev.id} value={ev.id}>{ev.name}</option>)}
              </select>
              {event && <Badge tone={statusTone(event.status)}>{humanize(event.status)}</Badge>}
            </div>
          ) : (
            <span className="text-sm text-slate-500">No event yet</span>
          )}
        </header>
        <main className="mx-auto w-full max-w-7xl flex-1 p-4 lg:p-8">
          <div key={location.pathname} className="rise"><Outlet /></div>
        </main>
      </div>
    </div>
  )
}
