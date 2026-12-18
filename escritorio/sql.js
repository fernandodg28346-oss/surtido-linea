// Consultas de solo lectura al SQL Server de la empresa (solo en la versión de escritorio, que corre dentro de la red).
// Se ejecutan con el .NET Framework que trae Windows (PowerShell 5.1 + System.Data.SqlClient): no hay que instalar nada.
// Las consultas están fijas aquí; la pantalla solo elige cuál y manda parámetros (que viajan como parámetros SQL o se
// validan). El servidor, la base y los nombres de tablas se guardan en este equipo (sql.json en %APPDATA%), no en el código:
// el repositorio es público.
const { app, ipcMain, safeStorage } = require("electron");
const { execFile } = require("child_process");
const fs = require("fs");
const path = require("path");

const archivoCfg = () => path.join(app.getPath("userData"), "sql.json");
// Valores iniciales para un equipo nuevo: los del archivo local sql-predeterminado.json del paquete (no se sube al
// repositorio), si existe.
function predeterminados() {
  try { return JSON.parse(fs.readFileSync(path.join(__dirname, "sql-predeterminado.json"), "utf8")); } catch { return {}; }
}
function leerCfg() {
  let c = {};
  try { c = JSON.parse(fs.readFileSync(archivoCfg(), "utf8")); } catch {}
  return Object.assign({ servidor: "", base: "", auth: "windows", usuario: "", bom: "", inventario: "", linked: "", tablaWo: "", tablaComp: "", tablaUpl: "" }, predeterminados(), c);
}
function cfgPublica() {
  const c = leerCfg(); const out = Object.assign({}, c, { tienePassword: !!c.password }); delete out.password; return out;
}

// Validaciones: los nombres de objetos no pueden ir como parámetros SQL, así que solo se aceptan caracteres de nombres.
const reServidor = /^[A-Za-z0-9_.\\,-]{1,128}$/;
const reObjeto = /^[A-Za-z0-9_$.\[\]\\ -]{1,200}$/;
const reWo = /^[A-Za-z0-9-]{3,20}$/;
function validarCfg(c) {
  if (!reServidor.test(c.servidor || "")) return "Servidor inválido.";
  if (c.base && !reServidor.test(c.base)) return "Base inválida.";
  for (const k of ["bom", "inventario", "linked", "tablaWo", "tablaComp", "tablaUpl"]) {
    const v = c[k] || ""; if (v && (!reObjeto.test(v) || v.includes("--"))) return `Nombre inválido en ${k}.`;
  }
  if (c.auth === "sql" && !c.usuario) return "Captura el usuario de SQL.";
  return "";
}

// Script de PowerShell: abre la conexión, ejecuta la consulta y regresa JSON con columnas y hasta N filas.
// Todo lo variable llega por variables de entorno (no se arma texto con datos del usuario dentro del script).
const SCRIPT = String.raw`
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$res = @{ ok = $false }
try {
  $b = New-Object System.Data.SqlClient.SqlConnectionStringBuilder
  $b['Data Source'] = $env:SL_SRV
  if ($env:SL_DB) { $b['Initial Catalog'] = $env:SL_DB }
  if ($env:SL_USR) { $b['User ID'] = $env:SL_USR; $b['Password'] = $env:SL_PWD } else { $b['Integrated Security'] = $true }
  $b['Application Name'] = 'Surtido de Linea'
  $b['Connect Timeout'] = 15
  $b['ApplicationIntent'] = 'ReadOnly'
  $cn = New-Object System.Data.SqlClient.SqlConnection($b.ConnectionString)
  $reloj = [System.Diagnostics.Stopwatch]::StartNew()
  $cn.Open()
  $quien = $cn.CreateCommand(); $quien.CommandText = 'SELECT SYSTEM_USER'
  $usuario = [string]$quien.ExecuteScalar()
  $cmd = $cn.CreateCommand()
  $cmd.CommandText = $env:SL_SQL
  $cmd.CommandTimeout = [int]$env:SL_TIMEOUT
  if ($env:SL_PARAMS) {
    $p = ConvertFrom-Json $env:SL_PARAMS
    foreach ($prop in $p.PSObject.Properties) { [void]$cmd.Parameters.AddWithValue('@' + $prop.Name, [string]$prop.Value) }
  }
  $rd = $cmd.ExecuteReader()
  $todas = New-Object System.Collections.ArrayList
  for ($i = 0; $i -lt $rd.FieldCount; $i++) { [void]$todas.Add($rd.GetName($i)) }
  $buscar = { param($nombre) for ($j = 0; $j -lt $todas.Count; $j++) { if ([string]::Equals($todas[$j], $nombre, [StringComparison]::OrdinalIgnoreCase)) { return $j } }; return -1 }
  # Columnas a regresar (SL_COLS) o todas.
  $sel = New-Object System.Collections.ArrayList
  if ($env:SL_COLS) { foreach ($n in (ConvertFrom-Json $env:SL_COLS)) { $j = & $buscar $n; if ($j -lt 0) { throw ('No se encontró la columna ' + $n + '. Columnas: ' + ($todas -join ', ')) }; [void]$sel.Add($j) } }
  else { for ($i = 0; $i -lt $todas.Count; $i++) { [void]$sel.Add($i) } }
  $cols = New-Object System.Collections.ArrayList
  foreach ($j in $sel) { [void]$cols.Add($todas[$j]) }
  # Filtro por lista de valores de una columna (SL_FILTRO_COL / SL_FILTRO) y valores distintos de otra (SL_DISTINTO).
  $iFil = -1; $filtro = $null
  if ($env:SL_FILTRO_COL) {
    $iFil = & $buscar $env:SL_FILTRO_COL; if ($iFil -lt 0) { throw ('No se encontró la columna ' + $env:SL_FILTRO_COL + '. Columnas: ' + ($todas -join ', ')) }
    $filtro = New-Object 'System.Collections.Generic.HashSet[string]' ([StringComparer]::OrdinalIgnoreCase)
    $txt = $env:SL_FILTRO
    if ($env:SL_FILTRO_ARCH) { $txt = [System.IO.File]::ReadAllText($env:SL_FILTRO_ARCH, [System.Text.Encoding]::UTF8) }
    foreach ($x in (ConvertFrom-Json $txt)) { [void]$filtro.Add(([string]$x).Trim()) }
  }
  $iDis = -1; $distintos = New-Object 'System.Collections.Generic.HashSet[string]'
  if ($env:SL_DISTINTO) { $iDis = & $buscar $env:SL_DISTINTO }
  $todo = $env:SL_TODO -eq '1'
  $max = [int]$env:SL_MAX
  $filas = New-Object System.Collections.ArrayList
  $hayMas = $false
  while ($rd.Read()) {
    if ($iDis -ge 0) { $dv = $rd.GetValue($iDis); if (-not ($dv -is [System.DBNull])) { [void]$distintos.Add(([string]$dv).Trim()) } }
    if ($iFil -ge 0) { $fv = $rd.GetValue($iFil); if (($fv -is [System.DBNull]) -or (-not $filtro.Contains(([string]$fv).Trim()))) { continue } }
    if ($filas.Count -ge $max) { $hayMas = $true; if ($todo) { continue } else { break } }
    $f = New-Object System.Collections.ArrayList
    foreach ($i in $sel) {
      $v = $rd.GetValue($i)
      if ($v -is [System.DBNull]) { $v = $null }
      elseif ($v -is [datetime]) { $v = $v.ToString('yyyy-MM-ddTHH:mm:ss') }
      elseif ($v -is [string]) { $v = $v.Trim() }
      elseif ($v -is [byte[]]) { $v = '(binario)' }
      elseif ($v -is [decimal] -or $v -is [double] -or $v -is [single]) { $v = [double]$v }
      [void]$f.Add($v)
    }
    [void]$filas.Add($f)
  }
  $cmd.Cancel(); $rd.Close(); $cn.Close()
  $dis = New-Object System.Collections.ArrayList
  foreach ($d in $distintos) { [void]$dis.Add($d) }
  $res = @{ ok = $true; usuario = $usuario; columnas = $cols; filas = $filas; hayMas = $hayMas; distintos = $dis; ms = $reloj.ElapsedMilliseconds }
} catch {
  $e = $_.Exception
  while ($e.InnerException) { $e = $e.InnerException }
  $res = @{ ok = $false; error = $e.Message; tipo = $e.GetType().FullName }
}
ConvertTo-Json -InputObject $res -Depth 6 -Compress
`;
const SCRIPT_B64 = Buffer.from(SCRIPT, "utf16le").toString("base64");

function ejecutar(c, sql, params, max, timeout, extra) {
  return new Promise((resolve) => {
    if (process.platform !== "win32") return resolve({ ok: false, error: "Las consultas a SQL Server solo funcionan en Windows." });
    const env = Object.assign({}, process.env, {
      SL_SRV: c.servidor, SL_DB: c.base || "", SL_SQL: sql, SL_PARAMS: JSON.stringify(params || {}),
      SL_MAX: String(max), SL_TIMEOUT: String(timeout),
      SL_USR: c.auth === "sql" ? c.usuario : "", SL_PWD: c.auth === "sql" ? descifrar(c.password) : "",
      SL_COLS: "", SL_FILTRO_COL: "", SL_FILTRO: "[]", SL_DISTINTO: "", SL_TODO: "",
    }, extra || {});
    // Una variable de entorno de Windows admite ~32 KB: la lista para filtrar va en un archivo temporal.
    let temporal = "";
    if (env.SL_FILTRO.length > 8000) {
      temporal = path.join(app.getPath("temp"), `surtido-filtro-${process.pid}-${Date.now()}.json`);
      fs.writeFileSync(temporal, env.SL_FILTRO, "utf8"); env.SL_FILTRO_ARCH = temporal; env.SL_FILTRO = "[]";
    }
    const t = Date.now();
    execFile("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-EncodedCommand", SCRIPT_B64],
      { env, windowsHide: true, timeout: (timeout + 30) * 1000, maxBuffer: 64 * 1024 * 1024 }, (err, stdout, stderr) => {
        if (temporal) fs.rm(temporal, { force: true }, () => {});
        const txt = String(stdout || "").trim();
        try { const r = JSON.parse(txt.slice(txt.indexOf("{"))); r.msTotal = Date.now() - t; return resolve(r); }
        catch { resolve({ ok: false, error: err ? (err.killed ? "La consulta tardó demasiado y se canceló." : err.message) : "Respuesta no válida de PowerShell.", detalle: (String(stderr || "") + "\n" + txt).trim().slice(0, 4000) }); }
      });
  });
}
const cifrar = (txt) => (txt && safeStorage.isEncryptionAvailable() ? safeStorage.encryptString(txt).toString("base64") : "");
const descifrar = (b64) => { try { return b64 ? safeStorage.decryptString(Buffer.from(b64, "base64")) : ""; } catch { return ""; } };

// Consultas de prueba (pocas filas, para ver columnas y permisos).
function consultaPrueba(cual, c, p) {
  const n = Math.min(Math.max(parseInt(p.max, 10) || 5, 1), 200);
  if (cual === "conexion") return { sql: "SELECT @@SERVERNAME AS servidor, DB_NAME() AS base, SYSTEM_USER AS usuario, CAST(SERVERPROPERTY('ProductVersion') AS varchar(30)) AS version", params: {}, n: 1 };
  if (cual === "bom") {
    if (!c.bom) return { error: "Captura la tabla del BOM." };
    return { sql: `SELECT TOP ${n} * FROM ${c.bom} WITH (NOLOCK) WHERE TLA = @tla`, params: { tla: String(p.tla || "").trim() }, n };
  }
  if (cual === "inventario") {
    if (!c.inventario) return { error: "Captura el procedimiento de inventario." };
    return { sql: `EXEC ${c.inventario}`, params: {}, n };
  }
  if (cual === "wo") {
    if (!c.linked || !c.tablaWo) return { error: "Captura el servidor vinculado y la tabla de WO." };
    const wo = String(p.wo || "").trim().toUpperCase();
    if (wo && !reWo.test(wo)) return { error: "WO inválida." };
    // OPENQUERY no acepta parámetros: la WO se valida (solo letras, números y guion) y va como texto.
    const interna = `SELECT * FROM ${c.tablaWo}` + (wo ? ` WHERE T$PDNO = ''${wo}''` : "");
    return { sql: `SELECT TOP ${n} * FROM OPENQUERY(${c.linked}, '${interna}')`, params: {}, n };
  }
  return { error: "Consulta desconocida." };
}

// Consultas de trabajo. Regresan filas como objetos {columna: valor}.
const aObjetos = (r) => (r.filas || []).map((f) => Object.fromEntries(r.columnas.map((k, i) => [k, f[i]])));
async function consultaBom(c, tla) {
  if (!c.bom) return { ok: false, error: "Falta configurar la tabla del BOM (Ajustes → Conexión a SQL Server)." };
  tla = String(tla || "").trim(); if (!tla || tla.length > 80) return { ok: false, error: "Ensamble inválido." };
  // Solo los componentes directos (nivel 1) del ensamble, con su cantidad por unidad (Quantity).
  const r = await ejecutar(c, `SELECT CHILD, Child_Desc, Quantity, ItemType, PHANTOM, Position, EffectiveDate, ExpireDate FROM ${c.bom} WITH (NOLOCK) WHERE TLA = @tla AND LVL = 1`, { tla }, 3000, 90);
  return r.ok ? { ok: true, filas: aObjetos(r), usuario: r.usuario, ms: r.ms } : r;
}
async function consultaWo(c, lista) {
  if (!c.linked || !c.tablaWo) return { ok: false, error: "Falta configurar el servidor vinculado y la tabla de WO." };
  const wos = [...new Set((lista || []).map((x) => String(x || "").trim().toUpperCase()))].filter((x) => reWo.test(x)).slice(0, 300);
  if (!wos.length) return { ok: true, filas: [] };
  // OPENQUERY no acepta parámetros: cada WO se valida (letras, números y guion) antes de ir en el texto.
  const interna = `SELECT T$PDNO, T$MITM, T$QRDR, T$QDLV, T$OSTA, T$CWAR, T$PRDT, T$DLDT FROM ${c.tablaWo} WHERE T$PDNO IN (${wos.map((w) => `''${w}''`).join(",")})`;
  const r = await ejecutar(c, `SELECT * FROM OPENQUERY(${c.linked}, '${interna}')`, {}, 1000, 180);
  return r.ok ? { ok: true, filas: aObjetos(r), usuario: r.usuario, ms: r.ms } : r;
}
// Componentes de una WO (plan por WO): ensamble (HEADER_ITEM), cada componente con su cantidad requerida para toda la orden
// (T$QUNE), y la cantidad de la orden y lo ya construido del ensamble.
async function consultaWoComp(c, wo) {
  if (!c.linked || !c.tablaWo || !c.tablaComp) return { ok: false, error: "Falta configurar el servidor vinculado y las tablas de WO y de componentes (Ajustes → Conexión a SQL Server)." };
  wo = String(wo || "").trim().toUpperCase(); if (!reWo.test(wo)) return { ok: false, error: "WO inválida." };
  // OPENQUERY no acepta parámetros: la WO ya se validó (letras, números y guion).
  const interna = `SELECT C.T$PDNO AS WO, W.T$MITM AS HEADER_ITEM, C.T$SITM AS COMPONENT_ITEM, C.T$QUNE AS QTY_REQUERIDA, W.T$QDLV AS QTY_CONSTRUIDA, W.T$QRDR AS QTY_ORDEN`
    + ` FROM ${c.tablaComp} C INNER JOIN ${c.tablaWo} W ON C.T$PDNO = W.T$PDNO WHERE C.T$PDNO = ''${wo}''`;
  const r = await ejecutar(c, `SELECT * FROM OPENQUERY(${c.linked}, '${interna}')`, {}, 3000, 180);
  return r.ok ? { ok: true, filas: aObjetos(r), usuario: r.usuario, ms: r.ms } : r;
}
// UPL (monitor): cada UPL con su línea, item, almacenes, estatus (código) y antigüedad en minutos desde su última
// actualización (calculada en BAAN con SYSDATE). Por defecto solo los activos (sin Cancelled 30 ni Completed 60).
async function consultaUpl(c, op) {
  if (!c.linked || !c.tablaUpl) return { ok: false, error: "Falta configurar el servidor vinculado y la tabla de UPL (Ajustes → Conexión a SQL Server)." };
  const donde = op && op.todos ? "" : " WHERE T$UPLS NOT IN (30, 60)";
  const interna = `SELECT T$PLIS AS UPL_ID, T$PLINE AS LINEA, T$ITEM AS ITEM, T$LUTM AS LAST_UPDATE_DATE, ROUND((SYSDATE - T$LUTM) * 24 * 60) AS AGING_MINUTOS,`
    + ` T$UPLS AS STATUS, T$LOGN AS USUARIO, T$SFCO AS WH_FROM, T$STCO AS WH_TO, T$OQTY AS QTY_REQUERIDA, T$QANA AS QTY_SURTIDA FROM ${c.tablaUpl}${donde} ORDER BY AGING_MINUTOS DESC`;
  const r = await ejecutar(c, `SELECT * FROM OPENQUERY(${c.linked}, '${interna}')`, {}, 20000, 180);
  return r.ok ? { ok: true, filas: aObjetos(r), hayMas: r.hayMas, usuario: r.usuario, ms: r.ms } : r;
}
async function consultaInventario(c, nps) {
  if (!c.inventario) return { ok: false, error: "Falta configurar el procedimiento de inventario." };
  const lista = [...new Set((nps || []).map((x) => String(x || "").trim()).filter(Boolean))].slice(0, 20000);
  // Solo regresa los NP pedidos (los de los BOM) y la lista de almacenes que aparecen en todo el inventario.
  const r = await ejecutar(c, `EXEC ${c.inventario}`, {}, 50000, 600, {
    SL_COLS: JSON.stringify(["whs", "item", "Qty", "Nettable", "Query_Updated"]), SL_FILTRO_COL: "item", SL_FILTRO: JSON.stringify(lista),
    SL_DISTINTO: "whs", SL_TODO: "1",
  });
  return r.ok ? { ok: true, filas: aObjetos(r), almacenes: r.distintos || [], usuario: r.usuario, ms: r.ms, hayMas: r.hayMas } : r;
}

function registrar(log) {
  ipcMain.handle("sql:config", () => cfgPublica());
  ipcMain.handle("sql:guardar", (e, nueva) => {
    const c = leerCfg();
    const sig = Object.assign({}, c, {
      servidor: String(nueva.servidor || "").trim(), base: String(nueva.base || "").trim(),
      auth: nueva.auth === "sql" ? "sql" : "windows", usuario: String(nueva.usuario || "").trim(),
      bom: String(nueva.bom || "").trim(), inventario: String(nueva.inventario || "").trim(),
      linked: String(nueva.linked || "").trim(), tablaWo: String(nueva.tablaWo || "").trim(), tablaComp: String(nueva.tablaComp || "").trim(), tablaUpl: String(nueva.tablaUpl || "").trim(),
    });
    if (nueva.password) sig.password = cifrar(String(nueva.password));
    if (sig.auth === "windows") { delete sig.password; }
    const err = validarCfg(sig); if (err) return { ok: false, error: err };
    fs.mkdirSync(path.dirname(archivoCfg()), { recursive: true });
    fs.writeFileSync(archivoCfg(), JSON.stringify(sig, null, 2));
    return { ok: true, config: cfgPublica() };
  });
  const trabajo = (nombre, fn) => ipcMain.handle(nombre, async (e, arg) => {
    const c = leerCfg(); const err = validarCfg(c); if (err) return { ok: false, error: err + " Revisa Ajustes → Conexión a SQL Server." };
    log("SQL", nombre, "en", c.servidor);
    const r = await fn(c, arg); log("SQL", nombre, r.ok ? `ok (${(r.filas || []).length} filas, ${r.ms || 0} ms)` : "error: " + r.error);
    return r;
  });
  trabajo("sql:bom", consultaBom);
  trabajo("sql:wo", consultaWo);
  trabajo("sql:inventario", consultaInventario);
  trabajo("sql:woComp", consultaWoComp);
  trabajo("sql:upl", consultaUpl);
  ipcMain.handle("sql:probar", async (e, cual, p) => {
    const c = leerCfg(); const err = validarCfg(c); if (err) return { ok: false, error: err };
    const q = consultaPrueba(cual, c, p || {}); if (q.error) return { ok: false, error: q.error };
    log("SQL", cual, "en", c.servidor);
    const r = await ejecutar(c, q.sql, q.params, q.n, cual === "inventario" || cual === "wo" ? 180 : 60);
    log("SQL", cual, r.ok ? `ok (${(r.filas || []).length} filas, ${r.ms} ms)` : "error: " + r.error);
    r.consulta = q.sql; return r;
  });
}
module.exports = { registrar };
