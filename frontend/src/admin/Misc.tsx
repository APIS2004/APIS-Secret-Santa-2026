import { useState, type FormEvent } from 'react'
import { api, fmtDateTime } from '../api'
import { Alert, Badge, Button, Card, Empty, Field, humanize, inputCls, Modal, PageHeader, Spinner, Stat, Table, td } from '../components/ui'
import { useFlash, useLoad } from '../hooks'
import type { AdminUser, Dashboard } from '../types'
import { useAdmin } from './AdminContext'

export function Feedback() {
  const { event, can } = useAdmin()
  const dash = useLoad(() => (event ? api<Dashboard>(`/reports/dashboard?event_id=${event.id}`) : Promise.resolve(null)), [event?.id])
  const list = useLoad(
    () => (event && can.write ? api<{ items: { rating: number | null; exchanged_gift: boolean | null; budget_ok: boolean | null; participate_next_year: boolean | null; comments: string | null; created_at: string }[] }>(`/reports/feedback?event_id=${event.id}`) : Promise.resolve({ items: [] })),
    [event?.id],
  )
  if (!event) return <Empty>Create an event first.</Empty>
  const f = dash.data?.feedback
  const yn = (v: boolean | null) => (v === null ? '-' : v ? 'Yes' : 'No')
  return (
    <>
      <PageHeader title="Feedback" subtitle="Collected from participants after assignments are released. Shown without names." />
      <div className="mb-6 grid grid-cols-2 gap-4 md:grid-cols-4">
        <Stat label="Responses" value={f?.responses ?? 0} />
        <Stat label="Average rating" value={f?.average_rating ? `${f.average_rating} / 5` : '-'} tone="green" />
        <Stat label="Exchanged gift" value={f?.exchanged ?? 0} />
        <Stat label="Would join next year" value={f?.participate_next_year ?? 0} />
      </div>
      <Card title="Responses">
        {list.loading ? <Spinner /> : (
          <Table head={['Submitted', 'Rating', 'Exchanged', 'Budget OK', 'Next year', 'Comments']} empty={(list.data?.items.length ?? 0) === 0}>
            {list.data?.items.map((r, i) => (
              <tr key={i}><td className={td}>{fmtDateTime(r.created_at)}</td><td className={td}>{r.rating ?? '-'}</td><td className={td}>{yn(r.exchanged_gift)}</td><td className={td}>{yn(r.budget_ok)}</td><td className={td}>{yn(r.participate_next_year)}</td><td className="px-3 py-2.5 text-sm">{r.comments}</td></tr>
            ))}
          </Table>
        )}
      </Card>
    </>
  )
}

const ROLES = ['super_admin', 'hr_admin', 'hr_viewer']

export function Users() {
  const { user: me } = useAdmin()
  const { data, loading, reload } = useLoad(() => api<AdminUser[]>('/admin-users'), [])
  const flash = useFlash()
  const [form, setForm] = useState<{ id?: number; email: string; name: string; role: string; password: string; can_view_assignments: boolean; is_active: boolean } | null>(null)

  async function save(e: FormEvent) {
    e.preventDefault()
    if (!form) return
    try {
      if (form.id) {
        const body: Record<string, unknown> = { name: form.name, role: form.role, can_view_assignments: form.can_view_assignments, is_active: form.is_active }
        if (form.password) body.password = form.password
        await api(`/admin-users/${form.id}`, { method: 'PATCH', body })
      } else {
        await api('/admin-users', { body: { email: form.email, name: form.name, role: form.role, password: form.password, can_view_assignments: form.can_view_assignments } })
      }
      setForm(null)
      flash.ok('Saved.')
      await reload()
    } catch (err) { flash.fail(err) }
  }

  return (
    <>
      <PageHeader title="HR users" subtitle="Individual accounts only; do not share logins." actions={<Button onClick={() => setForm({ email: '', name: '', role: 'hr_admin', password: '', can_view_assignments: false, is_active: true })}>Add user</Button>} />
      {flash.msg && <div className="mb-4"><Alert tone={flash.msg.tone}>{flash.msg.text}</Alert></div>}
      <Card>
        {loading ? <Spinner /> : (
          <Table head={['Name', 'Email', 'Role', 'Can view mapping', 'Active', 'Last sign-in', '']}>
            {data?.map((u) => (
              <tr key={u.id}>
                <td className={`${td} font-medium`}>{u.name}</td><td className={td}>{u.email}</td><td className={td}>{humanize(u.role)}</td>
                <td className={td}>{u.can_view_assignments ? <Badge tone="orange">Yes</Badge> : 'No'}</td>
                <td className={td}>{u.is_active ? <Badge tone="green">Active</Badge> : <Badge tone="gray">Disabled</Badge>}</td>
                <td className={td}>{fmtDateTime(u.last_login_at)}</td>
                <td className={td}><button className="text-xs font-medium text-navy-700 underline decoration-dotted underline-offset-4" onClick={() => setForm({ ...u, password: '' })}>Edit</button></td>
              </tr>
            ))}
          </Table>
        )}
      </Card>
      <p className="mt-3 text-xs text-slate-500">Roles: Super Admin (everything), HR Admin (run the event), HR Viewer (dashboards only). Viewing the confidential mapping needs the separate permission.</p>
      <Modal open={!!form} title={form?.id ? 'Edit user' : 'Add user'} onClose={() => setForm(null)}>
        {form && (
          <form onSubmit={save} className="space-y-3">
            <Field label="Email"><input className={inputCls} type="email" required disabled={!!form.id} value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></Field>
            <Field label="Name"><input className={inputCls} required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
            <Field label="Role">
              <select className={inputCls} value={form.role} disabled={form.id === me?.id} onChange={(e) => setForm({ ...form, role: e.target.value })}>
                {ROLES.map((r) => <option key={r} value={r}>{humanize(r)}</option>)}
              </select>
            </Field>
            <Field label={form.id ? 'New password (leave blank to keep)' : 'Temporary password'} hint="At least 12 characters with upper and lower case letters and a digit. Share it privately.">
              <input className={inputCls} type="password" autoComplete="new-password" required={!form.id} value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
            </Field>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={form.can_view_assignments} onChange={(e) => setForm({ ...form, can_view_assignments: e.target.checked })} /> Can view confidential assignment mapping</label>
            {form.id && form.id !== me?.id && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={form.is_active} onChange={(e) => setForm({ ...form, is_active: e.target.checked })} /> Active</label>}
            <div className="flex justify-end gap-2"><Button type="button" variant="secondary" onClick={() => setForm(null)}>Cancel</Button><Button type="submit">Save</Button></div>
          </form>
        )}
      </Modal>
    </>
  )
}

interface AuditRow { id: number; created_at: string; actor_type: string; actor: string | null; action: string; entity: string | null; entity_id: number | null; details: Record<string, unknown> | null; ip: string | null }

export function Audit() {
  const [action, setAction] = useState('')
  const { data, loading } = useLoad(() => api<AuditRow[]>(`/audit-logs${action ? `?action=${encodeURIComponent(action)}` : ''}`), [action])
  return (
    <>
      <PageHeader title="Audit log" subtitle="Administrative and security events, newest first." />
      <Card>
        <select className={`${inputCls} mb-4 max-w-xs`} value={action} onChange={(e) => setAction(e.target.value)} aria-label="Filter">
          <option value="">All actions</option>
          {['auth', 'event', 'employees', 'registration', 'participants', 'assignments', 'invitations', 'campaign', 'email', 'admin_user', 'portal'].map((a) => <option key={a} value={a}>{humanize(a)}</option>)}
        </select>
        {loading ? <Spinner /> : (
          <Table head={['When', 'Actor', 'Action', 'Entity', 'Details', 'IP']} empty={(data ?? []).length === 0}>
            {data?.map((a) => (
              <tr key={a.id}>
                <td className={td}>{fmtDateTime(a.created_at)}</td>
                <td className={td}>{a.actor ?? a.actor_type}</td>
                <td className={`${td} font-mono text-xs`}>{a.action}</td>
                <td className={td}>{a.entity ? `${a.entity} #${a.entity_id}` : '-'}</td>
                <td className="max-w-md px-3 py-2.5 font-mono text-xs text-slate-600">{a.details ? JSON.stringify(a.details) : ''}</td>
                <td className={td}>{a.ip}</td>
              </tr>
            ))}
          </Table>
        )}
      </Card>
    </>
  )
}

export function Account() {
  const { user } = useAdmin()
  const [cur, setCur] = useState('')
  const [next, setNext] = useState('')
  const flash = useFlash()
  async function submit(e: FormEvent) {
    e.preventDefault()
    try {
      await api('/auth/change-password', { body: { current_password: cur, new_password: next } })
      setCur('')
      setNext('')
      flash.ok('Password changed. Other sessions were signed out.')
    } catch (err) { flash.fail(err) }
  }
  return (
    <>
      <PageHeader title="My account" subtitle={`${user?.name} · ${user?.email}`} />
      <Card title="Change password" className="max-w-md">
        {flash.msg && <div className="mb-4"><Alert tone={flash.msg.tone}>{flash.msg.text}</Alert></div>}
        <form onSubmit={submit} className="space-y-3">
          <Field label="Current password"><input className={inputCls} type="password" autoComplete="current-password" required value={cur} onChange={(e) => setCur(e.target.value)} /></Field>
          <Field label="New password" hint="At least 12 characters, mixed case and a digit."><input className={inputCls} type="password" autoComplete="new-password" required value={next} onChange={(e) => setNext(e.target.value)} /></Field>
          <Button type="submit">Change password</Button>
        </form>
      </Card>
    </>
  )
}
