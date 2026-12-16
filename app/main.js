const { app, BrowserWindow, ipcMain, Menu, nativeTheme } = require('electron');
const path = require('path');
const cam = require('./cam');

// keep the hidden player rendering even though it is off-screen
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');
app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.commandLine.appendSwitch('disable-background-timer-throttling');

let win = null, player = null;
let watchMode = false, sinkId = null, monitor = false;
const sleep = ms => new Promise(r => setTimeout(r, ms));

const BLANK = 'data:text/html;charset=utf-8,' + encodeURIComponent(
  '<body style="margin:0;background:#1a1033;color:#ece8f8;font-family:Segoe UI,Arial;display:flex;align-items:center;justify-content:center;height:100vh;text-align:center">' +
  '<div><div style="font-size:64px;font-weight:700">WebWiz</div><div style="font-size:24px;margin-top:10px;color:#b4abd0">Paste a YouTube link and press Play</div></div></body>');

function parseId(input) {
  input = (input || '').trim();
  let m;
  if ((m = input.match(/[?&]v=([\w-]{11})/))) return m[1];
  if ((m = input.match(/youtu\.be\/([\w-]{11})/))) return m[1];
  if ((m = input.match(/\/(?:shorts|live|embed)\/([\w-]{11})/))) return m[1];
  if (/^[\w-]{11}$/.test(input)) return input;
  return null;
}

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

// Routes the video's sound to the chosen device (e.g. CABLE Input, which feeds the virtual camera)
// and, only when "Hear on this PC" is on, plays a copy on the Windows default speakers.
async function applyAudio(wc) {
  try {
    await wc.executeJavaScript(`(function(sink, mon){
      document.querySelectorAll('video,audio').forEach(function(v){ if(sink!==null && v.sinkId!==sink) v.setSinkId(sink).catch(function(){}); });
      var v=document.querySelector('video'), m=window.__wwMon;
      if(!mon){ if(m){ try{m.a.pause(); m.a.srcObject=null;}catch(e){} window.__wwMon=null; } return; }
      if(!v) return;
      if(m && m.v!==v){ try{m.a.pause(); m.a.srcObject=null;}catch(e){} m=null; window.__wwMon=null; }
      if(!m){
        try{
          var s=v.captureStream(); var a=new Audio(); a.srcObject=s;
          if(a.setSinkId) a.setSinkId('').catch(function(){});
          a.play().catch(function(){});
          window.__wwMon={a:a,v:v};
        }catch(e){}
      } else if(m.a.paused){ m.a.play().catch(function(){}); }
    })(${JSON.stringify(sinkId)}, ${monitor ? 'true' : 'false'})`);
  } catch (e) {}
}

function createPlayer() {
  // Hidden 1280x720 player placed far outside any monitor; WebWiz captures its frames.
  player = new BrowserWindow({
    x: 30000, y: 30000, width: 1280, height: 720, useContentSize: true,
    frame: false, skipTaskbar: true, focusable: false, show: false,
    resizable: false, backgroundColor: '#000000',
    webPreferences: { autoplayPolicy: 'no-user-gesture-required', backgroundThrottling: false }
  });
  player.setMenuBarVisibility(false);
  const wc = player.webContents;
  const run = () => { if (watchMode) applyClean(wc); applyAudio(wc); };
  wc.on('did-finish-load', run);
  wc.on('did-navigate-in-page', run);
  player.showInactive();
  player.setBounds({ x: 30000, y: 30000, width: 1280, height: 720 });
  wc.loadURL(BLANK);
  player.on('closed', () => { player = null; });
}

function createWindow() {
  win = new BrowserWindow({
    width: 640, height: 690, useContentSize: true,
    icon: path.join(__dirname, 'icon.ico'),
    resizable: false, maximizable: false, title: 'WebWiz',
    backgroundColor: '#f5f3fb',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), backgroundThrottling: false }
  });
  win.setMenuBarVisibility(false);
  win.loadFile('control.html');
  win.on('closed', () => { win = null; cam.stop(); app.quit(); });
}

async function previewLoop() {
  while (true) {
    try {
      if (player && !player.isDestroyed() && win && !win.isDestroyed()) {
        const img = await player.webContents.capturePage();
        const s = img.getSize();
        if (s.width > 0 && s.height > 0) {
          const r = img.resize({ width: 598, height: Math.max(1, Math.round(598 * s.height / s.width)), quality: 'good' });
          win.webContents.send('preview', 'data:image/jpeg;base64,' + r.toJPEG(70).toString('base64'));
        }
      }
    } catch (e) {}
    await sleep(80);
  }
}

app.whenReady().then(() => {
  Menu.setApplicationMenu(null);
  createPlayer();
  createWindow();
  previewLoop();
  setInterval(() => { if (player && !player.isDestroyed()) applyAudio(player.webContents); }, 2000);
  setInterval(() => { if (player && !player.isDestroyed() && watchMode) applyClean(player.webContents); }, 4000);
});
app.on('window-all-closed', () => app.quit());
app.on('before-quit', () => cam.stop());

function loadWatch(target) {
  watchMode = true;
  player.webContents.loadURL(target).catch(() => {});
}

ipcMain.handle('play', async (_, url) => {
  url = (url || '').trim();
  if (!/^https?:\/\/|^[\w-]{11}$/.test(url)) return { ok: false, msg: 'Not a valid YouTube link' };
  if (!player || player.isDestroyed()) createPlayer();
  const id = parseId(url);

  if (!id) {
    if (!/youtube\.com|youtu\.be/.test(url)) return { ok: false, msg: 'Not a valid YouTube link' };
    loadWatch(url);
    return { ok: true, msg: 'Playing (watch page)' };
  }

  watchMode = false;
  const wc = player.webContents;
  wc.loadURL(`https://www.youtube.com/embed/${id}?autoplay=1&rel=0&modestbranding=1&playsinline=1`,
    { httpReferrer: 'https://www.youtube.com/' }).catch(() => {});

  // if embedding is blocked (error 152/153, common for live streams), switch to the normal watch page
  const watchUrl = 'https://www.youtube.com/watch?v=' + id;
  const check = async () => {
    try {
      if (!player || player.isDestroyed() || watchMode) return;
      const bad = await wc.executeJavaScript(`(function(){
        if(location.pathname.indexOf('/embed/')!==0) return false;
        var t=(document.body&&document.body.innerText)||'';
        return !!document.querySelector('.ytp-error,.ytp-error-content-wrap') ||
          /Error code|video is unavailable|Video unavailable|Watch video on YouTube/i.test(t);
      })()`);
      if (bad) loadWatch(watchUrl);
    } catch (e) { if (!watchMode) loadWatch(watchUrl); }
  };
  setTimeout(check, 3000);
  setTimeout(check, 6000);
  return { ok: true, msg: 'Playing: ' + id };
});

ipcMain.handle('stop', () => {
  watchMode = false;
  if (player && !player.isDestroyed()) player.webContents.loadURL(BLANK);
  return { ok: true, msg: 'Stopped' };
});

ipcMain.handle('monitor', async (_, on) => {
  monitor = !!on;
  if (player && !player.isDestroyed()) await applyAudio(player.webContents);
  return { ok: true };
});

ipcMain.handle('audio-list', async () => {
  if (!player || player.isDestroyed()) return { ok: false, msg: 'Play a video first, then press Refresh.', devices: [] };
  try {
    const devices = await player.webContents.executeJavaScript(`(async()=>{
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
  if (player && !player.isDestroyed()) await applyAudio(player.webContents);
  return { ok: true };
});

const RESOLUTIONS = ['640x360', '854x480', '1280x720', '1920x1080'];
function setPlayerSize(w, h) {
  if (player && !player.isDestroyed()) player.setBounds({ x: 30000, y: 30000, width: w, height: h });
}
ipcMain.handle('cam-start', async (_, res) => {
  if (!RESOLUTIONS.includes(res)) res = '1280x720';
  const [w, h] = res.split('x').map(Number);
  setPlayerSize(w, h);
  const r = await cam.start(() => player, { w, h }, () => {
    if (win && !win.isDestroyed()) win.webContents.send('cam-state', false);
  });
  if (!r.ok) setPlayerSize(1280, 720);
  return r;
});
ipcMain.handle('cam-stop', () => { cam.stop(); setPlayerSize(1280, 720); return { ok: true, msg: 'Camera stopped.' }; });

ipcMain.handle('theme', (_, t) => {
  const dark = t === 'dark';
  nativeTheme.themeSource = dark ? 'dark' : 'light';
  if (win && !win.isDestroyed()) win.setBackgroundColor(dark ? '#150f26' : '#f5f3fb');
});

// ---- Mouse from the WebWiz preview -> hidden player (x,y are 0..1 inside the preview) ----
ipcMain.on('mouse', (_, e) => {
  if (!player || player.isDestroyed() || !e) return;
  const [cw, ch] = player.getContentSize();
  const x = Math.max(0, Math.min(cw - 1, Math.round((e.x || 0) * cw)));
  const y = Math.max(0, Math.min(ch - 1, Math.round((e.y || 0) * ch)));
  const wc = player.webContents;
  const button = e.button === 2 ? 'right' : e.button === 1 ? 'middle' : 'left';
  try {
    if (e.type === 'move') wc.sendInputEvent({ type: 'mouseMove', x, y });
    else if (e.type === 'down') { wc.sendInputEvent({ type: 'mouseMove', x, y }); wc.sendInputEvent({ type: 'mouseDown', x, y, button, clickCount: 1 }); }
    else if (e.type === 'up') wc.sendInputEvent({ type: 'mouseUp', x, y, button, clickCount: 1 });
    else if (e.type === 'wheel') wc.sendInputEvent({ type: 'mouseWheel', x, y, deltaX: -(e.dx || 0), deltaY: -(e.dy || 0) });
    else if (e.type === 'leave') wc.sendInputEvent({ type: 'mouseLeave', x, y });
  } catch (err) {}
});

// ---- Auto-click the "Skip ad" button when YouTube shows one ----
setInterval(() => {
  if (!player || player.isDestroyed()) return;
  player.webContents.executeJavaScript(`(function(){
    var b=document.querySelector('.ytp-skip-ad-button,.ytp-ad-skip-button,.ytp-ad-skip-button-modern,.ytp-ad-skip-button-container button');
    if(b) b.click();
  })()`).catch(() => {});
}, 1000);
