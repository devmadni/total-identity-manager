import { contextBridge, ipcRenderer } from 'electron'
import { API_METHODS } from '../shared/types'

// Expose a fixed list of methods; the renderer never gets ipcRenderer itself.
contextBridge.exposeInMainWorld(
  'tim',
  Object.fromEntries(API_METHODS.map((m) => [m, (...args: unknown[]) => ipcRenderer.invoke(`tim:${m}`, ...args)]))
)
