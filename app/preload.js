const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('api', {
  play: u => ipcRenderer.invoke('play', u),
  stop: () => ipcRenderer.invoke('stop'),
  mouse: ev => ipcRenderer.send('mouse', ev),
  theme: t => ipcRenderer.invoke('theme', t),
  monitor: m => ipcRenderer.invoke('monitor', m),
  audioList: () => ipcRenderer.invoke('audio-list'),
  audioSet: id => ipcRenderer.invoke('audio-set', id),
  camStart: res => ipcRenderer.invoke('cam-start', res),
  onCamState: cb => ipcRenderer.on('cam-state', (_, s) => cb(s)),
  camStop: () => ipcRenderer.invoke('cam-stop'),
  onPreview: cb => ipcRenderer.on('preview', (_, d) => cb(d))
});
