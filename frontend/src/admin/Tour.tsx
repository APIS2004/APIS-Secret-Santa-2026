import { useEffect, useState } from 'react'
import { motion } from 'motion/react'
import { Buzzy } from '../components/buzzy'
import { DUR, EASE } from '../components/motion'

const STEPS = [
  { target: 'next', title: 'Your next step', text: 'This card always shows where the event is and the one thing to do next.' },
  { target: 'share', title: 'Sharing with employees', text: 'Event Settings has the announcement, the registration link and a QR poster, ready to copy or print.' },
  { target: 'insights', title: 'Insights', text: 'Sign-ups by the hour, hints and chat activity, as counts only. No names, ever.' },
]

/** Three short coach marks the first time an HR user opens the Dashboard. Skippable, shown once per person and browser. */
export function Tour({ userKey }: { userKey: string }) {
  const key = `hr-tour-done-${userKey}`
  const [i, setI] = useState(() => (localStorage.getItem(key) ? -1 : 0))
  const [box, setBox] = useState<DOMRect | null>(null)
  const step = STEPS[i]

  // The page may still be loading, and cards animate in, so keep measuring the target while the step is shown.
  useEffect(() => {
    if (!step) return
    let scrolled = false
    const measure = () => {
      const el = document.querySelector<HTMLElement>(`[data-tour="${step.target}"]`)
      const r = el?.getBoundingClientRect()
      const ok = r && r.width > 0 && r.right > 0 && r.left < window.innerWidth
      if (ok && !scrolled) { scrolled = true; el!.scrollIntoView({ block: 'nearest' }) }
      setBox((old) => (!ok ? null : old && old.top === r.top && old.left === r.left && old.width === r.width && old.height === r.height ? old : r))
    }
    measure()
    const t = window.setInterval(measure, 250)
    return () => window.clearInterval(t)
  }, [step])

  useEffect(() => {
    if (!step) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') finish() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  function finish() { localStorage.setItem(key, '1'); setI(-1) }
  if (!step) return null

  // Beside the target when there is room, otherwise centred (for example on a phone, where the menu is hidden).
  const w = 320
  const vw = window.innerWidth, vh = window.innerHeight, h = 200
  const left = box ? Math.max(16, Math.min(box.left, vw - w - 16)) : (vw - w) / 2
  const pos = !box ? { left, top: vh / 2 - h / 2 }
    : box.right + w + 32 < vw ? { left: box.right + 16, top: Math.max(16, Math.min(box.top, vh - h - 16)) }
    : box.bottom + h + 20 < vh ? { left, top: box.bottom + 14 }
    : box.top - h - 20 > 0 ? { left, top: box.top - h - 14 }
    : { left, top: vh - h - 16 }

  return (
    <div className="fixed inset-0 z-[70]" role="dialog" aria-modal="true" aria-labelledby="tour-title">
      <div className={`absolute inset-0 ${box ? '' : 'bg-navy-950/35'}`} onClick={finish} />
      {/* A spotlight on the target: everything around it is dimmed. */}
      {box && <div className="coach-target pointer-events-none fixed transition-all duration-300" aria-hidden="true"
        style={{ left: box.left - 6, top: box.top - 6, width: box.width + 12, height: box.height + 12, boxShadow: '0 0 0 9999px rgba(6, 30, 23, .35)' }} />}
      <motion.div key={i} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: DUR.base, ease: EASE }}
        className="absolute rounded-2xl bg-white p-5 shadow-2xl ring-1 ring-paper-200" style={{ width: w, ...pos }}>
        <div className="flex items-start gap-3">
          <Buzzy mood={i === STEPS.length - 1 ? 'cheer' : 'wave'} size={54} className="shrink-0" />
          <div className="min-w-0">
            <p className="text-xs font-semibold text-muted">Quick tour, {i + 1} of {STEPS.length}</p>
            <h2 id="tour-title" className="mt-0.5 text-base font-bold text-ink">{step.title}</h2>
            <p className="mt-1 text-sm text-muted">{step.text}</p>
          </div>
        </div>
        <div className="mt-4 flex items-center justify-between">
          <button className="rounded-lg px-2 py-1 text-sm font-semibold text-muted hover:text-ink" onClick={finish}>Skip tour</button>
          <button autoFocus className="rounded-full bg-navy-900 px-4 py-2 text-sm font-semibold text-white transition hover:bg-navy-800"
            onClick={() => (i === STEPS.length - 1 ? finish() : setI(i + 1))}>{i === STEPS.length - 1 ? 'Got it' : 'Next'}</button>
        </div>
      </motion.div>
    </div>
  )
}
