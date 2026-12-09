import { useState } from 'react'
import { Navigate, NavLink, Outlet, useLocation } from 'react-router'
import { Badge, humanize, Spinner, statusTone } from '../components/ui'
import { useAdmin } from './AdminContext'

const nav = [
  { to: '/admin', label: 'Dashboard', end: true },
  { to: '/admin/event', label: 'Event Settings' },
  { to: '/admin/employees', label: 'Employees' },
  { to: '/admin/registrations', label: 'Registrations' },
  { to: '/admin/participants', label: 'Participant Approval' },
  { to: '/admin/assignments', label: 'Allocation & Release' },
  { to: '/admin/emails', label: 'Email Automailer' },
  { to: '/admin/feedback', label: 'Feedback' },
]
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
    `block rounded-lg px-3 py-2 text-sm transition-colors ${isActive ? 'bg-white/15 font-semibold text-white' : 'text-navy-100 hover:bg-white/10 hover:text-white'}`

  return (
    <div className="flex min-h-full">
      <aside className={`fixed inset-y-0 left-0 z-40 w-64 transform bg-navy-900 text-white transition-transform lg:static lg:translate-x-0 ${open ? 'translate-x-0' : '-translate-x-full'}`}>
        <div className="flex h-full flex-col">
          <div className="border-b border-white/10 px-5 py-5">
            <div className="text-xs uppercase tracking-widest text-navy-100">APIS India Limited</div>
            <div className="mt-1 text-lg font-bold">Secret Santa HR</div>
          </div>
          <nav className="flex-1 space-y-1 overflow-y-auto p-3" onClick={() => setOpen(false)}>
            {nav.map((n) => <NavLink key={n.to} to={n.to} end={n.end} className={link}>{n.label}</NavLink>)}
            {can.superAdmin && (
              <>
                <div className="px-3 pb-1 pt-4 text-xs uppercase tracking-wide text-navy-100/70">Administration</div>
                {superNav.map((n) => <NavLink key={n.to} to={n.to} className={link}>{n.label}</NavLink>)}
              </>
            )}
            <NavLink to="/admin/account" className={link}>My Account</NavLink>
          </nav>
          <div className="border-t border-white/10 p-4 text-sm">
            <div className="font-medium">{user.name}</div>
            <div className="truncate text-xs text-navy-100">{user.email}</div>
            <div className="mt-1 text-xs text-navy-100">{humanize(user.role)}</div>
            <button onClick={logout} className="mt-3 text-xs font-medium text-white underline">Sign out</button>
          </div>
        </div>
      </aside>
      {open && <div className="fixed inset-0 z-30 bg-black/40 lg:hidden" onClick={() => setOpen(false)} />}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex items-center gap-3 border-b border-slate-200 bg-white px-4 py-3 lg:px-8">
          <button className="rounded-md border px-2 py-1 text-sm lg:hidden" onClick={() => setOpen(true)} aria-label="Open menu">☰</button>
          {events.length > 0 ? (
            <div className="flex min-w-0 items-center gap-3">
              <select
                className="max-w-[16rem] truncate rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm"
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
        <main className="flex-1 p-4 lg:p-8">
          <Outlet />
        </main>
      </div>
    </div>
  )
}
