// Versión de escritorio de Surtido de Línea: abre los mismos archivos de la app web dentro de una ventana propia.
// Los datos están en Supabase (necesita internet) o, en modo local, en archivos del equipo y de SharePoint (local.js).
const { app, BrowserWindow, shell, Menu, net, session, dialog, clipboard, ipcMain } = require("electron");
const path = require("path");
const fs = require("fs");
const SUPABASE = "https://alkukgmfwiwxymwezedl.supabase.co";

const RAIZ = path.join(__dirname, "app");
if (!app.requestSingleInstanceLock()) app.quit();

// Registro de lo que pasa al abrir (para diagnosticar): %APPDATA%\Surtido de Linea\registro.txt
let REGISTRO = null;
function log(...m) {
  const linea = new Date().toISOString() + "  " + m.join(" ");
  try { if (!REGISTRO) REGISTRO = path.join(app.getPath("userData"), "registro.txt"); fs.appendFileSync(REGISTRO, linea + "\r\n"); } catch {}
}

// Prueba la conexión con un servidor y regresa una línea legible con el resultado.
async function probar(nombre, url, opciones) {
  const t = Date.now();
  try {
    const r = await Promise.race([net.fetch(url, opciones), new Promise((_, no) => setTimeout(() => no(new Error("sin respuesta en 15 s")), 15000))]);
    return `${nombre}: responde (HTTP ${r.status}, ${Date.now() - t} ms)`;
  } catch (e) { return `${nombre}: NO responde (${e.message})`; }
}

async function diagnosticar(win, motivo) {
  log("DIAGNÓSTICO:", motivo);
  mostrarPrincipal("diagnóstico");
  // En modo local no se consulta Supabase ni internet: solo se muestran los últimos eventos.
  let local = false; try { local = require("./local")._prueba.leerConfig().modo === "local"; } catch {}
  if (local) {
    const texto = [`Motivo: ${motivo}`, "Modo local (sin servidor).", "", "Últimos eventos:", ...ULTIMOS.slice(-15)].join("\n");
    const r = await dialog.showMessageBox(win, { type: "warning", title: "Surtido de Línea", message: "La aplicación no terminó de cargar",
      detail: texto + `\n\nRegistro completo: ${REGISTRO}`, buttons: ["Copiar diagnóstico", "Abrir herramientas (F12)", "Reintentar", "Cerrar"], defaultId: 0, cancelId: 3, noLink: true });
    if (r.response === 0) clipboard.writeText(texto);
    if (r.response === 1) win.webContents.openDevTools({ mode: "detach" });
    if (r.response === 2) win.reload();
    return;
  }
  const proxy = await session.defaultSession.resolveProxy(SUPABASE).catch(() => "?");
  const pruebas = await Promise.all([
    probar("Supabase", SUPABASE + "/auth/v1/health", { headers: { apikey: "diagnostico" } }),
    probar("Internet (google.com)", "https://www.google.com/generate_204"),
  ]);
  const texto = [`Motivo: ${motivo}`, `Proxy del sistema para Supabase: ${proxy}`, ...pruebas, "",
    "Últimos eventos:", ...ULTIMOS.slice(-15)].join("\n");
  pruebas.forEach((p) => log(p)); log("Proxy:", proxy);
  const r = await dialog.showMessageBox(win, {
    type: "warning", title: "Surtido de Línea", message: "La aplicación no terminó de cargar",
    detail: texto + `\n\nRegistro completo: ${REGISTRO}`,
    buttons: ["Copiar diagnóstico", "Abrir herramientas (F12)", "Reintentar", "Cerrar"], defaultId: 0, cancelId: 3, noLink: true,
  });
  if (r.response === 0) clipboard.writeText(texto);
  if (r.response === 1) win.webContents.openDevTools({ mode: "detach" });
  if (r.response === 2) win.reload();
}
const ULTIMOS = [];
function evento(...m) { const s = m.join(" "); ULTIMOS.push(s); if (ULTIMOS.length > 50) ULTIMOS.shift(); log(s); }

// ---------- Pantalla de inicio (splash) ----------
// Se ve mientras la ventana principal carga a escondidas; se cierra cuando la app avisa que ya dibujó su primera
// pantalla (o si algo falla). Dura al menos 1.2 s para que no parpadee.
const SPLASH_MIN_MS = 1200, SPLASH_MAX_MS = 15000;
let splash = null, splashDesde = 0, splashEstado = "Abriendo…", ventana = null, mostrada = false;
function crearSplash() {
  splashDesde = Date.now();
  splash = new BrowserWindow({
    width: 520, height: 300, center: true, frame: false, resizable: false, movable: false, minimizable: false, maximizable: false,
    fullscreenable: false, alwaysOnTop: true, show: true, hasShadow: false, roundedCorners: false, backgroundColor: "#4A6475",
    title: "Surtido de Línea", icon: path.join(RAIZ, "img", "icono-256.png"),
    webPreferences: { contextIsolation: true, sandbox: true, spellcheck: false, preload: path.join(__dirname, "splash-preload.js") },
  });
  splash.webContents.on("did-finish-load", () => estadoSplash(splashEstado));
  splash.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  splash.webContents.on("will-navigate", (e) => e.preventDefault());
  splash.on("closed", () => { splash = null; });
  splash.loadFile(path.join(RAIZ, "splash.html"));
}
function estadoSplash(t) {
  splashEstado = String(t || "").slice(0, 80);
  if (splash && !splash.isDestroyed()) splash.webContents.send("splash:estado", splashEstado);
}
// Muestra la ventana principal y cierra el splash (respetando el mínimo de 1.2 s). Se llama una sola vez.
function mostrarPrincipal(motivo) {
  if (mostrada || !ventana || ventana.isDestroyed()) return;
  mostrada = true;
  log("Ventana principal:", motivo);
  const espera = Math.max(0, SPLASH_MIN_MS - (Date.now() - splashDesde));
  setTimeout(async () => {
    if (ventana && !ventana.isDestroyed()) { ventana.show(); ventana.focus(); }
    if (!splash || splash.isDestroyed()) return;
    // Desvanecido de 150 ms al cerrar, solo si Windows no tiene activado «reducir movimiento».
    const reducir = await splash.webContents.executeJavaScript(`matchMedia("(prefers-reduced-motion: reduce)").matches`).catch(() => true);
    if (!reducir && splash && !splash.isDestroyed()) {
      for (let i = 1; i <= 6 && splash && !splash.isDestroyed(); i++) { splash.setOpacity(1 - i / 6); await new Promise((r) => setTimeout(r, 25)); }
    }
    if (splash && !splash.isDestroyed()) splash.destroy();
  }, espera);
}

function crearVentana() {
  const win = new BrowserWindow({
    show: false,
    width: 1400, height: 900, minWidth: 360, minHeight: 500,
    title: `Surtido de Línea ${app.getVersion()}`, backgroundColor: "#eef1f4",
    icon: path.join(RAIZ, "img", "icono-256.png"),
    autoHideMenuBar: true,
    webPreferences: { contextIsolation: true, sandbox: true, spellcheck: false, backgroundThrottling: false, preload: path.join(__dirname, "preload.js") },
  });
  // Ligas externas (correo, documentación) en el navegador del equipo, no dentro de la app.
  // La barra de título conserva el nombre con la versión (la página no la cambia).
  win.on("page-title-updated", (e) => e.preventDefault());
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:/.test(url)) shell.openExternal(url); return { action: "deny" }; });
  win.webContents.on("will-navigate", (e, url) => { if (!url.startsWith("file:")) { e.preventDefault(); if (/^https?:/.test(url)) shell.openExternal(url); } });
  // F12 o Ctrl+Mayús+I: herramientas de desarrollo; F5: recargar.
  win.webContents.on("before-input-event", (e, i) => {
    if (i.type !== "keyDown") return;
    if (i.key === "F12" || (i.control && i.shift && i.key.toLowerCase() === "i")) win.webContents.toggleDevTools();
    if (i.key === "F5") win.reload();
  });
  win.webContents.on("console-message", (e, nivel, msg, linea, fuente) => { if (nivel >= 2) evento("CONSOLA", msg, fuente ? `(${fuente}:${linea})` : ""); });
  // Si la carga falla, se quita el splash y se muestra la ventana con el error normal de la app.
  win.webContents.on("did-fail-load", (e, codigo, desc, url) => { evento("NO CARGÓ", url, codigo, desc); mostrarPrincipal("no cargó"); });
  win.webContents.on("render-process-gone", (e, d) => { evento("VENTANA CERRADA", d.reason); mostrarPrincipal("ventana cerrada"); });
  win.webContents.on("preload-error", (e, p, err) => { evento("ERROR EN PRELOAD", err.message); mostrarPrincipal("error en preload"); });
  win.webContents.on("did-start-loading", () => estadoSplash("Cargando la aplicación…"));
  // La ventana ya puede dibujarse: se muestra cuando la app avisa que terminó de cargar (app:lista) o, como respaldo,
  // a los 15 s, para que el splash nunca se quede colgado.
  win.once("ready-to-show", () => estadoSplash("Preparando la pantalla…"));
  setTimeout(() => mostrarPrincipal("tiempo máximo del splash"), SPLASH_MAX_MS);
  // Si a los 20 s sigue en "Cargando…", muestra el diagnóstico.
  win.webContents.on("did-finish-load", () => {
    setTimeout(async () => {
      const cargando = await win.webContents.executeJavaScript(`(document.getElementById("app")?.innerText||"").trim().startsWith("Cargando")`).catch(() => true);
      if (cargando) diagnosticar(win, "Sigue en «Cargando…» después de 20 segundos");
    }, 20000);
  });
  // Los archivos de la app se abren directo del disco (dentro del paquete).
  win.loadFile(path.join(RAIZ, "index.html"));
  ventana = win;
  return win;
}

// Identificación del programa ante los servidores solo con caracteres ASCII: un acento en el User-Agent hace que la
// base de datos de Supabase responda con error.
app.userAgentFallback = app.userAgentFallback.replace(/[^\x20-\x7e]/g, "");

app.whenReady().then(() => {
  log("Inicio", app.getVersion(), process.platform, process.arch, "Electron", process.versions.electron);
  Menu.setApplicationMenu(null);
  crearSplash();
  ipcMain.handle("app:version", () => app.getVersion());
  // La app (página) informa su avance al splash y avisa cuando ya dibujó su primera pantalla.
  ipcMain.on("app:estado", (e, t) => { if (!mostrada) estadoSplash(t); });
  ipcMain.on("app:lista", (e, motivo) => mostrarPrincipal("lista" + (motivo ? ` (${String(motivo).slice(0, 60)})` : "")));
  // Consultas de solo lectura al SQL Server de la empresa.
  require("./sql").registrar(log);
  // Modo local (sin servidor): datos en archivos del equipo y en una carpeta de SharePoint sincronizada.
  require("./local").registrar(log);
  session.defaultSession.webRequest.onErrorOccurred((d) => evento("ERROR DE RED", d.url.replace(/^file:.*?app\.asar/, "…").slice(0, 120), d.error));
  session.defaultSession.webRequest.onCompleted((d) => { if (d.statusCode >= 400) evento("HTTP", d.statusCode, d.url.replace(/^file:.*?app\.asar/, "…").slice(0, 120)); });
  crearVentana();
});
// Proxy de la empresa con usuario y contraseña: se registra para el diagnóstico.
app.on("login", (e, wc, det) => { evento("PROXY PIDE CREDENCIALES", det.isProxy ? "proxy" : "servidor", det.host); });
app.on("second-instance", () => { const w = ventana; if (w && !w.isDestroyed() && mostrada) { if (w.isMinimized()) w.restore(); w.focus(); } });
app.on("window-all-closed", () => app.quit());
process.on("uncaughtException", (e) => log("EXCEPCIÓN", e.stack || e.message));
