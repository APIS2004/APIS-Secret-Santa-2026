import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Navigate } from 'react-router'
import { api, download, fmtDate, fmtDateTime, fromLocalInput, toLocalInput } from '../api'
import { Logo } from '../components/festive'
import { Alert, Badge, Button, Field, inputCls, Modal, Spinner, Stat, useConfirm } from '../components/ui'
import { useFlash, usePoll } from '../hooks'
import type { Entry, FormSettings } from '../types'
import { useAdmin } from './AdminContext'

type Data = { items: Entry[]; settings: FormSettings }

export default function Portal() {
  const { user, loading, logout, canEdit } = useAdmin()
  const [data, setData] = useState<Data | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [fresh, setFresh] = useState<Set<number>>(new Set())
  const [q, setQ] = useState('')
  const [dept, setDept] = useState('')
  const [open, setOpen] = useState<Entry | null>(null)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [pwOpen, setPwOpen] = useState(false)
  const [lastSync, setLastSync] = useState<Date | null>(null)
  const seen = useRef<Set<number> | null>(null)
  const flash = useFlash()
  const { ask, dialog } = useConfirm()

  const load = useCallback(async () => {
    try {
      const d = await api<Data>('/admin/entries')
      const ids = new Set(d.items.map((e) => e.id))
      if (seen.current) {
        const added = d.items.filter((e) => !seen.current!.has(e.id))
        if (added.length) {
          setFresh(new Set(added.map((e) => e.id)))
          flash.ok(added.length === 1 ? `New registration: ${added[0].name}` : `${added.length} new registrations`)
        }
      }
      seen.current = ids
      setData(d)
      setError(null)
      setLastSync(new Date())
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => { if (user) load() }, [user, load])
  usePoll(load, 5000, !!user)

  const items = useMemo(() => data?.items ?? [], [data])
  const depts = useMemo(() => {
    const m = new Map<string, number>()
    items.forEach((e) => m.set(e.department, (m.get(e.department) ?? 0) + 1))
    return [...m.entries()].sort((a, b) => b[1] - a[1])
  }, [items])
  const shown = items.filter((e) => (!dept || e.department === dept) &&
    (!q || `${e.name} ${e.employee_code} ${e.email} ${e.department} ${e.gift_wish}`.toLowerCase().includes(q.toLowerCase())))

  if (loading) return <Spinner />
  if (!user) return <Navigate to="/admin/login" replace />

  const s = data?.settings
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })
  const todayCount = items.filter((e) => new Date(e.created_at).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }) === today).length

  const toggleOpen = () => s && ask(
    s.is_open ? 'Close the form?' : 'Open the form?',
    s.is_open ? 'Nobody will be able to register until you open it again. Entries already received are kept.' : 'Anyone with the link can register again.',
    async () => {
      await api('/admin/settings', { method: 'PUT', body: { is_open: !s.is_open } })
      flash.ok(s.is_open ? 'Form closed.' : 'Form is open.')
      await load()
    }, s.is_open ? 'Close form' : 'Open form', s.is_open ? 'danger' : 'primary')

  return (
    <div className="min-h-full bg-paper">
      <header className="sticky top-0 z-30 border-b border-white/10 bg-navy-900 text-white">
        <div className="mx-auto flex max-w-7xl items-center gap-4 px-5 py-3">
          <Logo className="h-8 sm:h-9" />
          <div className="min-w-0 flex-1">
            <p className="font-display truncate text-base font-semibold leading-tight sm:text-lg">{s?.title ?? 'Secret Santa'}</p>
            <p className="flex items-center gap-2 text-xs text-navy-300">
              <span className="live-dot h-2 w-2 shrink-0 rounded-full bg-pine-600" /> Live<span className="hidden sm:inline">{lastSync ? `, updated ${lastSync.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}` : ''}</span>
            </p>
          </div>
          <span className="hidden text-sm text-navy-100 sm:inline">{user.name}</span>
          <button className="hidden rounded-lg px-3 py-1.5 text-sm font-semibold text-navy-100 hover:bg-white/10 sm:block" onClick={() => setPwOpen(true)}>Password</button>
          <button className="rounded-lg bg-white/10 px-3 py-1.5 text-sm font-semibold hover:bg-white/20" onClick={logout}>Sign out</button>
        </div>
      </header>

      <main className="mx-auto max-w-7xl space-y-6 px-5 py-6">
        {flash.msg && <div className="fixed right-5 top-20 z-40 w-80"><Alert tone={flash.msg.tone}>{flash.msg.text}</Alert></div>}
        {error && <Alert tone="error">{error}</Alert>}
        {!data ? <Spinner /> : (
          <>
            <div className="grid gap-6 lg:grid-cols-[1.4fr_1fr]">
              <ShareCard s={data.settings} onCopied={flash.ok} />
              <section className="rise rounded-2xl border border-paper-200 bg-white p-5 shadow-[0_8px_24px_-16px_rgba(20,33,61,.25)]">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-500">Registration form</p>
                    <p className="font-display mt-1 text-2xl font-semibold text-navy-900">{data.settings.accepting ? 'Open' : 'Closed'}</p>
                  </div>
                  {data.settings.accepting ? <Badge tone="green">Accepting entries</Badge> : <Badge tone="red">Not accepting</Badge>}
                </div>
                <dl className="mt-4 space-y-1.5 text-sm">
                  {[['Closes', data.settings.closes_at ? fmtDateTime(data.settings.closes_at) : 'When you close it'],
                    ['Gift exchange', data.settings.event_date ? fmtDate(data.settings.event_date) : '-'],
                    ['Budget', data.settings.gift_budget || '-'],
                    ['Email must end in', data.settings.email_domain ? '@' + data.settings.email_domain : 'Any address']].map(([k, v]) => (
                    <div key={k} className="flex justify-between gap-3"><dt className="text-slate-500">{k}</dt><dd className="text-right font-medium text-navy-900">{v}</dd></div>
                  ))}
                </dl>
                {canEdit && (
                  <div className="mt-5 flex flex-wrap gap-2">
                    <Button variant={data.settings.is_open ? 'secondary' : 'primary'} onClick={toggleOpen}>{data.settings.is_open ? 'Close form' : 'Open form'}</Button>
                    <Button variant="secondary" onClick={() => setSettingsOpen(true)}>Form settings</Button>
                  </div>
                )}
              </section>
            </div>

            <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
              <Stat label="Registered" value={items.length} />
              <Stat label="Today" value={todayCount} tone="green" />
              <Stat label="With a photo" value={items.filter((e) => e.has_image).length} tone="orange" />
              <Stat label="Departments" value={depts.length} />
            </div>

            <div className="grid items-start gap-6 xl:grid-cols-[1fr_280px]">
              <section className="overflow-hidden rounded-2xl border border-paper-200 bg-white shadow-[0_8px_24px_-16px_rgba(20,33,61,.25)]">
                <div className="flex flex-wrap items-center gap-3 border-b border-paper-200 p-4">
                  <h2 className="font-display w-full text-lg font-semibold text-navy-900 sm:mr-auto sm:w-auto">Registrations</h2>
                  <input className={`${inputCls.replace('w-full ', '')} w-full sm:w-64`} placeholder="Search name, ID, email..." value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search" />
                  <select className={`${inputCls.replace('w-full ', '')} w-full sm:w-48`} value={dept} onChange={(e) => setDept(e.target.value)} aria-label="Filter by department">
                    <option value="">All departments</option>
                    {depts.map(([d]) => <option key={d}>{d}</option>)}
                  </select>
                  <Button variant="secondary" onClick={() => download('/admin/export.xlsx').catch(flash.fail)} disabled={!items.length}>Download Excel</Button>
                  <Button variant="secondary" onClick={() => download('/admin/photos.zip').catch(flash.fail)} disabled={!items.some((e) => e.has_image)}>Download photos</Button>
                </div>
                {items.length === 0 ? (
                  <div className="honeycomb p-12 text-center text-sm text-slate-600">
                    <p className="font-display text-xl font-semibold text-navy-900">No registrations yet</p>
                    <p className="mt-1">Copy the link above and email it to everyone. Entries appear here within seconds.</p>
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="min-w-full text-sm">
                      <thead className="bg-paper text-left text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-500">
                        <tr><th className="px-4 py-2.5">#</th><th className="px-4 py-2.5">Employee</th><th className="px-4 py-2.5">Department</th><th className="px-4 py-2.5">Would like</th><th className="px-4 py-2.5">Photo</th><th className="px-4 py-2.5">Registered</th></tr>
                      </thead>
                      <tbody className="divide-y divide-paper-200/70">
                        {shown.map((e) => (
                          <tr key={e.id} onClick={() => setOpen(e)} className={`cursor-pointer transition-colors hover:bg-honey-50/60 ${fresh.has(e.id) ? 'rise bg-honey-50' : ''}`}>
                            <td className="px-4 py-3 text-slate-400 tabular-nums">{items.length - items.indexOf(e)}</td>
                            <td className="px-4 py-3">
                              <button type="button" className="text-left font-semibold text-navy-900 hover:underline">{e.name}</button>
                              <span className="block text-xs text-slate-500">{e.employee_code} &middot; {e.email}</span>
                            </td>
                            <td className="whitespace-nowrap px-4 py-3">{e.department}</td>
                            <td className="max-w-[18rem] truncate px-4 py-3 text-slate-700" title={e.gift_wish}>{e.gift_wish}</td>
                            <td className="px-4 py-3">{e.has_image ? <img src={`/api/v1/admin/entries/${e.id}/image`} alt="" loading="lazy" className="h-9 w-9 rounded-lg object-cover ring-1 ring-paper-200" /> : <span className="text-slate-300">-</span>}</td>
                            <td className="whitespace-nowrap px-4 py-3 text-slate-500">{fmtDateTime(e.created_at)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    {shown.length === 0 && <p className="p-6 text-center text-sm text-slate-500">No match for this search.</p>}
                  </div>
                )}
              </section>

              <section className="rounded-2xl border border-paper-200 bg-white p-5 shadow-[0_8px_24px_-16px_rgba(20,33,61,.25)]">
                <h2 className="font-display text-lg font-semibold text-navy-900">By department</h2>
                {depts.length === 0 ? <p className="mt-2 text-sm text-slate-500">Nothing yet.</p> : (
                  <ul className="mt-4 space-y-3">
                    {depts.map(([d, n]) => (
                      <li key={d}>
                        <button type="button" className="w-full text-left" onClick={() => setDept(dept === d ? '' : d)}>
                          <div className="flex justify-between text-sm"><span className={`font-medium ${dept === d ? 'text-holly-700' : 'text-navy-900'}`}>{d}</span><span className="tabular-nums text-slate-500">{n}</span></div>
                          <div className="mt-1 h-2 overflow-hidden rounded-full bg-paper-200"><div className="h-full rounded-full bg-honey-500 transition-[width] duration-700" style={{ width: `${(n / depts[0][1]) * 100}%` }} /></div>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </div>
          </>
        )}
      </main>

      <Modal open={!!open} title={open ? open.name : ''} onClose={() => setOpen(null)}>
        {open && <EntryDetail key={open.id} e={open} canEdit={canEdit}
          onSaved={async (msg) => { flash.ok(msg); setOpen(null); await load() }}
          onDelete={() => ask(`Delete ${open.name}?`, 'This removes the registration and its photo permanently. The person can then register again with the link.', async () => {
            await api(`/admin/entries/${open.id}`, { method: 'DELETE' })
            flash.ok(`${open.name} deleted.`)
            setOpen(null)
            await load()
          }, 'Delete', 'danger')} />}
      </Modal>
      {data && <Modal open={settingsOpen} title="Form settings" onClose={() => setSettingsOpen(false)}>
        <SettingsForm s={data.settings} onSaved={async () => { flash.ok('Settings saved.'); setSettingsOpen(false); await load() }} />
      </Modal>}
      <Modal open={pwOpen} title="Change password" onClose={() => setPwOpen(false)}>
        <PasswordForm onDone={() => { setPwOpen(false); flash.ok('Password changed.') }} />
      </Modal>
      {dialog}
    </div>
  )
}

function inviteText(s: FormSettings) {
  const lines = [
    'Dear colleagues,',
    '',
    `Christmas is around the corner and we are running ${s.title}! Register using the link below. It takes about two minutes and needs no login.`,
    '',
    s.form_url,
    '',
    ...[s.closes_at && `Please register by ${fmtDateTime(s.closes_at)}.`,
      s.event_date && `Gift exchange: ${fmtDate(s.event_date)}${s.venue ? `, ${s.venue}` : ''}.`,
      s.gift_budget && `Gift budget: ${s.gift_budget}.`].filter(Boolean) as string[],
    '',
    'Warm regards,',
    'HR Team',
    'APIS India Limited',
  ]
  return lines.join('\n')
}

function ShareCard({ s, onCopied }: { s: FormSettings; onCopied: (m: string) => void }) {
  const copy = async (text: string, msg: string) => { await navigator.clipboard.writeText(text); onCopied(msg) }
  const mailto = `mailto:?subject=${encodeURIComponent(`Join ${s.title}`)}&body=${encodeURIComponent(inviteText(s))}`
  return (
    <section className="rise relative overflow-hidden rounded-2xl bg-navy-900 p-5 text-white">
      <div className="honeycomb absolute inset-0 opacity-70" />
      <div className="relative">
        <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-honey-300">Link to share with employees</p>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <code className="min-w-0 flex-1 truncate rounded-lg bg-white/10 px-3 py-2.5 text-sm">{s.form_url}</code>
          <button className="rounded-lg bg-honey-500 px-4 py-2.5 text-sm font-semibold text-navy-900 hover:bg-honey-400" onClick={() => copy(s.form_url, 'Link copied.')}>Copy link</button>
        </div>
        <p className="mt-4 text-sm text-navy-100">Send it by email yourself. A ready invitation:</p>
        <div className="mt-2 flex flex-wrap gap-2 text-sm">
          <a href={mailto} className="rounded-lg bg-white/10 px-3 py-1.5 font-semibold hover:bg-white/20">Open in my email</a>
          <button className="rounded-lg bg-white/10 px-3 py-1.5 font-semibold hover:bg-white/20" onClick={() => copy(inviteText(s), 'Invitation text copied. Paste it into your email.')}>Copy invitation text</button>
          <a href={s.form_url} target="_blank" rel="noreferrer" className="rounded-lg bg-white/10 px-3 py-1.5 font-semibold hover:bg-white/20">Preview form</a>
        </div>
      </div>
    </section>
  )
}

function EntryDetail({ e, canEdit, onSaved, onDelete }: { e: Entry; canEdit: boolean; onSaved: (m: string) => Promise<void>; onDelete: () => void }) {
  const [edit, setEdit] = useState(false)
  const [f, setF] = useState({
    employee_code: e.employee_code, name: e.name, email: e.email, phone: e.phone ?? '', department: e.department,
    designation: e.designation ?? '', gift_wish: e.gift_wish, interests: e.interests ?? '', avoid: e.avoid ?? '', gift_link: e.gift_link ?? '',
  })
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const save = async (body: object, msg: string) => {
    setBusy(true); setErr(null)
    try { await api(`/admin/entries/${e.id}`, { method: 'PATCH', body }); await onSaved(msg) }
    catch (x) { setErr(x instanceof Error ? x.message : String(x)) } finally { setBusy(false) }
  }
  const row = (k: string, v: React.ReactNode) => <div><dt className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">{k}</dt><dd className="mt-0.5 whitespace-pre-line break-words text-navy-900">{v || '-'}</dd></div>
  const input = (k: keyof typeof f, label: string, area = false) => (
    <Field label={label}>{area
      ? <textarea className={inputCls} rows={2} value={f[k]} onChange={(x) => setF({ ...f, [k]: x.target.value })} />
      : <input className={inputCls} value={f[k]} onChange={(x) => setF({ ...f, [k]: x.target.value })} />}</Field>
  )
  return (
    <div className="space-y-4 text-sm">
      {e.has_image && !edit && (
        <a href={`/api/v1/admin/entries/${e.id}/image`} target="_blank" rel="noreferrer">
          <img src={`/api/v1/admin/entries/${e.id}/image`} alt={`Gift idea from ${e.name}`} className="max-h-72 w-full rounded-xl border border-paper-200 bg-paper object-contain" />
        </a>
      )}
      {!edit ? (
        <dl className="grid gap-3 sm:grid-cols-2">
          {row('Employee ID', e.employee_code)}
          {row('Department', [e.department, e.designation].filter(Boolean).join(' · '))}
          {row('Email', <a className="underline" href={`mailto:${e.email}`}>{e.email}</a>)}
          {row('Mobile', e.phone)}
          <div className="sm:col-span-2">{row('Would like', e.gift_wish)}</div>
          <div className="sm:col-span-2">{row('Interests', e.interests)}</div>
          <div className="sm:col-span-2">{row('Please avoid', e.avoid)}</div>
          <div className="sm:col-span-2">{row('Gift link', e.gift_link && <a className="text-navy-700 underline" href={e.gift_link} target="_blank" rel="noreferrer noopener">{e.gift_link}</a>)}</div>
          <div className="sm:col-span-2 text-xs text-slate-500">Registered {fmtDateTime(e.created_at)}{e.updated_at !== e.created_at ? `, edited ${fmtDateTime(e.updated_at)}` : ''}</div>
        </dl>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          {input('employee_code', 'Employee ID')}{input('name', 'Name')}{input('email', 'Email')}{input('phone', 'Mobile')}
          {input('department', 'Department')}{input('designation', 'Designation')}
          <div className="sm:col-span-2">{input('gift_wish', 'Would like')}</div>
          <div className="sm:col-span-2">{input('interests', 'Interests', true)}</div>
          <div className="sm:col-span-2">{input('avoid', 'Please avoid', true)}</div>
          <div className="sm:col-span-2">{input('gift_link', 'Gift link')}</div>
        </div>
      )}
      {err && <Alert tone="error">{err}</Alert>}
      {canEdit && (
        <div className="flex flex-wrap gap-2 border-t border-paper-200 pt-4">
          {edit ? (
            <>
              <Button busy={busy} onClick={() => save(f, `Saved changes for ${f.name}.`)}>Save</Button>
              <Button variant="secondary" onClick={() => setEdit(false)}>Cancel</Button>
            </>
          ) : (
            <>
              <Button variant="secondary" onClick={() => setEdit(true)}>Edit</Button>
              {e.has_image && <Button variant="secondary" busy={busy} onClick={() => save({ remove_image: true }, 'Photo removed.')}>Remove photo</Button>}
              <Button variant="ghost" className="ml-auto text-holly-700" onClick={onDelete}>Delete</Button>
            </>
          )}
        </div>
      )}
    </div>
  )
}

function SettingsForm({ s, onSaved }: { s: FormSettings; onSaved: () => Promise<void> }) {
  const [f, setF] = useState({
    title: s.title, event_date: s.event_date ?? '', gift_budget: s.gift_budget ?? '', venue: s.venue ?? '',
    closes_at: toLocalInput(s.closes_at), email_domain: s.email_domain, departments: s.departments.join('\n'), note: s.note ?? '',
  })
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value })
  return (
    <form className="space-y-4" onSubmit={async (e) => {
      e.preventDefault(); setBusy(true); setErr(null)
      try {
        await api('/admin/settings', { method: 'PUT', body: {
          ...f, event_date: f.event_date || null, closes_at: fromLocalInput(f.closes_at), departments: f.departments.split('\n'),
        } })
        await onSaved()
      } catch (x) { setErr(x instanceof Error ? x.message : String(x)) } finally { setBusy(false) }
    }}>
      <Field label="Title"><input className={inputCls} required value={f.title} onChange={set('title')} /></Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Gift exchange date"><input className={inputCls} type="date" value={f.event_date} onChange={set('event_date')} /></Field>
        <Field label="Form closes (IST)" hint="Leave empty to close it yourself."><input className={inputCls} type="datetime-local" value={f.closes_at} onChange={set('closes_at')} /></Field>
        <Field label="Gift budget"><input className={inputCls} value={f.gift_budget} onChange={set('gift_budget')} placeholder="e.g. Rs 500" /></Field>
        <Field label="Venue"><input className={inputCls} value={f.venue} onChange={set('venue')} /></Field>
      </div>
      <Field label="Email must end in" hint="Only addresses ending in @this are accepted. Leave empty to accept any address.">
        <input className={inputCls} value={f.email_domain} onChange={set('email_domain')} placeholder="apisindia.com" />
      </Field>
      <Field label="Departments" hint="One per line. Employees pick from this list. Leave empty to let them type it.">
        <textarea className={inputCls} rows={5} value={f.departments} onChange={set('departments')} />
      </Field>
      <Field label="Message on the form" hint="Optional, shown next to the form."><textarea className={inputCls} rows={3} value={f.note} onChange={set('note')} /></Field>
      {err && <Alert tone="error">{err}</Alert>}
      <Button type="submit" busy={busy}>Save settings</Button>
    </form>
  )
}

function PasswordForm({ onDone }: { onDone: () => void }) {
  const [cur, setCur] = useState('')
  const [next, setNext] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  return (
    <form className="space-y-4" onSubmit={async (e) => {
      e.preventDefault(); setBusy(true); setErr(null)
      try { await api('/auth/change-password', { body: { current_password: cur, new_password: next } }); onDone() }
      catch (x) { setErr(x instanceof Error ? x.message : String(x)) } finally { setBusy(false) }
    }}>
      <Field label="Current password"><input className={inputCls} type="password" autoComplete="current-password" required value={cur} onChange={(e) => setCur(e.target.value)} /></Field>
      <Field label="New password" hint="At least 10 characters, with upper and lower case letters and a digit."><input className={inputCls} type="password" autoComplete="new-password" required value={next} onChange={(e) => setNext(e.target.value)} /></Field>
      {err && <Alert tone="error">{err}</Alert>}
      <Button type="submit" busy={busy}>Change password</Button>
    </form>
  )
}
