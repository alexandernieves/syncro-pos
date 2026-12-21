const { BrowserWindow, clipboard, ipcMain, nativeImage, screen, shell, systemPreferences } = require('electron');
const { spawn } = require('child_process');
const path = require('path');

/**
 * Nubi Escritorio: carga la misma ruta /nubi-widget/ (SyncroMascot3D + Thinking Orbs + disfraces)
 * en una ventana transparente y click-through que solo aparece tras iniciar sesión en la cuenta.
 */
let isServer = () => false;
let getMainWin = () => null;
let readCfg = () => ({});
let writeCfg = () => ({});
let getServerUrl = () => null;

let petWin = null;
let enabled = true;
let sessionActive = false;
let windowX = 120;
let windowY = 120;
let busy = false;
let roamTimer = null;
let lastUiState = { outfit: 'none', orbState: 'idle', emotion: undefined, bubble: '' };

const PET_W = 240;
const PET_H = 220;

function widgetUrl() {
  const base = typeof getServerUrl === 'function' ? getServerUrl() : null;
  return base ? `${base.replace(/\/$/, '')}/nubi-widget/` : null;
}

function ensurePetWindow() {
  if (petWin && !petWin.isDestroyed()) return petWin;
  const targetUrl = widgetUrl();
  if (!targetUrl) return null;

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

  petWin.webContents.on('did-finish-load', () => {
    petWin?.webContents.send('nubi-desktop:ui-state', lastUiState);
  });

  petWin.loadURL(targetUrl);
  return petWin;
}

function pushUi(patch) {
  if (!patch || typeof patch !== 'object') return;
  const next = { ...lastUiState };
  if ('outfit' in patch) next.outfit = patch.outfit;
  if ('orbState' in patch) next.orbState = patch.orbState;
  if ('emotion' in patch) next.emotion = patch.emotion;
  if (typeof patch.bubble === 'string') next.bubble = patch.bubble;
  lastUiState = next;
  if (petWin && !petWin.isDestroyed()) {
    petWin.webContents.send('nubi-desktop:ui-state', lastUiState);
  }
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
    if (!enabled || !sessionActive || busy || !petWin || petWin.isDestroyed() || !petWin.isVisible()) return;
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
  if (!enabled || !sessionActive) {
    if (petWin && !petWin.isDestroyed()) petWin.hide();
    return;
  }
  const mw = getMainWin();
  const mainFocused = Boolean(mw && !mw.isDestroyed() && mw.isVisible() && mw.isFocused());
  // Inside Syncro when focused and idle, the web MascotPet handles interaction;
  // outside Syncro (or while carrying a desktop invoice), Nubi jumps out onto the OS desktop.
  if (mainFocused && !busy) {
    if (petWin && !petWin.isDestroyed()) petWin.hide();
    return;
  }
  const w = ensurePetWindow();
  if (w && !w.isVisible()) w.showInactive();
}

function setSessionActive(active) {
  const next = !!active;
  if (next === sessionActive) return;
  sessionActive = next;
  if (!sessionActive && petWin && !petWin.isDestroyed()) {
    petWin.hide();
  } else {
    syncVisibility();
  }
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
  sessionActive = true;
  const w = ensurePetWindow();
  if (w && !w.isVisible()) w.showInactive();
  pushUi({ orbState: 'working', emotion: 'happy', bubble: `Llevando factura a ${displayTarget}...` });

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
      pushUi({ orbState: 'idle', emotion: 'happy', bubble: `¡Factura enviada a ${displayTarget}!` });
    } else if (pasteRes.needsAccessibility) {
      pushUi({ orbState: 'idle', emotion: 'surprised', bubble: 'Chat abierto · presiona Cmd+V y Enter' });
    } else {
      pushUi({ orbState: 'idle', emotion: 'happy', bubble: 'Chat abierto · presiona Ctrl+V y Enter' });
    }
    await delay(3200);
    pushUi({ orbState: 'idle', emotion: undefined, bubble: '' });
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

function init(serverCheck, mainWinGetter, readConfigFn, writeConfigFn, serverUrlFn) {
  isServer = serverCheck;
  getMainWin = mainWinGetter;
  readCfg = readConfigFn;
  writeCfg = writeConfigFn;
  getServerUrl = serverUrlFn;

  const cfg = readCfg() || {};
  enabled = cfg.nubiDesktop !== false;
  sessionActive = false;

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

  ipcMain.handle('nubi-desktop:status', (e) => {
    if (!isServer(e.senderFrame.url)) return null;
    return {
      available: true,
      enabled,
      sessionActive,
      accessibility: process.platform === 'darwin' ? systemPreferences.isTrustedAccessibilityClient(false) : true,
    };
  });

  ipcMain.handle('nubi-desktop:set-enabled', (e, next) => {
    if (!isServer(e.senderFrame.url)) return enabled;
    return setEnabled(next);
  });

  ipcMain.on('nubi-desktop:state', (e, payload) => {
    if (!isServer(e.senderFrame.url) || !payload || typeof payload !== 'object') return;
    if (typeof payload.sessionActive === 'boolean') {
      setSessionActive(payload.sessionActive);
    }
    pushUi(payload);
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
  sessionActive = false;
  if (petWin && !petWin.isDestroyed()) petWin.destroy();
  petWin = null;
}

module.exports = { init, stop, setEnabled, isEnabled, syncVisibility, setSessionActive };
