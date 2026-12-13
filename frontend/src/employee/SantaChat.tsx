import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { api, fmtDateTime } from '../api'
import { Alert, Button, inputCls } from '../components/ui'
import { Panel } from './EmployeePages'

interface Msg { id: number; mine: boolean; body: string; hidden: boolean; reported: boolean; created_at: string }
interface Thread { role: 'santa' | 'recipient'; messages: Msg[] }
interface Chat { state: 'off' | 'open' | 'closed'; threads: Thread[] }
type Role = Thread['role']

const LABEL = {
  santa: { tab: 'I give to', title: 'Chat with the colleague you give to', them: 'Your colleague', hint: 'They cannot see your name. Ask about sizes, colours or favourites without giving yourself away.' },
  recipient: { tab: 'My Santa', title: 'Chat with your Secret Santa', them: 'Your Secret Santa', hint: 'Your Secret Santa can see your name; you will not see theirs.' },
}
const MAX = 500
const seenKey = (role: Role) => `santa-chat-seen-${role}`
const lastFromThem = (t?: Thread) => t?.messages.filter((m) => !m.mine).at(-1)?.created_at ?? ''

/** Anonymous Santa chat. Checks for new messages every 30 s while the page is visible; no push service. */
export function SantaChat() {
  const [chat, setChat] = useState<Chat | null>(null)
  const [picked, setTab] = useState<Role | null>(null)
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [confirmId, setConfirmId] = useState<number | null>(null)
  const log = useRef<HTMLDivElement>(null)
  const firstPaint = useRef(true)

  const load = useCallback(() => { api<Chat>('/portal/chat').then(setChat).catch(() => {}) }, [])
  useEffect(() => {
    load()
    const t = window.setInterval(() => { if (document.visibilityState === 'visible') load() }, 30000)
    return () => window.clearInterval(t)
  }, [load])

  // Until the person picks a tab, open the conversation with the newest message from the other person.
  const auto = chat?.threads.slice().sort((a, b) => lastFromThem(b).localeCompare(lastFromThem(a)))[0]?.role
  const tab: Role = (picked && chat?.threads.some((t) => t.role === picked) ? picked : auto) ?? 'santa'
  const thread = chat?.threads.find((t) => t.role === tab)
  const count = thread?.messages.length ?? 0

  // Keep the newest message in view by scrolling the message list only (never the whole page),
  // and remember what has been seen so the other tab can show a "new" dot.
  useEffect(() => {
    const el = log.current
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: firstPaint.current ? 'auto' : 'smooth' })
    if (count) firstPaint.current = false
    const last = lastFromThem(thread)
    if (last) localStorage.setItem(seenKey(tab), last)
  }, [count, tab, thread])

  if (!chat || chat.state === 'off' || !chat.threads.length) return null
  const label = LABEL[tab]
  const unread = (t: Thread) => t.role !== tab && lastFromThem(t) > (localStorage.getItem(seenKey(t.role)) ?? '')

  async function send(e: FormEvent) {
    e.preventDefault()
    if (!text.trim()) return
    setBusy(true); setError(null)
    try { setChat(await api<Chat>('/portal/chat', { body: { role: tab, body: text } })); setText('') }
    catch (err) { setError(err instanceof Error ? err.message : String(err)) } finally { setBusy(false) }
  }
  async function report(id: number) {
    setConfirmId(null)
    try { setChat(await api<Chat>(`/portal/chat/${id}/report`, { method: 'POST' })) }
    catch (err) { setError(err instanceof Error ? err.message : String(err)) }
  }

  return (
    <Panel>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="text-lg font-semibold text-ink">Secret Santa chat</h3>
        {chat.threads.length > 1 && (
          <div className="inline-flex rounded-full bg-paper p-1" role="tablist" aria-label="Choose a chat">
            {chat.threads.map((t) => (
              <button key={t.role} role="tab" aria-selected={tab === t.role} onClick={() => { setTab(t.role); setConfirmId(null) }}
                className={`relative min-h-10 rounded-full px-4 text-sm font-semibold transition ${tab === t.role ? 'bg-navy-900 text-white' : 'text-muted hover:text-ink'}`}>
                {LABEL[t.role].tab}
                {unread(t) && <span className="live-dot absolute right-1.5 top-1.5 h-2.5 w-2.5 rounded-full bg-holly-600"><span className="sr-only"> (new message)</span></span>}
              </button>
            ))}
          </div>
        )}
      </div>
      <p className="mt-1 text-[15px] text-muted">{label.title}. {label.hint}</p>
      <div ref={log} role="log" aria-live="polite" aria-label={label.title} className="mt-4 max-h-80 space-y-2 overflow-y-auto overscroll-contain rounded-2xl bg-paper p-3">
        {!count && <p className="py-6 text-center text-sm text-muted">No messages yet. Say hello!</p>}
        {thread?.messages.map((m) => (
          <div key={m.id} className={`msg-in flex ${m.mine ? 'justify-end' : 'justify-start'}`}>
            <div className={`max-w-[85%] rounded-2xl px-3.5 py-2 text-[15px] ${m.hidden ? 'bg-white italic text-muted ring-1 ring-paper-200' : m.mine ? 'rounded-br-md bg-navy-900 text-white' : 'rounded-bl-md bg-white text-ink ring-1 ring-paper-200'}`}>
              <p className="whitespace-pre-line break-words">{m.body}</p>
              <p className={`mt-1 text-[11px] ${m.mine && !m.hidden ? 'text-white/60' : 'text-slate-400'}`}>
                {m.mine ? 'You' : label.them} · {fmtDateTime(m.created_at)}
                {!m.mine && !m.hidden && (m.reported ? ' · Reported to HR' : confirmId === m.id ? (
                  <> · Report to HR? <button className="font-semibold text-holly-700 underline" onClick={() => report(m.id)}>Yes</button> <button className="underline" onClick={() => setConfirmId(null)}>No</button></>
                ) : (
                  <> · <button className="underline" onClick={() => setConfirmId(m.id)}>Report</button></>
                ))}
              </p>
            </div>
          </div>
        ))}
      </div>
      {chat.state === 'open' ? (
        <form className="mt-3" onSubmit={send}>
          <div className="flex gap-2">
            <label className="sr-only" htmlFor="chat-text">Message</label>
            <input id="chat-text" className={inputCls} maxLength={MAX} value={text} onChange={(e) => { setText(e.target.value); setError(null) }}
              placeholder="Write a friendly note" autoComplete="off" enterKeyHint="send" />
            <Button type="submit" busy={busy} disabled={!text.trim()}>Send</Button>
          </div>
          {text.length > MAX - 100 && <p className={`mt-1 text-right text-xs ${text.length >= MAX ? 'text-holly-700' : 'text-muted'}`}>{MAX - text.length} characters left</p>}
        </form>
      ) : <p className="mt-3 text-sm text-muted">The chat is closed now that the event is over.</p>}
      {error && <div className="mt-3"><Alert tone="error">{error}</Alert></div>}
      <p className="mt-3 text-xs text-slate-400">Be kind. HR can remove messages that are reported.</p>
    </Panel>
  )
}
