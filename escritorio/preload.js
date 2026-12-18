// Puente entre la app (página) y el programa de escritorio: solo expone estas funciones.
const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("slEscritorio", {
  version: () => ipcRenderer.invoke("app:version"),
  // Pantalla de inicio: texto de avance y aviso de «ya está lista la primera pantalla».
  estado: (t) => ipcRenderer.send("app:estado", String(t)),
  lista: (motivo) => ipcRenderer.send("app:lista", motivo ? String(motivo) : ""),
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
  // Modo local: cada función regresa {ok, v} o {ok:false, error}.
  local: {
    config: () => ipcRenderer.invoke("local:config"),
    guardarConfig: (c) => ipcRenderer.invoke("local:guardarConfig", c),
    elegirCarpeta: (titulo) => ipcRenderer.invoke("local:elegirCarpeta", titulo),
    estado: () => ipcRenderer.invoke("local:estado"),
    crearArchivos: () => ipcRenderer.invoke("local:crearArchivos"),
    listar: (t, f) => ipcRenderer.invoke("local:listar", t, f),
    rango: (t, c, d, h) => ipcRenderer.invoke("local:rango", t, c, d, h),
    uno: (t, id) => ipcRenderer.invoke("local:uno", t, id),
    guardar: (t, id, d, nuevo) => ipcRenderer.invoke("local:guardar", t, id, d, nuevo),
    borrar: (t, ids) => ipcRenderer.invoke("local:borrar", t, ids),
    firma: (t, f) => ipcRenderer.invoke("local:firma", t, f),
    verificarPin: (id, pin) => ipcRenderer.invoke("local:verificarPin", id, pin),
    fijarPin: (id, pin) => ipcRenderer.invoke("local:fijarPin", id, pin),
    sincronizar: () => ipcRenderer.invoke("local:sincronizar"),
    exportarUsuarios: () => ipcRenderer.invoke("local:exportarUsuarios"),
    importarUsuarios: () => ipcRenderer.invoke("local:importarUsuarios"),
  },
});
