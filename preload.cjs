const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('clearChat', {
  getSettings: () => ipcRenderer.invoke('settings:status'),
  saveSettings: (settings) => ipcRenderer.invoke('settings:save', settings),
  sendMessages: (messages) => ipcRenderer.invoke('chat:send', messages)
});
