const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('nubiHost', {
  setInteractive: (on) => ipcRenderer.send('nubi-desktop:interactive', !!on),
  grabStart: () => ipcRenderer.send('nubi-desktop:grab-start'),
  grabEnd: (opts) => ipcRenderer.send('nubi-desktop:grab-end', opts || {}),
  tapped: () => ipcRenderer.send('nubi-desktop:tap'),
  onState: (callback) => {
    const listener = (_event, value) => callback(value);
    ipcRenderer.on('nubi-desktop:ui-state', listener);
    return () => ipcRenderer.removeListener('nubi-desktop:ui-state', listener);
  },
});
