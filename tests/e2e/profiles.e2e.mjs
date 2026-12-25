// Drives the built app through the New Clean Profile flow with a temporary data folder.
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { _electron } from 'playwright-core'

const data = mkdtempSync(join(tmpdir(), 'tim-e2e-'))
const shots = process.env.TIM_SHOTS
const start = async () => {
  const app = await _electron.launch({ args: ['.'], env: { ...process.env, TIM_DATA_DIR: data } })
  const page = await app.firstWindow()
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
  await page.getByRole('heading', { name: 'Dashboard' }).waitFor()
  return { app, page, errors }
}
const shot = async (page, name) => shots && page.screenshot({ path: join(shots, `${name}.png`) })

let { app, page, errors } = await start()
try {
  const create = async (name) => {
    await page.getByRole('button', { name: '+ New Clean Profile' }).click()
    await page.getByLabel('Profile name').fill(name)
    await page.getByRole('button', { name: 'Create profile' }).click()
    await page.getByRole('heading', { name: 'Profile created' }).waitFor()
  }
  const card = (name) => page.getByTestId('profile').filter({ has: page.getByRole('heading', { name, exact: true }) })

  await create('First')
  await shot(page, '1-created')
  await page.getByRole('button', { name: 'Launch browser' }).click()
  await card('First').getByText('Running', { exact: true }).waitFor({ timeout: 20_000 })
  await shot(page, '2-running')
  await card('First').getByRole('button', { name: 'Close' }).click()
  await card('First').getByText('Stopped', { exact: true }).waitFor({ timeout: 20_000 })

  await create('Second')
  await page.getByRole('button', { name: 'Done' }).click()
  await card('Second').getByRole('button', { name: 'Rename' }).click()
  await page.getByLabel('New name').fill('Renamed')
  await page.getByRole('button', { name: 'Save name' }).click()
  await card('Renamed').waitFor()
  await card('Renamed').getByRole('button', { name: 'Duplicate settings' }).click()
  await card('Renamed (copy)').waitFor()
  await shot(page, '3-manager')
  assert.deepEqual(errors, [])

  await app.close()
  ;({ app, page, errors } = await start())
  for (const name of ['First', 'Renamed', 'Renamed (copy)']) await card(name).waitFor()
  const folder = (await card('Renamed (copy)').locator('dd').first().innerText()).trim()
  assert.ok(existsSync(join(data, 'environments', folder)))

  // Answer the native confirmation dialog: first Cancel, then Delete.
  await app.evaluate(({ dialog }) => { dialog.showMessageBox = async () => ({ response: 0 }) })
  await card('Renamed (copy)').getByRole('button', { name: 'Delete' }).click()
  await page.waitForTimeout(1500)
  assert.ok(existsSync(join(data, 'environments', folder)), 'cancel must keep the profile')
  await app.evaluate(({ dialog }) => { dialog.showMessageBox = async () => ({ response: 1 }) })
  await card('Renamed (copy)').getByRole('button', { name: 'Delete' }).click()
  await card('Renamed (copy)').waitFor({ state: 'detached', timeout: 20_000 })
  assert.ok(!existsSync(join(data, 'environments', folder)), 'delete must remove the folder')
  assert.deepEqual(errors, [])
  console.log('Profile end-to-end check passed')
} catch (e) {
  await shot(page, 'failure')
  throw e
} finally {
  await app.close()
  rmSync(data, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 })
}
