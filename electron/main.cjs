const { app, BrowserWindow, Menu, ipcMain, clipboard, dialog, session, protocol, net } = require('electron')
const { join, extname, basename, dirname, resolve, sep, isAbsolute } = require('node:path')
const { mkdirSync } = require('node:fs')
const { open, rename, unlink, writeFile } = require('node:fs/promises')
const { randomUUID } = require('node:crypto')
const { pathToFileURL } = require('node:url')

const root = join(__dirname, '..')
const dev = process.argv.includes('--dev') && !app.isPackaged
const devURL = 'http://127.0.0.1:5173/'
const assets = join(root, 'dist')
const entry = 'raf://studio/index.html'
const limits = { txt: 16, ans: 32, png: 96, svg: 96, html: 96, md: 16, gif: 128, json: 128 }
let window
let batchDirectory

const portableDirectory = process.platform === 'win32' && app.isPackaged && process.env.PORTABLE_EXECUTABLE_DIR
if (portableDirectory && isAbsolute(portableDirectory)) {
  const profile = join(portableDirectory, 'Rote ASCII Fraktion Data')
  try {
    mkdirSync(profile, { recursive: true })
    app.setPath('userData', profile)
    app.setPath('sessionData', profile)
  } catch (error) {
    dialog.showErrorBox('Portable profile unavailable', `Move the Portable executable to a writable folder and try again.\n\n${error.message}`)
    app.exit(1)
  }
  if (!app.requestSingleInstanceLock()) app.exit(0)
  app.on('second-instance', () => {
    if (window?.isMinimized()) window.restore()
    window?.focus()
  })
}

protocol.registerSchemesAsPrivileged([{ scheme: 'raf', privileges: { standard: true, secure: true, supportFetchAPI: true } }])

function verify(event) {
  const url = event.senderFrame?.url
  const valid = dev ? url === devURL : url === entry
  if (!valid || event.sender !== window?.webContents) throw new Error('Unknown sender')
}

function exportPayload(name, data) {
  const safeName = basename(String(name)).replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').slice(-200)
  const format = extname(safeName).slice(1).toLowerCase()
  if (!Object.hasOwn(limits, format) || !(data instanceof Uint8Array) || data.byteLength > limits[format] * 1024 * 1024) {
    throw new Error('Invalid export or file exceeds the export size limit')
  }
  return { safeName, format }
}

ipcMain.handle('clipboard:read', event => {
  verify(event)
  const image = clipboard.readImage()
  return image.isEmpty() ? null : Uint8Array.from(image.toPNG())
})

ipcMain.handle('clipboard:write', (event, text) => {
  verify(event)
  if (typeof text !== 'string' || text.length > 16_000_000) throw new Error('Invalid text')
  clipboard.writeText(text)
})

ipcMain.handle('export:save', async (event, name, data) => {
  verify(event)
  const { safeName, format } = exportPayload(name, data)
  const { canceled, filePath } = await dialog.showSaveDialog(window, {
    title: 'Export text art', defaultPath: safeName, filters: [{ name: format.toUpperCase(), extensions: [format] }],
  })
  if (canceled || !filePath) return null
  const temporary = join(dirname(filePath), '.raf-' + randomUUID() + '.tmp')
  try {
    await writeFile(temporary, data, { flag: 'wx' })
    await rename(temporary, filePath)
  } finally {
    await unlink(temporary).catch(() => {})
  }
  return basename(filePath)
})

ipcMain.handle('batch:directory', async event => {
  verify(event)
  batchDirectory = undefined
  const { canceled, filePaths } = await dialog.showOpenDialog(window, {
    title: 'Choose a destination for the batch', properties: ['openDirectory', 'createDirectory'],
  })
  if (canceled || !filePaths[0]) return false
  batchDirectory = filePaths[0]
  return true
})

ipcMain.handle('batch:save', async (event, name, data) => {
  verify(event)
  const { safeName } = exportPayload(name, data)
  if (!batchDirectory) throw new Error('Choose a batch destination first')
  const ext = extname(safeName)
  for (let attempt = 0; attempt < 1000; attempt++) {
    const filename = attempt === 0 ? safeName : `${basename(safeName, ext)} (${attempt + 1})${ext}`
    const path = join(batchDirectory, filename)
    let target
    try {
      target = await open(path, 'wx')
    } catch (error) {
      if (error.code !== 'EEXIST') throw error
      continue
    }
    try {
      await target.writeFile(data)
      await target.close()
      return filename
    } catch (error) {
      await target.close().catch(() => {})
      await unlink(path).catch(() => {})
      throw error
    }
  }
  throw new Error('Too many files with the same name')
})

function createWindow() {
  batchDirectory = undefined
  window = new BrowserWindow({
    width: 1440, height: 920, minWidth: 850, minHeight: 620,
    backgroundColor: '#151617', title: 'Rote ASCII Fraktion',
    webPreferences: { preload: join(__dirname, 'preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false },
  })
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  window.webContents.on('will-navigate', (event, url) => {
    if (!dev || url !== devURL) event.preventDefault()
  })
  if (dev) window.loadURL(devURL)
  else window.loadURL(entry)
}

app.whenReady().then(() => {
  protocol.handle('raf', request => {
    const url = new URL(request.url)
    if (url.hostname !== 'studio' || request.method !== 'GET') return new Response(null, { status: 404 })
    const path = resolve(assets, '.' + decodeURIComponent(url.pathname))
    if (!path.startsWith(assets + sep)) return new Response(null, { status: 404 })
    return net.fetch(pathToFileURL(path).href)
  })
  Menu.setApplicationMenu(null)
  const canFullscreen = (contents, permission, details) => permission === 'fullscreen' &&
    contents === window?.webContents && details.isMainFrame && details.requestingUrl === (dev ? devURL : entry)
  session.defaultSession.setPermissionRequestHandler((contents, permission, decide, details) => {
    decide(canFullscreen(contents, permission, details))
  })
  session.defaultSession.setPermissionCheckHandler((contents, permission, _origin, details) => {
    return canFullscreen(contents, permission, details)
  })
  session.defaultSession.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*'] }, (request, done) => {
    done({ cancel: !dev || !request.url.startsWith(devURL) })
  })
  createWindow()
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow() })
})
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit() })
