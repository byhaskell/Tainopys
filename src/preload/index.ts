import { contextBridge, ipcRenderer, webFrame } from 'electron'
import type { DiaryApi } from '../shared/types'

const call =
  (method: string) =>
  (...args: unknown[]) =>
    ipcRenderer.invoke(`diary:${method}`, ...args)

const api: DiaryApi = {
  getStatus: call('getStatus'),
  setup: call('setup'),
  recoverWithCode: call('recoverWithCode'),
  createRecoveryCode: call('createRecoveryCode'),
  saveRecoveryCodeFile: call('saveRecoveryCodeFile'),
  takeNotice: call('takeNotice'),
  listVersions: call('listVersions'),
  getVersion: call('getVersion'),
  restoreVersion: call('restoreVersion'),
  listBackups: call('listBackups'),
  backupNow: call('backupNow'),
  restoreBackup: call('restoreBackup'),
  unlockWithPassword: call('unlockWithPassword'),
  unlockWithTouchId: call('unlockWithTouchId'),
  lock: call('lock'),
  getProfile: call('getProfile'),
  setProfile: call('setProfile'),
  getSettings: call('getSettings'),
  setSettings: call('setSettings'),
  setTouchId: call('setTouchId'),
  changePassword: call('changePassword'),
  listEntryDates: call('listEntryDates'),
  listEntryMonths: call('listEntryMonths'),
  getEntry: call('getEntry'),
  searchEntries: call('searchEntries'),
  entriesOnThisDay: call('entriesOnThisDay'),
  saveEntry: call('saveEntry'),
  countEntries: call('countEntries'),
  exportEntries: call('exportEntries'),
  shareEntry: call('shareEntry'),
  readImageFiles: call('readImageFiles'),
  pickDocxFiles: call('pickDocxFiles'),
  readDocxFile: call('readDocxFile'),
  getUpdateState: call('getUpdateState'),
  checkForUpdates: call('checkForUpdates'),
  installUpdate: call('installUpdate'),
  openDownloadPage: call('openDownloadPage'),
  onUpdateState(cb) {
    const listener = (_e: unknown, state: Parameters<typeof cb>[0]): void => cb(state)
    ipcRenderer.on('diary:update-state', listener)
    return () => ipcRenderer.removeListener('diary:update-state', listener)
  },
  setZoom(factor) {
    webFrame.setZoomFactor(factor)
  },
  onZoomKey(cb) {
    const listener = (_e: unknown, step: Parameters<typeof cb>[0]): void => cb(step)
    ipcRenderer.on('diary:zoom-key', listener)
    return () => ipcRenderer.removeListener('diary:zoom-key', listener)
  },
  onLockRequest(cb) {
    const listener = (): void => cb()
    ipcRenderer.on('diary:lock-request', listener)
    return () => ipcRenderer.removeListener('diary:lock-request', listener)
  },
  getPrintJob: call('getPrintJob'),
  printDone(error) {
    ipcRenderer.send('diary:print-done', error)
  },
}

contextBridge.exposeInMainWorld('diary', api)
