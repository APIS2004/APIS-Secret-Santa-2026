import { useState, type FormEvent } from 'react'
import { Navigate, useLocation, useNavigate } from 'react-router'
import { api, setCsrf } from '../api'
import { Alert, Button, Field, inputCls } from '../components/ui'
import type { AdminUser } from '../types'
import { useAdmin } from './AdminContext'
import { motion } from 'motion/react'
import { EASE } from '../components/motion'
import { ChristmasScene, Logo, Snow } from '../components/festive'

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
      <div className="night relative hidden overflow-hidden text-white lg:block">
        <Snow density={60} />
        <div className="relative flex h-full flex-col justify-between p-12">
          <Logo className="h-14" />
          <div className="grid items-end gap-6 xl:grid-cols-[1fr_300px]">
            <div>
              <span className="rise inline-flex items-center gap-2 rounded-full bg-white/10 px-3.5 py-1.5 text-sm font-medium ring-1 ring-white/15"><i className="live-dot h-2 w-2 rounded-full bg-[#5ee19a]" />HR portal</span>
              <h1 className="rise rise-1 font-display mt-5 text-6xl">Secret Santa <em className="text-honey-300">2026</em></h1>
              <p className="rise rise-2 mt-5 max-w-sm text-lg leading-relaxed text-white/75">Registrations, the draw and every email in one place. Assignments stay private: only authorised HR users can open the mapping, and every view is logged.</p>
            </div>
            <div className="rise rise-3 hidden xl:block"><ChristmasScene /></div>
          </div>
          <p className="text-sm text-white/55">APIS India Limited, Head Office</p>
        </div>
      </div>
      <div className="flex items-center justify-center bg-white p-6">
        <motion.form onSubmit={submit} className="w-full max-w-sm space-y-5" initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: .5, ease: EASE }}>
          <div className="lg:hidden"><Logo className="h-12" /></div>
          <div>
            <h2 className="font-display text-5xl text-ink">Sign in</h2>
            <p className="mt-2 text-muted">For the HR team only.</p>
          </div>
          {error && <Alert tone="error">{error}</Alert>}
          <Field label="Work email">
            <input className={`${inputCls} min-h-12`} type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} />
          </Field>
          <Field label="Password">
            <input className={`${inputCls} min-h-12`} type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
          </Field>
          <Button type="submit" busy={busy} className="min-h-12 w-full text-base">Sign in</Button>
          <p className="text-center text-[13px] text-muted">Five wrong attempts lock the account for 15 minutes.</p>
        </motion.form>
      </div>
    </div>
  )
}
