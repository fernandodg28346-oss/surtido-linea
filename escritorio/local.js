// Modo local (sin servidor): los datos se guardan en archivos en lugar de Supabase.
//
// · Carpeta del equipo (por máquina), por omisión Documentos\Surtido de Linea:
//     usuarios.json                    → usuarios de ESTE equipo (UserMaster), con su PIN cifrado.
//     registros\entregas-AAAA-MM.json  → entregas (surtidos) capturadas en este equipo, un archivo por mes.
//     registros\eventos-AAAA-MM.json   → paros, conteos, validaciones y movimientos capturados aquí.
// · Carpeta compartida (opcional): una carpeta de SharePoint sincronizada con OneDrive en cada equipo.
//     datos\<tabla>\<id>.json          → plan, BOM, fijos, configuración, inventario (un archivo por registro,
//                                        para que dos equipos que cambian cosas distintas no choquen).
//     registros\<EQUIPO>\...           → copia de los registros de cada equipo, para que todos vean lo surtido.
//   Sin carpeta compartida, «datos» queda en la carpeta del equipo.
const { app, ipcMain, dialog, BrowserWindow } = require("electron");
const path = require("path");
const fs = require("fs");
const os = require("os");
const crypto = require("crypto");

const TABLAS_DATOS = ["plan", "bom", "fijos", "config", "baan", "avisos"];
const TABLAS_REGISTRO = { surtidos: "entregas", eventos: "eventos" };
const EQUIPO = (os.hostname() || "EQUIPO").toUpperCase().replace(/[^A-Z0-9_-]/g, "-");

let log = () => {};
const archivoConfig = () => path.join(app.getPath("userData"), "modo-local.json");
const carpetaPorOmision = () => path.join(app.getPath("documents"), "Surtido de Linea");

function leerConfig() {
  let c = {};
  try { c = JSON.parse(fs.readFileSync(archivoConfig(), "utf8")); } catch {}
  return { modo: c.modo === "local" ? "local" : "nube", carpetaLocal: c.carpetaLocal || carpetaPorOmision(), carpetaCompartida: c.carpetaCompartida || "" };
}
function guardarConfig(c) {
  const v = leerConfig();
  if (c.modo) v.modo = c.modo === "local" ? "local" : "nube";
  if (typeof c.carpetaLocal === "string" && c.carpetaLocal.trim()) v.carpetaLocal = c.carpetaLocal.trim();
  if (typeof c.carpetaCompartida === "string") v.carpetaCompartida = c.carpetaCompartida.trim();
  fs.mkdirSync(path.dirname(archivoConfig()), { recursive: true });
  fs.writeFileSync(archivoConfig(), JSON.stringify(v, null, 2));
  return v;
}

// ---------- utilidades de archivos ----------
const existe = (p) => { try { fs.accessSync(p); return true; } catch { return false; } };
const nombreArchivo = (id) => encodeURIComponent(String(id)).replace(/\*/g, "%2A") + ".json";
const idDeArchivo = (f) => decodeURIComponent(f.slice(0, -5));
function leerJson(p, def) { try { return JSON.parse(fs.readFileSync(p, "utf8")); } catch { return def; } }
// Escritura segura: primero a un archivo temporal y luego se reemplaza (si se va la luz, no queda a medias).
function escribirJson(p, v) {
  fs.mkdirSync(path.dirname(p), { recursive: true });
  const tmp = p + "." + process.pid + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(v));
  fs.renameSync(tmp, p);
}
const hashPin = (pin, sal) => crypto.createHash("sha256").update(sal + ":" + String(pin)).digest("hex");

// ---------- ubicaciones ----------
const cfg = () => leerConfig();
const baseDatos = () => { const c = cfg(); return path.join(c.carpetaCompartida || c.carpetaLocal, "datos"); };
const dirTabla = (t) => path.join(baseDatos(), t);
const archivoUsuarios = () => path.join(cfg().carpetaLocal, "usuarios.json");
const dirRegistrosLocal = () => path.join(cfg().carpetaLocal, "registros");
const dirRegistrosCompartidos = () => { const c = cfg(); return c.carpetaCompartida ? path.join(c.carpetaCompartida, "registros") : ""; };
const mesDe = (fecha) => (/^\d{4}-\d{2}/.test(fecha || "") ? fecha.slice(0, 7) : new Date().toISOString().slice(0, 7));
const archivoRegistro = (tabla, mes) => path.join(dirRegistrosLocal(), `${TABLAS_REGISTRO[tabla]}-${mes}.json`);

function validarTabla(t) {
  if (t === "gafetes" || TABLAS_DATOS.includes(t) || TABLAS_REGISTRO[t]) return t;
  throw new Error("Tabla no válida: " + t);
}

// ---------- usuarios (por equipo) ----------
function leerUsuarios() { return leerJson(archivoUsuarios(), null); }
function usuariosPublicos() {
  const u = leerUsuarios() || {};
  const out = {};
  Object.entries(u).forEach(([id, d]) => { const c = Object.assign({}, d); delete c.pinHash; delete c.pinSal; out[id] = c; });
  return out;
}

// ---------- registros (entregas y eventos) ----------
// Archivos de registro de un mes: el de este equipo y, si hay carpeta compartida, los de los demás equipos.
function archivosDelMes(tabla, mes) {
  const lista = [archivoRegistro(tabla, mes)];
  const comp = dirRegistrosCompartidos();
  if (comp && existe(comp)) {
    for (const eq of fs.readdirSync(comp)) {
      if (eq === EQUIPO) continue;
      const f = path.join(comp, eq, `${TABLAS_REGISTRO[tabla]}-${mes}.json`);
      if (existe(f)) lista.push(f);
    }
  }
  return lista;
}
function leerRegistros(tabla, meses) {
  const out = {};
  for (const mes of meses) for (const f of archivosDelMes(tabla, mes)) Object.assign(out, leerJson(f, {}));
  return out;
}
function mesesEntre(desde, hasta) {
  const out = []; let [a, m] = mesDe(desde).split("-").map(Number); const [a2, m2] = mesDe(hasta).split("-").map(Number);
  while (a < a2 || (a === a2 && m <= m2)) { out.push(`${a}-${String(m).padStart(2, "0")}`); m++; if (m > 12) { m = 1; a++; } if (out.length > 60) break; }
  return out;
}
function todosLosMeses(tabla) {
  const pref = TABLAS_REGISTRO[tabla] + "-", meses = new Set();
  const ver = (dir) => { if (existe(dir)) for (const f of fs.readdirSync(dir)) if (f.startsWith(pref) && f.endsWith(".json")) meses.add(f.slice(pref.length, -5)); };
  ver(dirRegistrosLocal());
  const comp = dirRegistrosCompartidos(); if (comp && existe(comp)) for (const eq of fs.readdirSync(comp)) ver(path.join(comp, eq));
  return [...meses].sort();
}
// Cambia un registro de este equipo y deja la copia en la carpeta compartida.
function cambiarRegistro(tabla, mes, fn) {
  const f = archivoRegistro(tabla, mes);
  const v = leerJson(f, {}); fn(v); escribirJson(f, v);
  const comp = dirRegistrosCompartidos();
  if (comp) { try { escribirJson(path.join(comp, EQUIPO, path.basename(f)), v); } catch (e) { log("No se pudo copiar a la carpeta compartida:", e.message); } }
}
// Para borrar por id sin saber la fecha: se busca en los archivos de este equipo (los más recientes primero).
function borrarRegistro(tabla, id) {
  const dir = dirRegistrosLocal(); if (!existe(dir)) return false;
  const pref = TABLAS_REGISTRO[tabla] + "-";
  const archivos = fs.readdirSync(dir).filter((x) => x.startsWith(pref) && x.endsWith(".json")).sort().reverse();
  for (const a of archivos) {
    const mes = a.slice(pref.length, -5);
    const v = leerJson(path.join(dir, a), {});
    if (v[id]) { cambiarRegistro(tabla, mes, (r) => { delete r[id]; }); return true; }
  }
  return false;
}

// ---------- operaciones que pide la app ----------
function listar(tabla, filtro = {}) {
  validarTabla(tabla);
  if (tabla === "gafetes") return usuariosPublicos();
  if (TABLAS_REGISTRO[tabla]) {
    const meses = filtro.field === "fecha" && filtro.value ? [mesDe(filtro.value)] : [mesDe()];
    let out = leerRegistros(tabla, meses);
    if (filtro.field) out = Object.fromEntries(Object.entries(out).filter(([, d]) => String(d?.[filtro.field] ?? "") === String(filtro.value)));
    return out;
  }
  const dir = dirTabla(tabla); const out = {};
  if (!existe(dir)) return out;
  for (const f of fs.readdirSync(dir)) {
    if (!f.endsWith(".json")) continue;
    const id = idDeArchivo(f);
    if (filtro.sinPrefijo && id.startsWith(filtro.sinPrefijo)) continue;
    const d = leerJson(path.join(dir, f), null);
    if (d == null) continue;
    if (filtro.field && String(d?.[filtro.field] ?? "") !== String(filtro.value)) continue;
    out[id] = d;
  }
  return out;
}
function rango(tabla, campo, desde, hasta) {
  validarTabla(tabla);
  // Por fecha se leen solo los meses del rango; por otro campo (p. ej. planId) se leen todos los meses guardados.
  const todo = TABLAS_REGISTRO[tabla] ? leerRegistros(tabla, campo === "fecha" ? mesesEntre(desde, hasta) : todosLosMeses(tabla)) : listar(tabla);
  return Object.fromEntries(Object.entries(todo).filter(([, d]) => { const v = String(d?.[campo] ?? ""); return v >= desde && v <= hasta; }));
}
function uno(tabla, id) {
  validarTabla(tabla);
  if (TABLAS_REGISTRO[tabla] || tabla === "gafetes") return listar(tabla)[id] ?? null;
  return leerJson(path.join(dirTabla(tabla), nombreArchivo(id)), null);
}
function guardar(tabla, id, data, soloNuevo) {
  validarTabla(tabla);
  if (tabla === "gafetes") {
    const u = leerUsuarios() || {};
    if (soloNuevo && u[id]) throw new Error("Ya existe");
    const prev = u[id] || {};
    u[id] = Object.assign({}, data, prev.pinHash ? { pinHash: prev.pinHash, pinSal: prev.pinSal } : {});
    escribirJson(archivoUsuarios(), u); return true;
  }
  if (TABLAS_REGISTRO[tabla]) {
    cambiarRegistro(tabla, mesDe(data?.fecha), (r) => { if (soloNuevo && r[id]) throw new Error("Ya existe"); r[id] = data; });
    return true;
  }
  const f = path.join(dirTabla(tabla), nombreArchivo(id));
  if (soloNuevo && existe(f)) throw new Error("Ya existe");
  escribirJson(f, data); return true;
}
function borrar(tabla, ids) {
  validarTabla(tabla);
  for (const id of ids) {
    if (tabla === "gafetes") { const u = leerUsuarios() || {}; delete u[id]; escribirJson(archivoUsuarios(), u); }
    else if (TABLAS_REGISTRO[tabla]) borrarRegistro(tabla, id);
    else { try { fs.unlinkSync(path.join(dirTabla(tabla), nombreArchivo(id))); } catch {} }
  }
  return true;
}
// Huella barata de una tabla (cuántos archivos y cuándo cambió el último): la app vuelve a leer solo si cambia.
function firma(tabla, filtro = {}) {
  validarTabla(tabla);
  const st = (p) => { try { const s = fs.statSync(p); return s.mtimeMs + ":" + s.size; } catch { return "-"; } };
  if (tabla === "gafetes") return st(archivoUsuarios());
  if (TABLAS_REGISTRO[tabla]) {
    const mes = filtro.field === "fecha" && filtro.value ? mesDe(filtro.value) : mesDe();
    return archivosDelMes(tabla, mes).map(st).join("|");
  }
  const dir = dirTabla(tabla); if (!existe(dir)) return "0";
  let n = 0, max = 0;
  for (const f of fs.readdirSync(dir)) { if (!f.endsWith(".json")) continue; n++; try { max = Math.max(max, fs.statSync(path.join(dir, f)).mtimeMs); } catch {} }
  return n + ":" + max;
}

// Revisión de los archivos y carpetas (lo que muestra Ajustes y la pantalla de entrada).
function estado() {
  const c = cfg(), mes = mesDe();
  const u = leerUsuarios();
  const comp = c.carpetaCompartida;
  return {
    modo: c.modo, equipo: EQUIPO, carpetaLocal: c.carpetaLocal, carpetaCompartida: comp,
    carpetaLocalExiste: existe(c.carpetaLocal),
    compartidaExiste: comp ? existe(comp) : null,
    usuarios: { archivo: archivoUsuarios(), existe: !!u, total: u ? Object.keys(u).length : 0, admins: u ? Object.values(u).filter((x) => x.rol === "admin").length : 0 },
    entregas: { archivo: archivoRegistro("surtidos", mes), existe: existe(archivoRegistro("surtidos", mes)) },
    eventos: { archivo: archivoRegistro("eventos", mes), existe: existe(archivoRegistro("eventos", mes)) },
    datos: { carpeta: baseDatos(), plan: existe(dirTabla("plan")) ? fs.readdirSync(dirTabla("plan")).filter((f) => f.endsWith(".json")).length : 0 },
  };
}
// Crea lo que falte: carpeta del equipo, archivo de usuarios (vacío), archivo de entregas y de eventos del mes.
function crearArchivos() {
  const c = cfg(), mes = mesDe();
  fs.mkdirSync(c.carpetaLocal, { recursive: true });
  if (!leerUsuarios()) escribirJson(archivoUsuarios(), {});
  for (const t of Object.keys(TABLAS_REGISTRO)) if (!existe(archivoRegistro(t, mes))) cambiarRegistro(t, mes, () => {});
  fs.mkdirSync(baseDatos(), { recursive: true });
  return estado();
}

function verificarPin(id, pin) {
  const u = (leerUsuarios() || {})[id];
  if (!u || !u.pinHash) return false;
  return hashPin(pin, u.pinSal) === u.pinHash;
}
function fijarPin(id, pin) {
  if (!/^\d{4,8}$/.test(String(pin))) throw new Error("El PIN debe tener de 4 a 8 números.");
  const u = leerUsuarios() || {};
  if (!u[id]) throw new Error("No existe ese usuario en este equipo.");
  const sal = crypto.randomBytes(8).toString("hex");
  u[id].pinSal = sal; u[id].pinHash = hashPin(pin, sal);
  escribirJson(archivoUsuarios(), u); return true;
}

function registrar(logger) {
  log = logger || log;
  const h = (canal, fn) => ipcMain.handle(canal, async (e, ...a) => { try { return { ok: true, v: await fn(...a) }; } catch (err) { log("LOCAL", canal, err.message); return { ok: false, error: err.message }; } });
  h("local:config", () => leerConfig());
  h("local:guardarConfig", (c) => guardarConfig(c || {}));
  h("local:elegirCarpeta", async (titulo) => {
    const r = await dialog.showOpenDialog(BrowserWindow.getFocusedWindow(), { title: titulo || "Elegir carpeta", properties: ["openDirectory", "createDirectory"] });
    return r.canceled ? "" : r.filePaths[0];
  });
  h("local:estado", () => estado());
  h("local:crearArchivos", () => crearArchivos());
  h("local:listar", (t, f) => listar(t, f || {}));
  h("local:rango", (t, c, d, hh) => rango(t, c, d, hh));
  h("local:uno", (t, id) => uno(t, id));
  h("local:guardar", (t, id, d, nuevo) => guardar(t, id, d, !!nuevo));
  h("local:borrar", (t, ids) => borrar(t, Array.isArray(ids) ? ids : [ids]));
  h("local:firma", (t, f) => firma(t, f || {}));
  h("local:verificarPin", (id, pin) => verificarPin(id, pin));
  h("local:fijarPin", (id, pin) => fijarPin(id, pin));
}

module.exports = { registrar, _prueba: { listar, rango, guardar, borrar, firma, estado, crearArchivos, verificarPin, fijarPin, guardarConfig, leerConfig } };
