import { useEffect, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from 'react'
import { motion } from 'motion/react'
import { Buzzy } from './buzzy'
import { EASE } from './motion'

type Variant = 'primary' | 'secondary' | 'danger' | 'success' | 'ghost'

const variants: Record<Variant, string> = {
  primary: 'bg-navy-900 text-white shadow-[0_8px_20px_-10px_rgba(13,59,46,.8)] hover:bg-navy-800 hover:-translate-y-px disabled:bg-navy-900/45 disabled:shadow-none',
  secondary: 'bg-white text-ink ring-1 ring-inset ring-paper-200 hover:bg-paper disabled:opacity-50',
  danger: 'bg-holly-600 text-white shadow-[0_8px_20px_-10px_rgba(200,16,46,.8)] hover:bg-holly-700 hover:-translate-y-px disabled:bg-holly-600/45 disabled:shadow-none',
  success: 'bg-holly-600 text-white shadow-[0_8px_20px_-10px_rgba(200,16,46,.8)] hover:bg-holly-700 hover:-translate-y-px disabled:bg-holly-600/45 disabled:shadow-none',
  ghost: 'text-navy-700 hover:bg-paper disabled:opacity-50',
}

export function Button({ variant = 'primary', busy, className = '', children, ...rest }:
  ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; busy?: boolean }) {
  return (
    <button
      {...rest}
      disabled={rest.disabled || busy}
      className={`inline-flex min-h-10 items-center justify-center gap-2 rounded-full px-5 py-2 text-sm font-semibold transition-[background-color,box-shadow,transform] duration-200 ease-[var(--ease-out-soft)] active:scale-[.97] disabled:cursor-not-allowed disabled:transform-none ${variants[variant]} ${className}`}
    >
      {busy && <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-current border-t-transparent" />}
      {children}
    </button>
  )
}

export function Card({ title, actions, children, className = '' }: { title?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`rounded-2xl bg-white ring-1 ring-paper-200 ${className}`}>
      {(title || actions) && (
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-paper-200 px-5 py-4">
          <h2 className="text-base font-semibold tracking-tight text-ink">{title}</h2>
          <div className="flex flex-wrap gap-2">{actions}</div>
        </header>
      )}
      <div className="p-5">{children}</div>
    </section>
  )
}

const tones = {
  gray: 'bg-paper text-slate-700 ring-1 ring-paper-200',
  blue: 'bg-sky-50 text-sky-800 ring-1 ring-sky-600/15',
  green: 'bg-pine-50 text-pine-700 ring-1 ring-pine-600/15',
  orange: 'bg-amber-50 text-amber-800 ring-1 ring-amber-500/25',
  red: 'bg-holly-50 text-holly-700 ring-1 ring-holly-600/15',
  purple: 'bg-violet-50 text-violet-800 ring-1 ring-violet-600/15',
}
export type Tone = keyof typeof tones

export function Badge({ tone = 'gray', children }: { tone?: Tone; children: ReactNode }) {
  return <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ${tones[tone]}`}>{children}</span>
}

export function statusTone(s: string): Tone {
  const map: Record<string, Tone> = {
    registered: 'green', invited: 'blue', withdrawn: 'gray', ineligible: 'red',
    accepted: 'green', pending: 'blue', sending: 'purple', failed: 'red', cancelled: 'gray',
    scheduled: 'blue', done: 'green',
    DRAFT: 'gray', APPROVED: 'blue', REGISTRATION_OPEN: 'green', REGISTRATION_CLOSED: 'orange',
    PARTICIPANTS_APPROVED: 'purple', ASSIGNMENTS_GENERATED: 'orange', ASSIGNMENTS_RELEASED: 'green',
    EVENT_COMPLETED: 'blue', ARCHIVED: 'gray',
  }
  return map[s] ?? 'gray'
}

export function humanize(s: string) {
  return s.replace(/_/g, ' ').toLowerCase().replace(/^\w/, (c) => c.toUpperCase())
}

/** Animates a number from its previous value (respects reduced motion). */
export function CountUp({ value }: { value: number }) {
  const [shown, setShown] = useState(value)
  const from = useRef(0)
  useEffect(() => {
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const start = from.current
    from.current = value
    if (reduce || start === value) { setShown(value); return }
    let raf = 0
    const t0 = performance.now()
    const step = (t: number) => {
      const k = Math.min(1, (t - t0) / 700)
      setShown(Math.round(start + (value - start) * (1 - Math.pow(1 - k, 3))))
      if (k < 1) raf = requestAnimationFrame(step)
    }
    raf = requestAnimationFrame(step)
    return () => cancelAnimationFrame(raf)
  }, [value])
  return <>{shown}</>
}

export function Stat({ label, value, hint, tone = 'navy' }: { label: string; value: ReactNode; hint?: ReactNode; tone?: 'navy' | 'green' | 'orange' | 'red' }) {
  const color = { navy: 'text-ink', green: 'text-pine-700', orange: 'text-amber-700', red: 'text-holly-600' }[tone]
  return (
    <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: .45, ease: EASE }}
      className="rounded-2xl bg-white p-5 ring-1 ring-paper-200">
      <div className="text-[13.5px] font-medium text-muted">{label}</div>
      <div className={`mt-1.5 text-[32px] font-bold leading-tight tracking-tight tabular-nums ${color}`}>{typeof value === 'number' ? <CountUp value={value} /> : value}</div>
      {hint && <div className="mt-1 text-[13px] text-muted">{hint}</div>}
    </motion.div>
  )
}

export function Alert({ tone = 'info', children }: { tone?: 'info' | 'success' | 'warning' | 'error'; children: ReactNode }) {
  const cls = {
    info: 'border-sky-200 bg-sky-50 text-sky-900',
    success: 'border-pine-600/20 bg-pine-50 text-pine-700',
    warning: 'border-amber-300 bg-amber-50 text-amber-900',
    error: 'border-holly-600/25 bg-holly-50 text-holly-700',
  }[tone]
  return (
    <motion.div initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: .3 }}
      className={`rounded-xl border px-4 py-3 text-sm ${cls}`} role={tone === 'error' ? 'alert' : 'status'}>{children}</motion.div>
  )
}

export function Field({ label, hint, children }: { label: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-sm font-semibold text-ink">{label}</span>
      {children}
      {hint && <span className="mt-1.5 block text-[13px] text-muted">{hint}</span>}
    </label>
  )
}

export const inputCls =
  'w-full rounded-xl border-[1.5px] border-[#cfd8d3] bg-white px-3.5 py-2.5 text-[15px] text-ink transition placeholder:text-slate-400 hover:border-[#b8c4be] focus:border-navy-600 focus:outline-none focus:ring-4 focus:ring-navy-600/15 disabled:bg-paper'

export function Modal({ open, title, children, onClose }: { open: boolean; title: string; children: ReactNode; onClose: () => void }) {
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])
  if (!open) return null
  // Entrance animation only: the dialog leaves at once, so a closing dialog never overlaps the next one.
  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: .2 }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-navy-950/50 p-4 backdrop-blur-[3px]" onClick={onClose}>
      <motion.div role="dialog" aria-modal="true" aria-label={title} initial={{ opacity: 0, y: 24, scale: .97 }} animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ type: 'spring', stiffness: 420, damping: 32 }}
        className="max-h-[90vh] w-full max-w-lg overflow-auto rounded-3xl bg-white shadow-[0_40px_80px_-30px_rgba(0,0,0,.5)]" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between border-b border-paper-200 px-6 py-4">
          <h3 className="text-lg font-semibold tracking-tight text-ink">{title}</h3>
          <button onClick={onClose} className="grid h-9 w-9 place-items-center rounded-full text-muted transition hover:bg-paper hover:text-ink" aria-label="Close">
            <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M3 3l10 10M13 3 3 13" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg>
          </button>
        </div>
        <div className="p-6">{children}</div>
      </motion.div>
    </motion.div>
  )
}

/** Confirmation dialog that runs an async action and shows its error. */
export function useConfirm() {
  const [state, setState] = useState<{ title: string; body: ReactNode; confirmLabel: string; variant: Variant; run: () => Promise<void> } | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const ask = (title: string, body: ReactNode, run: () => Promise<void>, confirmLabel = 'Confirm', variant: Variant = 'primary') => {
    setError(null)
    setState({ title, body, run, confirmLabel, variant })
  }
  const dialog = (
    <Modal open={!!state} title={state?.title ?? ''} onClose={() => !busy && setState(null)}>
      <div className="space-y-4 text-sm text-slate-700">
        <div>{state?.body}</div>
        {error && <Alert tone="error">{error}</Alert>}
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={() => setState(null)} disabled={busy}>Cancel</Button>
          <Button
            variant={state?.variant}
            busy={busy}
            onClick={async () => {
              if (!state) return
              setBusy(true)
              setError(null)
              try {
                await state.run()
                setState(null)
              } catch (e) {
                setError(e instanceof Error ? e.message : String(e))
              } finally {
                setBusy(false)
              }
            }}
          >
            {state?.confirmLabel}
          </Button>
        </div>
      </div>
    </Modal>
  )
  return { ask, dialog }
}

export function Empty({ children }: { children: ReactNode }) {
  return (
    <div className="rounded-2xl border border-dashed border-[#cfd8d3] bg-paper p-8 text-center text-sm text-muted">
      <Buzzy mood="think" size={68} className="mx-auto mb-2" />
      {children}
    </div>
  )
}

export function Spinner() {
  return (
    <div className="flex justify-center p-10">
      <span className="h-6 w-6 animate-spin rounded-full border-[2.5px] border-navy-600 border-t-transparent" />
    </div>
  )
}

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: .4, ease: EASE }}
      className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="text-[26px] font-bold leading-tight tracking-tight text-ink">{title}</h1>
        {subtitle && <p className="mt-1 text-[15px] text-muted">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </motion.div>
  )
}

export function Table({ head, children, empty }: { head: ReactNode[]; children: ReactNode; empty?: boolean }) {
  return (
    <div className="overflow-x-auto">
      <table className="min-w-full text-sm">
        <thead>
          <tr className="border-b border-paper-200">{head.map((h, i) => <th key={i} className="whitespace-nowrap px-3 py-2.5 text-left text-[12.5px] font-semibold text-muted">{h}</th>)}</tr>
        </thead>
        <tbody className="divide-y divide-paper-200 [&>tr]:transition-colors [&>tr:hover]:bg-paper/70">{children}</tbody>
      </table>
      {empty && <div className="p-8 text-center text-sm text-muted"><Buzzy mood="sleep" size={60} className="mx-auto mb-2" />Nothing to show yet.</div>}
    </div>
  )
}

export const td = 'whitespace-nowrap px-3 py-3'
