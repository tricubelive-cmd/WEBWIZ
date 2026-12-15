const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('api', {
  play: (u, m) => ipcRenderer.invoke('play', u, m),
  stop: () => ipcRenderer.invoke('stop'),
  size: (w, h) => ipcRenderer.invoke('size', w, h),
  fullscreen: () => ipcRenderer.invoke('fullscreen'),
  mute: m => ipcRenderer.invoke('mute', m),
  ontop: v => ipcRenderer.invoke('ontop', v),
  camStart: () => ipcRenderer.invoke('cam-start'),
  camStop: () => ipcRenderer.invoke('cam-stop')
});
