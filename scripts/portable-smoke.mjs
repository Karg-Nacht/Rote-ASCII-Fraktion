import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { access, copyFile, mkdir, mkdtemp, rename } from 'node:fs/promises'
import { createServer } from 'node:net'
import { basename, join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { chromium } from 'playwright'

const installer = process.argv[2]
if (process.platform !== 'win32' || !installer) throw new Error('Pass the path to the Windows Portable EXE.')
const root = resolve('test-output')
await mkdir(root, { recursive: true })
const original = await mkdtemp(join(root, 'portable-'))
const filename = basename(installer)
await copyFile(installer, join(original, filename))

async function launch(directory, inspect) {
  const server = createServer()
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const { port } = server.address()
  await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()))
  const endpoint = `http://127.0.0.1:${port}`
  const child = spawn(join(directory, filename), [
    '--remote-debugging-address=127.0.0.1',
    '--remote-debugging-port=' + port,
  ], { stdio: 'ignore', windowsHide: true })
  await once(child, 'spawn')
  let browser
  try {
    const deadline = Date.now() + 60_000
    while (!browser && child.exitCode === null && Date.now() < deadline) {
      const ready = await fetch(endpoint + '/json/version', { signal: AbortSignal.timeout(1000) })
        .then(response => response.ok, () => false)
      if (ready) browser = await chromium.connectOverCDP(endpoint, { timeout: 5000 })
      else await delay(250)
    }
    assert.ok(browser, `Portable launcher did not open Electron (exit ${child.exitCode})`)
    const [context] = browser.contexts()
    const page = context.pages()[0] ?? await context.waitForEvent('page', { timeout: 15_000 })
    await page.getByRole('img', { name: 'Generated text art' }).waitFor({ timeout: 20_000 })
    await inspect(page)
  } finally {
    if (browser) {
      const session = await browser.newBrowserCDPSession()
      await session.send('Browser.close').catch(() => {})
      await browser.close().catch(() => {})
    }
    const end = Date.now() + 10_000
    while (child.exitCode === null && Date.now() < end) await delay(100)
    if (child.exitCode === null) {
      const cleanup = spawn('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' })
      await once(cleanup, 'exit')
      throw new Error('Portable launcher did not shut down cleanly.')
    }
  }
}

await launch(original, async page => {
  assert.equal(await page.locator('html').getAttribute('data-theme'), 'dark')
  await page.getByRole('button', { name: 'Toggle theme' }).click()
  await page.locator('html[data-theme=light]').waitFor()
})

await access(join(original, 'Rote ASCII Fraktion Data', 'Local Storage', 'leveldb'))
const moved = original + '-moved'
await rename(original, moved)
await launch(moved, async page => {
  assert.equal(await page.locator('html').getAttribute('data-theme'), 'light')
})
console.log('Portable smoke passed. The profile followed the executable:', moved)
