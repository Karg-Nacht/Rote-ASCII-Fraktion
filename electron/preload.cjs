const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('desktop', {
  readImage: () => ipcRenderer.invoke('clipboard:read'),
  copyText: text => ipcRenderer.invoke('clipboard:write', text),
  save: (name, data) => ipcRenderer.invoke('export:save', name, data),
  chooseBatchDirectory: () => ipcRenderer.invoke('batch:directory'),
  saveBatch: (name, data) => ipcRenderer.invoke('batch:save', name, data),
})
