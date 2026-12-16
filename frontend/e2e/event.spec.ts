import { expect, test, type Page } from '@playwright/test'
import fs from 'node:fs'
import path from 'node:path'
import { E2E_ADMIN, OUTBOX } from '../playwright.config'

/** The whole Secret Santa journey, clicked through the real UI. */

// CI-only throwaway account, created during the test.
const APPROVER = { email: 'e2e-approver@apisindia.com', password: 'E2e-Approver-Ci-Only-2026' }

const PEOPLE = [
  { code: 'E2E101', name: 'Asha Rao', email: 'asha.e2e@apisindia.com', dept: 'Finance' },
  { code: 'E2E102', name: 'Vikram Singh', email: 'vikram.e2e@apisindia.com', dept: 'Sales' },
  { code: 'E2E103', name: 'Neha Gupta', email: 'neha.e2e@apisindia.com', dept: 'IT' },
]

// 8x8 red PNG.
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAEUlEQVR4nGO4YGCAFTEMLQkA2ntMAeuWKpoAAAAASUVORK5CYII=', 'base64')

// Let entry fades and number count-ups finish so screenshots show the settled page.
const shot = async (page: Page, name: string) => {
  await page.waitForTimeout(1200)
  await page.screenshot({ path: `test-results/screens/${name}.png`, fullPage: true, animations: 'disabled' })
}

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

test('HR sets up, employees register with a photo and confirm, assignments reach everyone', async ({ page, browser }) => {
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

  // HR imports the employee master: preview first, then save. Same columns as the real HO list.
  const csv = ['Sr. no.,Employee Code,Employee Name,Department ,Designation,Category,Cadre,Grade,Email Id',
    ...PEOPLE.map((p, i) => `${i + 1},${p.code},${p.name},${p.dept},Executive,HO,O,O5,${p === PEOPLE[2] ? '' : p.email}`)].join('\n')
  await page.goto('/admin/employees')
  await page.locator('input[type=file]').setInputFiles({ name: 'HO manpower list.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) })
  const preview = page.getByRole('dialog')
  await expect(preview.getByText('Nothing is saved yet.')).toBeVisible()
  await expect(preview.getByText('1 without an email.')).toBeVisible()
  await shot(page, '03-import-preview')
  await preview.getByRole('button', { name: 'Import 3 employees' }).click()
  await expect(page.getByText('Import saved: 3 added')).toBeVisible()

  // The welcome page.
  const welcome = await browser.newPage()
  await welcome.goto('/')
  await expect(welcome.getByRole('heading', { name: 'Join in two minutes' })).toBeVisible()
  await shot(welcome, '04-welcome')
  await welcome.close()

  // Employees register in four steps; details come from the master.
  for (const p of PEOPLE) {
    const ctx = await browser.newContext()
    const e = await ctx.newPage()
    await e.goto('/register')
    await e.getByLabel('Employee ID').fill(p.code.toLowerCase())
    if (p === PEOPLE[0]) await shot(e, '05-join-find')
    await e.getByRole('button', { name: 'Find me' }).click()
    await expect(e.getByText(p.name.split(' ')[0], { exact: true })).toBeVisible()
    if (p === PEOPLE[2]) await e.getByLabel('Your email address').fill(p.email)
    if (p === PEOPLE[0]) await shot(e, '06-join-is-this-you')
    await e.getByRole('button', { name: 'Yes, that is me' }).click()
    await e.getByRole('button', { name: 'Books' }).click()
    await e.getByLabel('Please avoid').fill('No chocolate please')
    if (p === PEOPLE[0]) {
      await e.getByLabel('Photo of a gift idea').setInputFiles({ name: 'idea.png', mimeType: 'image/png', buffer: PNG })
      await expect(e.getByText('Looks good.')).toBeVisible()
      await shot(e, '07-join-hints')
    }
    await e.getByRole('button', { name: 'Next', exact: true }).click()
    await e.getByRole('checkbox').check()
    if (p === PEOPLE[0]) await shot(e, '08-join-rules')
    await e.getByRole('button', { name: 'Count me in' }).click()
    await expect(e.getByRole('heading', { name: /Nearly there/ })).toBeVisible()
    if (p === PEOPLE[0]) await shot(e, '09-join-done')
    await ctx.close()
  }

  // Coming back does not create a duplicate: it offers the personal link instead.
  const dup = await browser.newPage()
  await dup.goto('/register')
  await dup.getByLabel('Employee ID').fill(PEOPLE[0].code)
  await dup.getByRole('button', { name: 'Find me' }).click()
  await expect(dup.getByText(/you are already registered/)).toBeVisible()
  await dup.close()

  // HR sees everyone live, waiting for confirmation, with the photo.
  await page.goto('/admin/registrations')
  for (const p of PEOPLE) await expect(page.getByRole('cell', { name: p.name })).toBeVisible()
  await expect(page.getByRole('cell', { name: 'Waiting', exact: true })).toHaveCount(3)
  await page.getByRole('row', { name: new RegExp(PEOPLE[0].name) }).getByRole('button', { name: /Open/ }).click()
  await expect(page.getByRole('dialog').getByAltText(`Gift idea from ${PEOPLE[0].name}`)).toBeVisible()
  await shot(page, '10-registration-detail')
  await page.keyboard.press('Escape')

  // Each employee confirms from their email, which also opens their personal page (kept open for later).
  const santa: Record<string, Page> = {}
  for (const p of PEOPLE) {
    await mail('registration_received_')
    const files = fs.readdirSync(OUTBOX).filter((n) => n.startsWith('registration_received_'))
    const own = files.map((f) => decode(fs.readFileSync(path.join(OUTBOX, f), 'utf8'))).find((t) => t.includes(`To: ${p.email}`))
    expect(own, `confirmation email for ${p.email}`).toBeTruthy()
    const ctx = await browser.newContext()
    const e = await ctx.newPage()
    await e.goto(`/confirm?token=${tokenIn(own!)}`)
    await expect(e.getByRole('heading', { name: /You're in the draw/ })).toBeVisible()
    await e.getByRole('link', { name: 'Open my Secret Santa page' }).click()
    await expect(e.getByRole('heading', { name: 'The waiting room' })).toBeVisible()
    if (p === PEOPLE[0]) await shot(e, '11-waiting-room')
    santa[p.code] = e
  }
  await page.reload()
  await expect(page.getByRole('cell', { name: 'Confirmed', exact: true })).toHaveCount(3)

  // HR posts an announcement; it appears on the personal page.
  await page.goto('/admin/announcements')
  await page.getByLabel('Headline').fill('Gift desk opens on 22 December')
  await page.getByRole('button', { name: 'Publish' }).click()
  await expect(page.getByText('Published.')).toBeVisible()
  await santa[PEOPLE[1].code].reload()
  await expect(santa[PEOPLE[1].code].getByText('Gift desk opens on 22 December')).toBeVisible()

  // The readiness checklist is ready to use.
  await page.goto('/admin/readiness')
  await expect(page.getByText('Generate the draw (HR admin 1)')).toBeVisible()
  await shot(page, '12-readiness')

  // HR closes registration and runs the draw.
  await page.goto('/admin/event')
  await page.getByRole('button', { name: 'Close registration', exact: true }).click()
  await confirmDialog(page, 'Close registration')
  await page.goto('/admin/participants')
  await page.getByRole('button', { name: 'Approve participants' }).click()
  await confirmDialog(page, 'Approve participants')
  await page.goto('/admin/assignments')
  // "Do not pair" rules: HR can add and remove one. (With three people any rule would make the draw impossible.)
  await page.getByLabel('First person').selectOption({ label: `${PEOPLE[1].name} (${PEOPLE[1].code}, ${PEOPLE[1].dept})` })
  await page.getByLabel('Second person').selectOption({ label: `${PEOPLE[2].name} (${PEOPLE[2].code}, ${PEOPLE[2].dept})` })
  await page.getByLabel('Reason (optional)').fill('Same family')
  await page.getByRole('button', { name: 'Add rule' }).click()
  await expect(page.getByText('Rule added.')).toBeVisible()
  await shot(page, '12a-do-not-pair')
  await page.getByRole('listitem').filter({ hasText: 'Same family' }).getByRole('button', { name: 'Remove' }).click()
  await expect(page.getByText('No rules yet.')).toBeVisible()
  await page.getByRole('button', { name: 'Generate', exact: true }).click()
  await confirmDialog(page, 'Generate')
  await expect(page.getByText('Mapping is valid.')).toBeVisible()
  // Separation of duties: the admin who generated the draw cannot approve it.
  await page.getByRole('button', { name: 'Approve', exact: true }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Approve', exact: true }).click()
  await expect(page.getByRole('dialog').getByText(/different HR admin/)).toBeVisible()
  await page.getByRole('dialog').getByRole('button', { name: 'Cancel', exact: true }).click()
  // The super admin adds a second HR admin, who approves in their own browser session.
  const me = await (await page.request.get('/api/v1/auth/me')).json()
  const created = await page.request.post('/api/v1/admin-users', {
    headers: { 'x-csrf-token': me.csrf_token },
    data: { email: APPROVER.email, name: 'E2E Approver', role: 'hr_admin', password: APPROVER.password, can_view_assignments: false },
  })
  expect(created.ok(), await created.text()).toBeTruthy()
  const approverCtx = await browser.newContext()
  const approverPage = await approverCtx.newPage()
  await approverPage.goto('/admin/login')
  await approverPage.getByLabel('Work email').fill(APPROVER.email)
  await approverPage.getByLabel('Password').fill(APPROVER.password)
  await approverPage.getByRole('button', { name: 'Sign in', exact: true }).click()
  await approverPage.waitForURL(/\/admin(?!\/login)/)
  await approverPage.goto('/admin/assignments')
  await approverPage.getByRole('button', { name: 'Approve', exact: true }).click()
  await confirmDialog(approverPage, 'Approve')
  await approverCtx.close()
  await page.reload()
  await page.getByRole('button', { name: 'Release', exact: true }).click()
  await confirmDialog(page, 'Release now')
  await expect(page.getByText(/Released\. 3 emails queued\./)).toBeVisible()
  await shot(page, '12b-assignments-released')

  // The Golden Gift: tap to open, see exactly one colleague, mark the gift ready.
  const g = santa[PEOPLE[0].code]
  await g.reload()
  await expect(g.getByRole('heading', { name: 'Your Golden Gift' })).toBeVisible()
  await shot(g, '13-golden-gift-closed')
  await g.getByRole('button', { name: 'Open my Golden Gift' }).click()
  await expect(g.getByText('You are the Secret Santa for')).toBeVisible()
  const shown = (await g.getByRole('heading', { level: 2 }).first().textContent())?.trim()
  expect(PEOPLE.filter((q) => q !== PEOPLE[0]).map((q) => q.name)).toContain(shown)
  await shot(g, '14-golden-gift-open')
  await g.getByRole('button', { name: 'My gift is ready' }).click()
  await expect(g.getByRole('heading', { name: 'Gift ready. Well done!' })).toBeVisible()
  await page.goto('/admin/gifts')
  await expect(page.getByText('Ready', { exact: true })).toHaveCount(1)
  await page.getByRole('row', { name: new RegExp(PEOPLE[1].name) }).getByRole('button', { name: 'Mark received' }).click()
  await expect(page.getByRole('row', { name: new RegExp(PEOPLE[1].name) }).getByText(/^Received /)).toBeVisible()
  await shot(page, '15-gift-register')
  // Removing someone after the draw is offered, and refused here because only two would remain.
  await page.getByRole('row', { name: new RegExp(PEOPLE[2].name) }).getByRole('button', { name: 'Remove from draw' }).click()
  await page.getByRole('dialog').getByLabel('Reason').fill('Leaving the company before the exchange')
  await page.getByRole('dialog').getByRole('button', { name: 'Remove from draw', exact: true }).click()
  await expect(page.getByRole('dialog').getByText(/Too few participants/)).toBeVisible()
  await page.getByRole('dialog').getByRole('button', { name: 'Cancel', exact: true }).click()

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
    if (other === PEOPLE[0]) expect(text).toContain('cid:gift-image')
    recipients.add(other!.name)
  }
  expect(recipients.size).toBe(3)

  // The dashboard reflects it all.
  await page.goto('/admin')
  await expect(page.getByText('Released').first()).toBeVisible()
  await shot(page, '16-dashboard-released')

  // Gift exchange day: HR moves the date to today; the personal page turns into the event-day page.
  const me2 = await (await page.request.get('/api/v1/auth/me')).json()
  const upd = await page.request.put(`/api/v1/events/${(await (await page.request.get('/api/v1/events')).json())[0].id}`, {
    headers: { 'x-csrf-token': me2.csrf_token }, data: { event_date: ist(new Date(), true), event_time: '4:00 pm' },
  })
  expect(upd.ok(), await upd.text()).toBeTruthy()
  await g.reload()
  await expect(g.getByRole('heading', { name: /Today is the day/ })).toBeVisible()
  await expect(g.getByText('4:00 pm').first()).toBeVisible()
  await shot(g, '17-event-day')

  // After the exchange HR opens the reveal; each person sees only their own Santa, after a tap.
  await page.goto('/admin/gifts')
  await page.getByRole('button', { name: 'Reveal Secret Santas' }).click()
  await confirmDialog(page, 'Reveal Secret Santas')
  await expect(page.getByText(/^Revealed on /)).toBeVisible()
  await g.reload()
  await expect(g.getByRole('heading', { name: 'Who was your Secret Santa?' })).toBeVisible()
  await g.getByRole('button', { name: 'Reveal my Secret Santa' }).click()
  await expect(g.getByText('Your Secret Santa was')).toBeVisible()
  const giver = (await g.getByRole('heading', { level: 2 }).nth(1).textContent())?.trim()
  expect(PEOPLE.filter((q) => q !== PEOPLE[0]).map((q) => q.name)).toContain(giver)
  await shot(g, '18-santa-reveal')
})

test('pages work on a phone and pass basic accessibility checks', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })
  const page = await ctx.newPage()
  for (const [url, name] of [['/', 'home'], ['/register', 'register'], ['/santa', 'my-page'], ['/admin/login', 'login']] as const) {
    await page.goto(url)
    await page.waitForLoadState('networkidle')
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
    expect(overflow, `${url} scrolls sideways`).toBeLessThanOrEqual(1)
    const unlabeled = await page.evaluate(() => Array.from(document.querySelectorAll('input:not([type=hidden]):not([tabindex="-1"]), select, textarea'))
      .filter((el) => !(el as HTMLInputElement).labels?.length && !el.getAttribute('aria-label')).length)
    expect(unlabeled, `${url} has unlabelled fields`).toBe(0)
    await page.waitForTimeout(1200)
    await page.screenshot({ path: `test-results/screens/mobile-${name}.png`, fullPage: true, animations: 'disabled' })
  }
  await ctx.close()
})
