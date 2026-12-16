import { expect, request, test, type Locator, type Page } from '@playwright/test'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { DEMO_ADMIN, DEMO_OUTBOX } from '../playwright.demo.config'

/**
 * The end-to-end demo, recorded as one continuous video for presenting the product.
 * Every person here is made up (codes DEMO01 to DEMO20); emails go to a local folder and are never sent.
 */

const here = path.dirname(fileURLToPath(import.meta.url))
const VIDEO = path.resolve(here, '../demo-results/APIS-Secret-Santa-2026-demo.webm')
const APPROVER = { email: 'approver.demo@apisindia.com', password: 'Demo-Approver-Video-Only-2026', name: 'Rahul Verma (HR)' }

const NAMES: [string, string, string][] = [
  ['Ananya Sharma', 'Finance', 'Senior Executive'], ['Rohan Mehta', 'Sales', 'Area Manager'], ['Kavya Iyer', 'IT', 'Software Engineer'],
  ['Arjun Nair', 'Operations', 'Executive'], ['Meera Joshi', 'HR', 'HR Executive'], ['Siddharth Rao', 'Marketing', 'Brand Manager'],
  ['Pooja Desai', 'Finance', 'Accountant'], ['Karan Malhotra', 'Sales', 'Sales Executive'], ['Ishita Banerjee', 'Legal', 'Legal Associate'],
  ['Aditya Kulkarni', 'IT', 'System Administrator'], ['Nisha Pillai', 'Admin', 'Admin Officer'], ['Varun Chopra', 'Operations', 'Supply Chain Lead'],
  ['Shreya Menon', 'Marketing', 'Content Lead'], ['Rahul Saxena', 'Finance', 'Finance Manager'], ['Divya Reddy', 'HR', 'Talent Partner'],
  ['Nikhil Bhatt', 'Sales', 'Key Account Manager'], ['Tanvi Kapoor', 'IT', 'QA Engineer'], ['Manish Agarwal', 'Operations', 'Plant Coordinator'],
  ['Riya Sen', 'Legal', 'Company Secretary'], ['Harsh Vardhan', 'Admin', 'Facilities Manager'],
]
const PEOPLE = NAMES.map(([name, dept, role], i) => ({
  code: `DEMO${String(i + 1).padStart(2, '0')}`, name, dept, role, email: `${name.toLowerCase().replace(/\s+/g, '.')}.demo@apisindia.com`,
}))
const STAR = PEOPLE[0]
const HINTS = [
  ['Books, Tea or coffee', 'Reading thrillers, morning walks', 'No scented candles please', 'A Ruskin Bond collection'],
  ['Gadgets', 'Cricket, road trips', 'No chocolate (allergy)', 'Wireless earbuds case'],
  ['Desk plant, Stationery', 'Gardening, sketching', 'No mugs, I have plenty', ''],
  ['Sweets, Surprise me', 'Cooking, old Hindi songs', '', 'A good spice box'],
  ['Home decor', 'Photography, travel', 'Nothing with strong perfume', 'A small photo frame'],
]

const DEPTS = 'Finance, Sales, IT, Operations, HR, Marketing, Legal, Admin'
const day = 86_400_000

// ---------------------------------------------------------------- helpers

function ist(d: Date, dateOnly = false) {
  const s = new Date(d.getTime() + 330 * 60_000).toISOString()
  return dateOnly ? s.slice(0, 10) : s.slice(0, 16)
}
const decode = (eml: string) => eml.replace(/=\r?\n/g, '').replace(/=([0-9A-F]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16)))
const pause = (page: Page, ms: number) => page.waitForTimeout(ms)

// Voice-over: each caption and title card is logged with its time from the start of the recording.
// The Demo video workflow turns the lines into speech (Piper, offline) and lays them under the video.
const NARRATION = path.resolve(here, '../demo-results/narration.json')
let T0 = 0
const LINES: { t: number; text: string }[] = []
// The voice-over is spoken in Hinglish: each English caption maps to the line the voice reads.
const HINGLISH: Record<string, string> = JSON.parse(fs.readFileSync(path.resolve(here, 'narration-hinglish.json'), 'utf8'))
/** Log a line to be spoken now; returns how long to hold the screen so the voice can finish (about 2.6 words a second). */
function speak(text: string, key = text): number {
  const clean = text.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim()
  if (!clean || !T0) return 0
  // key: the script entry to speak, when the caption itself changes from run to run (a drawn name).
  const k = key.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim()
  const spoken = HINGLISH[k]
  // Stop at once, not 15 minutes later in the voice-over step, when a caption has no Hinglish line.
  if (spoken === undefined) throw new Error(`No Hinglish line in narration-hinglish.json for: ${k}`)
  LINES.push({ t: (Date.now() - T0) / 1000, text: k })
  return Math.max(clean.split(' ').length, spoken.split(' ').length) * 390 + 900
}
const sentence = (title: string, text: string) => (text ? `${title.replace(/[.!?:]$/, '')}. ${text}` : title)

/** Waits for the email of this kind sent to this address, and returns its decoded text. */
async function mail(prefix: string, to: string): Promise<string> {
  for (let i = 0; i < 90; i++) {
    if (fs.existsSync(DEMO_OUTBOX)) {
      for (const f of fs.readdirSync(DEMO_OUTBOX).filter((n) => n.startsWith(prefix)).sort().reverse()) {
        const t = decode(fs.readFileSync(path.join(DEMO_OUTBOX, f), 'utf8'))
        if (t.includes(`To: ${to}`)) return t
      }
    }
    await new Promise((r) => setTimeout(r, 1000))
  }
  throw new Error(`No ${prefix} email for ${to}`)
}
const tokenIn = (text: string) => text.match(/token=([A-Za-z0-9_-]+)/)![1]

/** Recording caption (not part of the app): a small card in the bottom-right corner, so the video explains itself even with the sound off. */
async function say(page: Page, title: string, text = '', ms = 3200, key = '') {
  await page.evaluate(([t, s]) => {
    let el = document.getElementById('demo-cap')
    if (!el) { el = document.createElement('div'); el.id = 'demo-cap'; document.body.appendChild(el) }
    el.setAttribute('style', 'position:fixed;right:22px;bottom:22px;z-index:2147483000;width:min(430px,calc(100vw - 44px));background:rgba(7,37,25,.93);color:#fff;padding:12px 18px 13px;border-radius:16px;font:500 15px/1.45 "Inter Variable",Inter,"Segoe UI",sans-serif;box-shadow:0 24px 60px -20px rgba(0,0,0,.65);pointer-events:none;border:1px solid rgba(255,255,255,.14);transition:opacity .3s')
    el.innerHTML = `<div style="font-weight:700;color:#ffd45a;font-size:14px;letter-spacing:.01em;margin-bottom:3px">${t}</div><div>${s}</div>`
  }, [title, text])
  await pause(page, Math.max(ms, speak(sentence(title, text), key || sentence(title, text))))
}
async function hideCaption(page: Page) {
  await page.evaluate(() => document.getElementById('demo-cap')?.remove())
}

/** Full-screen title card in the brand colours. */
async function card(page: Page, kicker: string, title: string, sub: string, ms = 4500, fine = '') {
  await page.evaluate(([k, t, s, f]) => {
    document.getElementById('demo-cap')?.remove()
    const el = document.createElement('div')
    el.id = 'demo-card'
    el.setAttribute('style', 'position:fixed;inset:0;z-index:2147483100;display:grid;place-content:center;text-align:center;color:#fff;background:radial-gradient(1100px 520px at 85% -10%,#1d6b52 0%,transparent 60%),linear-gradient(180deg,#082a20 0%,#0d3b2e 60%,#14523f 100%);font-family:"Inter Variable",Inter,"Segoe UI",sans-serif;opacity:0;transition:opacity .6s')
    el.innerHTML = `<div style="display:inline-block;margin:0 auto;padding:7px 16px;border-radius:999px;background:rgba(255,255,255,.1);border:1px solid rgba(255,255,255,.16);font-size:16px">${k}</div>
      <div style="font-family:'DM Serif Display',Georgia,serif;font-size:84px;line-height:1.05;margin-top:22px">${t}</div>
      <div style="max-width:760px;margin:20px auto 0;font-size:21px;line-height:1.5;color:rgba(255,255,255,.8)">${s}</div>
      ${f ? `<div style="position:fixed;left:0;right:0;bottom:26px;font-size:13px;color:rgba(255,255,255,.55)">${f}</div>` : ''}`
    document.body.appendChild(el)
    requestAnimationFrame(() => { el.style.opacity = '1' })
  }, [kicker, title, sub, fine])
  await pause(page, Math.max(ms, speak(sentence(title, sub))))
  await page.evaluate(() => { const el = document.getElementById('demo-card'); if (el) { el.style.opacity = '0'; setTimeout(() => el.remove(), 600) } })
  await pause(page, 700)
}

/** Shows an email from the outbox the way it arrives, over the current page. */
async function showEmail(page: Page, text: string, title: string, sub: string) {
  const start = text.search(/<!DOCTYPE html>/i)
  const end = text.search(/<\/html>/i)
  if (start < 0 || end < 0) return
  const logo = 'data:image/png;base64,' + fs.readFileSync(path.resolve(here, '../../backend/app/email_templates/apis_logo.png')).toString('base64')
  const html = text.slice(start, end + 7).replace(/cid:apis-logo/g, logo).replace(/cid:gift-image/g, GIFT_PNG_URL ?? '')
  const subject = (text.match(/^Subject: (.*)$/m)?.[1] ?? '').trim()
  const to = (text.match(/^To: (.*)$/m)?.[1] ?? '').trim()
  await page.evaluate(([h, s, t]) => {
    const el = document.createElement('div')
    el.id = 'demo-mail'
    el.setAttribute('style', 'position:fixed;inset:0;z-index:2147482000;background:rgba(7,37,25,.55);backdrop-filter:blur(4px);display:grid;place-items:center;opacity:0;transition:opacity .4s')
    el.innerHTML = `<div style="width:700px;height:86vh;background:#fff;border-radius:18px;overflow:hidden;box-shadow:0 40px 90px -30px rgba(0,0,0,.6);display:flex;flex-direction:column;font-family:'Inter Variable',Inter,'Segoe UI',sans-serif">
      <div style="padding:14px 20px;border-bottom:1px solid #e3e8e5;font-size:14px;color:#10201a;line-height:1.6"><div style="font-weight:700;font-size:16px">${s.replace(/</g, '&lt;')}</div><div style="color:#5b6b64">From: APIS HR Team &nbsp; To: ${t.replace(/</g, '&lt;')}</div></div>
      <iframe id="demo-mail-frame" style="flex:1;border:0;width:100%"></iframe></div>`
    document.body.appendChild(el)
    ;(document.getElementById('demo-mail-frame') as HTMLIFrameElement).srcdoc = h
    requestAnimationFrame(() => { el.style.opacity = '1' })
  }, [html, subject, to])
  await say(page, title, sub, 3500)
  await page.evaluate(() => { const f = document.getElementById('demo-mail-frame') as HTMLIFrameElement; f?.contentWindow?.scrollTo({ top: 500, behavior: 'smooth' }) })
  await pause(page, 2600)
  await page.evaluate(() => document.getElementById('demo-mail')?.remove())
  await hideCaption(page)
}
let GIFT_PNG_URL: string | null = null

/** Visible typing, a little slower than a person. */
async function type(loc: Locator, text: string) {
  await loc.click()
  await loc.fill('')
  await loc.pressSequentially(text, { delay: 45 })
}
async function click(page: Page, loc: Locator, after = 700) {
  await loc.scrollIntoViewIfNeeded()
  await loc.hover()
  await pause(page, 350)
  await loc.click()
  await pause(page, after)
}
async function scroll(page: Page, px: number, ms = 1400) {
  await page.evaluate((y) => window.scrollBy({ top: y, behavior: 'smooth' }), px)
  await pause(page, ms)
}
async function top(page: Page) {
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'smooth' }))
  await pause(page, 700)
}
async function go(page: Page, url: string, settle = 1400) {
  await page.goto(url)
  await page.waitForLoadState('networkidle').catch(() => undefined)
  await pause(page, settle)
}
async function confirmDialog(page: Page, button: string) {
  await click(page, page.getByRole('dialog').getByRole('button', { name: button, exact: true }), 400)
  await expect(page.getByRole('dialog')).toBeHidden()
  await pause(page, 900)
}
async function adminLogin(page: Page, who: { email: string; password: string }) {
  await go(page, '/admin/login', 900)
  await type(page.getByLabel('Work email'), who.email)
  await page.getByLabel('Password').fill(who.password)
  await click(page, page.getByRole('button', { name: 'Sign in', exact: true }), 300)
  await page.waitForURL(/\/admin(?!\/login)/)
  await pause(page, 1600)
}
async function csrf(page: Page) {
  return (await (await page.request.get('/api/v1/auth/me')).json()).csrf_token as string
}

/** A small picture of a wrapped present, drawn in the browser, used as a gift idea photo. */
async function giftPicture(page: Page) {
  const url = await page.evaluate(() => {
    const c = document.createElement('canvas'); c.width = 480; c.height = 360
    const x = c.getContext('2d')!
    const bg = x.createLinearGradient(0, 0, 0, 360); bg.addColorStop(0, '#f5f8f6'); bg.addColorStop(1, '#e3e8e5')
    x.fillStyle = bg; x.fillRect(0, 0, 480, 360)
    x.fillStyle = '#1d6b52'; x.fillRect(140, 140, 200, 170)
    x.fillStyle = '#c8102e'; x.fillRect(228, 140, 24, 170); x.fillRect(140, 210, 200, 22)
    x.fillStyle = '#14523f'; x.fillRect(128, 112, 224, 36)
    x.fillStyle = '#a50d26'; x.fillRect(228, 112, 24, 36)
    x.strokeStyle = '#c8102e'; x.lineWidth = 12; x.lineCap = 'round'
    x.beginPath(); x.ellipse(205, 96, 34, 18, -0.4, 0, Math.PI * 2); x.stroke()
    x.beginPath(); x.ellipse(275, 96, 34, 18, 0.4, 0, Math.PI * 2); x.stroke()
    x.fillStyle = '#10201a'; x.font = '600 22px sans-serif'; x.textAlign = 'center'; x.fillText('A good book, wrapped', 240, 345)
    return c.toDataURL('image/png')
  })
  GIFT_PNG_URL = url
  return Buffer.from(url.split(',')[1], 'base64')
}

// ---------------------------------------------------------------- the demo

test.beforeAll(() => fs.rmSync(DEMO_OUTBOX, { recursive: true, force: true }))

test('APIS Secret Santa 2026: end-to-end demo', async ({ browser }) => {
  const ctx = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    recordVideo: { dir: path.resolve(here, '../demo-results/raw'), size: { width: 1440, height: 900 } },
  })
  // A visible mouse pointer that glides to each click and pulses when it presses.
  await ctx.addInitScript(() => {
    window.addEventListener('DOMContentLoaded', () => {
      const dot = document.createElement('div')
      dot.setAttribute('style', 'position:fixed;left:-40px;top:-40px;width:22px;height:22px;margin:-11px 0 0 -11px;border-radius:50%;background:rgba(200,16,46,.28);border:2px solid #c8102e;z-index:2147483600;pointer-events:none;transition:left .35s cubic-bezier(.2,.8,.2,1),top .35s cubic-bezier(.2,.8,.2,1),transform .15s')
      document.body.appendChild(dot)
      document.addEventListener('mousemove', (e) => { dot.style.left = `${e.clientX}px`; dot.style.top = `${e.clientY}px` }, true)
      document.addEventListener('mousedown', () => { dot.style.transform = 'scale(.7)' }, true)
      document.addEventListener('mouseup', () => { dot.style.transform = 'scale(1)' }, true)
    })
  })
  const page = await ctx.newPage()
  T0 = Date.now() // the recording starts with the page
  const api = await request.newContext({ baseURL: 'http://localhost:8765' })
  const now = new Date()

  // ------------------------------------------------------------ opening
  await go(page, '/admin/login', 600)
  await card(page, 'APIS India Limited, Head Office', 'Secret Santa 2026', 'An end-to-end walkthrough: HR sets up the event, 20 colleagues join, the draw runs fairly, and everyone opens their Golden Gift. All people in this demo are made up.', 6500)

  // ------------------------------------------------------------ 1. HR signs in
  await say(page, 'HR portal', 'HR signs in with their work email. Five wrong attempts lock the account for 15 minutes.', 2400)
  await adminLogin(page, DEMO_ADMIN)
  await say(page, 'First sign-in', 'A short checklist shows exactly what is needed, and Buzzy gives a three-step tour of the portal.', 3400)
  for (const b of ['Next', 'Next', 'Got it']) {
    await pause(page, 1900)
    await click(page, page.getByRole('dialog').getByRole('button', { name: b, exact: true }), 500)
  }

  // ------------------------------------------------------------ 2. Event settings
  await go(page, '/admin/event')
  await say(page, 'Event settings', 'HR enters the dates, budget and venue once. Every later step runs from these.', 2600)
  await page.getByLabel('Gift exchange date').fill(ist(new Date(now.getTime() + 10 * day), true))
  await page.getByLabel('Registration opens (IST)').fill(ist(new Date(now.getTime() - day)))
  await page.getByLabel('Registration closes (IST)').fill(ist(new Date(now.getTime() + 2 * day)))
  await page.getByLabel('Assignments emailed at (IST)').fill(ist(new Date(now.getTime() + 3 * day)))
  await type(page.getByLabel('Gift budget'), 'Rs 300 to Rs 500')
  await type(page.getByLabel('Venue'), 'Board room, 4th floor')
  await page.getByLabel('Department choices').fill(DEPTS)
  await pause(page, 600)
  await click(page, page.getByRole('button', { name: 'Create event' }), 1200)
  await expect(page.getByText('Event created.')).toBeVisible()
  for (const action of ['Approve event', 'Open registration']) {
    await click(page, page.getByRole('button', { name: action, exact: true }), 900)
    await confirmDialog(page, action)
  }
  await expect(page.getByRole('heading', { name: 'Share with employees' })).toBeVisible()
  await page.getByRole('heading', { name: 'Share with employees' }).scrollIntoViewIfNeeded()
  await say(page, 'Registration is open', 'HR gets a ready-made announcement, the registration link and a QR code to share.', 3800)
  await scroll(page, 700)
  await say(page, 'Automation', 'Registration opening and closing, the match emails and reminders can all run on their dates by themselves.', 3800)
  await go(page, '/admin/poster', 1600)
  await say(page, 'Printable poster', 'An A4 poster with the QR code for the notice board, generated from the event details.', 3600)

  // ------------------------------------------------------------ 3. Employee master
  const csv = ['Sr. no.,Employee Code,Employee Name,Department ,Designation,Category,Cadre,Grade,Email Id',
    ...PEOPLE.map((p, i) => `${i + 1},${p.code},${p.name},${p.dept},${p.role},HO,O,O5,${p.email}`)].join('\n')
  await go(page, '/admin/employees')
  await say(page, 'Employee master', 'HR uploads the Head Office manpower list in its usual Excel or CSV layout.', 2600)
  await page.locator('input[type=file]').setInputFiles({ name: 'HO manpower list.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) })
  const preview = page.getByRole('dialog')
  await expect(preview.getByText('Nothing is saved yet.')).toBeVisible()
  await say(page, 'Preview before saving', 'Nothing is saved until HR checks the preview: new people, changes and missing emails are listed.', 3800)
  await click(page, preview.getByRole('button', { name: 'Import 20 employees' }), 1500)
  await expect(page.getByText(/Import saved: 20 added/)).toBeVisible()
  await say(page, '20 employees imported', 'These are the people who can join. Registration checks every employee ID against this list.', 3600)

  // ------------------------------------------------------------ 4. Employee joins
  await go(page, '/', 2200)
  await say(page, 'What employees see', 'The welcome page, opened from the email or the QR code. The countdown runs to the gift exchange.', 4200)
  await scroll(page, 760, 1800)
  await say(page, 'How it works', 'Four steps from now to Christmas, and the house rules, in plain words.', 3400)
  await scroll(page, 760, 2000)
  await top(page)
  await click(page, page.getByRole('link', { name: 'Join Secret Santa' }).first(), 1600)

  await say(page, `Meet ${STAR.name}`, 'She joins in four short steps. First, her employee ID. A wrong ID is caught straight away.', 2800)
  await type(page.getByLabel('Employee ID'), 'HO9999')
  await click(page, page.getByRole('button', { name: 'Find me' }), 1800)
  await type(page.getByLabel('Employee ID'), STAR.code)
  await click(page, page.getByRole('button', { name: 'Find me' }), 1200)
  await expect(page.getByText(STAR.name.split(' ')[0], { exact: true })).toBeVisible()
  await say(page, 'Is this you?', 'Only her first name and a partly hidden email are shown, so nobody can look up colleagues by ID.', 3400)
  await click(page, page.getByRole('button', { name: 'Yes, that is me' }), 1200)
  await say(page, 'Gift hints', 'Only her Secret Santa will see these. Quick picks make it fast.', 2200)
  await click(page, page.getByRole('button', { name: 'Books' }), 300)
  await click(page, page.getByRole('button', { name: 'Tea or coffee' }), 300)
  await type(page.getByLabel('Hobbies and interests'), 'Reading thrillers, morning walks')
  await type(page.getByLabel('Please avoid'), 'No scented candles please')
  await type(page.getByLabel('Gift idea link 1'), 'amazon.in/s?k=ruskin+bond+collection')
  await page.getByText('Link to amazon.in').scrollIntoViewIfNeeded()
  await say(page, 'Gift idea links', 'Up to three shop links. The site checks each one as she types; nothing is fetched from the shop.', 3000)
  await page.getByLabel('Photo of a gift idea').setInputFiles({ name: 'gift-idea.png', mimeType: 'image/png', buffer: await giftPicture(page) })
  await expect(page.getByText('Looks good.')).toBeVisible()
  await page.getByText('Looks good.').scrollIntoViewIfNeeded()
  await say(page, 'A picture helps', 'She adds a photo of a gift idea. It travels with her match email.', 2800)
  await click(page, page.getByRole('button', { name: 'Next', exact: true }), 1000)
  await say(page, 'The rules', 'A few promises that keep it fun: keep it secret, stay in budget, be kind.', 2800)
  await click(page, page.getByRole('checkbox'), 600)
  await click(page, page.getByRole('button', { name: 'Count me in' }), 600)
  await expect(page.getByRole('heading', { name: /Nearly there/ })).toBeVisible()
  await say(page, 'Registered', 'One last step: she confirms her email, so only real colleagues enter the draw.', 4200)

  await showEmail(page, await mail('registration_received_', STAR.email), 'The confirmation email', 'It arrives within a minute, in the same look as the site.')
  const starConfirm = tokenIn(await mail('registration_received_', STAR.email))
  await go(page, `/confirm?token=${starConfirm}`, 2500)
  await say(page, 'Confirmed', 'One click from the email. She is in the draw.', 3000)
  await click(page, page.getByRole('link', { name: 'Open my Secret Santa page' }), 1800)
  await expect(page.getByRole('heading', { name: 'The waiting room' })).toBeVisible()
  await say(page, 'Her own page', 'Only she can see it: her progress, a countdown to the draw, and her gift hints, which she can still edit.', 4200)
  await scroll(page, 650, 1800)
  await top(page)

  // ------------------------------------------------------------ 5. Nineteen colleagues join
  for (const [i, p] of PEOPLE.slice(1).entries()) {
    const h = HINTS[i % HINTS.length]
    const r = await api.post('/api/v1/public/register', {
      data: { employee_code: p.code, consent: true, website: '', gift_image: null, gift_preference: h[0], interests: h[1], avoid: h[2], wishlist: h[3], email: null, name: null, department: null },
    })
    expect(r.ok(), await r.text()).toBeTruthy()
  }
  await go(page, '/admin', 2400)
  await say(page, '19 more colleagues join', 'Sign-ups appear on the HR dashboard as they happen, with participation by department.', 4400)
  await scroll(page, 520, 2000)
  await say(page, 'Live numbers', 'Eligible, registered, waiting, and email delivery at a glance.', 3200)
  await top(page)

  for (const p of PEOPLE.slice(1)) {
    const r = await api.post('/api/v1/public/confirm', { data: { token: tokenIn(await mail('registration_received_', p.email)) } })
    expect(r.ok(), await r.text()).toBeTruthy()
  }
  await go(page, '/admin/registrations', 1800)
  await say(page, 'Registrations', 'All 20 colleagues have confirmed. HR can search, filter and export the list.', 3600)
  await click(page, page.getByRole('row', { name: new RegExp(STAR.name) }).getByRole('button', { name: /Open/ }), 1400)
  await say(page, 'Every detail in one place', 'Her hints and gift photo, exactly as her Secret Santa will see them.', 3800)
  await page.keyboard.press('Escape')
  await pause(page, 600)

  // ------------------------------------------------------------ 6. Communication and readiness
  await go(page, '/admin/emails', 1800)
  await say(page, 'Email automailer', 'Every email is queued, sent once, and logged. Failures can be retried with one click.', 4000)
  await go(page, '/admin/announcements')
  await type(page.getByLabel('Headline'), 'Gift desk opens on 22 December at reception')
  await click(page, page.getByRole('button', { name: 'Publish' }), 1200)
  await say(page, 'Announcements', 'News from HR appears on every employee page straight away.', 3000)
  await go(page, '/admin/readiness', 1800)
  await say(page, 'Event readiness', 'A shared checklist for the HR team: venue, gift desk, approvals, with owners and due dates.', 3800)
  const firstTask = page.getByRole('checkbox').first()
  if (await firstTask.isEnabled()) await click(page, firstTask, 1200)

  // ------------------------------------------------------------ 7. The draw
  await go(page, '/admin/event')
  await click(page, page.getByRole('button', { name: 'Close registration', exact: true }), 900)
  await confirmDialog(page, 'Close registration')
  await say(page, 'Registration closed', 'Big steps get a stamp, and a toast with Undo in case it was a slip. On the closing date this happens by itself.', 3600)
  await go(page, '/admin/participants', 1600)
  await say(page, 'Participant approval', 'HR checks the final list before the draw: who is in, who is not, and why.', 3400)
  await click(page, page.getByRole('button', { name: 'Approve participants' }), 900)
  await confirmDialog(page, 'Approve participants')

  await go(page, '/admin/assignments', 1600)
  await say(page, '"Do not pair" rules', 'HR can keep two people apart, for example family members or a manager and their team member.', 3400)
  const label = (p: typeof PEOPLE[number]) => `${p.name} (${p.code}, ${p.dept})`
  await page.getByLabel('First person').selectOption({ label: label(PEOPLE[13]) })
  await pause(page, 500)
  await page.getByLabel('Second person').selectOption({ label: label(PEOPLE[6]) })
  await type(page.getByLabel('Reason (optional)'), 'Reports to her directly')
  await click(page, page.getByRole('button', { name: 'Add rule' }), 1400)
  await expect(page.getByText('Rule added.')).toBeVisible()
  await click(page, page.getByRole('button', { name: 'Generate', exact: true }), 900)
  await confirmDialog(page, 'Generate')
  await expect(page.getByText('Mapping is valid.')).toBeVisible()
  await say(page, 'A fair, random draw', 'One single loop through everyone: nobody gets themselves, nobody is left out, and every rule is checked.', 4600)

  await click(page, page.getByRole('button', { name: 'Approve', exact: true }), 700)
  await click(page, page.getByRole('dialog').getByRole('button', { name: 'Approve', exact: true }), 900)
  await expect(page.getByRole('dialog').getByText(/different HR admin/)).toBeVisible()
  await say(page, 'Four-eyes check', 'The person who ran the draw cannot approve it. A second HR admin has to.', 3800)
  await click(page, page.getByRole('dialog').getByRole('button', { name: 'Cancel', exact: true }), 600)

  const created = await page.request.post('/api/v1/admin-users', {
    headers: { 'x-csrf-token': await csrf(page) },
    data: { email: APPROVER.email, name: APPROVER.name, role: 'hr_admin', password: APPROVER.password, can_view_assignments: false },
  })
  expect(created.ok(), await created.text()).toBeTruthy()
  await go(page, '/admin/users', 1600)
  await say(page, 'HR users and roles', 'Super admin, HR admin and read-only roles. Only named people may ever open the full mapping.', 3800)
  await click(page, page.getByRole('button', { name: 'Sign out', exact: true }), 900)
  await say(page, 'The second HR admin signs in', `${APPROVER.name} reviews the draw without seeing who has whom.`, 2000)
  await adminLogin(page, APPROVER)
  await go(page, '/admin/assignments', 1500)
  await click(page, page.getByRole('button', { name: 'Approve', exact: true }), 800)
  await confirmDialog(page, 'Approve')
  await say(page, 'Approved', 'The draw is approved by a different person, and both actions are in the audit log.', 3000)
  await click(page, page.getByRole('button', { name: 'Sign out', exact: true }), 900)
  await adminLogin(page, DEMO_ADMIN)
  await go(page, '/admin/assignments', 1500)
  await click(page, page.getByRole('button', { name: 'Release', exact: true }), 900)
  await confirmDialog(page, 'Release now')
  await expect(page.getByText(/Released\. 20 emails queued\./)).toBeVisible()
  await say(page, 'Released', 'Each of the 20 colleagues gets one private email naming the person they are buying for.', 4000)
  await go(page, '/admin/chat', 1400)
  await click(page, page.getByRole('button', { name: 'Turn chat on', exact: true }), 1200)
  await say(page, 'Anonymous Santa chat', 'HR can switch on a chat between each Santa and their colleague. Names stay hidden, and HR can remove reported messages.', 3600)

  // ------------------------------------------------------------ 8. The Golden Gift
  const starMatch = await mail('assignment_', STAR.email)
  await showEmail(page, starMatch, 'The match email', 'Personal, with the colleague\'s hints and photo, and a button to open the Golden Gift.')
  await go(page, `/santa/open?token=${tokenIn(starMatch)}`, 300)
  await expect(page.getByRole('heading', { name: 'Special delivery!' })).toBeVisible()
  await page.getByRole('heading', { name: 'Special delivery!' }).scrollIntoViewIfNeeded()
  await say(page, 'Special delivery', 'Buzzy flies in with a sealed envelope, which turns into the Golden Gift.', 2400)
  await expect(page.getByRole('heading', { name: 'Your Golden Gift' })).toBeVisible()
  await page.getByRole('heading', { name: 'Your Golden Gift' }).scrollIntoViewIfNeeded()
  await say(page, 'The Golden Gift', `${STAR.name.split(' ')[0]} opens her page. Her match is wrapped until she taps it.`, 3400)
  await hideCaption(page)
  await click(page, page.getByRole('button', { name: 'Open my Golden Gift' }), 3200)
  await expect(page.getByText('You are the Secret Santa for')).toBeVisible()
  const recipient = (await page.getByRole('heading', { level: 2 }).first().textContent())?.trim() ?? ''
  await page.getByText('You are the Secret Santa for').scrollIntoViewIfNeeded()
  await say(page, `She is buying for ${recipient}`, 'With their hints, the things to avoid, and the budget. Only she can see this.', 4600,
    sentence('She is buying for the person named here', 'With their hints, the things to avoid, and the budget. Only she can see this.'))
  await click(page, page.getByRole('button', { name: 'My gift is ready' }), 2000)
  await say(page, 'Gift ready', 'One tap tells HR her gift is bought, and the little box wraps itself with a ribbon.', 3200)
  const chatBox = page.getByLabel('Message', { exact: true })
  await chatBox.scrollIntoViewIfNeeded()
  await say(page, 'Ask without giving yourself away', 'She asks her colleague a question. The message shows the moment she taps Send.', 2400)
  await type(chatBox, 'Hi! Paperback or hardcover for your books?')
  await click(page, page.getByRole('button', { name: 'Send', exact: true }), 1800)
  await say(page, 'Sent', 'Her colleague sees it as from "Your Secret Santa". Nobody sees her name.', 3000)

  // ------------------------------------------------------------ 9. Gift desk and a late withdrawal
  await go(page, '/admin/gifts', 1800)
  await say(page, 'Gift register', 'HR tracks every gift: ready, and received at the desk.', 3000)
  for (let i = 0; i < 6; i++) {
    const b = page.getByRole('button', { name: 'Mark received' }).first()
    if (!(await b.count())) break
    await click(page, b, 500)
  }
  await say(page, 'Gifts arriving', 'Each tick records who handed in their gift and when.', 2800)
  const leaver = PEOPLE.find((p) => p !== STAR && p.name !== recipient && p !== PEOPLE[13] && p !== PEOPLE[6])!
  await click(page, page.getByRole('row', { name: new RegExp(leaver.name) }).getByRole('button', { name: 'Remove from draw' }), 900)
  await type(page.getByRole('dialog').getByLabel('Reason'), 'On leave until January, cannot attend')
  await say(page, 'Someone drops out after the draw', 'Only the one colleague affected gets a new match and a new email. Everyone else keeps theirs.', 3400)
  await click(page, page.getByRole('dialog').getByRole('button', { name: 'Remove from draw', exact: true }), 2200)
  await say(page, 'Re-matched', 'The draw is repaired in seconds, and the change is written to the audit log.', 3400)

  // ------------------------------------------------------------ 10. Gift exchange day and the reveal
  const events = await (await page.request.get('/api/v1/events')).json()
  const upd = await page.request.put(`/api/v1/events/${events[0].id}`, { headers: { 'x-csrf-token': await csrf(page) }, data: { event_date: ist(new Date(), true), event_time: '4:00 pm' } })
  expect(upd.ok(), await upd.text()).toBeTruthy()
  await card(page, 'Fast forward', 'Gift exchange day', 'The demo now jumps to the day of the exchange.', 3200)
  await go(page, '/santa', 2600)
  await expect(page.getByRole('heading', { name: /Today is the day/ })).toBeVisible()
  await page.getByRole('heading', { name: /Today is the day/ }).scrollIntoViewIfNeeded()
  await say(page, 'Today is the day', 'Her page turns into the event-day page: when, where, and a checklist so nobody is left without a gift. The snow is at its heaviest.', 4600)
  await page.getByText(/gifts are in/).scrollIntoViewIfNeeded()
  await say(page, 'The gift desk', 'Everyone sees how many gifts have reached the desk. Counts only, never names, and a nudge for late Santas.', 3800)

  await go(page, '/admin/gifts', 1400)
  await click(page, page.getByRole('button', { name: 'Reveal Secret Santas' }), 900)
  await say(page, 'The big reveal', 'After the exchange HR opens the reveal. Each person sees only their own Santa, and only when they tap.', 3000)
  await confirmDialog(page, 'Reveal Secret Santas')
  await go(page, '/santa', 2200)
  await page.getByRole('heading', { name: 'Who was your Secret Santa?' }).scrollIntoViewIfNeeded()
  await pause(page, 1200)
  await click(page, page.getByRole('button', { name: 'Reveal my Secret Santa' }), 2600)
  await expect(page.getByText('Your Secret Santa was')).toBeVisible()
  await say(page, 'Mystery solved', 'Time to say thank you.', 3600)

  // ------------------------------------------------------------ 11. Wrap-up and feedback
  await go(page, '/admin/event', 1200)
  await click(page, page.getByRole('button', { name: 'Mark event completed', exact: true }), 900)
  await confirmDialog(page, 'Mark event completed')
  await pause(page, 1600)
  await go(page, '/santa', 2200)
  const fb = page.getByRole('heading', { name: 'How was it?' })
  if (await fb.count()) {
    await fb.scrollIntoViewIfNeeded()
    await say(page, 'Feedback', 'Two minutes of feedback helps HR plan next year.', 2400)
    await click(page, page.getByRole('radio', { name: '5 of 5' }), 500)
    for (let i = 0; i < 3; i++) await click(page, page.getByRole('button', { name: 'Yes', exact: true }).nth(i), 300)
    await type(page.getByLabel('Anything we should do differently?'), 'Loved the Golden Gift. Can we do it again next year?')
    await click(page, page.getByRole('button', { name: 'Send feedback' }), 2400)
    await go(page, '/admin/feedback', 1800)
    await say(page, 'Feedback for HR', 'Ratings and comments in one place, ready for the year-end report.', 3600)
  }
  await go(page, '/admin/audit', 1800)
  await say(page, 'Audit log', 'Every sensitive action is recorded: who, what and when. Nobody can quietly look at the mapping.', 4000)
  await go(page, '/admin', 2600)
  await say(page, 'The whole event, end to end', 'From setup to feedback, in one place, with every email handled for HR.', 4200)
  await card(page, 'Thank you', 'Secret Santa 2026', 'APIS India Limited, Head Office. Organised by the HR team.', 5500,
    'Voice-over: Piper text to speech, Hindi voice priyamvada (CC BY-NC-SA 4.0). For internal APIS use only. All people shown are made up.')

  fs.writeFileSync(NARRATION, JSON.stringify(LINES, null, 1))
  const video = page.video()
  await ctx.close()
  await api.dispose()
  if (video) await video.saveAs(VIDEO)
})
