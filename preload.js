const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('desktopLlama', {
  browseGguf: () => ipcRenderer.invoke('desktop-llama:browse-gguf'),
  loadModel: (options) => ipcRenderer.invoke('desktop-llama:load-model', options),
  unloadModel: () => ipcRenderer.invoke('desktop-llama:unload-model'),
  getStatus: () => ipcRenderer.invoke('desktop-llama:get-status')
});
