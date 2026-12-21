const { BrowserWindow, clipboard, ipcMain, nativeImage, screen, shell, systemPreferences } = require('electron');
const { spawn } = require('child_process');
const path = require('path');

/**
 * Nubi Escritorio: ventana transparente flotante que permite a Nubi pasear por todo el escritorio
 * (encima de cualquier aplicación) y cruzar hasta WhatsApp Desktop para entregar comprobantes.
 */
let isServer = () => false;
let getMainWin = () => null;
let readCfg = () => ({});
let writeCfg = () => ({});

let petWin = null;
let enabled = true;
let windowX = 120;
let windowY = 120;
let busy = false;
let roamTimer = null;

const PET_W = 240;
const PET_H = 180;

const PET_HTML = String.raw`<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8" />
<style>
  * { box-sizing: border-box; user-select: none; -webkit-user-select: none; }
  html, body {
    margin: 0;
    width: 100%;
    height: 100%;
    overflow: hidden;
    background: transparent;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
  }
  .stage {
    position: relative;
    width: 100%;
    height: 100%;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: flex-end;
    padding-bottom: 10px;
    pointer-events: none;
  }
  .bubble {
    max-width: 224px;
    margin-bottom: 8px;
    padding: 7px 11px;
    border-radius: 14px;
    background: rgba(18, 18, 22, 0.92);
    color: #fff;
    font-size: 11.5px;
    font-weight: 600;
    line-height: 1.3;
    text-align: center;
    border: 1px solid rgba(167, 139, 250, 0.45);
    box-shadow: 0 10px 24px rgba(0, 0, 0, 0.28);
    opacity: 0;
    transform: translateY(6px) scale(0.95);
    transition: opacity .22s ease, transform .22s ease;
    pointer-events: auto;
  }
  .bubble.show {
    opacity: 1;
    transform: translateY(0) scale(1);
  }
  .pet-wrap {
    position: relative;
    width: 96px;
    height: 96px;
    border-radius: 999px;
    cursor: grab;
    pointer-events: auto;
    animation: floaty 3.2s ease-in-out infinite;
    transition: transform .2s ease;
  }
  .pet-wrap:active { cursor: grabbing; transform: scale(0.96); }
  .orb-ring {
    position: absolute;
    inset: -5px;
    border-radius: 999px;
    background: conic-gradient(from 0deg, rgba(139,92,246,.75), rgba(34,211,238,.75), rgba(16,185,129,.7), rgba(139,92,246,.75));
    filter: blur(4px);
    opacity: 0;
    transition: opacity .25s ease;
    animation: spin 2.2s linear infinite;
  }
  .pet-wrap.active .orb-ring { opacity: 0.9; }
  .sphere {
    position: relative;
    width: 96px;
    height: 96px;
    border-radius: 999px;
    background: radial-gradient(circle at 32% 28%, #ffffff 0%, #f4f6fb 48%, #d7deeb 85%, #b9c3d6 100%);
    box-shadow:
      inset -8px -10px 18px rgba(100, 116, 139, 0.28),
      inset 6px 6px 14px rgba(255, 255, 255, 0.95),
      0 12px 28px rgba(15, 23, 42, 0.28);
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 16px;
    overflow: hidden;
  }
  .gloss {
    position: absolute;
    top: 10px;
    left: 18px;
    width: 34px;
    height: 16px;
    border-radius: 999px;
    background: rgba(255, 255, 255, 0.85);
    transform: rotate(-22deg);
    filter: blur(1px);
  }
  .eye {
    width: 13px;
    height: 19px;
    border-radius: 999px;
    background: radial-gradient(circle at 35% 30%, #334155 0%, #090d16 55%, #000 100%);
    box-shadow: 0 2px 4px rgba(0,0,0,0.3);
    transition: all .22s ease;
    position: relative;
  }
  .eye::after {
    content: "";
    position: absolute;
    top: 3px;
    left: 3px;
    width: 4px;
    height: 4px;
    border-radius: 999px;
    background: rgba(255,255,255,0.88);
  }
  .pet-wrap.happy .eye {
    height: 11px;
    border-radius: 999px 999px 0 0;
    background: transparent;
    border-top: 4.5px solid #090d16;
    box-shadow: none;
  }
  .pet-wrap.happy .eye::after { display: none; }
  .pet-wrap.sleeping .eye {
    height: 3.5px;
    width: 14px;
    border-radius: 999px;
    margin-top: 6px;
  }
  .pet-wrap.sleeping .eye::after { display: none; }
  .pet-wrap.surprised .eye {
    width: 16px;
    height: 22px;
  }
  @keyframes floaty {
    0%, 100% { transform: translateY(0px); }
    50% { transform: translateY(-5px); }
  }
  @keyframes spin {
    to { transform: rotate(360deg); }
  }
</style>
</head>
<body>
  <div class="stage">
    <div id="bubble" class="bubble"></div>
    <div id="pet" class="pet-wrap" title="Nubi Escritorio · Arrastra o toca para abrir Syncro">
      <div class="orb-ring"></div>
      <div class="sphere">
        <div class="gloss"></div>
        <div class="eye"></div>
        <div class="eye"></div>
      </div>
    </div>
  </div>
<script>
  const pet = document.getElementById('pet');
  const bubble = document.getElementById('bubble');
  let dragStart = null;
  let moved = false;

  const setInteractive = (on) => window.nubiHost?.setInteractive(on);
  pet.addEventListener('mouseenter', () => setInteractive(true));
  pet.addEventListener('mouseleave', () => { if (!dragStart) setInteractive(false); });
  bubble.addEventListener('mouseenter', () => setInteractive(true));
  bubble.addEventListener('mouseleave', () => { if (!dragStart) setInteractive(false); });

  pet.addEventListener('mousedown', (e) => {
    dragStart = { x: e.screenX, y: e.screenY };
    moved = false;
  });
  window.addEventListener('mousemove', (e) => {
    if (!dragStart) return;
    const dx = e.screenX - dragStart.x;
    const dy = e.screenY - dragStart.y;
    if (!moved && Math.abs(dx) + Math.abs(dy) > 4) moved = true;
    if (moved) {
      dragStart = { x: e.screenX, y: e.screenY };
      window.nubiHost?.moveBy(dx, dy);
    }
  });
  window.addEventListener('mouseup', () => {
    const wasTap = dragStart && !moved;
    dragStart = null;
    setInteractive(false);
    if (wasTap) window.nubiHost?.tapped();
  });

  window.addEventListener('message', (ev) => {
    const d = ev.data || {};
    if (typeof d.mood === 'string') {
      pet.classList.remove('happy', 'sleeping', 'surprised');
      if (d.mood && d.mood !== 'normal') pet.classList.add(d.mood);
    }
    if (typeof d.active === 'boolean') {
      pet.classList.toggle('active', d.active);
    }
    if (d.bubble) {
      bubble.textContent = String(d.bubble);
      bubble.classList.add('show');
    } else if (d.bubble === '') {
      bubble.classList.remove('show');
    }
  });
</script>
</body>
</html>`;

function ensurePetWindow() {
  if (petWin && !petWin.isDestroyed()) return petWin;
  const area = screen.getPrimaryDisplay().workArea;
  windowX = Math.max(area.x + 24, Math.min(area.x + area.width - PET_W - 24, windowX || area.x + area.width - PET_W - 28));
  windowY = Math.max(area.y + 24, Math.min(area.y + area.height - PET_H - 24, windowY || area.y + area.height - PET_H - 28));

  petWin = new BrowserWindow({
    width: PET_W,
    height: PET_H,
    x: Math.round(windowX),
    y: Math.round(windowY),
    frame: false,
    transparent: true,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    focusable: false,
    hasShadow: false,
    show: false,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      preload: path.join(__dirname, 'nubi-preload.js'),
    },
  });
  petWin.setAlwaysOnTop(true, 'screen-saver');
  petWin.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  petWin.setIgnoreMouseEvents(true, { forward: true });
  petWin.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(PET_HTML)}`);

  return petWin;
}

function pushUi(payload) {
  if (!petWin || petWin.isDestroyed()) return;
  petWin.webContents.executeJavaScript(`window.postMessage(${JSON.stringify(payload)}, '*');`).catch(() => {});
}

function flyTo(targetX, targetY, durationMs = 750) {
  return new Promise((resolve) => {
    if (!petWin || petWin.isDestroyed()) return resolve();
    const startX = windowX;
    const startY = windowY;
    const started = Date.now();
    const timer = setInterval(() => {
      if (!petWin || petWin.isDestroyed()) {
        clearInterval(timer);
        return resolve();
      }
      const t = Math.min(1, (Date.now() - started) / Math.max(120, durationMs));
      const ease = 1 - Math.pow(1 - t, 3);
      const arcY = Math.sin(t * Math.PI) * -36;
      windowX = startX + (targetX - startX) * ease;
      windowY = startY + (targetY - startY) * ease + arcY;
      petWin.setPosition(Math.round(windowX), Math.round(windowY), false);
      if (t >= 1) {
        clearInterval(timer);
        resolve();
      }
    }, 16);
  });
}

function startRoamLoop() {
  if (roamTimer) clearInterval(roamTimer);
  roamTimer = setInterval(() => {
    if (!enabled || busy || !petWin || petWin.isDestroyed() || !petWin.isVisible()) return;
    const area = screen.getPrimaryDisplay().workArea;
    const minX = area.x + 16;
    const maxX = Math.max(minX + 10, area.x + area.width - PET_W - 16);
    const minY = area.y + 16;
    const maxY = Math.max(minY + 10, area.y + area.height - PET_H - 16);
    const tx = minX + Math.random() * (maxX - minX);
    const ty = minY + Math.random() * (maxY - minY);
    void flyTo(tx, ty, 1400);
  }, 9000);
}

function syncVisibility() {
  if (!enabled) {
    if (petWin && !petWin.isDestroyed()) petWin.hide();
    return;
  }
  const mw = getMainWin();
  const mainFocused = Boolean(mw && !mw.isDestroyed() && mw.isVisible() && mw.isFocused());
  // Outside Syncro (or during an active desktop task), float freely across the OS desktop;
  // when Syncro is focused and idle, yield cleanly to the web MascotPet so there aren't two Nubis.
  if (mainFocused && !busy) {
    if (petWin && !petWin.isDestroyed()) petWin.hide();
    return;
  }
  const w = ensurePetWindow();
  if (!w.isVisible()) w.showInactive();
}

function delay(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function runPasteAndEnter() {
  return new Promise((resolve) => {
    if (process.platform === 'darwin') {
      if (!systemPreferences.isTrustedAccessibilityClient(false)) {
        return resolve({ autoPasted: false, needsAccessibility: true });
      }
      const script = [
        'tell application "WhatsApp" to activate',
        'delay 0.45',
        'tell application "System Events"',
        '  keystroke "v" using {command down}',
        '  delay 0.7',
        '  key code 36',
        'end tell',
      ].join('\n');
      const proc = spawn('/usr/bin/osascript', ['-e', script], { stdio: 'ignore' });
      proc.on('exit', (code) => resolve({ autoPasted: code === 0, needsAccessibility: false }));
      proc.on('error', () => resolve({ autoPasted: false, needsAccessibility: false }));
      return;
    }
    if (process.platform === 'win32') {
      const ps = [
        "$ws = New-Object -ComObject WScript.Shell;",
        "$null = $ws.AppActivate('WhatsApp');",
        "Start-Sleep -Milliseconds 450;",
        "$ws.SendKeys('^v');",
        "Start-Sleep -Milliseconds 700;",
        "$ws.SendKeys('{ENTER}');",
      ].join(' ');
      const proc = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-Command', ps], {
        stdio: 'ignore',
        windowsHide: true,
      });
      proc.on('exit', (code) => resolve({ autoPasted: code === 0, needsAccessibility: false }));
      proc.on('error', () => resolve({ autoPasted: false, needsAccessibility: false }));
      return;
    }
    resolve({ autoPasted: false, needsAccessibility: false });
  });
}

async function sendWhatsAppInvoice({ phone, clientName, caption, imageDataUrl }) {
  const cleanPhone = String(phone || '').replace(/\D/g, '');
  if (!cleanPhone || cleanPhone.length < 7) {
    throw new Error('Número de WhatsApp inválido');
  }
  const displayTarget = clientName ? String(clientName).trim() : `+${cleanPhone}`;

  busy = true;
  const w = ensurePetWindow();
  if (!w.isVisible()) w.showInactive();
  pushUi({ active: true, mood: 'happy', bubble: `Llevando factura a ${displayTarget}...` });

  try {
    if (imageDataUrl && String(imageDataUrl).startsWith('data:image/')) {
      const img = nativeImage.createFromDataURL(String(imageDataUrl));
      if (!img.isEmpty()) clipboard.writeImage(img);
    }

    const area = screen.getPrimaryDisplay().workArea;
    await flyTo(area.x + area.width * 0.62, area.y + area.height * 0.25, 650);

    const waUrl = `whatsapp://send?phone=${cleanPhone}&text=${encodeURIComponent(String(caption || ''))}`;
    await shell.openExternal(waUrl);
    await delay(1450);

    const pasteRes = await runPasteAndEnter();
    if (pasteRes.autoPasted) {
      pushUi({ active: false, mood: 'happy', bubble: `¡Factura enviada a ${displayTarget}!` });
    } else if (pasteRes.needsAccessibility) {
      pushUi({ active: false, mood: 'surprised', bubble: 'Chat abierto · presiona Cmd+V y Enter' });
    } else {
      pushUi({ active: false, mood: 'happy', bubble: 'Chat abierto · presiona Ctrl+V y Enter' });
    }
    await delay(3200);
    pushUi({ active: false, mood: 'normal', bubble: '' });
    return { ok: true, ...pasteRes };
  } finally {
    busy = false;
    syncVisibility();
  }
}

function setEnabled(next) {
  enabled = !!next;
  writeCfg({ nubiDesktop: enabled });
  syncVisibility();
  return enabled;
}

function isEnabled() {
  return enabled;
}

function init(serverCheck, mainWinGetter, readConfigFn, writeConfigFn) {
  isServer = serverCheck;
  getMainWin = mainWinGetter;
  readCfg = readConfigFn;
  writeCfg = writeConfigFn;

  const cfg = readCfg() || {};
  enabled = cfg.nubiDesktop !== false;

  const attachMainEvents = () => {
    const mw = getMainWin();
    if (!mw || mw.isDestroyed()) return;
    mw.on('focus', syncVisibility);
    mw.on('blur', syncVisibility);
    mw.on('hide', syncVisibility);
    mw.on('show', syncVisibility);
  };
  setTimeout(attachMainEvents, 600);
  startRoamLoop();
  syncVisibility();

  ipcMain.handle('nubi-desktop:status', (e) => {
    if (!isServer(e.senderFrame.url)) return null;
    return {
      available: true,
      enabled,
      accessibility: process.platform === 'darwin' ? systemPreferences.isTrustedAccessibilityClient(false) : true,
    };
  });

  ipcMain.handle('nubi-desktop:set-enabled', (e, next) => {
    if (!isServer(e.senderFrame.url)) return enabled;
    return setEnabled(next);
  });

  ipcMain.on('nubi-desktop:state', (e, payload) => {
    if (!isServer(e.senderFrame.url)) return;
    pushUi(payload || {});
  });

  ipcMain.handle('nubi-desktop:send-whatsapp', (e, payload) => {
    if (!isServer(e.senderFrame.url)) return { ok: false };
    return sendWhatsAppInvoice(payload || {});
  });

  ipcMain.on('nubi-desktop:interactive', (e, on) => {
    if (!petWin || petWin.isDestroyed() || e.sender !== petWin.webContents) return;
    petWin.setIgnoreMouseEvents(!on, on ? undefined : { forward: true });
  });

  ipcMain.on('nubi-desktop:move', (e, { dx, dy }) => {
    if (!petWin || petWin.isDestroyed() || e.sender !== petWin.webContents) return;
    const d = screen.getPrimaryDisplay().workArea;
    windowX = Math.max(d.x, Math.min(d.x + d.width - PET_W, windowX + (Number(dx) || 0)));
    windowY = Math.max(d.y, Math.min(d.y + d.height - PET_H, windowY + (Number(dy) || 0)));
    petWin.setPosition(Math.round(windowX), Math.round(windowY), false);
  });

  ipcMain.on('nubi-desktop:tap', (e) => {
    if (!petWin || petWin.isDestroyed() || e.sender !== petWin.webContents) return;
    const mw = getMainWin();
    if (mw && !mw.isDestroyed()) {
      if (mw.isMinimized()) mw.restore();
      mw.show();
      mw.focus();
      mw.webContents.send('nubi-desktop:tapped');
    }
  });

  ipcMain.on('nubi-desktop:request-accessibility', (e) => {
    if (!isServer(e.senderFrame.url)) return;
    if (process.platform === 'darwin') {
      systemPreferences.isTrustedAccessibilityClient(true);
    }
  });
}

function stop() {
  if (roamTimer) clearInterval(roamTimer);
  roamTimer = null;
  if (petWin && !petWin.isDestroyed()) petWin.destroy();
  petWin = null;
}

module.exports = { init, stop, setEnabled, isEnabled, syncVisibility };
