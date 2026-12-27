const { contextBridge, ipcRenderer } = require('electron')
contextBridge.exposeInMainWorld('test', {
  mini: (name, value) => ipcRenderer.send('mini', name, value),
  onMini: (f) => ipcRenderer.on('mini', (_, name, value) => f(name, value)),
  main: (name, value) => ipcRenderer.invoke('main', name, value),
  onMain: (f) => ipcRenderer.on('main', (_, name, value) => f(name, value)),
})
