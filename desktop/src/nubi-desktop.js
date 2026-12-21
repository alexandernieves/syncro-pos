const { BrowserWindow, clipboard, ipcMain, nativeImage, screen, shell, systemPreferences } = require('electron');
const { spawn } = require('child_process');
const path = require('path');

/**
 * Nubi Escritorio: carga /nubi-widget/ (SyncroMascot3D + Thinking Orbs + disfraces + SleepZ)
 * con física real de agarre, lanzamiento, rebote contra bordes del monitor y mirada global al cursor.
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
let vel = { x: 0, y: 0 };
let mode = 'rest'; // 'rest' | 'drag' | 'fly' | 'busy'
let grabOffset = { dx: 0, dy: 0 };
let dragTrail = [];
let tickTimer = null;
let lastCursor = { x: -1, y: -1 };
let lastUiState = { outfit: 'none', orbState: 'idle', emotion: undefined, bubble: '' };

const PET_W = 280;
const PET_H = 260;

function widgetUrl() {
  const base = typeof getServerUrl === 'function' ? getServerUrl() : null;
  return base ? `${base.replace(/\/$/, '')}/nubi-widget/` : null;
}

function workAreaBounds() {
  const display = screen.getDisplayNearestPoint({ x: Math.round(windowX + PET_W / 2), y: Math.round(windowY + PET_H / 2) });
  const area = (display && display.workArea) || screen.getPrimaryDisplay().workArea;
  return {
    minX: area.x - 40,
    maxX: area.x + area.width - PET_W + 40,
    minY: area.y - 60,
    maxY: area.y + area.height - PET_H + 16,
    area,
  };
}

function ensurePetWindow() {
  if (petWin && !petWin.isDestroyed()) return petWin;
  const targetUrl = widgetUrl();
  if (!targetUrl) return null;

  const area = screen.getPrimaryDisplay().workArea;
  windowX = Math.max(area.x, Math.min(area.x + area.width - PET_W, area.x + area.width - PET_W - 24));
  windowY = Math.max(area.y, Math.min(area.y + area.height - PET_H, area.y + area.height - PET_H - 24));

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

function sendEphemeralUi(payload) {
  if (petWin && !petWin.isDestroyed()) {
    petWin.webContents.send('nubi-desktop:ui-state', payload);
  }
}

function flyTo(targetX, targetY, durationMs = 700) {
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
      const arcY = Math.sin(t * Math.PI) * -38;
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

function startPhysicsAndCursorLoop() {
  if (tickTimer) clearInterval(tickTimer);
  let lastTick = Date.now();
  let cursorFrame = 0;

  tickTimer = setInterval(() => {
    const now = Date.now();
    const dt = Math.min(0.05, Math.max(0.001, (now - lastTick) / 1000));
    lastTick = now;

    if (!enabled || !sessionActive || !petWin || petWin.isDestroyed() || !petWin.isVisible()) return;

    const c = screen.getCursorScreenPoint();

    // Dragging: follow OS cursor smoothly and track release velocity over last 90ms
    if (mode === 'drag') {
      const bounds = workAreaBounds();
      windowX = Math.max(bounds.minX, Math.min(bounds.maxX, c.x - grabOffset.dx));
      windowY = Math.max(bounds.minY, Math.min(bounds.maxY, c.y - grabOffset.dy));
      petWin.setPosition(Math.round(windowX), Math.round(windowY), false);

      dragTrail.push({ x: c.x, y: c.y, t: now });
      while (dragTrail.length > 2 && now - dragTrail[0].t > 90) dragTrail.shift();
    } else if (mode === 'fly') {
      // Thrown: exact MascotPet rubber-ball bounce physics across entire monitor
      windowX += vel.x * dt;
      windowY += vel.y * dt;
      const friction = Math.pow(0.55, dt);
      vel.x *= friction;
      vel.y *= friction;

      const bounds = workAreaBounds();
      if (windowX < bounds.minX) {
        windowX = bounds.minX;
        sendEphemeralUi({ bounce: { axis: 'x', speed: vel.x } });
        vel.x = Math.abs(vel.x) * 0.82;
      }
      if (windowX > bounds.maxX) {
        windowX = bounds.maxX;
        sendEphemeralUi({ bounce: { axis: 'x', speed: vel.x } });
        vel.x = -Math.abs(vel.x) * 0.82;
      }
      if (windowY < bounds.minY) {
        windowY = bounds.minY;
        sendEphemeralUi({ bounce: { axis: 'y', speed: vel.y } });
        vel.y = Math.abs(vel.y) * 0.82;
      }
      if (windowY > bounds.maxY) {
        windowY = bounds.maxY;
        sendEphemeralUi({ bounce: { axis: 'y', speed: vel.y } });
        vel.y = -Math.abs(vel.y) * 0.82;
      }

      petWin.setPosition(Math.round(windowX), Math.round(windowY), false);
      if (Math.hypot(vel.x, vel.y) < 45) {
        mode = 'rest';
        vel = { x: 0, y: 0 };
      }
    }

    // Forward global cursor position at ~30Hz only when pointer moves so eyes track cursor across entire desktop
    // and stop updating when idle so Nubi falls asleep after 30s with Zzz
    cursorFrame = (cursorFrame + 1) % 2;
    if (cursorFrame === 0 && (c.x !== lastCursor.x || c.y !== lastCursor.y)) {
      lastCursor = { x: c.x, y: c.y };
      sendEphemeralUi({
        cursor: {
          x: c.x - Math.round(windowX),
          y: c.y - Math.round(windowY),
          moved: true,
        },
      });
    }
  }, 16);
}

function syncVisibility() {
  if (!enabled || !sessionActive) {
    if (petWin && !petWin.isDestroyed()) petWin.hide();
    return;
  }
  const mw = getMainWin();
  const mainFocused = Boolean(mw && !mw.isDestroyed() && mw.isVisible() && mw.isFocused());
  if (mainFocused && mode !== 'busy') {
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
    mode = 'rest';
    vel = { x: 0, y: 0 };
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

  mode = 'busy';
  vel = { x: 0, y: 0 };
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
    mode = 'rest';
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
  startPhysicsAndCursorLoop();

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
    if (mode === 'drag' && !on) return;
    petWin.setIgnoreMouseEvents(!on, on ? undefined : { forward: true });
  });

  ipcMain.on('nubi-desktop:grab-start', (e) => {
    if (!petWin || petWin.isDestroyed() || e.sender !== petWin.webContents) return;
    if (mode === 'busy') return;
    const c = screen.getCursorScreenPoint();
    const now = Date.now();
    mode = 'drag';
    vel = { x: 0, y: 0 };
    grabOffset = { dx: c.x - windowX, dy: c.y - windowY };
    dragTrail = [{ x: c.x, y: c.y, t: now }];
    petWin.setIgnoreMouseEvents(false);
  });

  ipcMain.on('nubi-desktop:grab-end', (e, opts) => {
    if (!petWin || petWin.isDestroyed() || e.sender !== petWin.webContents) return;
    if (mode === 'busy') return;
    const wasTap = !!opts?.tapped;
    petWin.setIgnoreMouseEvents(true, { forward: true });

    if (wasTap) {
      mode = 'rest';
      vel = { x: 0, y: 0 };
      const mw = getMainWin();
      if (mw && !mw.isDestroyed()) {
        if (mw.isMinimized()) mw.restore();
        mw.show();
        mw.focus();
        mw.webContents.send('nubi-desktop:tapped');
      }
      return;
    }

    const c = screen.getCursorScreenPoint();
    const now = Date.now();
    const first = dragTrail[0] || { x: c.x, y: c.y, t: now - 16 };
    const span = Math.max(16, now - first.t) / 1000;
    let vx = (c.x - first.x) / span;
    let vy = (c.y - first.y) / span;
    const sp = Math.hypot(vx, vy);
    const cap = 3200;
    if (sp > cap) {
      vx *= cap / sp;
      vy *= cap / sp;
    }
    if (sp > 120) {
      vel = { x: vx, y: vy };
      mode = 'fly';
    } else {
      vel = { x: 0, y: 0 };
      mode = 'rest';
    }
    dragTrail = [];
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
  if (tickTimer) clearInterval(tickTimer);
  tickTimer = null;
  sessionActive = false;
  if (petWin && !petWin.isDestroyed()) petWin.destroy();
  petWin = null;
}

module.exports = { init, stop, setEnabled, isEnabled, syncVisibility, setSessionActive };
