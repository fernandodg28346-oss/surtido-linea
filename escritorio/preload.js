// Puente entre la app (página) y el programa de escritorio: solo expone estas funciones.
const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("slEscritorio", {
  version: () => ipcRenderer.invoke("app:version"),
  sql: {
    config: () => ipcRenderer.invoke("sql:config"),
    guardar: (c) => ipcRenderer.invoke("sql:guardar", c),
    probar: (cual, params) => ipcRenderer.invoke("sql:probar", cual, params),
    bom: (tla) => ipcRenderer.invoke("sql:bom", tla),
    wo: (lista) => ipcRenderer.invoke("sql:wo", lista),
    inventario: (nps) => ipcRenderer.invoke("sql:inventario", nps),
    woComp: (wo) => ipcRenderer.invoke("sql:woComp", wo),
    upl: (op) => ipcRenderer.invoke("sql:upl", op),
  },
});
