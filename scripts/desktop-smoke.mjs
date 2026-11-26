import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile } from 'node:fs/promises'
import { join, resolve, sep } from 'node:path'
import { _electron as electron } from 'playwright'
import gifenc from 'gifenc'

const outputRoot = resolve('test-output')
await mkdir(outputRoot, { recursive: true })
const output = await mkdtemp(join(outputRoot, 'desktop-'))
const profile = join(output, 'profile')
const executablePath = process.env.RAF_TEST_EXECUTABLE || undefined
const openApp = () => electron.launch({
  executablePath,
  args: [...(executablePath ? [] : ['.']), '--user-data-dir=' + profile],
  timeout: 25_000,
})
const app = await openApp()
let page
const errors = []
const canvas = () => page.getByRole('img', { name: 'Generated text art' })
const input = () => page.getByLabel('Open image file')
const info = () => page.locator('.file-info')
const assertText = (locator, text) => locator.filter({ hasText: text }).waitFor()
const file = (name, mimeType, buffer) => ({ name, mimeType, buffer: Buffer.from(buffer) })

async function setup(application) {
  const current = await application.firstWindow()
  current.setDefaultTimeout(14_000)
  current.on('pageerror', error => { errors.push(error.message); console.error(error.message) })
  await application.evaluate(({ dialog, clipboard }, { folder, separator }) => {
    // Use real filesystem exports and IPC while isolating the system clipboard and dialogs.
    dialog.showSaveDialog = async (_parent, options) => ({
      canceled: false, filePath: folder + separator + options.defaultPath,
    })
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [folder] })
    globalThis.rafClipboard = {}
    clipboard.writeText = text => { globalThis.rafClipboard.text = text }
    clipboard.readImage = () => {
      if (!globalThis.rafClipboard.image) throw new Error('Fixture clipboard is empty')
      return { isEmpty: () => false, toPNG: () => globalThis.rafClipboard.image }
    }
  }, { folder: output, separator: sep })
  return current
}

function bmp() {
  const data = Buffer.alloc(54 + 12 * 3)
  data.write('BM')
  data.writeUInt32LE(data.length, 2)
  data.writeUInt32LE(54, 10)
  data.writeUInt32LE(40, 14)
  data.writeInt32LE(4, 18)
  data.writeInt32LE(3, 22)
  data.writeUInt16LE(1, 26)
  data.writeUInt16LE(24, 28)
  data.fill(210, 54)
  return file('test-bitmap.bmp', 'image/bmp', data)
}

function sampleGif(frameCount = 2, name = 'animated.gif') {
  const encoder = gifenc.GIFEncoder()
  const width = 24
  const height = 16
  const palette = [[0, 0, 0], [255, 255, 255]]
  for (let frame = 0; frame < frameCount; frame++) {
    const pixels = Uint8Array.from({ length: width * height }, (_, i) => Number((i % width < width / 2) === (frame === 0)))
    encoder.writeFrame(pixels, width, height, { palette, repeat: 2, delay: frame === 0 ? 90 : 150 })
  }
  encoder.finish()
  return file(name, 'image/gif', encoder.bytes())
}

async function imageBytes(type) {
  const data = await page.evaluate(async mime => {
    const canvas = new OffscreenCanvas(96, 64)
    const ctx = canvas.getContext('2d')
    ctx.fillStyle = 'white'
    ctx.fillRect(0, 0, 48, 64)
    ctx.fillStyle = '#ea7819'
    ctx.fillRect(20, 10, 14, 32)
    return Array.from(new Uint8Array(await (await canvas.convertToBlob({ type: mime })).arrayBuffer()))
  }, type)
  return Buffer.from(data)
}

async function exportFile(format, name) {
  await page.getByRole('button', { name: 'Export', exact: true }).click()
  await page.getByRole('button', { name: new RegExp('^' + format + ' \\.') }).click()
  await assertText(page.getByRole('status'), 'Exported ' + name)
  return readFile(join(output, name))
}

async function loadFixture(fixture, dimensions) {
  await input().setInputFiles(fixture)
  await assertText(info(), fixture.name)
  await assertText(info(), dimensions)
  await canvas().waitFor()
}

try {
  page = await setup(app)
  await canvas().waitFor()
  await assertText(info(), '1200 × 900 px')
  await page.screenshot({ path: join(output, 'dark.png'), animations: 'disabled' })
  await page.getByRole('button', { name: 'Compare', exact: true }).click()
  await page.getByRole('slider', { name: 'Comparison position' }).fill('35')
  await page.getByRole('button', { name: 'Zoom in', exact: true }).click()
  await page.getByRole('button', { name: '125%' }).waitFor()
  await page.getByRole('button', { name: 'Fit to canvas' }).click()
  await page.getByRole('button', { name: '100%' }).waitFor()
  await page.getByRole('button', { name: 'Fullscreen preview' }).click()
  await page.getByRole('button', { name: 'Exit fullscreen' }).click()
  await page.getByRole('button', { name: 'Toggle theme' }).click()
  assert.equal(await page.locator('html').getAttribute('data-theme'), 'light')
  await page.screenshot({ path: join(output, 'light-compare.png'), animations: 'disabled' })
  await page.getByRole('button', { name: 'Art', exact: true }).click()
  await page.getByRole('button', { name: 'Hide parameters' }).click()
  await page.getByRole('button', { name: 'Parameters', exact: true }).click()

  const png = await imageBytes('image/png')
  const jpeg = await imageBytes('image/jpeg')
  const webp = await imageBytes('image/webp')
  await loadFixture(file('test-photo.jpg', 'image/jpeg', jpeg), '96 × 64 px')
  await loadFixture(file('test-webp.webp', 'image/webp', webp), '96 × 64 px')
  await loadFixture(bmp(), '4 × 3 px')
  await app.evaluate((_, bytes) => { globalThis.rafClipboard.image = Uint8Array.from(bytes) }, [...png])
  await page.getByRole('button', { name: 'Paste image' }).click()
  await assertText(info(), 'Clipboard.png')
  await assertText(info(), '96 × 64 px')
  await page.evaluate(bytes => {
    const transfer = new DataTransfer()
    transfer.items.add(new File([Uint8Array.from(bytes)], 'transparent.png', { type: 'image/png' }))
    document.querySelector('.app').dispatchEvent(new DragEvent('drop', { dataTransfer: transfer, bubbles: true, cancelable: true }))
  }, [...png])
  await assertText(info(), 'transparent.png')
  await assertText(info(), '96 × 64 px')
  await page.getByRole('button', { name: 'Rotate', exact: true }).click()
  await assertText(info(), '64 × 96 px')
  await page.getByRole('button', { name: 'Undo', exact: true }).click()
  await assertText(info(), '96 × 64 px')
  await page.getByRole('button', { name: 'Redo', exact: true }).click()
  await assertText(info(), '64 × 96 px')
  await page.getByRole('button', { name: 'Undo', exact: true }).click()
  await assertText(info(), '96 × 64 px')
  await page.getByRole('button', { name: 'Crop', exact: true }).click()
  await page.getByRole('slider', { name: 'Left', exact: true }).fill('25')
  await page.getByRole('button', { name: 'Apply crop' }).click()
  await assertText(info(), '72 × 64 px')
  const croppedJson = JSON.parse((await exportFile('JSON', 'transparent.json')).toString('utf8'))
  assert.equal(croppedJson.metadata.width, 72)
  assert.equal(croppedJson.metadata.height, 64)
  await page.getByRole('button', { name: 'Undo', exact: true }).click()
  await assertText(info(), '96 × 64 px')

  const mode = page.getByLabel('Mode', { exact: true })
  for (const value of ['Classic ASCII', 'Extended ASCII', 'Unicode', 'Braille', 'ANSI', 'Custom', 'Hybrid']) {
    await mode.selectOption(value)
    await assertText(page.locator('.status'), value)
  }
  await page.getByRole('button', { name: 'Full Color', exact: false }).click()
  const txt = await exportFile('TXT', 'transparent.txt')
  assert.ok(txt.toString().trim().length > 0)
  const stillJson = JSON.parse((await exportFile('JSON', 'transparent.json')).toString('utf8'))
  assert.deepEqual(Object.keys(stillJson), ['metadata', 'rows'])
  assert.deepEqual(stillJson.rows, txt.toString().split('\n').map(row => [...row]))
  assert.deepEqual(stillJson.metadata, { width: 96, height: 64, columns: stillJson.rows[0].length, rows: stillJson.rows.length })
  const ansi = await exportFile('ANSI', 'transparent.ans')
  assert.match(ansi.toString(), /\x1b\[38;2;\d+;\d+;\d+m/)
  assert.match((await exportFile('SVG', 'transparent.svg')).toString(), /<svg.*<tspan/s)
  assert.match((await exportFile('HTML', 'transparent.html')).toString(), /^<!doctype html>.*<svg/s)
  assert.match((await exportFile('Markdown', 'transparent.md')).toString(), /^`{3,}text\n/)
  const rendered = await exportFile('PNG', 'transparent.png')
  const coverage = await page.evaluate(async bytes => {
    const bitmap = await createImageBitmap(new Blob([Uint8Array.from(bytes)], { type: 'image/png' }))
    const surface = new OffscreenCanvas(bitmap.width, bitmap.height)
    const ctx = surface.getContext('2d')
    ctx.drawImage(bitmap, 0, 0)
    const pixels = ctx.getImageData(0, 0, bitmap.width, bitmap.height).data
    let left = 0
    let right = 0
    for (let y = 0; y < bitmap.height; y++) {
      for (let x = 0; x < bitmap.width; x++) {
        if (x < bitmap.width / 3) left += pixels[(y * bitmap.width + x) * 4 + 3]
        if (x > bitmap.width * 0.75) right += pixels[(y * bitmap.width + x) * 4 + 3]
      }
    }
    return { left, right, aspect: bitmap.width / bitmap.height }
  }, [...rendered])
  assert.ok(coverage.left > 1000)
  assert.equal(coverage.right, 0)
  assert.ok(Math.abs(coverage.aspect - 96 / 64) < 0.035)
  await page.getByRole('button', { name: 'Copy', exact: true }).click()
  assert.match(await app.evaluate(() => globalThis.rafClipboard.text), /\x1b\[38;2;/)

  await loadFixture(sampleGif(), '24 × 16 px')
  await page.getByRole('slider', { name: 'GIF frame' }).fill('1')
  await assertText(page.locator('.timeline output'), '2/2')
  await page.getByRole('button', { name: 'Play GIF' }).click()
  await page.getByRole('button', { name: 'Pause GIF' }).click()
  const animated = await exportFile('GIF', 'animated.gif')
  assert.equal(animated.subarray(0, 6).toString(), 'GIF89a')
  const decoded = await page.evaluate(async bytes => {
    const decoder = new ImageDecoder({ data: Uint8Array.from(bytes), type: 'image/gif' })
    await decoder.tracks.ready
    await decoder.completed
    const a = (await decoder.decode({ frameIndex: 0 })).image
    const b = (await decoder.decode({ frameIndex: 1 })).image
    const canvas = new OffscreenCanvas(a.displayWidth, a.displayHeight)
    const ctx = canvas.getContext('2d')
    const ink = frame => {
      ctx.clearRect(0, 0, canvas.width, canvas.height)
      ctx.drawImage(frame, 0, 0)
      const alpha = ctx.getImageData(0, 0, Math.floor(canvas.width / 3), canvas.height).data
      return alpha.reduce((sum, value, i) => sum + (i % 4 === 3 ? value : 0), 0)
    }
    const result = {
      frames: decoder.tracks.selectedTrack.frameCount, repeat: decoder.tracks.selectedTrack.repetitionCount,
      delays: [a.duration, b.duration], first: ink(a), second: ink(b),
    }
    a.close()
    b.close()
    decoder.close()
    return result
  }, [...animated])
  assert.equal(decoded.frames, 2)
  assert.equal(decoded.repeat, 2)
  assert.deepEqual(decoded.delays, [90_000, 150_000])
  assert.ok(decoded.first > 1000)
  assert.equal(decoded.second, 0)
  await page.getByRole('slider', { name: 'GIF frame' }).fill('1')
  const gifJson = JSON.parse((await exportFile('JSON', 'animated.json')).toString('utf8'))
  assert.deepEqual(Object.keys(gifJson), ['metadata', 'frames'])
  const { metadata, frames } = gifJson
  assert.deepEqual(metadata.frameDurationsMs, [90, 150])
  assert.ok(Math.abs(metadata.fps - 1000 / 120) < 0.000001)
  assert.equal(frames.length, 2)
  const rowCount = frames[0].length
  const columnCount = frames[0][0].length
  assert.ok(rowCount > 1 && columnCount > 1)
  assert.deepEqual([metadata.width, metadata.height, metadata.columns, metadata.rows], [24, 16, columnCount, rowCount])
  for (const frame of frames) {
    assert.equal(frame.length, rowCount)
    assert.ok(frame.every(row => row.length === columnCount && row.every(glyph => typeof glyph === 'string')))
  }
  const inkCount = (frame, start, end) => frame.flatMap(row => row.slice(start, end)).filter(glyph => glyph !== ' ').length
  const third = Math.floor(columnCount / 3)
  assert.ok(inkCount(frames[0], 0, third) > inkCount(frames[0], 2 * third, columnCount))
  assert.ok(inkCount(frames[1], 0, third) < inkCount(frames[1], 2 * third, columnCount))

  await input().setInputFiles([file('batch-a.png', 'image/png', png), file('batch-a.webp', 'image/webp', webp)])
  await page.getByRole('button', { name: 'Choose folder & export' }).click()
  await assertText(page.getByRole('status'), 'Exported 2 images')
  await readFile(join(output, 'batch-a.png'))
  await readFile(join(output, 'batch-a (2).png'))
  await page.getByRole('button', { name: 'Dismiss notification' }).click()

  await input().setInputFiles([file('batch-json.png', 'image/png', png), sampleGif(1, 'batch-json.gif')])
  await page.getByLabel('Export format').selectOption('JSON')
  await page.getByRole('button', { name: 'Choose folder & export' }).click()
  await assertText(page.getByRole('status'), 'Exported 2 images')
  const batchStill = JSON.parse((await readFile(join(output, 'batch-json.json'))).toString('utf8'))
  const batchGif = JSON.parse((await readFile(join(output, 'batch-json (2).json'))).toString('utf8'))
  assert.deepEqual(batchStill, stillJson)
  assert.deepEqual(batchGif.frames, [frames[0]])
  assert.deepEqual(batchGif.metadata.frameDurationsMs, [90])
  assert.ok(Math.abs(batchGif.metadata.fps - 1000 / 90) < 0.000001)
  await page.getByRole('button', { name: 'Save custom preset' }).click()
  await page.getByRole('textbox', { name: 'Preset name' }).fill('Desktop test preset')
  await page.getByRole('button', { name: 'Save preset', exact: true }).click()
  await page.getByRole('button', { name: 'Recent projects' }).click()
  await page.getByRole('button', { name: /animated.gif/ }).click()
  await assertText(info(), 'animated.gif')
  await canvas().waitFor()
} finally {
  await app.close()
}

const relaunched = await openApp()
try {
  page = await relaunched.firstWindow()
  await canvas().waitFor()
  assert.equal(await page.locator('html').getAttribute('data-theme'), 'light')
  assert.equal(await page.getByLabel('Mode', { exact: true }).inputValue(), 'ANSI')
  await page.getByRole('button', { name: /Desktop test preset/ }).waitFor()
  await page.getByRole('button', { name: 'Recent projects' }).click()
  await page.getByRole('button', { name: /animated.gif/ }).click()
  await page.getByRole('slider', { name: 'GIF frame' }).waitFor()
} finally {
  await relaunched.close()
}

assert.deepEqual(errors, [])
console.log('Desktop smoke passed. Screenshots and exports:', output)
