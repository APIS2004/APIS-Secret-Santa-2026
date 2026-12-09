import { expect, test, type Page } from '@playwright/test'
import fs from 'node:fs'
import path from 'node:path'
import { E2E_ADMIN, OUTBOX } from '../playwright.config'

/** The whole Secret Santa journey, clicked through the real UI. */

const PEOPLE = [
  { code: 'E2E101', name: 'Asha Rao', email: 'asha.e2e@apisindia.com', dept: 'Finance' },
  { code: 'E2E102', name: 'Vikram Singh', email: 'vikram.e2e@apisindia.com', dept: 'Sales' },
  { code: 'E2E103', name: 'Neha Gupta', email: 'neha.e2e@apisindia.com', dept: 'IT' },
]

const shot = (page: Page, name: string) => page.screenshot({ path: `test-results/screens/${name}.png`, fullPage: true })

function ist(d: Date, dateOnly = false) {
  const s = new Date(d.getTime() + 330 * 60_000).toISOString()
  return dateOnly ? s.slice(0, 10) : s.slice(0, 16)
}

function decode(eml: string) {
  return eml.replace(/=\r?\n/g, '').replace(/=([0-9A-F]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16)))
}

/** Waits for an outbox email whose file name starts with prefix and returns its decoded text. */
async function mail(prefix: string): Promise<string> {
  for (let i = 0; i < 60; i++) {
    const f = fs.existsSync(OUTBOX) ? fs.readdirSync(OUTBOX).filter((n) => n.startsWith(prefix)).sort().pop() : undefined
    if (f) return decode(fs.readFileSync(path.join(OUTBOX, f), 'utf8'))
    await new Promise((r) => setTimeout(r, 1000))
  }
  throw new Error(`No email ${prefix}*`)
}
const tokenIn = (text: string) => {
  const m = text.match(/token=([A-Za-z0-9_-]+)/)
  if (!m) throw new Error('No link in email')
  return m[1]
}

async function confirmDialog(page: Page, button: string) {
  await page.getByRole('dialog').getByRole('button', { name: button, exact: true }).click()
  await expect(page.getByRole('dialog')).toBeHidden()
}

test.beforeAll(() => fs.rmSync(OUTBOX, { recursive: true, force: true }))

test('HR sets up, employees register and confirm, assignments reach everyone', async ({ page, browser }) => {
  const now = new Date()
  const day = 86_400_000

  // HR signs in.
  await page.goto('/admin/login')
  await page.getByLabel('Work email').fill(E2E_ADMIN.email)
  await page.getByLabel('Password').fill(E2E_ADMIN.password)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.getByRole('heading', { name: 'Get Secret Santa running' })).toBeVisible()
  await shot(page, '01-dashboard-welcome')

  // Creates the event.
  await page.goto('/admin/event')
  await page.getByLabel('Gift exchange date').fill(ist(new Date(now.getTime() + 10 * day), true))
  await page.getByLabel('Registration opens (IST)').fill(ist(new Date(now.getTime() - day)))
  await page.getByLabel('Registration closes (IST)').fill(ist(new Date(now.getTime() + 2 * day)))
  await page.getByLabel('Assignments emailed at (IST)').fill(ist(new Date(now.getTime() + 3 * day)))
  await page.getByLabel('Gift budget').fill('Rs 300 to Rs 500')
  await page.getByLabel('Venue').fill('Board room, 4th floor')
  await page.getByLabel('Department choices').fill('Finance, Sales, IT, HR')
  await page.getByRole('button', { name: 'Create event' }).click()
  await expect(page.getByText('Event created.')).toBeVisible()

  for (const action of ['Approve event', 'Open registration']) {
    await page.getByRole('button', { name: action, exact: true }).click()
    await confirmDialog(page, action)
  }
  await expect(page.getByRole('heading', { name: 'Share with employees' })).toBeVisible()
  await expect(page.getByAltText('QR code for the registration form')).toBeVisible()
  await shot(page, '02-event-settings')

  // Employees register through the shared link.
  for (const p of PEOPLE) {
    const ctx = await browser.newContext()
    const e = await ctx.newPage()
    await e.goto('/register')
    await e.getByLabel('Employee ID').fill(p.code)
    await e.getByLabel('Full name').fill(p.name)
    await e.getByLabel('Work email').fill(p.email)
    await e.getByLabel('Department').selectOption(p.dept)
    await e.getByRole('button', { name: 'Books' }).click()
    await e.getByLabel('Please avoid').fill('No chocolate please')
    await e.getByRole('checkbox').check()
    if (p === PEOPLE[0]) await shot(e, '03-register-form')
    await e.getByRole('button', { name: 'Register', exact: true }).click()
    await expect(e.getByRole('heading', { name: "You're on the list" })).toBeVisible()
    if (p === PEOPLE[0]) await shot(e, '04-register-done')
    await ctx.close()
  }

  // Registering twice does not create a duplicate.
  const dup = await browser.newPage()
  await dup.goto('/register')
  await dup.getByLabel('Employee ID').fill(PEOPLE[0].code.toLowerCase())
  await dup.getByLabel('Full name').fill(PEOPLE[0].name)
  await dup.getByLabel('Work email').fill(PEOPLE[0].email.toUpperCase())
  await dup.getByLabel('Department').selectOption(PEOPLE[0].dept)
  await dup.getByRole('checkbox').check()
  await dup.getByRole('button', { name: 'Register', exact: true }).click()
  await expect(dup.getByRole('heading', { name: 'Check your inbox' })).toBeVisible()
  await dup.close()

  // HR sees everyone live, waiting for confirmation.
  await page.goto('/admin/registrations')
  for (const p of PEOPLE) await expect(page.getByRole('cell', { name: p.name })).toBeVisible()
  await expect(page.getByText('Waiting')).toHaveCount(3)
  await shot(page, '05-registrations')

  // Each employee confirms from their email.
  for (const p of PEOPLE) {
    const text = await mail(`registration_received_`)
    expect(text).toContain('Confirm my registration')
    const files = fs.readdirSync(OUTBOX).filter((n) => n.startsWith('registration_received_'))
    const own = files.map((f) => decode(fs.readFileSync(path.join(OUTBOX, f), 'utf8'))).find((t) => t.includes(`To: ${p.email}`))
    expect(own, `confirmation email for ${p.email}`).toBeTruthy()
    const ctx = await browser.newContext()
    const e = await ctx.newPage()
    await e.goto(`/join?token=${tokenIn(own!)}`)
    await expect(e.getByText('Your registration is confirmed')).toBeVisible()
    if (p === PEOPLE[0]) await shot(e, '06-my-page-confirmed')
    await ctx.close()
  }
  await page.reload()
  await expect(page.getByText('Confirmed', { exact: true })).toHaveCount(3)

  // HR closes registration and runs the draw.
  await page.goto('/admin/event')
  await page.getByRole('button', { name: 'Close registration', exact: true }).click()
  await confirmDialog(page, 'Close registration')
  await page.goto('/admin/participants')
  await page.getByRole('button', { name: 'Approve participants' }).click()
  await confirmDialog(page, 'Approve participants')
  await page.goto('/admin/assignments')
  await page.getByRole('button', { name: 'Generate', exact: true }).click()
  await confirmDialog(page, 'Generate')
  await expect(page.getByText('Mapping is valid.')).toBeVisible()
  await page.getByRole('button', { name: 'Approve', exact: true }).click()
  await confirmDialog(page, 'Approve')
  await page.getByRole('button', { name: 'Release', exact: true }).click()
  await confirmDialog(page, 'Release now')
  await expect(page.getByText(/Released\. 3 emails queued\./)).toBeVisible()
  await shot(page, '07-assignments-released')

  // Every participant gets exactly one assignment email naming someone else, with their hints.
  const recipients = new Set<string>()
  for (const p of PEOPLE) {
    let text = ''
    for (let i = 0; i < 30 && !text; i++) {
      const f = fs.readdirSync(OUTBOX).filter((n) => n.startsWith('assignment_'))
        .map((n) => decode(fs.readFileSync(path.join(OUTBOX, n), 'utf8'))).find((t) => t.includes(`To: ${p.email}`))
      if (f) text = f
      else await new Promise((r) => setTimeout(r, 1000))
    }
    expect(text, `assignment email for ${p.email}`).toBeTruthy()
    const other = PEOPLE.find((q) => q !== p && text.includes(q.name))
    expect(other, `${p.name} is matched with a colleague`).toBeTruthy()
    expect(text).toContain('No chocolate please')
    recipients.add(other!.name)
  }
  expect(recipients.size).toBe(3)

  // An employee asks for a sign-in link and reveals their match.
  const ctx = await browser.newContext()
  const e = await ctx.newPage()
  await e.goto('/')
  await e.getByLabel('Official email').fill(PEOPLE[1].email)
  await e.getByRole('button', { name: 'Email me a link' }).click()
  await expect(e.getByText(/link/i).first()).toBeVisible()
  let login = ''
  for (let i = 0; i < 30 && !login; i++) {
    const f = fs.readdirSync(OUTBOX).filter((n) => n.startsWith('login_link_'))
      .map((n) => decode(fs.readFileSync(path.join(OUTBOX, n), 'utf8'))).find((t) => t.includes(`To: ${PEOPLE[1].email}`))
    if (f) login = f
    else await new Promise((r) => setTimeout(r, 1000))
  }
  await e.goto(`/join?token=${tokenIn(login)}`)
  await expect(e.getByRole('heading', { name: 'Your Secret Santa match' })).toBeVisible()
  await e.getByRole('button', { name: 'Show my match' }).click()
  await expect(e.getByRole('button', { name: /You are buying for/ })).toBeVisible()
  await shot(e, '08-my-match')
  await ctx.close()

  // The dashboard reflects it all.
  await page.goto('/admin')
  await expect(page.getByText('Released', { exact: true }).first()).toBeVisible()
  await shot(page, '09-dashboard-released')
})

test('pages work on a phone and pass basic accessibility checks', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })
  const page = await ctx.newPage()
  for (const [url, name] of [['/', 'home'], ['/register', 'register'], ['/admin/login', 'login']] as const) {
    await page.goto(url)
    await page.waitForLoadState('networkidle')
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
    expect(overflow, `${url} scrolls sideways`).toBeLessThanOrEqual(1)
    const unlabeled = await page.evaluate(() => Array.from(document.querySelectorAll('input:not([type=hidden]):not([tabindex="-1"]), select, textarea'))
      .filter((el) => !(el as HTMLInputElement).labels?.length && !el.getAttribute('aria-label')).length)
    expect(unlabeled, `${url} has unlabelled fields`).toBe(0)
    await page.screenshot({ path: `test-results/screens/mobile-${name}.png`, fullPage: true })
  }
  await ctx.close()
})
