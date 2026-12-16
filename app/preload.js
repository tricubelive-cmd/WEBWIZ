const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('api', {
  play: u => ipcRenderer.invoke('play', u),
  stop: () => ipcRenderer.invoke('stop'),
  monitor: m => ipcRenderer.invoke('monitor', m),
  audioList: () => ipcRenderer.invoke('audio-list'),
  audioSet: id => ipcRenderer.invoke('audio-set', id),
  camStart: () => ipcRenderer.invoke('cam-start'),
  camStop: () => ipcRenderer.invoke('cam-stop'),
  onPreview: cb => ipcRenderer.on('preview', (_, d) => cb(d))
});
