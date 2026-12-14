import { useEffect, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { celebrate } from '../components/festive'
import { DUR, EASE } from '../components/motion'

interface Milestone { stamp: string; text: string; undo?: { label: string; run: () => Promise<void> } }
const EVT = 'santa-milestone'

/** Marks a big HR step (registration closed, draw released, event completed) with a stamp and a toast. */
export function milestone(m: Milestone) {
  window.dispatchEvent(new CustomEvent<Milestone>(EVT, { detail: m }))
}

export function MilestoneHost() {
  const [m, setM] = useState<Milestone | null>(null)
  const [stamp, setStamp] = useState(false)
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<string | null>(null)

  useEffect(() => {
    const on = (e: Event) => {
      const d = (e as CustomEvent<Milestone>).detail
      setM(d); setStamp(true); setNote(null)
      celebrate({ y: 0.4 })
    }
    window.addEventListener(EVT, on)
    return () => window.removeEventListener(EVT, on)
  }, [])
  useEffect(() => {
    if (!stamp) return
    const t = window.setTimeout(() => setStamp(false), 1600)
    return () => window.clearTimeout(t)
  }, [stamp])
  useEffect(() => {
    if (!m || busy) return
    const t = window.setTimeout(() => setM(null), m.undo ? 10_000 : 6_000)
    return () => window.clearTimeout(t)
  }, [m, busy])

  return (
    <>
      {stamp && m && (
        <div className="pointer-events-none fixed inset-0 z-[80] grid place-items-center" aria-hidden="true">
          <div className="stamp rounded-2xl border-[5px] border-holly-600 bg-white/90 px-8 py-4 text-center font-display text-4xl uppercase tracking-wide text-holly-600 shadow-2xl sm:text-5xl">{m.stamp}</div>
        </div>
      )}
      <AnimatePresence>
        {m && (
          <motion.div role="status" initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 24 }} transition={{ duration: DUR.base, ease: EASE }}
            className="fixed bottom-5 left-1/2 z-[81] flex w-[min(560px,calc(100vw-32px))] -translate-x-1/2 flex-wrap items-center gap-3 rounded-2xl bg-navy-950 px-5 py-3.5 text-sm text-white shadow-2xl">
            <span className="min-w-0 flex-1">{note ?? m.text}</span>
            {m.undo && !note && (
              <button className="rounded-full px-3 py-1.5 font-semibold text-honey-300 ring-1 ring-white/25 transition hover:bg-white/10 disabled:opacity-60" disabled={busy}
                onClick={async () => {
                  setBusy(true)
                  try { await m.undo!.run(); setNote('Undone.') } catch (e) { setNote(e instanceof Error ? e.message : String(e)) } finally { setBusy(false) }
                }}>{busy ? 'Undoing...' : m.undo.label}</button>
            )}
            <button className="rounded-full px-2 py-1 text-white/60 hover:text-white" aria-label="Dismiss" onClick={() => setM(null)}>&times;</button>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  )
}
