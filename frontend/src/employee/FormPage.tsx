import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { api, fmtDate, fmtDateTime } from '../api'
import { Alert, Button, Field, inputCls } from '../components/ui'
import { GiftOpen } from '../components/festive'
import type { PublicForm } from '../types'
import { PhotoPicker } from './PhotoPicker'
import { Panel, Shell } from './Shell'

const blank = { employee_code: '', name: '', email: '', phone: '', department: '', designation: '', gift_wish: '', interests: '', avoid: '', gift_link: '' }
type F = typeof blank
const PICKS = ['Books', 'Desk plant', 'Tea or coffee', 'Stationery', 'Sweets', 'Gadgets', 'Home decor', 'Surprise me']

export default function FormPage() {
  const [form, setForm] = useState<PublicForm | null | undefined>(undefined)
  const [f, setF] = useState<F>(blank)
  const [photo, setPhoto] = useState<string | null>(null)
  const [website, setWebsite] = useState('') // honeypot
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState<{ name: string; submitted_at: string } | null>(null)

  useEffect(() => {
    api<PublicForm>('/public/form').then(setForm).catch(() => setForm(null))
  }, [])

  const set = (k: keyof F) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value })

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      const r = await api<{ name: string; submitted_at: string }>('/public/entries', { body: { ...f, gift_image: photo, website } })
      setDone(r)
      window.scrollTo({ top: 0, behavior: 'smooth' })
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong. Please try again.')
    } finally {
      setBusy(false)
    }
  }

  if (form === undefined)
    return <Shell><Panel><div className="space-y-3"><div className="skeleton h-6 w-1/2 rounded" /><div className="skeleton h-4 w-3/4 rounded" /><div className="skeleton h-40 rounded-xl" /></div></Panel></Shell>
  if (form === null)
    return <Shell><Panel><h2 className="font-display text-2xl font-semibold text-navy-900">We could not load the form</h2><p className="mt-2 text-sm text-slate-600">Please check your connection and refresh the page.</p></Panel></Shell>

  const countdown = form.event_date ? `${form.event_date}T00:00:00+05:30` : null
  const facts = [
    ['Gift exchange', form.event_date ? fmtDate(form.event_date) : null],
    ['Budget', form.gift_budget],
    ['Venue', form.venue],
    ['Register by', form.closes_at ? fmtDateTime(form.closes_at) : null],
  ].filter(([, v]) => v) as [string, string][]

  const aside = (facts.length > 0 || form.note) && (
    <aside className="rise rise-3 space-y-4 lg:sticky lg:top-6">
      {facts.length > 0 && (
        <div className="overflow-hidden rounded-3xl border border-paper-200 bg-white shadow-[0_24px_48px_-28px_rgba(20,33,61,.35)]">
          <div className="honeycomb bg-honey-50 px-6 py-4">
            <p className="text-[11px] font-semibold uppercase tracking-[0.22em] text-honey-800">Good to know</p>
          </div>
          <dl className="divide-y divide-paper-200 px-6 text-sm">
            {facts.map(([k, v]) => (
              <div key={k} className="flex justify-between gap-4 py-3"><dt className="text-slate-500">{k}</dt><dd className="text-right font-semibold text-navy-900">{v}</dd></div>
            ))}
          </dl>
        </div>
      )}
      {form.note && <p className="whitespace-pre-line rounded-2xl border border-paper-200 bg-white/70 p-5 text-sm leading-relaxed text-slate-700">{form.note}</p>}
    </aside>
  )

  let body: ReactNode
  if (done) {
    body = (
      <Panel className="text-center">
        <GiftOpen />
        <h2 className="font-display mt-2 text-3xl font-semibold text-navy-900">Thank you, {done.name}!</h2>
        <p className="mx-auto mt-3 max-w-md text-sm leading-relaxed text-slate-600">
          You are registered for Secret Santa. The HR team has your details and gift wishes. Nothing else to do for now.
        </p>
        <dl className="mx-auto mt-6 max-w-md divide-y divide-paper-200 rounded-2xl border border-paper-200 bg-paper text-left text-sm">
          {[['Employee ID', f.employee_code.toUpperCase().replace(/\s+/g, '')], ['Name', f.name], ['Department', f.department], ['Would like', f.gift_wish]].map(([k, v]) => (
            <div key={k} className="flex justify-between gap-4 px-4 py-2.5"><dt className="text-slate-500">{k}</dt><dd className="text-right font-semibold text-navy-900">{v}</dd></div>
          ))}
        </dl>
        <p className="mt-4 text-xs text-slate-500">Registered on {fmtDateTime(done.submitted_at)}. To change anything, please contact the HR team.</p>
      </Panel>
    )
  } else if (!form.open) {
    body = (
      <Panel>
        <h2 className="font-display text-2xl font-semibold text-navy-900">Registration is closed</h2>
        <p className="mt-2 text-sm text-slate-600">Thank you to everyone who signed up. For any question, please contact the HR team.</p>
      </Panel>
    )
  } else {
    body = (
      <Panel>
        <form onSubmit={submit} className="space-y-9">
          <Section n={1} title="About you">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Employee ID"><input className={inputCls} required maxLength={64} value={f.employee_code} onChange={set('employee_code')} autoComplete="off" placeholder="e.g. APIS1024" /></Field>
              <Field label="Full name"><input className={inputCls} required minLength={2} maxLength={200} value={f.name} onChange={set('name')} autoComplete="name" /></Field>
              <Field label="Work email" hint={form.email_domain ? `Your @${form.email_domain} address.` : undefined}>
                <input className={inputCls} type="email" required maxLength={254} value={f.email} onChange={set('email')} autoComplete="email" placeholder={`name@${form.email_domain ?? 'apisindia.com'}`} />
              </Field>
              <Field label="Mobile number" hint="Optional.">
                <input className={inputCls} type="tel" maxLength={32} value={f.phone} onChange={set('phone')} autoComplete="tel" inputMode="tel" />
              </Field>
              <Field label="Department">
                {form.departments.length ? (
                  <select className={inputCls} required value={f.department} onChange={set('department')}>
                    <option value="">Choose your department</option>
                    {form.departments.map((d) => <option key={d}>{d}</option>)}
                  </select>
                ) : <input className={inputCls} required maxLength={120} value={f.department} onChange={set('department')} />}
              </Field>
              <Field label="Designation" hint="Optional."><input className={inputCls} maxLength={120} value={f.designation} onChange={set('designation')} /></Field>
            </div>
          </Section>

          <Section n={2} title="Your gift wishes">
            <div className="space-y-4">
              <Field label="What would you like to receive?">
                <input className={inputCls} required minLength={2} maxLength={1000} value={f.gift_wish} onChange={set('gift_wish')} placeholder="A paperback, a desk plant, good tea..." />
              </Field>
              <div className="flex flex-wrap gap-2" aria-label="Quick picks">
                {PICKS.map((c) => {
                  const list = f.gift_wish.split(/,\s*/).filter(Boolean)
                  const on = list.includes(c)
                  return (
                    <button key={c} type="button" aria-pressed={on}
                      onClick={() => setF({ ...f, gift_wish: (on ? list.filter((x) => x !== c) : [...list, c]).join(', ').slice(0, 1000) })}
                      className={`rounded-full border px-3 py-1 text-xs font-semibold transition ${on ? 'border-navy-800 bg-navy-800 text-white' : 'border-[#ddd3c0] bg-white text-navy-800 hover:border-honey-500 hover:bg-honey-50'}`}>{c}</button>
                  )
                })}
              </div>
              <Field label="Hobbies and interests" hint="Optional.">
                <textarea className={inputCls} rows={2} maxLength={1000} value={f.interests} onChange={set('interests')} placeholder="Cricket on weekends, cooking, old Hindi songs" />
              </Field>
              <Field label="Please avoid" hint="Optional. Allergies, food you don't eat, things you have too many of.">
                <textarea className={inputCls} rows={2} maxLength={1000} value={f.avoid} onChange={set('avoid')} placeholder="No chocolate (allergy), no more mugs please" />
              </Field>
              <Field label="Link to a gift you like" hint="Optional. Amazon, Flipkart or any shop.">
                <input className={inputCls} type="text" inputMode="url" maxLength={1000} value={f.gift_link} onChange={set('gift_link')} placeholder="https://" />
              </Field>
              <PhotoPicker value={photo} onChange={setPhoto} />
            </div>
          </Section>

          <div className="hidden" aria-hidden="true">
            <label>Website<input tabIndex={-1} autoComplete="off" value={website} onChange={(e) => setWebsite(e.target.value)} /></label>
          </div>

          <div className="space-y-4 border-t border-paper-200 pt-6">
            {error && <Alert tone="error">{error}</Alert>}
            <div className="flex flex-wrap items-center gap-4">
              <Button type="submit" variant="success" busy={busy} className="px-8 py-3 text-base">Submit registration</Button>
              <p className="text-xs text-slate-500">One registration per person.</p>
            </div>
          </div>
        </form>
      </Panel>
    )
  }

  return (
    <Shell title={form.title} countdownTo={countdown} lead={done ? undefined : 'Fill this in once to join. It takes about two minutes.'}>
      <div className={`grid items-start gap-6 ${aside ? 'lg:grid-cols-[1fr_300px]' : ''}`}>
        {body}
        {aside}
      </div>
    </Shell>
  )
}

function Section({ n, title, children }: { n: number; title: string; children: ReactNode }) {
  return (
    <fieldset>
      <legend className="mb-5 flex items-baseline gap-3">
        <span className="font-display text-3xl font-semibold leading-none text-honey-500">{n}</span>
        <span className="font-display text-xl font-semibold text-navy-900">{title}</span>
      </legend>
      {children}
    </fieldset>
  )
}
