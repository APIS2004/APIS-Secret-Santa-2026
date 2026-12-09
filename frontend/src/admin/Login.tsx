import { useState, type FormEvent } from 'react'
import { Navigate, useLocation, useNavigate } from 'react-router'
import { api, setCsrf } from '../api'
import { Alert, Button, Field, inputCls } from '../components/ui'
import type { AdminUser } from '../types'
import { useAdmin } from './AdminContext'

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
    <div className="flex min-h-full items-center justify-center bg-navy-900 p-4">
      <form onSubmit={submit} className="w-full max-w-sm space-y-5 rounded-2xl bg-white p-8 shadow-xl">
        <div>
          <div className="text-xs uppercase tracking-widest text-slate-500">APIS India Limited</div>
          <h1 className="mt-1 text-2xl font-bold text-navy-900">Secret Santa HR Portal</h1>
          <p className="mt-1 text-sm text-slate-500">Authorised HR personnel only.</p>
        </div>
        {error && <Alert tone="error">{error}</Alert>}
        <Field label="Email">
          <input className={inputCls} type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} />
        </Field>
        <Field label="Password">
          <input className={inputCls} type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
        </Field>
        <Button type="submit" busy={busy} className="w-full">Sign in</Button>
      </form>
    </div>
  )
}
