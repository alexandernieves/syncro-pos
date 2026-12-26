const { contextBridge, ipcRenderer } = require('electron');

// What the Syncro panel can ask of the desktop app. The main process checks who is asking.
contextBridge.exposeInMainWorld('electron', {
  platform: process.platform,
  isDesktop: true,
  printHtml: (html, paper) => ipcRenderer.invoke('print-html', { html, paper }),
  printerInfo: () => ipcRenderer.invoke('printer-info'),
  onUpdateDownloaded: (callback) => {
    const listener = (_event, value) => callback(value);
    ipcRenderer.on('update-downloaded', listener);
    return () => ipcRenderer.removeListener('update-downloaded', listener);
  },
  // Update badge: { state: 'idle' | 'downloading' | 'ready' | 'error', version, percent }
  updateStatus: () => ipcRenderer.invoke('update-status'),
  onUpdateStatus: (callback) => {
    const listener = (_event, value) => callback(value);
    ipcRenderer.on('update-status', listener);
    return () => ipcRenderer.removeListener('update-status', listener);
  },
  installUpdate: () => ipcRenderer.send('install-update'),
  // Remote assistance: real mouse and keyboard events, only inside this window
  remoteInput: (event) => ipcRenderer.send('remote-input', event),
  checkUpdates: () => ipcRenderer.send('check-updates'),
  // Notices: bring the window back (even if it was closed) and the unread count on the Dock icon
  showWindow: () => ipcRenderer.send('app:show'),
  setBadge: (count) => ipcRenderer.send('app:badge', count),
  // Face reader bridge running in this app (Gimnasio → Control de acceso)
  gymBridge: {
    get: () => ipcRenderer.invoke('gym-bridge:get'),
    test: (input) => ipcRenderer.invoke('gym-bridge:test', input),
    save: (input) => ipcRenderer.invoke('gym-bridge:save', input),
    stop: () => ipcRenderer.invoke('gym-bridge:stop'),
    resume: () => ipcRenderer.invoke('gym-bridge:resume'),
    onStatus: (callback) => {
      const listener = (_event, value) => callback(value);
      ipcRenderer.on('gym-bridge:status', listener);
      return () => ipcRenderer.removeListener('gym-bridge:status', listener);
    },
  },
  // Sign in with Touch ID from a saved profile (macOS checks the fingerprint, Syncro never sees it)
  biometric: {
    info: () => ipcRenderer.invoke('bio:info'),
    has: (email) => ipcRenderer.invoke('bio:has', email),
    verify: (reason) => ipcRenderer.invoke('bio:verify', reason),
    store: (input) => ipcRenderer.invoke('bio:store', input),
    unlock: (input) => ipcRenderer.invoke('bio:unlock', input),
    remove: (email) => ipcRenderer.invoke('bio:remove', email),
  },
  // Help over the whole computer (only after the person accepts it, every session)
  remoteDesktop: {
    status: () => ipcRenderer.invoke('remote-desktop:status'),
    permissions: (which) => ipcRenderer.invoke('remote-desktop:permissions', which),
    start: (opts) => ipcRenderer.invoke('remote-desktop:start', opts),
    control: (on) => ipcRenderer.send('remote-desktop:control', on),
    input: (ev) => ipcRenderer.send('remote-desktop:input', ev),
    stop: () => ipcRenderer.send('remote-desktop:stop'),
    onStopped: (callback) => {
      const listener = () => callback();
      ipcRenderer.on('remote-desktop:stopped', listener);
      return () => ipcRenderer.removeListener('remote-desktop:stopped', listener);
    },
  },
  // Only for the server setup page
  saveServer: (url) => ipcRenderer.invoke('save-server', url),
  retry: () => ipcRenderer.invoke('retry'),
  // Google OAuth modal inside Nubi Desktop
  openGoogleAuth: (url) => ipcRenderer.invoke('auth:google', url),
  // WhatsApp Web cross-platform helper (native OS clipboard + Cmd+V / Ctrl+V)
  whatsappWebPaste: (payload) => ipcRenderer.invoke('whatsapp-web:paste', payload),
  requestAccessibility: () => ipcRenderer.invoke('whatsapp-web:request-accessibility'),
  // Nubi Escritorio: mascota flotante sobre todo el SO + entrega segura por WhatsApp Desktop
  nubiDesktop: {
    status: () => ipcRenderer.invoke('nubi-desktop:status'),
    setEnabled: (enabled) => ipcRenderer.invoke('nubi-desktop:set-enabled', enabled),
    setState: (payload) => ipcRenderer.send('nubi-desktop:state', payload),
    sendWhatsAppInvoice: (payload) => ipcRenderer.invoke('nubi-desktop:send-whatsapp', payload),
    requestAccessibility: () => ipcRenderer.send('nubi-desktop:request-accessibility'),
    onTapped: (callback) => {
      const listener = () => callback();
      ipcRenderer.on('nubi-desktop:tapped', listener);
      return () => ipcRenderer.removeListener('nubi-desktop:tapped', listener);
    },
  },
});
