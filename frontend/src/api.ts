// Thin fetch wrapper: same-origin cookies, CSRF header on writes, JSON errors.

let csrfToken: string | null = null

export function setCsrf(token: string | null) {
  csrfToken = token
}

export class ApiError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

function errorMessage(body: unknown, status: number): string {
  if (body && typeof body === 'object' && 'detail' in body) {
    const d = (body as { detail: unknown }).detail
    if (typeof d === 'string') return d
    if (Array.isArray(d)) {
      return d
        .map((e) => (e && typeof e === 'object' && 'msg' in e ? String((e as { msg: unknown }).msg) : String(e)))
        .join('; ')
    }
  }
  return `Request failed (${status})`
}

export async function api<T = unknown>(path: string, options: { method?: string; body?: unknown; form?: FormData } = {}): Promise<T> {
  const method = options.method ?? (options.body !== undefined || options.form ? 'POST' : 'GET')
  const headers: Record<string, string> = {}
  if (method !== 'GET' && csrfToken) headers['x-csrf-token'] = csrfToken
  let body: BodyInit | undefined
  if (options.form) body = options.form
  else if (options.body !== undefined) {
    headers['content-type'] = 'application/json'
    body = JSON.stringify(options.body)
  }
  const res = await fetch(`/api/v1${path}`, { method, headers, body, credentials: 'same-origin' })
  const isJson = res.headers.get('content-type')?.includes('application/json')
  const data = isJson ? await res.json() : null
  if (!res.ok) throw new ApiError(res.status, errorMessage(data, res.status))
  return data as T
}

export async function download(path: string) {
  const res = await fetch(`/api/v1${path}`, { credentials: 'same-origin' })
  if (!res.ok) {
    const data = await res.json().catch(() => null)
    throw new ApiError(res.status, errorMessage(data, res.status))
  }
  const blob = await res.blob()
  const cd = res.headers.get('content-disposition') ?? ''
  const name = /filename="([^"]+)"/.exec(cd)?.[1] ?? 'download.xlsx'
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

const IST: Intl.DateTimeFormatOptions = { timeZone: 'Asia/Kolkata' }

export function fmtDateTime(v?: string | null) {
  if (!v) return '-'
  const d = new Date(v.endsWith('Z') || /[+-]\d\d:\d\d$/.test(v) ? v : v + 'Z')
  return d.toLocaleString('en-IN', { ...IST, day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
}

export function fmtDate(v?: string | null) {
  if (!v) return '-'
  const d = new Date(v.length === 10 ? v + 'T00:00:00+05:30' : v)
  return d.toLocaleDateString('en-IN', { ...IST, day: 'numeric', month: 'long', year: 'numeric' })
}

// datetime-local <-> ISO in IST
export function toLocalInput(v?: string | null) {
  if (!v) return ''
  const d = new Date(v.endsWith('Z') || /[+-]\d\d:\d\d$/.test(v) ? v : v + 'Z')
  const ist = new Date(d.getTime() + 330 * 60000)
  return ist.toISOString().slice(0, 16)
}

export function fromLocalInput(v: string) {
  return v ? `${v}:00+05:30` : null
}

/** Today's date in India (YYYY-MM-DD), whatever the device's own time zone. */
export function istToday() {
  return new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10)
}

/**
 * The moment of the gift exchange in IST: the event date plus the exchange time when HR has set one
 * that reads like "4:00 pm" or "16:00", otherwise the start of that day.
 */
export function exchangeAt(date: string | null | undefined, time?: string | null): string | null {
  if (!date) return null
  const m = (time ?? '').trim().toLowerCase().match(/^(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm)?$/)
  let hh = 0, mm = 0
  if (m) {
    hh = Number(m[1]); mm = Number(m[2] ?? 0)
    if (m[3] === 'pm' && hh < 12) hh += 12
    if (m[3] === 'am' && hh === 12) hh = 0
    if (hh > 23 || mm > 59) { hh = 0; mm = 0 }
  }
  return `${date}T${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}:00+05:30`
}
