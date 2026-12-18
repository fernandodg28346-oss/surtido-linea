// Genera la versión de escritorio para Windows (carpeta y .zip) con los mismos archivos de la app web.
// Uso (en esta carpeta): npm install  →  npm run construir
// Resultado: dist/Surtido de Linea/ (abrir «Surtido de Linea.exe») y dist/SurtidoDeLinea-<versión>.zip
const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");
const { packager } = require("@electron/packager");

const AQUI = __dirname, RAIZ = path.join(AQUI, ".."), BUILD = path.join(AQUI, "build"), DIST = path.join(AQUI, "dist");
const { version } = require("./package.json");
const ELECTRON = "33.4.11";
const NOMBRE = "Surtido de Linea";
const EDITOR = "controldeproduccion-devteam"; // aparece como editor en las propiedades del .exe y en «Agregar o quitar programas» // sin acento: el nombre va en el User-Agent y Supabase rechaza caracteres fuera de ASCII

const copiar = (de, a) => fs.cpSync(de, a, { recursive: true });

(async () => {
  fs.rmSync(BUILD, { recursive: true, force: true });
  fs.mkdirSync(path.join(BUILD, "app"), { recursive: true });
  // 1. La app web tal cual está en el repositorio.
  for (const x of ["index.html", "css", "js", "img"]) copiar(path.join(RAIZ, x), path.join(BUILD, "app", x));
  // 2. Librerías y fuentes dentro del paquete: no depende de CDN ni de Google Fonts.
  copiar(path.join(AQUI, "vendor"), path.join(BUILD, "app", "vendor"));
  copiar(path.join(AQUI, "icono-256.png"), path.join(BUILD, "app", "img", "icono-256.png"));
  // Pantalla de inicio (splash): usa las fuentes de vendor/ y el logotipo de img/.
  for (const x of ["splash.html", "splash.js"]) copiar(path.join(AQUI, x), path.join(BUILD, "app", x));
  const idx = path.join(BUILD, "app", "index.html");
  let html = fs.readFileSync(idx, "utf8");
  const cambios = [
    [/https:\/\/cdnjs\.cloudflare\.com\/ajax\/libs\/xlsx\/[^"]+\/xlsx\.full\.min\.js/, "vendor/xlsx.full.min.js"],
    [/https:\/\/cdn\.jsdelivr\.net\/npm\/@supabase\/supabase-js@[^"]+\/dist\/umd\/supabase\.js/, "vendor/supabase.js"],
    [/<link rel="preconnect" href="https:\/\/fonts\.googleapis\.com">\s*/, ""],
    [/<link rel="stylesheet" href="https:\/\/fonts\.googleapis\.com\/css2[^"]*">/, '<link rel="stylesheet" href="vendor/fuentes/fuentes.css">'],
  ];
  for (const [re, por] of cambios) {
    if (!re.test(html)) throw new Error("No se encontró en index.html: " + re + " (¿cambió la versión de una librería? actualiza vendor/ y este script)");
    html = html.replace(re, por);
  }
  if (/(src|href)="https?:/.test(html)) throw new Error("index.html aún carga algo de internet: " + html.match(/(src|href)="https?:[^"]+"/)[0]);
  fs.writeFileSync(idx, html);
  // 3. Proceso principal de Electron.
  for (const x of ["main.js", "preload.js", "splash-preload.js", "sql.js", "local.js"]) copiar(path.join(AQUI, x), path.join(BUILD, x));
  // Servidor y tablas predeterminados de la empresa: archivo local, no se sube al repositorio (es público).
  if (fs.existsSync(path.join(AQUI, "sql-predeterminado.json"))) copiar(path.join(AQUI, "sql-predeterminado.json"), path.join(BUILD, "sql-predeterminado.json"));
  fs.writeFileSync(path.join(BUILD, "package.json"), JSON.stringify({ name: "surtido-de-linea", productName: NOMBRE, version, main: "main.js", private: true }, null, 2));

  // 4. Empaquetar para Windows de 64 bits.
  fs.rmSync(DIST, { recursive: true, force: true });
  const [salida] = await packager({
    dir: BUILD, out: DIST, name: NOMBRE, platform: "win32", arch: "x64", electronVersion: ELECTRON, asar: true, overwrite: true,
    icon: path.join(AQUI, "icono.ico"), appVersion: version, appCopyright: EDITOR,
    win32metadata: { CompanyName: EDITOR, FileDescription: NOMBRE, ProductName: NOMBRE, OriginalFilename: NOMBRE + ".exe" },
  });
  const carpeta = path.join(DIST, NOMBRE);
  fs.renameSync(salida, carpeta);
  copiar(path.join(AQUI, "LEEME.txt"), path.join(carpeta, "LEEME.txt"));
  // 5. Zip (si el equipo tiene zip o PowerShell).
  const zip = path.join(DIST, `SurtidoDeLinea-${version}.zip`);
  try {
    if (process.platform === "win32") execFileSync("powershell", ["-NoProfile", "-Command", `Compress-Archive -Path '${carpeta}' -DestinationPath '${zip}' -Force`]);
    else execFileSync("zip", ["-qry9", zip, NOMBRE], { cwd: DIST });
    console.log("Listo:", zip);
  } catch (e) { console.log("Listo:", carpeta, "(no se pudo crear el .zip: " + e.message + ")"); }
  // 6. Instalador (si el equipo tiene NSIS: en Windows https://nsis.sourceforge.io, en Linux «apt install nsis»).
  const makensis = [process.env.MAKENSIS, "C:\\Program Files (x86)\\NSIS\\makensis.exe", "C:\\Program Files\\NSIS\\makensis.exe"].find((p) => p && fs.existsSync(p)) || "makensis";
  const instalador = path.join(DIST, `Instalar-SurtidoDeLinea-${version}.exe`);
  try {
    execFileSync(makensis, ["-V2", `-DVERSION=${version}`, `-DCARPETA=${carpeta}`, `-DSALIDA=${instalador}`, `-DICONO=${path.join(AQUI, "icono.ico")}`, path.join(AQUI, "instalador.nsi")], { stdio: "inherit" });
    console.log("Instalador:", instalador);
  } catch (e) { console.log("No se creó el instalador (¿falta NSIS?):", e.message); }
})().catch((e) => { console.error(e.message || e); process.exit(1); });
