const { contextBridge, ipcRenderer, webUtils } = require('electron');

contextBridge.exposeInMainWorld('api', {
  bootstrap: () => ipcRenderer.invoke('app:bootstrap'),
  startShare: () => ipcRenderer.invoke('share:start'),
  stopShare: () => ipcRenderer.invoke('share:stop'),
  addFiles: () => ipcRenderer.invoke('share:addFiles'),
  addFolder: () => ipcRenderer.invoke('share:addFolder'),
  addPaths: (paths) => ipcRenderer.invoke('share:addPaths', paths),
  addText: (text) => ipcRenderer.invoke('share:addText', text),
  addImage: (payload) => ipcRenderer.invoke('share:addImage', payload),
  remove: (id) => ipcRenderer.invoke('share:remove', id),
  clear: () => ipcRenderer.invoke('share:clear'),
  openLocation: (id) => ipcRenderer.invoke('share:openLocation', id),
  promote: (id) => ipcRenderer.invoke('inbox:promote', id),
  inboxRemove: (id) => ipcRenderer.invoke('inbox:remove', id),
  inboxClear: () => ipcRenderer.invoke('inbox:clear'),
  copy: (text) => ipcRenderer.invoke('clipboard:copy', text),
  makeQr: (text) => ipcRenderer.invoke('qr:make', text),
  updateSettings: (patch) => ipcRenderer.invoke('settings:update', patch),
  pickReceiveDir: () => ipcRenderer.invoke('settings:pickReceiveDir'),
  openUrl: (url) => ipcRenderer.invoke('system:openUrl', url),
  openReceiveDir: () => ipcRenderer.invoke('system:openReceiveDir'),
  winControl: (action) => ipcRenderer.invoke('win:control', action),
  // 拖拽文件时通过 File 对象获取真实磁盘路径
  getFilePath: (file) => {
    try {
      return webUtils.getPathForFile(file);
    } catch {
      return '';
    }
  },
  onState: (callback) => {
    const handler = (_event, state) => callback(state);
    ipcRenderer.on('state:changed', handler);
    return () => ipcRenderer.removeListener('state:changed', handler);
  },
  onMaximized: (callback) => {
    const handler = (_event, value) => callback(value);
    ipcRenderer.on('window:maximized', handler);
    return () => ipcRenderer.removeListener('window:maximized', handler);
  }
});
