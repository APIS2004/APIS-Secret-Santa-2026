import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { api, fmtDateTime } from '../api'
import { Alert, Button, inputCls } from '../components/ui'
import { Panel } from './EmployeePages'

interface Msg { id: number; mine: boolean; body: string; hidden: boolean; reported: boolean; created_at: string }
interface Thread { role: 'santa' | 'recipient'; messages: Msg[] }
interface Chat { state: 'off' | 'open' | 'closed'; threads: Thread[] }

const LABEL = {
  santa: { title: 'Chat with the colleague you give to', them: 'Them', hint: 'They cannot see your name. Ask about sizes, colours or favourites without giving yourself away.' },
  recipient: { title: 'Chat with your Secret Santa', them: 'Your Secret Santa', hint: 'Your Secret Santa can see your name; you will not see theirs.' },
}

/** Anonymous Santa chat. Polls gently only while the page is visible; no push service. */
export function SantaChat({ recipientName }: { recipientName?: string }) {
  const [chat, setChat] = useState<Chat | null>(null)
  const [picked, setTab] = useState<'santa' | 'recipient' | null>(null)
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const end = useRef<HTMLDivElement>(null)

  const load = useCallback(() => { api<Chat>('/portal/chat').then(setChat).catch(() => {}) }, [])
  useEffect(() => {
    load()
    const t = window.setInterval(() => { if (document.visibilityState === 'visible') load() }, 30000)
    return () => window.clearInterval(t)
  }, [load])
  // Until the person picks a tab, open the conversation with the newest message from the other person,
  // so a note from their Secret Santa is not hidden behind the other tab.
  const lastFromThem = (t: Thread) => t.messages.filter((m) => !m.mine).at(-1)?.created_at ?? ''
  const auto = chat?.threads.slice().sort((a, b) => lastFromThem(b).localeCompare(lastFromThem(a)))[0]?.role
  const tab: 'santa' | 'recipient' = (picked && chat?.threads.some((t) => t.role === picked) ? picked : auto) ?? 'santa'
  const thread = chat?.threads.find((t) => t.role === tab)
  useEffect(() => { end.current?.scrollIntoView({ block: 'nearest' }) }, [thread?.messages.length])

  if (!chat || chat.state === 'off' || !chat.threads.length) return null
  const label = LABEL[tab]

  async function send(e: FormEvent) {
    e.preventDefault()
    if (!text.trim()) return
    setBusy(true); setError(null)
    try { setChat(await api<Chat>('/portal/chat', { body: { role: tab, body: text } })); setText('') }
    catch (err) { setError(err instanceof Error ? err.message : String(err)) } finally { setBusy(false) }
  }

  return (
    <Panel>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="text-lg font-semibold text-ink">Secret Santa chat</h3>
        {chat.threads.length > 1 && (
          <div className="inline-flex rounded-full bg-paper p-1" role="tablist" aria-label="Choose a chat">
            {chat.threads.map((t) => (
              <button key={t.role} role="tab" aria-selected={tab === t.role} onClick={() => setTab(t.role)}
                className={`min-h-10 rounded-full px-4 text-sm font-semibold transition ${tab === t.role ? 'bg-navy-900 text-white' : 'text-muted hover:text-ink'}`}>
                {t.role === 'santa' ? (recipientName ? `To ${recipientName.split(' ')[0]}` : 'I give to') : 'My Santa'}
              </button>
            ))}
          </div>
        )}
      </div>
      <p className="mt-1 text-[15px] text-muted">{label.title}. {label.hint}</p>
      <div className="mt-4 max-h-80 space-y-2 overflow-y-auto rounded-2xl bg-paper p-3" aria-live="polite">
        {!thread?.messages.length && <p className="py-6 text-center text-sm text-muted">No messages yet. Say hello!</p>}
        {thread?.messages.map((m) => (
          <div key={m.id} className={`flex ${m.mine ? 'justify-end' : 'justify-start'}`}>
            <div className={`max-w-[85%] rounded-2xl px-3.5 py-2 text-[15px] ${m.hidden ? 'bg-white italic text-muted ring-1 ring-paper-200' : m.mine ? 'bg-navy-900 text-white' : 'bg-white text-ink ring-1 ring-paper-200'}`}>
              <p className="whitespace-pre-line break-words">{m.body}</p>
              <p className={`mt-1 text-[11px] ${m.mine && !m.hidden ? 'text-white/60' : 'text-slate-400'}`}>
                {m.mine ? 'You' : label.them} · {fmtDateTime(m.created_at)}
                {!m.mine && !m.hidden && (m.reported ? ' · Reported to HR' : (
                  <> · <button className="underline" onClick={async () => { setChat(await api<Chat>(`/portal/chat/${m.id}/report`, { method: 'POST' })) }}>Report</button></>
                ))}
              </p>
            </div>
          </div>
        ))}
        <div ref={end} />
      </div>
      {chat.state === 'open' ? (
        <form className="mt-3 flex gap-2" onSubmit={send}>
          <label className="sr-only" htmlFor="chat-text">Message</label>
          <input id="chat-text" className={inputCls} maxLength={500} value={text} onChange={(e) => setText(e.target.value)} placeholder="Write a friendly note" autoComplete="off" enterKeyHint="send" />
          <Button type="submit" busy={busy} disabled={!text.trim()}>Send</Button>
        </form>
      ) : <p className="mt-3 text-sm text-muted">The chat is closed now that the event is over.</p>}
      {error && <div className="mt-3"><Alert tone="error">{error}</Alert></div>}
      <p className="mt-3 text-xs text-slate-400">Be kind. HR can remove messages that are reported.</p>
    </Panel>
  )
}
