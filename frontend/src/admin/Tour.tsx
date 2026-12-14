import { useEffect, useLayoutEffect, useState } from 'react'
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

  useLayoutEffect(() => {
    if (!step) return
    const el = document.querySelector<HTMLElement>(`[data-tour="${step.target}"]`)
    const measure = () => {
      const r = el?.getBoundingClientRect()
      setBox(r && r.width > 0 && r.right > 0 ? r : null)
    }
    el?.classList.add('coach-target')
    el?.scrollIntoView({ block: 'nearest' })
    measure()
    window.addEventListener('resize', measure)
    window.addEventListener('scroll', measure, true)
    return () => { el?.classList.remove('coach-target'); window.removeEventListener('resize', measure); window.removeEventListener('scroll', measure, true) }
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
  const pos = box
    ? box.right + w + 24 < window.innerWidth
      ? { left: box.right + 16, top: Math.max(16, Math.min(box.top, window.innerHeight - 220)) }
      : { left: Math.max(16, Math.min(box.left, window.innerWidth - w - 16)), top: Math.min(box.bottom + 12, window.innerHeight - 220) }
    : { left: (window.innerWidth - w) / 2, top: window.innerHeight / 2 - 110 }

  return (
    <div className="fixed inset-0 z-[70]" role="dialog" aria-modal="true" aria-labelledby="tour-title">
      <div className="absolute inset-0 bg-navy-950/35" onClick={finish} />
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
