// Modo local (sin servidor): los datos se guardan en archivos en lugar de Supabase.
//
// · Carpeta del equipo (por máquina), por omisión Documentos\Surtido de Linea:
//     usuarios.json                    → usuarios (UserMaster), con su PIN cifrado, si no hay carpeta compartida.
//     registros\entregas-AAAA-MM.json  → entregas (surtidos) capturadas en este equipo, un archivo por mes.
//     registros\eventos-AAAA-MM.json   → paros, conteos, validaciones y movimientos capturados aquí.
// · Carpeta compartida (opcional): una carpeta de SharePoint sincronizada con OneDrive en cada equipo.
//     datos\<tabla>\<id>.json          → plan, BOM, fijos, configuración, inventario (un archivo por registro,
//                                        para que dos equipos que cambian cosas distintas no choquen).
//     registros\<EQUIPO>\...           → copia de los registros de cada equipo, para que todos vean lo surtido.
//     usuarios\<id>.json               → usuarios compartidos por todos los equipos (uno por archivo).
//   Deshacer una entrega de otro equipo deja una marca «__borrados» en el registro de quien deshace (nadie
//   escribe en el archivo de otro equipo); al leer, gana lo más reciente entre el registro y la marca.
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
const dirUsuariosComp = () => { const c = cfg(); return c.carpetaCompartida ? path.join(c.carpetaCompartida, "usuarios") : ""; };
const dirRegistrosLocal = () => path.join(cfg().carpetaLocal, "registros");
const dirRegistrosCompartidos = () => { const c = cfg(); return c.carpetaCompartida ? path.join(c.carpetaCompartida, "registros") : ""; };
const hoyLocal = () => { const d = new Date(); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0"); };
const mesDe = (fecha) => (/^\d{4}-\d{2}/.test(fecha || "") ? fecha.slice(0, 7) : hoyLocal());
const archivoRegistro = (tabla, mes) => path.join(dirRegistrosLocal(), `${TABLAS_REGISTRO[tabla]}-${mes}.json`);

function validarTabla(t) {
  if (t === "gafetes" || TABLAS_DATOS.includes(t) || TABLAS_REGISTRO[t]) return t;
  throw new Error("Tabla no válida: " + t);
}

// ---------- usuarios ----------
// Con carpeta compartida: un archivo por usuario en SharePoint (todos los equipos ven la misma lista). La primera vez
// se pasan ahí los usuarios que el equipo tenía en su usuarios.json. Sin carpeta compartida: usuarios.json del equipo.
function leerUsuarios() {
  const dir = dirUsuariosComp();
  if (!dir) return leerJson(archivoUsuarios(), null);
  const local = leerJson(archivoUsuarios(), null);
  const out = {};
  if (existe(dir)) for (const f of fs.readdirSync(dir)) { if (!f.endsWith(".json")) continue; const d = leerJson(path.join(dir, f), null); if (d) out[idDeArchivo(f)] = d; }
  if (local) { let paso = false; for (const [id, d] of Object.entries(local)) if (!out[id]) { escribirJson(path.join(dir, nombreArchivo(id)), d); out[id] = d; paso = true; }
    if (paso) log("Usuarios del equipo pasados a la carpeta compartida"); }
  if (!existe(dir) && !local) return null;
  return out;
}
function escribirUsuario(id, d) {
  const dir = dirUsuariosComp();
  if (dir) return escribirJson(path.join(dir, nombreArchivo(id)), d);
  const u = leerJson(archivoUsuarios(), {}) || {}; u[id] = d; escribirJson(archivoUsuarios(), u);
}
function borrarUsuario(id) {
  const dir = dirUsuariosComp();
  if (dir) { try { fs.unlinkSync(path.join(dir, nombreArchivo(id))); } catch {} }
  // También del archivo del equipo, para que no vuelva a pasarse a la carpeta compartida.
  const u = leerJson(archivoUsuarios(), null); if (u && u[id]) { delete u[id]; escribirJson(archivoUsuarios(), u); }
}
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
// Junta los registros de todos los equipos: por id gana el más reciente; una marca de borrado más reciente lo quita.
function leerRegistros(tabla, meses) {
  const out = {}, ts = {}, borr = {};
  for (const mes of meses) for (const f of archivosDelMes(tabla, mes)) {
    const v = leerJson(f, {}) || {};
    for (const [id, t] of Object.entries(v.__borrados || {})) borr[id] = Math.max(borr[id] || 0, t);
    for (const [id, d] of Object.entries(v)) { if (id === "__borrados" || !d) continue; const t = d._ts || 0; if (!(id in out) || t >= ts[id]) { out[id] = d; ts[id] = t; } }
  }
  for (const id of Object.keys(out)) if (borr[id] != null && borr[id] >= ts[id]) delete out[id];
  for (const id of Object.keys(out)) { const c = Object.assign({}, out[id]); delete c._ts; out[id] = c; }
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
// Deshacer (borrar por id, sea de este equipo o de otro): se busca el mes del registro (los más recientes primero),
// se quita del archivo propio si está ahí y se deja la marca de borrado para que tampoco cuente el de otro equipo.
function borrarRegistro(tabla, id) {
  for (const mes of todosLosMeses(tabla).reverse()) {
    let esta = false;
    for (const f of archivosDelMes(tabla, mes)) { const v = leerJson(f, {}) || {}; if (v[id] && id !== "__borrados") { esta = true; break; } }
    if (!esta) continue;
    cambiarRegistro(tabla, mes, (r) => { delete r[id]; r.__borrados = r.__borrados || {}; r.__borrados[id] = Date.now(); });
    return true;
  }
  return false;
}
// Copia a la carpeta compartida los registros propios que falten o estén atrasados allá (p. ej. capturados antes de
// elegir la carpeta, o cuando OneDrive no estaba disponible).
function sincronizarPropios() {
  const comp = dirRegistrosCompartidos(), dir = dirRegistrosLocal();
  if (!comp || !existe(dir)) return 0;
  let n = 0;
  for (const f of fs.readdirSync(dir)) {
    if (!f.endsWith(".json")) continue;
    const de = path.join(dir, f), a = path.join(comp, EQUIPO, f);
    try { const s1 = fs.statSync(de); let s2 = null; try { s2 = fs.statSync(a); } catch {}
      if (!s2 || s2.size !== s1.size || s2.mtimeMs < s1.mtimeMs) { escribirJson(a, leerJson(de, {})); n++; } }
    catch (e) { log("No se pudo copiar", f, "a la carpeta compartida:", e.message); }
  }
  if (n) log("Registros copiados a la carpeta compartida:", n);
  return n;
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
    const prev = u[id] || {}, d = Object.assign({}, data);
    // El máster es el primer administrador y no se puede quitar ni cambiar de rol desde la app.
    const nadie = !Object.values(u).some((x) => x.master);
    d.master = prev.master || (nadie && d.rol === "admin") || false;
    if (prev.master) { d.rol = "admin"; d.user_id = prev.user_id; }
    if (prev.pinHash) { d.pinHash = prev.pinHash; d.pinSal = prev.pinSal; }
    escribirUsuario(id, d); return true;
  }
  if (TABLAS_REGISTRO[tabla]) {
    const mes = mesDe(data?.fecha);
    if (soloNuevo && leerRegistros(tabla, [mes])[id]) throw new Error("Ya existe");
    cambiarRegistro(tabla, mes, (r) => { r[id] = Object.assign({}, data, { _ts: Date.now() }); });
    return true;
  }
  const f = path.join(dirTabla(tabla), nombreArchivo(id));
  if (soloNuevo && existe(f)) throw new Error("Ya existe");
  escribirJson(f, data); return true;
}
function borrar(tabla, ids) {
  validarTabla(tabla);
  for (const id of ids) {
    if (tabla === "gafetes") { const u = leerUsuarios() || {}; if (u[id]?.master) throw new Error("El usuario máster no se puede dar de baja."); borrarUsuario(id); }
    else if (TABLAS_REGISTRO[tabla]) borrarRegistro(tabla, id);
    else { try { fs.unlinkSync(path.join(dirTabla(tabla), nombreArchivo(id))); } catch {} }
  }
  return true;
}
// Huella barata de una tabla (cuántos archivos y cuándo cambió el último): la app vuelve a leer solo si cambia.
function firma(tabla, filtro = {}) {
  validarTabla(tabla);
  const st = (p) => { try { const s = fs.statSync(p); return s.mtimeMs + ":" + s.size; } catch { return "-"; } };
  if (tabla === "gafetes") {
    const dir = dirUsuariosComp(); if (!dir) return st(archivoUsuarios());
    if (!existe(dir)) return "0";
    let n = 0, max = 0; for (const f of fs.readdirSync(dir)) { n++; try { max = Math.max(max, fs.statSync(path.join(dir, f)).mtimeMs); } catch {} }
    return n + ":" + max;
  }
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
    usuarios: { archivo: dirUsuariosComp() || archivoUsuarios(), compartidos: !!dirUsuariosComp(), existe: !!u, total: u ? Object.keys(u).length : 0,
      admins: u ? Object.values(u).filter((x) => x.rol === "admin").length : 0, master: u ? (Object.values(u).find((x) => x.master)?.nombre || "") : "" },
    equipos: equiposCompartidos(mes),
    entregas: { archivo: archivoRegistro("surtidos", mes), existe: existe(archivoRegistro("surtidos", mes)) },
    eventos: { archivo: archivoRegistro("eventos", mes), existe: existe(archivoRegistro("eventos", mes)) },
    datos: { carpeta: baseDatos(), plan: existe(dirTabla("plan")) ? fs.readdirSync(dirTabla("plan")).filter((f) => f.endsWith(".json")).length : 0 },
  };
}
// Equipos que ya dejaron sus registros en la carpeta compartida, con la hora de su último cambio y cuántas entregas
// tienen este mes (para revisar que todos están sincronizando).
function equiposCompartidos(mes) {
  const comp = dirRegistrosCompartidos(); if (!comp || !existe(comp)) return [];
  return fs.readdirSync(comp).filter((eq) => { try { return fs.statSync(path.join(comp, eq)).isDirectory(); } catch { return false; } }).map((eq) => {
    const f = path.join(comp, eq, `entregas-${mes}.json`); let mod = 0, n = 0;
    try { mod = fs.statSync(f).mtimeMs; const v = leerJson(f, {}) || {}; n = Object.keys(v).filter((k) => k !== "__borrados").length; } catch {}
    return { equipo: eq, esteEquipo: eq === EQUIPO, ultimo: mod, entregas: n };
  });
}
// Crea lo que falte: carpeta del equipo, archivo de usuarios (vacío), archivo de entregas y de eventos del mes.
function crearArchivos() {
  const c = cfg(), mes = mesDe();
  fs.mkdirSync(c.carpetaLocal, { recursive: true });
  if (dirUsuariosComp()) fs.mkdirSync(dirUsuariosComp(), { recursive: true });
  else if (!leerUsuarios()) escribirJson(archivoUsuarios(), {});
  sincronizarPropios();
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
  if (!u[id]) throw new Error("No existe ese usuario.");
  const sal = crypto.randomBytes(8).toString("hex");
  escribirUsuario(id, Object.assign({}, u[id], { pinSal: sal, pinHash: hashPin(pin, sal) })); return true;
}

// ---------- pasar usuarios de un equipo a otro (sin carpeta de SharePoint, p. ej. con una USB) ----------
// El archivo lleva a los usuarios con su PIN cifrado (nunca el PIN en claro): quien ya está dado de alta entra con el
// mismo gafete y PIN en el otro equipo.
function paqueteUsuarios() {
  return { tipo: "surtido-linea-usuarios", version: 1, equipo: EQUIPO, fecha: new Date().toISOString(), usuarios: leerUsuarios() || {} };
}
// Junta los usuarios del archivo con los del equipo. No borra a nadie ni cambia a quien ya existe aquí (salvo darle
// el PIN si aquí no tenía). Solo puede haber un máster: si este equipo ya tiene uno, el que llega entra como administrador.
function juntarUsuarios(v) {
  const lista = v && v.tipo === "surtido-linea-usuarios" ? v.usuarios : v;
  if (!lista || typeof lista !== "object" || Array.isArray(lista)) throw new Error("El archivo no es una lista de usuarios de Surtido de Línea.");
  const u = leerUsuarios() || {};
  let hayMaster = Object.values(u).some((x) => x && x.master);
  let nuevos = 0, conPin = 0, iguales = 0;
  for (const [id, d] of Object.entries(lista)) {
    if (!d || typeof d !== "object" || !d.gafete) continue;
    const prev = u[id];
    if (!prev) {
      const n = Object.assign({}, d);
      if (n.master && hayMaster) n.master = false; else if (n.master) hayMaster = true;
      escribirUsuario(id, n); nuevos++;
    } else if (!prev.pinHash && d.pinHash) {
      escribirUsuario(id, Object.assign({}, prev, { pinHash: d.pinHash, pinSal: d.pinSal, user_id: prev.user_id || d.user_id || "local:" + prev.gafete })); conPin++;
    } else iguales++;
  }
  return { nuevos, conPin, iguales, total: Object.keys(leerUsuarios() || {}).length };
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
  h("local:sincronizar", () => sincronizarPropios());
  h("local:exportarUsuarios", async () => {
    const r = await dialog.showSaveDialog(BrowserWindow.getFocusedWindow(), { title: "Guardar usuarios", defaultPath: path.join(app.getPath("documents"), `usuarios-surtido-${EQUIPO}.json`), filters: [{ name: "Usuarios", extensions: ["json"] }] });
    if (r.canceled || !r.filePath) return "";
    const p = paqueteUsuarios(); fs.writeFileSync(r.filePath, JSON.stringify(p, null, 1));
    return { archivo: r.filePath, total: Object.keys(p.usuarios).length };
  });
  h("local:importarUsuarios", async () => {
    const r = await dialog.showOpenDialog(BrowserWindow.getFocusedWindow(), { title: "Elegir archivo de usuarios", properties: ["openFile"], filters: [{ name: "Usuarios", extensions: ["json"] }] });
    if (r.canceled || !r.filePaths[0]) return null;
    let v; try { v = JSON.parse(fs.readFileSync(r.filePaths[0], "utf8")); } catch { throw new Error("No se pudo leer el archivo de usuarios."); }
    fs.mkdirSync(cfg().carpetaLocal, { recursive: true });
    return juntarUsuarios(v);
  });
  // Cada minuto, en modo local, se revisa que los registros propios estén copiados en la carpeta compartida.
  setInterval(() => { try { if (leerConfig().modo === "local") sincronizarPropios(); } catch {} }, 60000).unref();
}

module.exports = { registrar, _prueba: { paqueteUsuarios, juntarUsuarios, sincronizarPropios, listar, rango, guardar, borrar, firma, estado, crearArchivos, verificarPin, fijarPin, guardarConfig, leerConfig } };
