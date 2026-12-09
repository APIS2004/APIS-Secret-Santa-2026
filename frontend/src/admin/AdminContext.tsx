import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import { api, setCsrf } from '../api'
import type { AdminUser, EventT } from '../types'

interface Ctx {
  user: AdminUser | null
  loading: boolean
  events: EventT[]
  event: EventT | null
  selectEvent: (id: number) => void
  refreshEvents: () => Promise<void>
  setUser: (u: AdminUser | null) => void
  logout: () => Promise<void>
  can: { write: boolean; viewAssignments: boolean; superAdmin: boolean }
}

const AdminCtx = createContext<Ctx | null>(null)

export function AdminProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AdminUser | null>(null)
  const [loading, setLoading] = useState(true)
  const [events, setEvents] = useState<EventT[]>([])
  const [eventId, setEventId] = useState<number | null>(() => Number(localStorage.getItem('santa.event')) || null)

  const refreshEvents = useCallback(async () => {
    const list = await api<EventT[]>('/events')
    setEvents(list)
  }, [])

  useEffect(() => {
    api<{ user: AdminUser; csrf_token: string }>('/auth/me')
      .then((r) => {
        setCsrf(r.csrf_token)
        setUser(r.user)
      })
      .catch(() => setUser(null))
      .finally(() => setLoading(false))
  }, [])

  useEffect(() => {
    if (user) refreshEvents().catch(() => undefined)
  }, [user, refreshEvents])

  const event = events.find((e) => e.id === eventId) ?? events.find((e) => e.status !== 'ARCHIVED') ?? events[0] ?? null

  const value: Ctx = {
    user,
    loading,
    events,
    event,
    selectEvent: (id) => {
      localStorage.setItem('santa.event', String(id))
      setEventId(id)
    },
    refreshEvents,
    setUser,
    logout: async () => {
      await api('/auth/logout', { method: 'POST' }).catch(() => undefined)
      setCsrf(null)
      setUser(null)
    },
    can: {
      write: user?.role === 'super_admin' || user?.role === 'hr_admin',
      viewAssignments: !!user?.can_view_assignments,
      superAdmin: user?.role === 'super_admin',
    },
  }
  return <AdminCtx.Provider value={value}>{children}</AdminCtx.Provider>
}

export function useAdmin() {
  const c = useContext(AdminCtx)
  if (!c) throw new Error('useAdmin outside AdminProvider')
  return c
}
