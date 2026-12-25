import { app, BrowserWindow, dialog, ipcMain, safeStorage, session, shell, type IpcMainInvokeEvent, type MessageBoxOptions } from 'electron'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { API_METHODS, DATA_LABELS, type Api } from '../shared/types'
import { sanitizeDataTypes } from './env/prefs'
import { Core } from './core'
import { SETTINGS_URIS } from './privacy'
import type { Cipher } from './store/db'

// Lets end-to-end tests use a throwaway data folder. Ignored in packaged builds.
if (!app.isPackaged && process.env['TIM_DATA_DIR']) app.setPath('userData', process.env['TIM_DATA_DIR'])

const devUrl = app.isPackaged ? undefined : process.env['ELECTRON_RENDERER_URL']
const indexFile = join(import.meta.dirname, '../renderer/index.html')
let window: BrowserWindow | null = null
let core: Core

const cipher: Cipher = {
  encrypt: (text) => safeStorage.encryptString(text).toString('base64'),
  decrypt: (data) => safeStorage.decryptString(Buffer.from(data, 'base64'))
}

async function confirm(message: string, detail: string, action: string): Promise<boolean> {
  const options: MessageBoxOptions = { type: 'warning', message, detail, buttons: ['Cancel', action], defaultId: 0, cancelId: 0 }
  const { response } = window ? await dialog.showMessageBox(window, options) : await dialog.showMessageBox(options)
  return response === 1
}

async function exportReport(format: 'json' | 'pdf' | 'csv'): Promise<string | null> {
  if (!['json', 'pdf', 'csv'].includes(format)) throw new Error('Unknown format')
  const { filePath, canceled } = await dialog.showSaveDialog(window!, {
    defaultPath: join(app.getPath('documents'), `fingerprint-audit-${new Date().toISOString().slice(0, 10)}.${format}`),
    filters: [{ name: format.toUpperCase(), extensions: [format] }]
  })
  if (canceled || !filePath) return null
  const content = core.report(format)
  if (format !== 'pdf') {
    await writeFile(filePath, content, 'utf8')
  } else {
    const temp = join(app.getPath('temp'), `tim-report-${process.pid}.html`)
    const printer = new BrowserWindow({ show: false, webPreferences: { javascript: false, sandbox: true, partition: 'report' } })
    try {
      await writeFile(temp, content, 'utf8')
      await printer.loadFile(temp)
      await writeFile(filePath, await printer.webContents.printToPDF({ pageSize: 'A4', printBackground: true, margins: { top: 0.4, bottom: 0.4, left: 0.4, right: 0.4 } }))
    } finally {
      printer.destroy()
      await (await import('node:fs/promises')).rm(temp, { force: true })
    }
  }
  core.store.log('info', 'Report exported', `${format.toUpperCase()}: ${filePath}`)
  return filePath
}

function handlers(): Api {
  return {
    ...core.api(),
    openWindowsSettings: async (uri) => {
      if (!SETTINGS_URIS.has(uri)) throw new Error('Unsupported settings page')
      await shell.openExternal(uri)
    },
    vpnToggle: async (name, connect) => {
      if (!(await confirm(`${connect ? 'Connect' : 'Disconnect'} VPN "${name}"?`, 'This changes how all traffic on this computer is routed.', connect ? 'Connect' : 'Disconnect'))) return 'Cancelled'
      return core.vpnToggle(name, connect)
    },
    envReset: async (id, types) => {
      const env = await core.envs.get(id)
      const selected = sanitizeDataTypes(types)
      if (!selected.length) throw new Error('Select at least one kind of data to clear')
      if (!(await confirm(`Clear data in "${env.name}"?`, `This permanently deletes: ${selected.map((t) => DATA_LABELS[t]).join(', ')}.`, 'Clear'))) return false
      await core.resetEnvironment(id, selected)
      return true
    },
    envDelete: async (id) => {
      const env = await core.envs.get(id)
      if (!(await confirm(`Delete "${env.name}"?`, 'The profile, all of its browser data and its downloaded files will be permanently deleted.', 'Delete'))) return false
      await core.deleteEnvironment(id)
      return true
    },
    snapshotDelete: async (id) => {
      if (!(await confirm('Delete this snapshot?', 'The saved inventory will be permanently deleted.', 'Delete'))) return false
      core.store.deleteSnapshot(Number(id))
      return true
    },
    exportReport
  }
}

/** Only our own top-level page may call into the main process. */
function isTrustedSender(event: IpcMainInvokeEvent): boolean {
  const frame = event.senderFrame
  if (!frame || frame !== window?.webContents.mainFrame) return false
  return devUrl ? frame.url.startsWith(devUrl) : frame.url.split(/[?#]/)[0] === pathToFileURL(indexFile).href
}

function registerIpc(): void {
  const api = handlers()
  for (const method of API_METHODS) {
    ipcMain.handle(`tim:${method}`, async (event, ...args) => {
      if (!isTrustedSender(event)) throw new Error('Untrusted sender')
      try {
        return await (api[method] as (...a: unknown[]) => Promise<unknown>)(...args)
      } catch (e) {
        core.store.log('error', method, e instanceof Error ? e.message : String(e))
        throw e
      }
    })
  }
}

function createWindow(): void {
  window = new BrowserWindow({
    width: 1360, height: 860, minWidth: 1040, minHeight: 640,
    backgroundColor: '#0b1020', title: 'Total Identity Manager', autoHideMenuBar: true, show: false,
    webPreferences: {
      preload: join(import.meta.dirname, '../preload/index.cjs'),
      contextIsolation: true, sandbox: true, nodeIntegration: false, webviewTag: false
    }
  })
  window.once('ready-to-show', () => window?.show())
  window.on('closed', () => (window = null))
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  window.webContents.on('will-navigate', (e) => e.preventDefault())
  if (devUrl) void window.loadURL(devUrl)
  else void window.loadFile(indexFile)
}

if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('second-instance', () => {
    if (window?.isMinimized()) window.restore()
    window?.focus()
  })
  void app.whenReady().then(() => {
    if (!safeStorage.isEncryptionAvailable()) {
      dialog.showErrorBox('Total Identity Manager', 'Windows data protection is unavailable, so sensitive data cannot be stored securely.')
      return app.quit()
    }
    session.defaultSession.setPermissionRequestHandler((_w, _p, done) => done(false))
    core = new Core({ dataDir: app.getPath('userData'), cipher, openExternal: (url) => shell.openExternal(url) })
    core.store.log('info', 'Application started', `Electron ${process.versions.electron}`)
    registerIpc()
    createWindow()
  })
  app.on('window-all-closed', () => app.quit())
  // Environment browsers are independent windows and stay open when the manager closes.
  app.on('will-quit', () => core?.store.close())
  process.on('uncaughtException', (e) => core?.store.log('error', 'Uncaught exception', e.stack ?? e.message))
  process.on('unhandledRejection', (e) => core?.store.log('error', 'Unhandled rejection', String(e)))
}
