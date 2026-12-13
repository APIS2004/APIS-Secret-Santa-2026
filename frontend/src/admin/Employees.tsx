import { useRef, useState, type FormEvent } from 'react'
import { api, download } from '../api'
import { Alert, Badge, Button, Card, Field, humanize, inputCls, Modal, PageHeader, Spinner, statusTone, Table, td } from '../components/ui'
import { useFlash, useLoad } from '../hooks'
import type { Employee } from '../types'
import { useAdmin } from './AdminContext'

interface ListResp { items: Employee[]; total: number; facets: { departments: string[]; locations: string[]; statuses: string[] } }
interface ImportResp {
  created: number; updated: number; unchanged: number; skipped: number; total_rows: number; errors: string[]
  columns: Record<string, string>; defaults_applied: Record<string, string>; missing_email: string[]; personal_email: string[]
  departments: Record<string, number>; committed: boolean
}

const emptyEmp = { employee_code: '', name: '', email: '', department: '', designation: '', location: 'Head Office', reporting_manager: '', employment_status: 'Active' }

export default function Employees() {
  const { event, can } = useAdmin()
  const [q, setQ] = useState('')
  const [dept, setDept] = useState('')
  const [loc, setLoc] = useState('')
  const [elig, setElig] = useState('')
  const params = new URLSearchParams()
  if (q) params.set('q', q)
  if (dept) params.set('department', dept)
  if (loc) params.set('location', loc)
  if (elig) params.set('eligible', elig)
  if (event) params.set('event_id', String(event.id))
  const { data, loading, reload } = useLoad(() => api<ListResp>(`/employees?${params}`), [params.toString()])
  const fileRef = useRef<HTMLInputElement>(null)
  const [importing, setImporting] = useState(false)
  const [result, setResult] = useState<ImportResp | null>(null)
  const [pending, setPending] = useState<{ file: File; preview: ImportResp } | null>(null)
  const [defaults, setDefaults] = useState({ location: 'Head Office', status: 'Active' })
  const flash = useFlash()
  const [editing, setEditing] = useState<(typeof emptyEmp & { id?: number }) | null>(null)
  const [saving, setSaving] = useState(false)

  async function upload(f: File, commit = false) {
    setImporting(true)
    setResult(null)
    const form = new FormData()
    form.append('file', f)
    form.append('commit', String(commit))
    form.append('default_location', defaults.location)
    form.append('default_status', defaults.status)
    try {
      const r = await api<ImportResp>('/employees/import', { form })
      if (commit) { setPending(null); setResult(r); await reload() } else setPending({ file: f, preview: r })
    } catch (e) {
      flash.fail(e)
    } finally {
      setImporting(false)
      if (fileRef.current) fileRef.current.value = ''
    }
  }

  async function saveEmp(e: FormEvent) {
    e.preventDefault()
    if (!editing) return
    setSaving(true)
    try {
      const { id, ...body } = editing
      await api(id ? `/employees/${id}` : '/employees', { method: id ? 'PUT' : 'POST', body })
      setEditing(null)
      flash.ok('Employee saved.')
      await reload()
    } catch (err) {
      flash.fail(err)
    } finally {
      setSaving(false)
    }
  }

  const items = data?.items ?? []
  return (
    <>
      <PageHeader
        title="Employees"
        subtitle={event ? `Eligibility shown for ${event.name} (locations: ${event.eligible_locations}; status: ${event.active_statuses})` : 'Create an event to see eligibility.'}
        actions={can.write && (
          <>
            <input ref={fileRef} type="file" accept=".csv,.xlsx" className="hidden" onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} />
            <Button onClick={() => fileRef.current?.click()} busy={importing}>Import employee master</Button>
            <Button variant="secondary" onClick={() => setEditing({ ...emptyEmp })}>Add employee</Button>
            <Button variant="secondary" onClick={() => download(`/employees/export${event ? `?event_id=${event.id}` : ''}`).catch(flash.fail)}>Export</Button>
          </>
        )}
      />
      {flash.msg && <div className="mb-4"><Alert tone={flash.msg.tone}>{flash.msg.text}</Alert></div>}
      {result && (
        <div className="mb-4">
          <Alert tone={result.errors.length ? 'warning' : 'success'}>
            Import saved: {result.created} added, {result.updated} updated, {result.unchanged} unchanged, {result.skipped} skipped.
            <div className="mt-1 text-xs">Columns used: {Object.entries(result.columns).map(([k, v]) => `${humanize(k)} ← "${v}"`).join(', ')}</div>
            {result.errors.length > 0 && <ul className="mt-2 list-disc pl-5 text-xs">{result.errors.slice(0, 20).map((e) => <li key={e}>{e}</li>)}</ul>}
          </Alert>
        </div>
      )}
      <Card>
        <div className="mb-4 grid gap-3 md:grid-cols-5">
          <input className={`${inputCls} md:col-span-2`} placeholder="Search name, code or email" value={q} onChange={(e) => setQ(e.target.value)} />
          <select className={inputCls} value={dept} onChange={(e) => setDept(e.target.value)} aria-label="Department">
            <option value="">All departments</option>
            {data?.facets.departments.map((d) => <option key={d}>{d}</option>)}
          </select>
          <select className={inputCls} value={loc} onChange={(e) => setLoc(e.target.value)} aria-label="Location">
            <option value="">All locations</option>
            {data?.facets.locations.map((d) => <option key={d}>{d}</option>)}
          </select>
          <select className={inputCls} value={elig} onChange={(e) => setElig(e.target.value)} aria-label="Eligibility">
            <option value="">Eligible and not</option>
            <option value="true">Eligible only</option>
            <option value="false">Not eligible</option>
          </select>
        </div>
        <div className="mb-2 text-xs text-slate-500">{data ? `${data.total} employees` : ''}</div>
        {loading && !data ? <Spinner /> : (
          <Table head={['Code', 'Name', 'Email', 'Department', 'Location', 'Status', 'Eligible', 'Registration', '']} empty={items.length === 0}>
            {items.map((e) => (
              <tr key={e.id} className="hover:bg-paper">
                <td className={td}>{e.employee_code}</td>
                <td className={`${td} font-medium`}>{e.name}</td>
                <td className={td}>{e.email ? <>{e.email}{e.email_source === 'employee' && <span className="ml-1" title="Typed by the employee because the master had no email. Check it and save to confirm."><Badge tone="orange">check</Badge></span>}</> : <span className="text-holly-600">missing</span>}</td>
                <td className={td}>{e.department}</td>
                <td className={td}>{e.location}</td>
                <td className={td}>{e.employment_status}</td>
                <td className={td}>{e.eligible ? <Badge tone="green">Yes</Badge> : <span title={e.ineligible_reasons.join(', ')}><Badge tone="red">No</Badge> <span className="text-xs text-slate-500">{e.ineligible_reasons.join(', ')}</span></span>}</td>
                <td className={td}>{e.registration_status ? <Badge tone={statusTone(e.registration_status)}>{humanize(e.registration_status)}</Badge> : '-'}</td>
                <td className={td}>{can.write && <button className="text-xs font-medium text-navy-700 underline decoration-dotted underline-offset-4" onClick={() => setEditing({
                  id: e.id, employee_code: e.employee_code, name: e.name, email: e.email ?? '', department: e.department ?? '', designation: e.designation ?? '',
                  location: e.location ?? '', reporting_manager: e.reporting_manager ?? '', employment_status: e.employment_status ?? '',
                })}>Edit</button>}</td>
              </tr>
            ))}
          </Table>
        )}
      </Card>
      <p className="mt-4 text-xs text-slate-500">Import accepts .csv or .xlsx with a header row. Recognised columns include Employee ID, Employee Name, Official Email, Department, Designation, Location, Reporting Manager and Employment Status. Rows are matched by employee code.</p>

      <Modal open={!!pending} title="Check the import before saving" onClose={() => setPending(null)}>
        {pending && (() => {
          const p = pending.preview
          return (
            <div className="space-y-4 text-sm">
              <p className="text-slate-600">Nothing is saved yet. <strong className="text-navy-900">{pending.file.name}</strong> has {p.total_rows} employees: {p.created} new, {p.updated} changed, {p.unchanged} unchanged{p.skipped ? `, ${p.skipped} skipped` : ''}.</p>
              <div className="rounded-xl border border-paper-200 bg-paper p-3 text-xs">
                <p className="font-semibold text-navy-900">Columns found</p>
                <p className="mt-1 text-slate-600">{Object.entries(p.columns).map(([k, v]) => `${humanize(k)} ← "${v}"`).join(' · ')}</p>
                {Object.keys(p.defaults_applied).length > 0 && <p className="mt-2 text-slate-600">The file has no {Object.keys(p.defaults_applied).map(humanize).join(' or ').toLowerCase()} column, so every row gets: {Object.entries(p.defaults_applied).map(([k, v]) => `${humanize(k)} = ${v}`).join(', ')}.</p>}
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Location for every row (if no column)"><input className={inputCls} value={defaults.location} onChange={(e) => setDefaults({ ...defaults, location: e.target.value })} /></Field>
                <Field label="Status for every row (if no column)"><input className={inputCls} value={defaults.status} onChange={(e) => setDefaults({ ...defaults, status: e.target.value })} /></Field>
              </div>
              {p.missing_email.length > 0 && <Alert tone="warning"><strong>{p.missing_email.length} without an email.</strong> They can still register and type an email; you will see it flagged "check". Or add the email here later.<details className="mt-1 text-xs"><summary className="cursor-pointer">Show</summary>{p.missing_email.join(', ')}</details></Alert>}
              {p.personal_email.length > 0 && <Alert tone="info"><strong>{p.personal_email.length} with a personal (non-company) email.</strong> Emails will go there.<details className="mt-1 text-xs"><summary className="cursor-pointer">Show</summary>{p.personal_email.join(', ')}</details></Alert>}
              {p.errors.length > 0 && <Alert tone="error"><ul className="list-disc pl-5 text-xs">{p.errors.slice(0, 20).map((e) => <li key={e}>{e}</li>)}</ul></Alert>}
              <p className="text-xs text-slate-500">{Object.keys(p.departments).length} departments: {Object.entries(p.departments).sort((a, b) => b[1] - a[1]).map(([d, n]) => `${d} (${n})`).join(', ')}</p>
              <div className="flex flex-wrap justify-end gap-2">
                <Button variant="secondary" onClick={() => upload(pending.file, false)} busy={importing}>Recheck with these values</Button>
                <Button variant="secondary" onClick={() => setPending(null)}>Cancel</Button>
                <Button onClick={() => upload(pending.file, true)} busy={importing}>Import {p.total_rows} employees</Button>
              </div>
            </div>
          )
        })()}
      </Modal>

      <Modal open={!!editing} title={editing?.id ? 'Edit employee' : 'Add employee'} onClose={() => setEditing(null)}>
        {editing && (
          <form onSubmit={saveEmp} className="grid gap-3 md:grid-cols-2">
            {(Object.keys(emptyEmp) as (keyof typeof emptyEmp)[]).map((k) => (
              <Field key={k} label={humanize(k)}>
                <input className={inputCls} required={k === 'employee_code' || k === 'name'} type={k === 'email' ? 'email' : 'text'} value={editing[k]} onChange={(e) => setEditing({ ...editing, [k]: e.target.value })} />
              </Field>
            ))}
            <div className="flex justify-end gap-2 md:col-span-2">
              <Button type="button" variant="secondary" onClick={() => setEditing(null)}>Cancel</Button>
              <Button type="submit" busy={saving}>Save</Button>
            </div>
          </form>
        )}
      </Modal>
    </>
  )
}
