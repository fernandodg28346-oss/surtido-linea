// Puente de la pantalla de inicio: solo recibe el texto de estado.
const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("splash", {
  alEstado: (fn) => ipcRenderer.on("splash:estado", (_e, t) => fn(String(t))),
});
