import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { motion } from 'motion/react'
import { api, fmtDateTime } from '../api'
import { Alert, Button, inputCls } from '../components/ui'
import { Panel } from './EmployeePages'

interface Note { id: number; name: string; department: string | null; body: string; created_at: string; mine: boolean }
interface WallT { open: boolean; can_post: boolean; notes: Note[] }

const TINTS = ['bg-[#fff6d6]', 'bg-[#e7f4ec]', 'bg-[#fde8ec]', 'bg-[#e8f0fb]']

/** Exchange-day thank-you wall: sticky notes from colleagues. Signed by the writer; never shows who gave to whom. */
export function ThankYouWall() {
  const [wall, setWall] = useState<WallT | null>(null)
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [confirmId, setConfirmId] = useState<number | null>(null)
  const load = useCallback(() => { api<WallT>('/portal/wall').then(setWall).catch(() => {}) }, [])
  useEffect(() => {
    load()
    const t = window.setInterval(() => { if (document.visibilityState === 'visible') load() }, 45000)
    return () => window.clearInterval(t)
  }, [load])
  if (!wall?.open) return null

  async function post(e: FormEvent) {
    e.preventDefault(); if (!text.trim()) return
    setBusy(true); setError(null)
    try { setWall(await api<WallT>('/portal/wall', { body: { body: text } })); setText('') }
    catch (err) { setError(err instanceof Error ? err.message : String(err)) } finally { setBusy(false) }
  }
  async function remove(id: number) {
    setConfirmId(null)
    try { setWall(await api<WallT>(`/portal/wall/${id}`, { method: 'DELETE' })) }
    catch (err) { setError(err instanceof Error ? err.message : String(err)) }
  }
  const left = 3 - wall.notes.filter((n) => n.mine).length

  return (
    <Panel>
      <h3 className="text-lg font-semibold text-ink">Thank-you wall</h3>
      <p className="mt-1 text-[15px] text-muted">Say thanks to your Secret Santa, or share the best moment of the day. Everyone in the draw can read it.</p>
      {wall.can_post ? (
        <form className="mt-4" onSubmit={post}>
          <div className="flex gap-2">
            <label className="sr-only" htmlFor="wall-text">Your note</label>
            <input id="wall-text" className={inputCls} maxLength={280} value={text} onChange={(e) => { setText(e.target.value); setError(null) }} placeholder="Thank you, Santa! The plant is already on my desk." autoComplete="off" />
            <Button type="submit" busy={busy} disabled={!text.trim()}>Post</Button>
          </div>
          <p className="mt-1 flex justify-between text-xs text-muted"><span>{left} of 3 notes left</span>{text.length > 200 && <span className={text.length >= 280 ? 'text-holly-700' : ''}>{280 - text.length} characters left</span>}</p>
        </form>
      ) : <p className="mt-4 text-sm text-muted">You have posted your three notes. Thank you!</p>}
      {error && <div className="mt-3"><Alert tone="error">{error}</Alert></div>}
      {!wall.notes.length ? <p className="mt-6 text-center text-sm text-muted">Be the first to post a note.</p> : (
        <ul className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {wall.notes.map((n, i) => (
            <motion.li key={n.id} initial={{ opacity: 0, y: 10, rotate: 0 }} animate={{ opacity: 1, y: 0, rotate: [-1.2, .8, -.6, 1][n.id % 4] }} transition={{ delay: Math.min(i, 8) * .04 }}
              className={`rounded-2xl p-4 shadow-[0_10px_22px_-18px_rgba(13,59,46,.9)] ${TINTS[n.id % 4]}`}>
              <p className="whitespace-pre-line break-words text-[15px] text-ink">{n.body}</p>
              <div className="mt-3 flex items-end justify-between gap-2 text-xs text-muted">
                <span><strong className="text-ink">{n.name}</strong>{n.department && <>, {n.department}</>}<br />{fmtDateTime(n.created_at)}</span>
                {n.mine && (confirmId === n.id
                  ? <span className="whitespace-nowrap">Delete? <button className="font-semibold text-holly-700 underline" onClick={() => remove(n.id)}>Yes</button> <button className="underline" onClick={() => setConfirmId(null)}>No</button></span>
                  : <button className="underline" onClick={() => setConfirmId(n.id)}>Delete</button>)}
              </div>
            </motion.li>
          ))}
        </ul>
      )}
    </Panel>
  )
}
