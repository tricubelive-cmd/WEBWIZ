// Sends frames of the WebWiz Output window to the WebWiz virtual camera.
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

let W = 1280, H = 720;
const HDR = 32;
const DATA_DIR = 'C:\\ProgramData\\WebWiz';
const FRAME_FILE = path.join(DATA_DIR, 'frame.bin');
const CAM_EXE = 'C:\\WebWiz\\cam\\WebWizCam.exe';
const MAGIC = 0x5A495757;

let child = null, running = false, fd = null, seq = 0;
let frameBuf = Buffer.alloc(HDR + W * H * 4 + 4);
const sleep = ms => new Promise(r => setTimeout(r, ms));

function composeFrame(img) {
  const s = img.getSize();
  if (!s.width || !s.height) return false;
  const sc = Math.min(W / s.width, H / s.height);
  const fw = Math.max(1, Math.min(W, Math.round(s.width * sc)));
  const fh = Math.max(1, Math.min(H, Math.round(s.height * sc)));
  const scaled = (fw === s.width && fh === s.height) ? img : img.resize({ width: fw, height: fh, quality: 'good' });
  const bmp = scaled.toBitmap(); // BGRA on Windows
  if (bmp.length < fw * fh * 4) return false;
  const px = new Uint32Array(frameBuf.buffer, frameBuf.byteOffset + HDR, W * H);
  px.fill(0xFF000000); // opaque black (letterbox)
  const ox = Math.floor((W - fw) / 2), oy = Math.floor((H - fh) / 2);
  for (let y = 0; y < fh; y++) {
    const dst = HDR + ((oy + y) * W + ox) * 4;
    bmp.copy(frameBuf, dst, y * fw * 4, (y + 1) * fw * 4);
    // force alpha = 255
    const base = (oy + y) * W + ox;
    for (let x = 0; x < fw; x++) px[base + x] |= 0xFF000000;
  }
  return true;
}

function writeFrame() {
  seq = (seq + 1) >>> 0;
  frameBuf.writeUInt32LE(MAGIC, 0);
  frameBuf.writeUInt32LE(W, 4);
  frameBuf.writeUInt32LE(H, 8);
  frameBuf.writeUInt32LE(seq, 12);
  frameBuf.writeUInt32LE(seq, HDR + W * H * 4);
  fs.writeSync(fd, frameBuf, 0, frameBuf.length, 0);
}

async function loop(getWin) {
  while (running) {
    const t0 = Date.now();
    const win = getWin();
    if (win && !win.isDestroyed()) {
      try {
        const img = await win.webContents.capturePage();
        if (composeFrame(img)) writeFrame();
      } catch (e) { /* skip frame */ }
    }
    await sleep(Math.max(1, 33 - (Date.now() - t0)));
  }
}

function start(getWin, res, onExit) {
  return new Promise(resolve => {
    if (running) return resolve({ ok: true, msg: 'Camera already running' });
    if (!fs.existsSync(CAM_EXE) || !fs.existsSync(DATA_DIR)) {
      return resolve({ ok: false, msg: 'Camera is not installed. Run Install.bat as administrator first.' });
    }
    try {
      W = (res && res.w) || 1280; H = (res && res.h) || 720;
      frameBuf = Buffer.alloc(HDR + W * H * 4 + 4);
      fs.writeFileSync(path.join(DATA_DIR, 'config.txt'), W + 'x' + H); // read by the camera when it starts
    } catch (e) { return resolve({ ok: false, msg: 'Cannot write camera settings: ' + e.message }); }
    try { fd = fs.openSync(FRAME_FILE, fs.existsSync(FRAME_FILE) ? 'r+' : 'w+'); }
    catch (e) { return resolve({ ok: false, msg: 'Cannot open frame file: ' + e.message }); }

    child = spawn(CAM_EXE, [], { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
    let done = false, out = '';
    const finish = r => { if (!done) { done = true; resolve(r); } };
    const timer = setTimeout(() => { stop(); finish({ ok: false, msg: 'Camera did not start (timeout).' }); }, 10000);

    child.stdout.on('data', d => {
      out += d.toString();
      if (out.includes('OK')) {
        clearTimeout(timer);
        running = true; seq = 0;
        loop(getWin);
        finish({ ok: true, msg: 'Camera started. Select "WebWiz Camera" in your app.' });
      } else if (out.includes('ERR')) {
        clearTimeout(timer);
        const line = out.split('\n').find(l => l.startsWith('ERR')) || out;
        stop();
        finish({ ok: false, msg: 'Camera failed: ' + line.trim() + ' (Windows 11 + Install.bat needed)' });
      }
    });
    child.on('error', e => { clearTimeout(timer); stop(); finish({ ok: false, msg: 'Cannot run camera: ' + e.message }); });
    child.on('exit', () => { const was = running; running = false; child = null; finish({ ok: false, msg: 'Camera process exited.' }); if (was && onExit) onExit(); });
  });
}

function stop() {
  running = false;
  if (child) { try { child.stdin.write('q'); child.stdin.end(); } catch (e) {} const c = child; setTimeout(() => { try { c.kill(); } catch (e) {} }, 1500); child = null; }
  if (fd !== null) { try { fs.closeSync(fd); } catch (e) {} fd = null; }
}

module.exports = { start, stop, isRunning: () => running };
