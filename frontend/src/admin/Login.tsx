import { useState, type FormEvent } from 'react'
import { Navigate, useLocation, useNavigate } from 'react-router'
import { api, setCsrf } from '../api'
import { Alert, Button, Field, inputCls } from '../components/ui'
import type { AdminUser } from '../types'
import { useAdmin } from './AdminContext'
import { FlyingBee, Logo, Snow } from '../components/festive'

export default function Login() {
  const { user, setUser } = useAdmin()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const navigate = useNavigate()
  const from = (useLocation().state as { from?: string } | null)?.from ?? '/admin'

  if (user) return <Navigate to={from} replace />

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      const r = await api<{ user: AdminUser; csrf_token: string }>('/auth/login', { body: { email, password } })
      setCsrf(r.csrf_token)
      setUser(r.user)
      navigate(from, { replace: true })
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign-in failed')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="grid min-h-full lg:grid-cols-[1.1fr_1fr]">
      <div className="relative hidden overflow-hidden bg-navy-900 text-white lg:block">
        <div className="honeycomb absolute inset-0" />
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_15%_10%,rgba(245,184,0,.2),transparent_55%)]" />
        <Snow density={45} />
        <FlyingBee path="M-60 520 C 180 300, 380 640, 640 380 S 900 160, 1100 300" duration={22} />
        <div className="relative flex h-full flex-col justify-between p-12">
          <Logo className="h-14" />
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.28em] text-honey-300">HR portal</p>
            <h1 className="font-display mt-3 text-5xl font-semibold leading-[1.05]">Secret Santa<br /><span className="italic text-honey-400">2026</span></h1>
            <p className="mt-5 max-w-sm text-navy-100">Registrations, the draw and every email in one place. Assignments stay private: only authorised HR users can open the mapping, and every view is logged.</p>
          </div>
          <p className="text-xs text-navy-300">APIS India Limited &middot; Head Office</p>
        </div>
      </div>
      <div className="flex items-center justify-center p-6">
        <form onSubmit={submit} className="rise w-full max-w-sm space-y-5">
          <div className="lg:hidden"><Logo className="h-12" /></div>
          <div>
            <h2 className="font-display text-3xl font-semibold text-navy-900">Sign in</h2>
            <p className="mt-1 text-sm text-slate-500">For the HR team only.</p>
          </div>
          {error && <Alert tone="error">{error}</Alert>}
          <Field label="Work email">
            <input className={inputCls} type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} />
          </Field>
          <Field label="Password">
            <input className={inputCls} type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
          </Field>
          <Button type="submit" busy={busy} className="w-full py-3">Sign in</Button>
          <p className="text-center text-xs text-slate-500">Five wrong attempts lock the account for 15 minutes.</p>
        </form>
      </div>
    </div>
  )
}
