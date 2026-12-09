import { expect, test, type Browser, type Page } from '@playwright/test'
import { E2E_ADMIN } from '../playwright.config'

/** The real journey: HR signs in, employees fill the form, HR sees them live and downloads Excel. */

const PEOPLE = [
  { code: 'E2E101', name: 'Asha Rao', email: 'asha.e2e@apisindia.com', dept: 'Finance', wish: 'A good paperback' },
  { code: 'E2E102', name: 'Vikram Singh', email: 'vikram.e2e@apisindia.com', dept: 'Sales', wish: 'Green tea' },
]
// 8x8 red PNG.
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAEUlEQVR4nGO4YGCAFTEMLQkA2ntMAeuWKpoAAAAASUVORK5CYII=', 'base64')
const shot = (page: Page, name: string) => page.screenshot({ path: `test-results/screens/${name}.png`, fullPage: true })

async function fill(browser: Browser, p: (typeof PEOPLE)[number], photo = false) {
  const ctx = await browser.newContext()
  const e = await ctx.newPage()
  await e.goto('/')
  await e.getByLabel('Employee ID').fill(p.code)
  await e.getByLabel('Full name').fill(p.name)
  await e.getByLabel('Work email').fill(p.email)
  await e.getByRole('combobox', { name: /^Department/ }).selectOption(p.dept)
  await e.getByLabel('What would you like to receive?').fill(p.wish)
  await e.getByLabel('Please avoid').fill('No chocolate please')
  if (photo) {
    await e.getByLabel('Photo of a gift idea').setInputFiles({ name: 'idea.png', mimeType: 'image/png', buffer: PNG })
    await expect(e.getByText('Looks good.')).toBeVisible()
  }
  await e.getByRole('button', { name: 'Submit registration' }).click()
  return e
}

test('HR shares the link, employees register, HR sees it live and exports', async ({ page, browser }) => {
  // HR signs in and sets the department list.
  await page.goto('/admin')
  await expect(page).toHaveURL(/\/admin\/login/)
  await page.getByLabel('Work email').fill(E2E_ADMIN.email)
  await page.getByLabel('Password').fill(E2E_ADMIN.password)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.getByText('No registrations yet')).toBeVisible()
  await expect(page.getByText('http://localhost:8765/', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Form settings' }).click()
  await page.getByLabel('Departments').fill('Finance\nSales\nIT')
  await page.getByLabel('Gift budget').fill('Rs 500')
  await page.getByRole('button', { name: 'Save settings' }).click()
  await expect(page.getByText('Settings saved.')).toBeVisible()
  await shot(page, '01-hr-empty')

  // First employee registers with a photo.
  const a = await fill(browser, PEOPLE[0], true)
  await expect(a.getByRole('heading', { name: 'Thank you, Asha!' })).toBeVisible()
  await shot(a, '02-employee-done')

  // HR sees it without reloading.
  await expect(page.getByRole('cell', { name: /Asha Rao/ })).toBeVisible({ timeout: 15_000 })
  await expect(page.getByText('New registration: Asha Rao')).toBeVisible()

  // The same person cannot register twice, by ID or by email.
  const dup = await fill(browser, { ...PEOPLE[0], email: 'other.e2e@apisindia.com' })
  await expect(dup.getByText(/employee ID is already registered/)).toBeVisible()
  await shot(dup, '03-duplicate')
  const dup2 = await fill(browser, { ...PEOPLE[0], code: 'E2E999' })
  await expect(dup2.getByText(/email address is already registered/)).toBeVisible()

  // Second employee, no photo.
  const b = await fill(browser, PEOPLE[1])
  await expect(b.getByRole('heading', { name: 'Thank you, Vikram!' })).toBeVisible()
  await expect(page.getByRole('cell', { name: /Vikram Singh/ })).toBeVisible({ timeout: 15_000 })
  await expect(page.locator('tbody tr')).toHaveCount(2)

  // Details with photo, and an HR correction.
  await page.getByRole('cell', { name: /Asha Rao/ }).click()
  const dlg = page.getByRole('dialog')
  await expect(dlg.getByAltText('Gift idea from Asha Rao')).toBeVisible()
  await expect(dlg.getByText('No chocolate please')).toBeVisible()
  await shot(page, '04-detail')
  await dlg.getByRole('button', { name: 'Edit' }).click()
  await dlg.getByLabel('Mobile').fill('98100 00000')
  await dlg.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByText('Saved changes for Asha Rao.')).toBeVisible()

  // Search.
  await page.getByLabel('Search').fill('vikram')
  await expect(page.locator('tbody tr')).toHaveCount(1)
  await page.getByLabel('Search').fill('')
  await shot(page, '05-hr-live')

  // Excel and photo downloads.
  const [xlsx] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download Excel' }).click()])
  expect(xlsx.suggestedFilename()).toMatch(/secret-santa-entries-.*\.xlsx/)
  const [zip] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download photos' }).click()])
  expect(zip.suggestedFilename()).toMatch(/\.zip$/)

  // Closing the form stops new entries.
  await page.getByRole('button', { name: 'Close form' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Close form' }).click()
  await expect(page.getByText('Form closed.')).toBeVisible()
  const closed = await browser.newPage()
  await closed.goto('/')
  await expect(closed.getByRole('heading', { name: 'Registration is closed' })).toBeVisible()
})

test('pages work on a phone and every field is labelled', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })
  const page = await ctx.newPage()
  for (const [url, name] of [['/', 'form'], ['/admin/login', 'login']] as const) {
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
