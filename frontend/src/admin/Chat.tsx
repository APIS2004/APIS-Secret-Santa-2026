import { useState } from 'react'
import { api, fmtDateTime } from '../api'
import { Alert, Badge, Button, Card, Empty, PageHeader, Spinner, Stat, useConfirm } from '../components/ui'
import { useFlash, useLoad } from '../hooks'
import { useAdmin } from './AdminContext'

interface Overview {
  enabled: boolean
  state: 'off' | 'open' | 'closed'
  messages: number
  threads: number
  hidden: number
  reported: { id: number; body: string; from: string; created_at: string; reported_at: string; hidden: boolean }[]
}

/** HR moderation for the anonymous Santa chat. Shows reported words only, never who wrote them or to whom. */
export default function SantaChatAdmin() {
  const { event, can } = useAdmin()
  const flash = useFlash()
  const { data, loading, reload } = useLoad(() => (event ? api<Overview>(`/events/${event.id}/chat`) : Promise.resolve(null)), [event?.id])
  const [busy, setBusy] = useState(false)
  const { ask, dialog } = useConfirm()
  if (!event) return <><PageHeader title="Santa Chat" /><Empty>Create an event first (Event Settings).</Empty></>
  const act = async (fn: () => Promise<unknown>) => { setBusy(true); try { await fn(); await reload() } catch (e) { flash.fail(e) } finally { setBusy(false) } }
  return (
    <>
      <PageHeader title="Chat & Wall" subtitle="Anonymous notes between each Santa and the colleague they give to. Opens once the draw is out; read-only after the event."
        actions={can.write && data ? (
          <Button variant={data.enabled ? 'secondary' : 'primary'} busy={busy}
            onClick={() => data.enabled
              ? ask('Turn the Santa chat off?', 'Every conversation disappears from personal pages and nobody can send messages. Messages are kept, and turning it back on brings them back.',
                  async () => { await api(`/events/${event.id}/chat`, { body: { enabled: false } }); await reload() }, 'Turn chat off', 'danger')
              : act(() => api(`/events/${event.id}/chat`, { body: { enabled: true } }))}>
            {data.enabled ? 'Turn chat off' : 'Turn chat on'}
          </Button>
        ) : undefined} />
      {dialog}
      {flash.msg && <div className="mb-4"><Alert tone={flash.msg.tone}>{flash.msg.text}</Alert></div>}
      {loading && !data ? <Spinner /> : data && (
        <>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-4">
            <Stat label="Status" value={data.enabled ? (data.state === 'open' ? 'Open' : data.state === 'closed' ? 'Read-only' : 'Waits for the draw') : 'Off'} tone={data.enabled ? 'green' : 'navy'} />
            <Stat label="Conversations" value={data.threads} />
            <Stat label="Messages" value={data.messages} />
            <Stat label="Removed by HR" value={data.hidden} tone={data.hidden ? 'orange' : 'navy'} />
          </div>
          <Card title="Reported messages" className="mt-6">
            <p className="mb-4 text-sm text-muted">Only the words are shown, so moderating never reveals who is whose Secret Santa. Removing a message replaces it with a note for both people.</p>
            {!data.reported.length ? <Empty>Nothing has been reported.</Empty> : (
              <ul className="space-y-3">
                {data.reported.map((m) => (
                  <li key={m.id} className="flex flex-wrap items-start justify-between gap-3 rounded-xl bg-paper p-4">
                    <div className="min-w-0 flex-1">
                      <p className="whitespace-pre-line break-words text-ink">{m.body}</p>
                      <p className="mt-1 text-xs text-slate-400">From the {m.from.toLowerCase()} · sent {fmtDateTime(m.created_at)} · reported {fmtDateTime(m.reported_at)} {m.hidden && <Badge tone="gray">Removed</Badge>}</p>
                    </div>
                    {can.write && (
                      <Button variant={m.hidden ? 'secondary' : 'danger'} busy={busy}
                        onClick={() => act(() => api(`/events/${event.id}/chat/${m.id}/hide`, { body: { hidden: !m.hidden } }))}>
                        {m.hidden ? 'Restore' : 'Remove'}
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </Card>
          <WallModeration eventId={event.id} canWrite={can.write} />
        </>
      )}
    </>
  )
}

interface WallAdmin { open: boolean; notes: { id: number; name: string; body: string; created_at: string; hidden: boolean }[] }

function WallModeration({ eventId, canWrite }: { eventId: number; canWrite: boolean }) {
  const flash = useFlash()
  const { data, reload } = useLoad(() => api<WallAdmin>(`/events/${eventId}/wall`), [eventId])
  return (
    <Card title="Thank-you wall" className="mt-6">
      <p className="mb-4 text-sm text-muted">Public notes from participants, signed with their names. Opens on the gift exchange day. Hide anything unsuitable.</p>
      {flash.msg && <div className="mb-3"><Alert tone={flash.msg.tone}>{flash.msg.text}</Alert></div>}
      {!data ? <Spinner /> : !data.notes.length ? <Empty>{data.open ? 'No notes yet.' : 'The wall opens on the gift exchange day.'}</Empty> : (
        <ul className="space-y-3">
          {data.notes.map((n) => (
            <li key={n.id} className="flex flex-wrap items-start justify-between gap-3 rounded-xl bg-paper p-4">
              <div className="min-w-0 flex-1">
                <p className="whitespace-pre-line break-words text-ink">{n.body}</p>
                <p className="mt-1 text-xs text-slate-400">{n.name} · {fmtDateTime(n.created_at)} {n.hidden && <Badge tone="gray">Hidden</Badge>}</p>
              </div>
              {canWrite && <Button variant={n.hidden ? 'secondary' : 'danger'} onClick={async () => {
                try { await api(`/events/${eventId}/wall/${n.id}/hide`, { body: { hidden: !n.hidden } }); await reload() } catch (e) { flash.fail(e) }
              }}>{n.hidden ? 'Show' : 'Hide'}</Button>}
            </li>
          ))}
        </ul>
      )}
    </Card>
  )
}
