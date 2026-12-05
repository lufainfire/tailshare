'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('tailshareAPI', {
  getState: () => ipcRenderer.invoke('get-state'),
  openExternal: (url) => ipcRenderer.invoke('open-external', url),
  toggleServer: () => ipcRenderer.invoke('toggle-server'),
  quit: () => ipcRenderer.invoke('quit'),
  onRefresh: (callback) => ipcRenderer.on('refresh', callback),
});
