import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import { api, setCsrf } from '../api'
import type { AdminUser } from '../types'

interface Ctx {
  user: AdminUser | null
  loading: boolean
  setUser: (u: AdminUser | null) => void
  logout: () => Promise<void>
  canEdit: boolean
}

const AdminCtx = createContext<Ctx | null>(null)

export function AdminProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AdminUser | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    api<{ user: AdminUser; csrf_token: string }>('/auth/me')
      .then((r) => { setCsrf(r.csrf_token); setUser(r.user) })
      .catch(() => setUser(null))
      .finally(() => setLoading(false))
  }, [])

  const value: Ctx = {
    user,
    loading,
    setUser,
    logout: async () => {
      await api('/auth/logout', { method: 'POST' }).catch(() => undefined)
      setCsrf(null)
      setUser(null)
    },
    canEdit: user?.role === 'super_admin' || user?.role === 'hr_admin',
  }
  return <AdminCtx.Provider value={value}>{children}</AdminCtx.Provider>
}

export function useAdmin() {
  const c = useContext(AdminCtx)
  if (!c) throw new Error('useAdmin outside AdminProvider')
  return c
}
