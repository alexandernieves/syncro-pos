const { app, BrowserWindow, Menu, ipcMain, shell, dialog, net, desktopCapturer, session, Tray, nativeImage, clipboard, systemPreferences } = require('electron');
const { spawn } = require('child_process');
const crypto = require('crypto');
const { autoUpdater } = require('electron-updater');
const fs = require('fs');
const path = require('path');
const pkg = require('../package.json');
const gymBridge = require('./gym-bridge-host');
const biometric = require('./biometric');
const remoteDesktop = require('./remote-desktop');
const nubiDesktop = require('./nubi-desktop');

/**
 * The desktop app is a window on the business's Syncro server: screens update with the web,
 * and a new release is only needed for what lives here (printing, startup, the menu).
 */

const CONFIG_FILE = path.join(app.getPath('userData'), 'config.json');
const SETUP_PAGE = path.join(__dirname, 'setup.html');
const UPDATE_EVERY_MS = 60 * 60 * 1000;

function readConfig() {
  try {
    return JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8'));
  } catch {
    return {};
  }
}

function writeConfig(patch) {
  const next = { ...readConfig(), ...patch };
  fs.mkdirSync(path.dirname(CONFIG_FILE), { recursive: true });
  fs.writeFileSync(CONFIG_FILE, JSON.stringify(next, null, 2));
  return next;
}

/** https only, except a server on this same computer while developing. */
function cleanServer(input) {
  try {
    const u = new URL(String(input || '').trim());
    const local = ['localhost', '127.0.0.1'].includes(u.hostname);
    if (u.protocol !== 'https:' && !(local && u.protocol === 'http:')) return null;
    return u.origin;
  } catch {
    return null;
  }
}

const serverUrl = () => cleanServer(readConfig().serverUrl) || cleanServer(pkg.syncro.defaultServer);
const isServer = (url) => {
  try {
    return new URL(url).origin === serverUrl();
  } catch {
    return false;
  }
};
const isSetup = (url) => url.startsWith('file:') && url.includes('setup.html');

let win;

function showSetup(mode) {
  win.loadFile(SETUP_PAGE, { query: { mode, server: serverUrl() || '' } });
}

// The desktop app goes straight to the login (or the panel when signed in), never the public landing page
const LOGIN_PATH = '/login/';
const isLanding = (url) => {
  try {
    return isServer(url) && new URL(url).pathname === '/';
  } catch {
    return false;
  }
};

function openServer() {
  const url = serverUrl();
  if (!url) return showSetup('server');
  win.loadURL(url + LOGIN_PATH);
}

function createWindow() {
  win = new BrowserWindow({
    width: 1366,
    height: 860,
    minWidth: 1024,
    minHeight: 640,
    title: 'Nubi',
    icon: path.join(__dirname, '../build/icon.png'),
    backgroundColor: '#0b0b0c',
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      // Hidden or behind other windows it keeps listening (support messages, notices)
      backgroundThrottling: false,
    },
  });
  win.maximize();
  win.once('ready-to-show', () => win.show());

  // Closing the window hides it: Syncro keeps running so support messages and notices still arrive
  // (and the face reader bridge keeps syncing). It comes back from the Dock / the icon by the clock.
  // Cmd+Q (or "Salir") really quits.
  win.on('close', (e) => {
    if (quitting) return;
    e.preventDefault();
    win.hide();
    if (!hiddenHintShown && process.platform === 'win32' && tray) {
      hiddenHintShown = true;
      tray.displayBalloon({
        title: 'Nubi sigue abierto',
        content: gymBridge.running()
          ? 'El lector facial sigue conectado y te avisaremos de mensajes nuevos. Para volver, haz clic en este ícono junto al reloj.'
          : 'Te avisaremos de mensajes nuevos. Para volver a Nubi, haz clic en este ícono junto al reloj.',
        iconType: 'info',
      });
    }
  });

  // No connection or the server is down: a page to retry or change the server
  win.webContents.on('did-fail-load', (_e, code, _desc, url, isMainFrame) => {
    if (!isMainFrame || code === -3 || isSetup(url)) return; // -3: the load was replaced by another
    showSetup('offline');
  });

  // Logging out or a link to the home page lands on the login instead
  const skipLanding = (_e, url) => {
    if (isLanding(url)) win.loadURL(serverUrl() + LOGIN_PATH);
    try {
      const p = new URL(url).pathname;
      if (p === '/' || p.startsWith('/login') || p.startsWith('/register')) {
        nubiDesktop.setSessionActive(false);
      }
    } catch { /* ignore */ }
  };
  win.webContents.on('did-navigate', skipLanding);
  win.webContents.on('did-navigate-in-page', skipLanding);

  // Links outside the server open in the browser
  win.webContents.on('will-navigate', (e, url) => {
    if (isServer(url) || isSetup(url)) return;
    e.preventDefault();
    if (/^https?:/.test(url)) shell.openExternal(url);
  });
  win.webContents.setWindowOpenHandler(({ url }) => {
    // Print and preview windows that the panel writes itself
    if (url === 'about:blank' || url === '' || isServer(url)) return { action: 'allow' };
    if (/^https?:/.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });

  openServer();
}

// ── Remote assistance ───────────────────────────────────────────────────────
// The Syncro team can see this window and, if the person allows it, click and type in it.
// Only this window: the screen share picks Syncro's own window, and input events go to its page.

const INPUT_TYPES = new Set(['mouseMove', 'mouseDown', 'mouseUp', 'mouseWheel', 'keyDown', 'keyUp', 'char']);

ipcMain.on('remote-input', (e, ev) => {
  if (!isServer(e.senderFrame.url) || !ev || !INPUT_TYPES.has(ev.type)) return;
  const target = BrowserWindow.fromWebContents(e.sender);
  if (!target || target.isDestroyed()) return;
  const clean = { type: ev.type };
  for (const k of ['x', 'y', 'deltaX', 'deltaY', 'clickCount']) if (Number.isFinite(ev[k])) clean[k] = ev[k];
  if (['left', 'middle', 'right'].includes(ev.button)) clean.button = ev.button;
  if (typeof ev.keyCode === 'string' && ev.keyCode.length <= 20) clean.keyCode = ev.keyCode;
  if (Array.isArray(ev.modifiers)) clean.modifiers = ev.modifiers.filter((m) => ['shift', 'control', 'alt', 'meta'].includes(m));
  target.webContents.sendInputEvent(clean);
});

function allowOwnWindowCapture() {
  session.defaultSession.setDisplayMediaRequestHandler(async (request, callback) => {
    try {
      if (!isServer(request.frame?.url || request.securityOrigin || '')) return callback({});
      // The person accepted help over the whole computer: the main screen
      if (remoteDesktop.active()) {
        const screenSrc = await remoteDesktop.screenSource();
        return callback(screenSrc ? { video: screenSrc } : {});
      }
      const sources = await desktopCapturer.getSources({ types: ['window'] });
      const own = win && !win.isDestroyed() ? sources.find((s) => s.id === win.getMediaSourceId()) : null;
      callback(own ? { video: own } : {});
    } catch {
      callback({});
    }
  });
}

// ── Printing ────────────────────────────────────────────────────────────────

/** Prints a ticket page: straight to the chosen printer, or with the print dialog if none was chosen. */
async function printHtml(html, paper) {
  const printer = readConfig().printer || '';
  const job = new BrowserWindow({ show: false, webPreferences: { sandbox: true, javascript: false } });
  try {
    await job.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
    // Give the logo a moment so it doesn't print blank
    await new Promise((r) => setTimeout(r, 300));
    return await new Promise((resolve) => {
      job.webContents.print(
        { silent: Boolean(printer), deviceName: printer || undefined, printBackground: true, margins: { marginType: paper === 'a4' ? 'default' : 'none' } },
        (ok, reason) => resolve({ ok, reason: ok ? undefined : reason }),
      );
    });
  } finally {
    job.destroy();
  }
}

ipcMain.handle('print-html', (e, payload) => {
  if (!isServer(e.senderFrame.url)) return { ok: false, reason: 'not-allowed' };
  const html = String(payload?.html || '');
  if (!html || html.length > 5_000_000) return { ok: false, reason: 'invalid' };
  return printHtml(html, payload?.paper);
});

ipcMain.handle('printer-info', async (e) => {
  if (!isServer(e.senderFrame.url)) return null;
  return { printer: readConfig().printer || null };
});

// ── WhatsApp Web single persistent window + native Chromium auto-paste (Mac & Windows) ──

const WA_USER_AGENT = process.platform === 'win32'
  ? 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
  : 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

let waWin = null;
let waSendSeq = 0;

function toDirectWebWhatsAppUrl(rawUrl) {
  try {
    const u = new URL(String(rawUrl || ''));
    if (u.hostname === 'wa.me') {
      const phone = u.pathname.replace(/\D/g, '');
      const text = u.searchParams.get('text') || '';
      return `https://web.whatsapp.com/send?phone=${encodeURIComponent(phone)}&text=${encodeURIComponent(text)}`;
    }
    if (u.hostname === 'api.whatsapp.com' && u.pathname.startsWith('/send')) {
      return `https://web.whatsapp.com/send${u.search}`;
    }
    return u.toString();
  } catch {
    return rawUrl;
  }
}

function ensureWaWindow() {
  if (waWin && !waWin.isDestroyed()) return waWin;
  const waSession = session.fromPartition('persist:whatsapp-web');
  waSession.setUserAgent(WA_USER_AGENT);

  waWin = new BrowserWindow({
    width: 1120,
    height: 760,
    minWidth: 760,
    minHeight: 540,
    title: 'WhatsApp Web · Nubi',
    icon: path.join(__dirname, '../build/icon.png'),
    backgroundColor: '#111b21',
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      partition: 'persist:whatsapp-web',
    },
  });
  waWin.setMenuBarVisibility(false);
  waWin.webContents.setUserAgent(WA_USER_AGENT);
  waWin.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  waWin.on('close', (e) => {
    if (!quitting) {
      e.preventDefault();
      waWin.hide();
    }
  });
  waWin.on('closed', () => {
    waWin = null;
  });
  return waWin;
}

async function waitForComposerAndPaste(targetWin, img, seq) {
  const deadline = Date.now() + 45_000;
  while (Date.now() < deadline) {
    if (seq !== waSendSeq || targetWin.isDestroyed()) return false;
    try {
      const ready = await targetWin.webContents.executeJavaScript(`(() => {
        const qr = document.querySelector('canvas[aria-label]');
        if (qr) return false;
        const box = document.querySelector('footer div[contenteditable="true"], div[contenteditable="true"][data-tab="10"]');
        if (!box) return false;
        const r = box.getBoundingClientRect();
        if (r.width < 40 || r.height < 12) return false;
        box.focus();
        return true;
      })()`, true);
      if (ready) {
        await new Promise((r) => setTimeout(r, 300));
        if (seq !== waSendSeq || targetWin.isDestroyed()) return false;
        if (img && !img.isEmpty()) clipboard.writeImage(img);
        if (targetWin.isMinimized()) targetWin.restore();
        targetWin.show();
        targetWin.focus();
        targetWin.webContents.focus();
        targetWin.webContents.paste();

        await new Promise((r) => setTimeout(r, 450));
        if (seq !== waSendSeq || targetWin.isDestroyed()) return true;
        const hasPreview = await targetWin.webContents.executeJavaScript(`(() => {
          return !!document.querySelector('img[src^="blob:"]');
        })()`, true).catch(() => false);
        if (!hasPreview) {
          await targetWin.webContents.executeJavaScript(`(() => {
            const box = document.querySelector('footer div[contenteditable="true"], div[contenteditable="true"][data-tab="10"]');
            if (box) box.focus();
          })()`, true).catch(() => undefined);
          if (img && !img.isEmpty()) clipboard.writeImage(img);
          targetWin.webContents.paste();
        }
        return true;
      }
    } catch {
      /* page navigating; keep polling */
    }
    await new Promise((r) => setTimeout(r, 350));
  }
  return false;
}

ipcMain.handle('whatsapp-web:paste', async (e, payload) => {
  if (!isServer(e.senderFrame.url)) return { ok: false, copied: false, autoPasted: false };
  const rawUrl = String(payload?.url || '');
  const imageDataUrl = String(payload?.imageDataUrl || '');

  let copied = false;
  let img = null;
  if (imageDataUrl.startsWith('data:image/')) {
    img = nativeImage.createFromDataURL(imageDataUrl);
    if (!img.isEmpty()) {
      clipboard.writeImage(img);
      copied = true;
    }
  }

  if (/^https:\/\/(web\.whatsapp\.com|wa\.me|api\.whatsapp\.com)\//i.test(rawUrl)) {
    const seq = ++waSendSeq;
    const directUrl = toDirectWebWhatsAppUrl(rawUrl);
    const w = ensureWaWindow();
    if (w.isMinimized()) w.restore();
    w.show();
    w.focus();
    await w.loadURL(directUrl, { userAgent: WA_USER_AGENT }).catch(() => undefined);
    if (copied && img) {
      const autoPasted = await waitForComposerAndPaste(w, img, seq);
      return { ok: true, copied, autoPasted, needsAccessibility: false };
    }
    return { ok: true, copied, autoPasted: false, needsAccessibility: false };
  }

  return { ok: true, copied, autoPasted: false, needsAccessibility: false };
});

ipcMain.handle('whatsapp-web:request-accessibility', (e) => {
  if (!isServer(e.senderFrame.url)) return false;
  return true;
});

// ── Google OAuth inside Nubi Desktop ────────────────────────────────────────

const isGoogleOAuthHost = (rawUrl) => {
  try {
    const u = new URL(rawUrl);
    if (u.protocol !== 'https:') return false;
    const h = u.hostname.toLowerCase();
    return (
      h === 'accounts.google.com' ||
      h.endsWith('.google.com') ||
      h === 'accounts.youtube.com' ||
      h.endsWith('.gstatic.com') ||
      h.endsWith('.googleusercontent.com')
    );
  } catch {
    return false;
  }
};

ipcMain.handle('auth:google', async (e, rawUrl) => {
  if (!isServer(e.senderFrame.url)) return { ok: false, error: 'not-allowed' };
  const targetUrl = String(rawUrl || '');
  if (!isServer(targetUrl)) return { ok: false, error: 'Dirección inválida' };

  return await new Promise((resolve) => {
    let settled = false;
    const done = (res) => {
      if (settled) return;
      settled = true;
      resolve(res);
    };

    const authSession = session.fromPartition('persist:google-auth');
    authSession.setUserAgent(WA_USER_AGENT);

    const authWin = new BrowserWindow({
      width: 520,
      height: 680,
      parent: win && !win.isDestroyed() ? win : undefined,
      modal: Boolean(win && !win.isDestroyed()),
      title: 'Continuar con Google · Nubi',
      icon: path.join(__dirname, '../build/icon.png'),
      backgroundColor: '#ffffff',
      webPreferences: {
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        partition: 'persist:google-auth',
      },
    });
    authWin.setMenuBarVisibility(false);
    authWin.webContents.setUserAgent(WA_USER_AGENT);

    const checkCallbackUrl = (ev, url) => {
      try {
        const u = new URL(url);
        if (isServer(url) && u.pathname.startsWith('/login')) {
          ev.preventDefault();
          done({ ok: true, redirectUrl: url });
          if (!authWin.isDestroyed()) authWin.close();
          return true;
        }
        if (isServer(url) || isGoogleOAuthHost(url)) return false;
        ev.preventDefault();
        if (/^https?:\/\//i.test(url)) shell.openExternal(url);
        return true;
      } catch {
        return false;
      }
    };

    authWin.webContents.on('will-redirect', checkCallbackUrl);
    authWin.webContents.on('will-navigate', checkCallbackUrl);
    authWin.webContents.setWindowOpenHandler(({ url }) => {
      if (/^https?:\/\//i.test(url)) shell.openExternal(url);
      return { action: 'deny' };
    });
    authWin.on('closed', () => done({ ok: false, error: 'cancelled' }));
    authWin.loadURL(targetUrl, { userAgent: WA_USER_AGENT }).catch((err) => {
      done({ ok: false, error: String(err?.message || 'Error al abrir Google') });
      if (!authWin.isDestroyed()) authWin.close();
    });
  });
});

// ── Server setup page ───────────────────────────────────────────────────────

ipcMain.handle('save-server', (e, input) => {
  if (!isSetup(e.senderFrame.url)) return { ok: false };
  const url = cleanServer(input);
  if (!url) return { ok: false, error: 'Escribe una dirección que empiece con https://' };
  writeConfig({ serverUrl: url });
  openServer();
  return { ok: true };
});

ipcMain.handle('retry', (e) => {
  if (!isSetup(e.senderFrame.url)) return;
  openServer();
});

// ── Updates ─────────────────────────────────────────────────────────────────
//
// When a new version is out, the panel shows a floating badge. One click downloads it,
// installs it and opens the app again; the badge shows each step.
// Windows uses the standard updater. The Mac app isn't signed with an Apple account, which
// the standard Mac updater requires, so on Mac we download the new app and swap it ourselves.

const isMac = process.platform === 'darwin';
let update = { state: 'idle' }; // idle | available | downloading | installing | error
let available = null; // info of the newer release, from the last check

const UPDATE_LOG = path.join(app.getPath('userData'), 'update.log');
function logUpdate(line) {
  try {
    fs.appendFileSync(UPDATE_LOG, `${new Date().toISOString()} ${line}\n`);
  } catch {}
}

function setUpdate(next) {
  if (next.state !== update.state || next.version !== update.version) logUpdate(`${next.state} ${next.version || ''} ${next.message || ''}`.trim());
  update = next;
  win?.webContents.send('update-status', update);
}

const fail = (e) => setUpdate({ state: 'error', version: available?.version, message: String(e?.message || e) });

autoUpdater.autoDownload = false;
autoUpdater.autoInstallOnAppQuit = false;

autoUpdater.on('update-available', (info) => {
  available = info;
  if (update.state === 'idle' || update.state === 'available' || update.state === 'error') setUpdate({ state: 'available', version: info.version });
});
autoUpdater.on('download-progress', (p) => {
  if (update.state === 'downloading') setUpdate({ ...update, percent: Math.round(p.percent) });
});
autoUpdater.on('update-downloaded', (info) => {
  // Windows: installs silently and opens the app again
  setUpdate({ state: 'installing', version: info.version });
  setTimeout(() => { quitting = true; autoUpdater.quitAndInstall(true, true); }, 1200);
});
autoUpdater.on('error', (e) => {
  logUpdate(`error ${e?.message || e}`);
  // A failed check is retried on the next one; a failed download shows on the badge
  if (update.state === 'downloading') fail(e);
});

/** Mac: downloads this computer's zip from the release, checks it and unpacks the new app. */
async function downloadMac(info) {
  const arch = process.arch === 'arm64' ? 'arm64' : 'x64';
  const file = (info.files || []).find((f) => f.url.endsWith(`-${arch}.zip`));
  if (!file) throw new Error('El release no trae la app para esta Mac');
  // The packaged package.json loses its "build" section, so the repo lives under "syncro"
  const { owner, repo } = pkg.syncro.releases;
  const url = `https://github.com/${owner}/${repo}/releases/download/v${info.version}/${file.url}`;

  setUpdate({ state: 'downloading', version: info.version, percent: 0 });
  const dir = fs.mkdtempSync(path.join(app.getPath('temp'), 'syncro-update-'));
  const zip = path.join(dir, 'update.zip');
  const res = await net.fetch(url);
  if (!res.ok) throw new Error(`No se pudo descargar (${res.status})`);
  const total = Number(res.headers.get('content-length')) || file.size || 0;
  const hash = crypto.createHash('sha512');
  const out = fs.createWriteStream(zip);
  const reader = res.body.getReader();
  let got = 0;
  let lastPercent = -1;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    hash.update(value);
    if (!out.write(value)) await new Promise((r) => out.once('drain', r));
    got += value.length;
    const percent = total ? Math.floor((got / total) * 100) : 0;
    if (percent !== lastPercent) {
      lastPercent = percent;
      setUpdate({ state: 'downloading', version: info.version, percent });
    }
  }
  await new Promise((r, j) => out.end((e) => (e ? j(e) : r())));
  if (file.sha512 && hash.digest('base64') !== file.sha512) throw new Error('La descarga llegó incompleta');

  setUpdate({ state: 'installing', version: info.version });
  await run('/usr/bin/ditto', ['-x', '-k', zip, dir]);
  const newApp = fs.readdirSync(dir).find((n) => n.endsWith('.app'));
  if (!newApp) throw new Error('La descarga no trae la app');
  return path.join(dir, newApp);
}

function run(cmd, args) {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { stdio: 'ignore' });
    p.on('error', reject);
    p.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(`${path.basename(cmd)} terminó con ${code}`))));
  });
}

/** Mac: the app being replaced, and whether we can write where it lives. */
function macAppPath() {
  const current = path.resolve(app.getPath('exe'), '..', '..', '..');
  try {
    fs.accessSync(path.dirname(current), fs.constants.W_OK);
    return current;
  } catch {
    return null;
  }
}

/** Mac: once this app closes, a small script swaps in the new one and opens it. */
function swapMac(current, newApp) {
  const script = [
    'while kill -0 "$OLD_PID" 2>/dev/null; do sleep 0.3; done',
    'rm -rf "$APP.old"',
    'if mv "$APP" "$APP.old" && /usr/bin/ditto "$NEW" "$APP"; then rm -rf "$APP.old"; else rm -rf "$APP"; mv "$APP.old" "$APP"; fi',
    '/usr/bin/xattr -cr "$APP"',
    '/usr/bin/open "$APP"',
  ].join('\n');
  spawn('/bin/sh', ['-c', script], {
    detached: true,
    stdio: 'ignore',
    env: { ...process.env, OLD_PID: String(process.pid), APP: current, NEW: newApp },
  }).unref();
  setTimeout(() => { quitting = true; app.quit(); }, 800);
}

/** The badge's click: download, install and reopen. */
async function startUpdate() {
  if (!available || update.state === 'downloading' || update.state === 'installing') return;
  try {
    if (isMac) {
      const current = macAppPath();
      if (!current) {
        dialog.showMessageBox(win, { type: 'warning', message: 'No se puede actualizar desde aquí', detail: 'Mueve Nubi a la carpeta Aplicaciones y ábrela desde ahí.' });
        return;
      }
      swapMac(current, await downloadMac(available));
    } else {
      setUpdate({ state: 'downloading', version: available.version, percent: 0 });
      await autoUpdater.downloadUpdate();
    }
  } catch (e) {
    fail(e);
  }
}

ipcMain.on('install-update', (e) => {
  if (isServer(e.senderFrame.url)) startUpdate();
});
// A notice was clicked: bring Syncro to the front even if its window was closed (hidden)
ipcMain.on('app:show', (e) => { if (isServer(e.senderFrame.url)) showWindow(); });
// Unread support messages on the Dock icon (macOS) / taskbar (Linux)
ipcMain.on('app:badge', (e, count) => {
  if (!isServer(e.senderFrame.url)) return;
  const n = Math.max(0, Math.min(999, Number(count) || 0));
  try { app.setBadgeCount(n); } catch { /* not supported here */ }
});
ipcMain.handle('update-status', (e) => (isServer(e.senderFrame.url) ? { ...update, current: app.getVersion() } : null));
ipcMain.on('check-updates', (e) => {
  if (isServer(e.senderFrame.url)) checkUpdates(false);
});

function checkUpdates(manual) {
  if (!app.isPackaged) return;
  autoUpdater
    .checkForUpdates()
    .then((r) => {
      if (!manual) return;
      if (r && r.isUpdateAvailable) {
        dialog
          .showMessageBox(win, { message: `Hay una versión nueva: ${r.updateInfo.version}`, detail: 'Se descarga, se instala y la app se vuelve a abrir.', buttons: ['Actualizar ahora', 'Después'], defaultId: 0 })
          .then((d) => d.response === 0 && startUpdate());
      } else dialog.showMessageBox(win, { message: `Tienes la versión más reciente (${app.getVersion()}).` });
    })
    .catch(() => manual && dialog.showMessageBox(win, { type: 'warning', message: 'No se pudo buscar actualizaciones. Revisa la conexión.' }));
}

// ── Menu ────────────────────────────────────────────────────────────────────

async function buildMenu() {
  const printers = win ? await win.webContents.getPrintersAsync().catch(() => []) : [];
  const current = readConfig().printer || '';
  const choosePrinter = (name) => {
    writeConfig({ printer: name });
    buildMenu();
  };

  const template = [
    ...(process.platform === 'darwin' ? [{ role: 'appMenu' }] : []),
    {
      label: 'Nubi',
      submenu: [
        { label: 'Cambiar servidor…', click: () => showSetup('server') },
        {
          label: 'Impresora de tickets',
          submenu: [
            { label: 'Preguntar cada vez', type: 'radio', checked: !current, click: () => choosePrinter('') },
            { type: 'separator' },
            ...(printers.length
              ? printers.map((p) => ({ label: p.displayName || p.name, type: 'radio', checked: current === p.name, click: () => choosePrinter(p.name) }))
              : [{ label: 'No hay impresoras instaladas', enabled: false }]),
            { type: 'separator' },
            { label: 'Volver a buscar impresoras', click: () => buildMenu() },
          ],
        },
        {
          label: 'Nubi flotante en el escritorio',
          type: 'checkbox',
          checked: nubiDesktop.isEnabled(),
          click: (item) => {
            nubiDesktop.setEnabled(item.checked);
            buildMenu();
          },
        },
        {
          label: 'Abrir al encender la computadora',
          type: 'checkbox',
          checked: app.getLoginItemSettings().openAtLogin,
          click: (item) => app.setLoginItemSettings({ openAtLogin: item.checked }),
        },
        { type: 'separator' },
        { label: 'Buscar actualizaciones', click: () => checkUpdates(true) },
        { label: `Versión ${app.getVersion()}`, enabled: false },
        { type: 'separator' },
        { role: 'quit', label: 'Salir' },
      ],
    },
    { role: 'editMenu', label: 'Editar' },
    {
      label: 'Ver',
      submenu: [
        { role: 'reload', label: 'Recargar' },
        { role: 'resetZoom', label: 'Tamaño normal' },
        { role: 'zoomIn', label: 'Más grande' },
        { role: 'zoomOut', label: 'Más pequeño' },
        { type: 'separator' },
        { role: 'togglefullscreen', label: 'Pantalla completa' },
        { role: 'toggleDevTools', label: 'Herramientas de desarrollo' },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

// ── Face reader bridge: tray icon while it runs ─────────────────────────────

let tray = null;
let quitting = false;
let hiddenHintShown = false;

function showWindow() {
  if (!win || win.isDestroyed()) return createWindow();
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}

async function confirmQuit() {
  if (!gymBridge.running()) {
    quitting = true;
    return app.quit();
  }
  const { response } = await dialog.showMessageBox({
    type: 'warning',
    buttons: ['Salir', 'Cancelar'],
    defaultId: 1,
    cancelId: 1,
    message: 'Si sales, el lector facial deja de conectarse con Syncro',
    detail: 'Los socios podrán seguir entrando con las fechas que ya tiene el lector, pero las entradas, renovaciones y bloqueos no se sincronizan hasta que vuelvas a abrir Syncro.',
  });
  if (response === 0) {
    quitting = true;
    app.quit();
  }
}

function updateTray() {
  // Windows: always by the clock (closing the window keeps Syncro running). macOS has the Dock.
  if (!gymBridge.running() && process.platform !== 'win32') {
    tray?.destroy();
    tray = null;
    return;
  }
  if (!tray) {
    const icon = nativeImage.createFromPath(path.join(__dirname, '../build/icon.png')).resize({ width: 18, height: 18 });
    tray = new Tray(icon);
    tray.setToolTip(gymBridge.running() ? 'Nubi · lector facial' : 'Nubi');
    tray.on('click', showWindow);
  }
  tray.setContextMenu(Menu.buildFromTemplate([
    ...(gymBridge.running() ? [{ label: gymBridge.label(), enabled: false }, { type: 'separator' }] : []),
    { label: 'Abrir Nubi', click: showWindow },
    { label: 'Salir de Nubi', click: confirmQuit },
  ]));
}

// ── Start ───────────────────────────────────────────────────────────────────

// Allow Fish Audio / Nubi ARM autonomous voice playback without requiring a fresh click per response
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!win) return;
    showWindow();
  });

  // Windows only shows an app's notifications when it knows the app's id
  if (process.platform === 'win32') app.setAppUserModelId('com.syncro.pos');

  app.on('before-quit', () => {
    quitting = true;
    remoteDesktop.stop();
    nubiDesktop.stop();
    if (waWin && !waWin.isDestroyed()) waWin.destroy();
  });

  app.whenReady().then(() => {
    allowOwnWindowCapture();
    createWindow();
    gymBridge.onChange(updateTray);
    gymBridge.init(isServer);
    updateTray();
    biometric.init(isServer);
    remoteDesktop.init(isServer, () => win);
    nubiDesktop.init(isServer, () => win, readConfig, writeConfig, serverUrl);
    buildMenu();
    checkUpdates(false);
    setInterval(() => checkUpdates(false), UPDATE_EVERY_MS);
    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
      else showWindow();
    });
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
}
