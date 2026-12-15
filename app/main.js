const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('path');
const cam = require('./cam');

let ctrl, out;

function parseId(input) {
  input = (input || '').trim();
  let m;
  if ((m = input.match(/[?&]v=([\w-]{11})/))) return m[1];
  if ((m = input.match(/youtu\.be\/([\w-]{11})/))) return m[1];
  if ((m = input.match(/\/(?:shorts|live|embed)\/([\w-]{11})/))) return m[1];
  if (/^[\w-]{11}$/.test(input)) return input;
  return null;
}

function createOutput() {
  out = new BrowserWindow({
    width: 1280, height: 720, useContentSize: true,
    title: 'WebWiz Output',
    backgroundColor: '#000000',
    autoHideMenuBar: true,
    webPreferences: { autoplayPolicy: 'no-user-gesture-required', backgroundThrottling: false }
  });
  out.setMenuBarVisibility(false);
  out.loadURL('data:text/html,<body style="background:#000;margin:0"></body>');
  out.on('closed', () => { out = null; });
}

function createControl() {
  ctrl = new BrowserWindow({
    width: 560, height: 580, resizable: false,
    title: 'WebWiz',
    autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, 'preload.js') }
  });
  ctrl.loadFile('control.html');
  ctrl.on('closed', () => app.quit());
}

app.whenReady().then(() => { createOutput(); createControl(); });

const BLANK = 'data:text/html,<body style="background:#000;margin:0"></body>';

const CLEAN_CSS = `
  html,body{overflow:hidden!important;background:#000!important}
  #masthead-container,ytd-masthead,#secondary,#below,#comments,#related,ytd-watch-metadata,
  #chat,ytd-live-chat-frame,tp-yt-app-drawer,#guide,ytd-mini-guide-renderer,#page-manager > :not(ytd-watch-flexy),
  .ytp-chrome-top,.ytp-gradient-top,ytd-consent-bump-v2-lightbox,tp-yt-iron-overlay-backdrop{display:none!important}
  ytd-watch-flexy{position:fixed!important;inset:0!important;z-index:2147483000!important;background:#000!important;margin:0!important}
  #columns,#primary,#primary-inner,#player,#player-container,#player-container-outer,#player-container-inner,#movie_player{
    position:fixed!important;inset:0!important;width:100vw!important;height:100vh!important;max-width:none!important;max-height:none!important;margin:0!important;padding:0!important;z-index:2147483001!important}
  video.html5-main-video{width:100vw!important;height:100vh!important;left:0!important;top:0!important;object-fit:contain!important}
`;

async function applyClean(wc) {
  try {
    await wc.insertCSS(CLEAN_CSS);
    await wc.executeJavaScript(`
      (function(){
        var v=document.querySelector('video'); if(v){v.muted=false; v.play&&v.play().catch(()=>{});}
        var b=document.querySelector('.ytp-ad-skip-button,.ytp-skip-ad-button'); if(b)b.click();
        window.dispatchEvent(new Event('resize'));
      })()`);
  } catch (e) {}
}

let watchMode = false;
function attachClean(wc) {
  if (wc.__cleanAttached) return;
  wc.__cleanAttached = true;
  const run = () => { if (watchMode) applyClean(wc); };
  wc.on('did-finish-load', run);
  wc.on('did-navigate-in-page', run);
  setInterval(() => { if (watchMode && out && !out.isDestroyed()) applyClean(wc); }, 4000);
}

function loadWatch(target) {
  watchMode = true;
  attachClean(out.webContents);
  out.loadURL(target);
}

ipcMain.handle('play', async (_, url, mode) => {
  url = (url || '').trim();
  if (!/^https?:\/\/|^[\w-]{11}$/.test(url)) return { ok: false, msg: 'Not a valid YouTube link' };
  if (!out) createOutput();
  const id = parseId(url);
  mode = mode || 'auto';

  // channel live links etc. (no video id)
  if (!id) {
    if (!/youtube\.com|youtu\.be/.test(url)) return { ok: false, msg: 'Not a valid YouTube link' };
    loadWatch(url);
    return { ok: true, msg: 'Watch page mode: ' + url };
  }

  const watchUrl = 'https://www.youtube.com/watch?v=' + id;
  if (mode === 'watch') { loadWatch(watchUrl); return { ok: true, msg: 'Watch mode: ' + id }; }

  watchMode = false;
  out.loadURL(`https://www.youtube.com/embed/${id}?autoplay=1&rel=0&modestbranding=1&playsinline=1`,
    { httpReferrer: 'https://www.youtube.com/' }).catch(() => {});

  if (mode === 'auto') {
    // after a few seconds, check whether embed shows an error; if so, fall back to watch page
    const wc = out.webContents;
    setTimeout(async () => {
      try {
        if (!out || out.isDestroyed()) return;
        const bad = await wc.executeJavaScript(
          `!!(document.querySelector('.ytp-error')||document.querySelector('.ytp-error-content-wrap'))`);
        if (bad) loadWatch(watchUrl);
      } catch (e) { loadWatch(watchUrl); }
    }, 3500);
  }
  return { ok: true, msg: 'Playing: ' + id + ' (' + mode + ')' };
});
ipcMain.handle('stop', () => { watchMode = false; if (out) out.loadURL(BLANK); });
ipcMain.handle('size', (_, w, h) => { if (out) { out.setFullScreen(false); out.setContentSize(w, h); } });
ipcMain.handle('fullscreen', () => { if (out) out.setFullScreen(!out.isFullScreen()); });
ipcMain.handle('mute', (_, m) => { if (out) out.webContents.setAudioMuted(m); });
ipcMain.handle('ontop', (_, v) => { if (out) out.setAlwaysOnTop(v); });

ipcMain.handle('cam-start', () => cam.start(() => out));
ipcMain.handle('cam-stop', () => { cam.stop(); return { ok: true, msg: 'Camera stopped.' }; });
app.on('before-quit', () => cam.stop());

// ---- Audio output routing (e.g. to VB-Cable) ----
let sinkId = null;

async function applySink(wc) {
  if (sinkId === null) return;
  try {
    await wc.executeJavaScript(`document.querySelectorAll('video,audio').forEach(v=>{ if(v.sinkId!==${JSON.stringify(sinkId)}) v.setSinkId(${JSON.stringify(sinkId)}).catch(()=>{}); })`);
  } catch (e) {}
}
setInterval(() => { if (out && !out.isDestroyed()) applySink(out.webContents); }, 2000);

ipcMain.handle('audio-list', async () => {
  if (!out || out.isDestroyed()) return { ok: false, msg: 'Play a video first, then press Refresh.', devices: [] };
  try {
    const devices = await out.webContents.executeJavaScript(`(async()=>{
      try{const s=await navigator.mediaDevices.getUserMedia({audio:true});s.getTracks().forEach(t=>t.stop());}catch(e){}
      const d=await navigator.mediaDevices.enumerateDevices();
      return d.filter(x=>x.kind==='audiooutput').map(x=>({id:x.deviceId,label:x.label||x.deviceId}));
    })()`);
    return { ok: true, msg: devices.length + ' audio devices found', devices };
  } catch (e) {
    return { ok: false, msg: 'Play a video first, then press Refresh.', devices: [] };
  }
});
ipcMain.handle('audio-set', async (_, id) => {
  sinkId = id;
  if (out && !out.isDestroyed()) await applySink(out.webContents);
  return { ok: true };
});
