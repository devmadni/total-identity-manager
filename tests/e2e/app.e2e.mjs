// End-to-end check of the built app. Run "npm run build" first.
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { _electron } from 'playwright-core'

const data = mkdtempSync(join(tmpdir(), 'tim-e2e-'))
const app = await _electron.launch({ args: ['.'], env: { ...process.env, TIM_DATA_DIR: data } })
try {
  const page = await app.firstWindow()
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))

  await page.getByRole('heading', { name: 'Dashboard' }).waitFor()
  assert.equal(await page.evaluate(() => typeof window.require), 'undefined', 'renderer must not have Node access')

  await page.getByRole('button', { name: 'Scan this computer' }).click()
  await page.getByText(/Scan finished/).waitFor({ timeout: 180_000 })

  for (const name of ['Hardware Fingerprint', 'System Identity', 'Network Identity', 'Wi-Fi & Location', 'Browser Fingerprint',
    'Advanced Fingerprint', 'Privacy Manager', 'Environment Manager', 'Fingerprint Comparison', 'Audit Reports', 'Activity Logs', 'Settings']) {
    await page.getByRole('navigation').getByRole('button', { name, exact: true }).click()
    await page.getByRole('heading', { name, exact: true }).waitFor()
  }

  await page.getByRole('navigation').getByRole('button', { name: 'Environment Manager' }).click()
  await page.getByRole('button', { name: 'Create environment' }).first().click()
  await page.getByLabel('Name', { exact: true }).fill('E2E')
  await page.getByRole('button', { name: 'Create environment' }).last().click()
  await page.getByRole('heading', { name: 'E2E' }).waitFor()

  await page.getByRole('navigation').getByRole('button', { name: 'Fingerprint Comparison' }).click()
  await page.getByRole('button', { name: 'Save current inventory' }).click()
  await page.getByText(/Saved "Snapshot"/).waitFor()

  assert.deepEqual(errors, [])
  console.log('End-to-end check passed')
} finally {
  await app.close()
  rmSync(data, { recursive: true, force: true })
}
