const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('nubiHost', {
  setInteractive: (on) => ipcRenderer.send('nubi-desktop:interactive', !!on),
  moveBy: (dx, dy) => ipcRenderer.send('nubi-desktop:move', { dx: Number(dx) || 0, dy: Number(dy) || 0 }),
  tapped: () => ipcRenderer.send('nubi-desktop:tap'),
  onState: (callback) => {
    const listener = (_event, value) => callback(value);
    ipcRenderer.on('nubi-desktop:ui-state', listener);
    return () => ipcRenderer.removeListener('nubi-desktop:ui-state', listener);
  },
});
