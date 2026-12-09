/* ===================== Conexión a SQL Server (solo versión de escritorio) =====================
   El programa de escritorio consulta, en solo lectura, el SQL Server de la empresa (BOM, inventario y WO de BAAN).
   Este panel de Ajustes configura la conexión de este equipo y prueba cada consulta con pocas filas. */
const SQLX={cfg:null, cargando:false, res:{}, corriendo:""};
const hayEscritorio=()=>!!window.slEscritorio?.sql;
async function cargarCfgSql(){ if(SQLX.cargando||SQLX.cfg) return; SQLX.cargando=true;
  try{ SQLX.cfg=await window.slEscritorio.sql.config(); }catch(e){ SQLX.cfg={error:e.message}; } SQLX.cargando=false; if(S.view==="ajustes") render(); }
// Las pruebas no muestran a dónde se conecta (servidor, base, servidor vinculado, usuario): se tapan en los errores.
function sinDonde(t){ const c=SQLX.cfg||{}; let s=String(t||"");
  [c.servidor,c.base,c.linked,c.usuario].filter(x=>x&&String(x).length>2).forEach(x=>{ s=s.split(String(x)).join("•••"); });
  return s.replace(/[A-Za-z0-9_.-]+\\[A-Za-z0-9_.$-]+/g,"•••").replace(/(user|usuario)\s+'[^']*'/gi,"$1 '•••'"); }
function sqlPanel(){
  if(!hayEscritorio()) return "";
  if(!SQLX.cfg){ cargarCfgSql(); return `<div class="panel" style="margin-top:16px"><div class="ph"><h3>Conexión a SQL Server</h3></div><div class="pb muted">Cargando…</div></div>`; }
  const c=SQLX.cfg, inp=(id,l,v,extra="")=>`<div class="fld" style="flex:1;min-width:220px"><label for="${id}">${l}</label><input id="${id}" value="${esc(v||"")}" autocomplete="off" ${extra}></div>`;
  const prueba=(k,titulo,campo)=>{ const r=SQLX.res[k];
    return `<div class="sql-prueba"><div class="row"><b>${titulo}</b>${campo||""}<button class="btn" data-sql-probar="${k}" ${SQLX.corriendo?"disabled":""}>${SQLX.corriendo===k?"Consultando…":"Probar"}</button>
      ${r?`<span class="pill ${r.ok?"p-ok":"p-bad"}">${r.ok?`OK · ${(r.filas||[]).length} fila${(r.filas||[]).length===1?"":"s"}${r.hayMas?" (hay más)":""} · ${fmtN((r.ms||0)/1000,1)} s`:"Error"}</span>
        <button class="btn ghost" data-sql-copiar="${k}">Copiar resultado</button>`:""}</div>
      ${r&&!r.ok?`<div class="err" style="margin-top:6px">${esc(sinDonde(r.error||""))}${r.tipo?` <span class="muted">(${esc(r.tipo)})</span>`:""}</div>${r.detalle?`<pre class="sql-pre">${esc(sinDonde(r.detalle))}</pre>`:""}`:""}
      ${r&&r.ok&&k==="conexion"?'<div class="small muted" style="margin-top:6px">Conexión correcta.</div>':""}
      ${r&&r.ok&&r.columnas&&k!=="conexion"?`<div class="tbl-wrap sql-tabla"><table><thead><tr>${r.columnas.map(x=>`<th>${esc(x)}</th>`).join("")}</tr></thead>
        <tbody>${(r.filas||[]).map(f=>`<tr>${f.map(v=>`<td class="mono small">${v==null?'<span class="muted">NULL</span>':esc(v)}</td>`).join("")}</tr>`).join("")||`<tr><td colspan="${r.columnas.length}" class="empty">Sin filas.</td></tr>`}</tbody></table></div>`:""}
</div>`; };
  return `<div class="panel" style="margin-top:16px"><div class="ph"><div><h3>Conexión a SQL Server</h3><span class="muted small">Solo lectura. Se guarda en este equipo.</span></div></div>
    <div class="pb"><form id="f-sql" class="stack">
      <div class="row">${inp("sq-srv","Servidor",c.servidor,'required')}${inp("sq-db","Base",c.base)}</div>
      <div class="row"><div class="fld"><label for="sq-auth">Credenciales</label><select id="sq-auth"><option value="windows" ${c.auth!=="sql"?"selected":""}>Mi usuario de Windows</option><option value="sql" ${c.auth==="sql"?"selected":""}>Usuario y contraseña de SQL</option></select></div>
        <div class="fld" id="sq-u-w" ${c.auth==="sql"?"":"hidden"}><label for="sq-u">Usuario</label><input id="sq-u" value="${esc(c.usuario||"")}" autocomplete="off"></div>
        <div class="fld" id="sq-p-w" ${c.auth==="sql"?"":"hidden"}><label for="sq-p">Contraseña</label><input id="sq-p" type="password" autocomplete="new-password" placeholder="${c.tienePassword?"(guardada)":""}"></div></div>
      <div class="row">${inp("sq-bom","Tabla del BOM",c.bom)}${inp("sq-inv","Procedimiento de inventario",c.inventario)}</div>
      <div class="row">${inp("sq-lk","Servidor vinculado (BAAN)",c.linked)}${inp("sq-wo","Tabla de WO en BAAN",c.tablaWo)}${inp("sq-wc","Tabla de componentes de la WO",c.tablaComp)}${inp("sq-upl","Tabla de UPL",c.tablaUpl)}</div>
      <div class="err" id="sq-err"></div>
      <div class="row" style="justify-content:flex-end"><button class="btn pri">Guardar conexión</button></div></form></div>
    <div class="pb" style="border-top:1px solid var(--line)">
      ${prueba("conexion","Conexión","")}
      ${prueba("bom","BOM",`<input id="sq-tla" autocomplete="off" placeholder="Ensamble (TLA)" value="${esc(S.sel.sqlTla||"")}" style="width:240px">`)}
      ${prueba("inventario","Inventario","")}
      ${prueba("wo","WO (BAAN)",`<input id="sq-wo-n" autocomplete="off" placeholder="WO (opcional)" value="${esc(S.sel.sqlWo||"")}" style="width:160px;text-transform:uppercase">`)}
      <p class="small muted" style="margin:0">Cada prueba trae solo 5 filas. «Copiar resultado» copia las columnas y la muestra para compartirlas.</p>
      <div class="row" style="margin-top:10px;align-items:center"><label class="small"><input type="checkbox" id="sq-auto" ${baanAutoActivo()?"checked":""}> Actualizar WO e inventario de BAAN automáticamente en <b>este equipo</b> cada</label>
        <input type="number" id="sq-auto-min" min="5" max="720" step="5" value="${baanAutoMin()}" class="w-xs" aria-label="Minutos entre actualizaciones"> <span class="small">min</span>
        <span class="small muted">Actívalo en un solo equipo.${baanAutoActivo()&&Number(leerLocal("sl_baan_ultimo","0"))?` Última: ${esc(fmtCuando(Number(leerLocal("sl_baan_ultimo","0"))))}.`:""}</span></div>
    </div></div>`;
}
function bindSql(app){
  const f=document.getElementById("f-sql"); if(!f) return;
  const auth=document.getElementById("sq-auth");
  document.getElementById("sq-auto").onchange=e=>{ guardarLocal("sl_baan_auto",e.target.checked?"1":"0"); toast(e.target.checked?`Este equipo actualizará BAAN cada ${baanAutoMin()} min.`:"Actualización automática desactivada en este equipo."); };
  document.getElementById("sq-auto-min").onchange=e=>{ const n=Math.round(Number(e.target.value));
    if(!(n>=5&&n<=720)){ e.target.value=baanAutoMin(); return toast("El tiempo debe ser de 5 a 720 minutos."); }
    guardarLocal("sl_baan_auto_min",String(n)); toast(`Actualización automática cada ${n} min.`); };
  auth.onchange=()=>{ document.getElementById("sq-u-w").hidden=document.getElementById("sq-p-w").hidden=auth.value!=="sql"; };
  f.onsubmit=async e=>{ e.preventDefault();
    const r=await window.slEscritorio.sql.guardar({servidor:ffv("sq-srv"),base:ffv("sq-db"),auth:auth.value,usuario:ffv("sq-u"),password:document.getElementById("sq-p").value,
      bom:ffv("sq-bom"),inventario:ffv("sq-inv"),linked:ffv("sq-lk"),tablaWo:ffv("sq-wo"),tablaComp:ffv("sq-wc"),tablaUpl:ffv("sq-upl")});
    if(!r.ok) return document.getElementById("sq-err").textContent=r.error;
    SQLX.cfg=r.config; toast("Conexión guardada en este equipo."); render(); };
  app.querySelectorAll("[data-sql-probar]").forEach(b=>b.onclick=async()=>{ const k=b.dataset.sqlProbar;
    const tla=document.getElementById("sq-tla")?.value.trim()||"", wo=document.getElementById("sq-wo-n")?.value.trim()||"";
    S.sel.sqlTla=tla; S.sel.sqlWo=wo;
    if(k==="bom"&&!tla) return toast("Escribe el ensamble (TLA) para consultar su BOM.");
    SQLX.corriendo=k; render();
    try{ SQLX.res[k]=await window.slEscritorio.sql.probar(k,{tla,wo,max:5}); }catch(e){ SQLX.res[k]={ok:false,error:e.message}; }
    SQLX.corriendo=""; render(); });
  app.querySelectorAll("[data-sql-copiar]").forEach(b=>b.onclick=async()=>{ const r=SQLX.res[b.dataset.sqlCopiar]; if(!r) return;
    const txt=r.ok?(b.dataset.sqlCopiar==="conexion"?"Conexión correcta.":[r.columnas.join("\t"),...(r.filas||[]).map(f=>f.map(v=>v==null?"NULL":v).join("\t"))].join("\n")):sinDonde(`ERROR: ${r.error}\n${r.detalle||""}`);
    try{ await navigator.clipboard.writeText(txt); toast("Resultado copiado."); }catch(e){ toast("No se pudo copiar."); } });
}

// Ajustes → Inventario de BAAN: cada almacén es banco de línea, banco almacén local, almacén externo o no cuenta.
function inventarioPanel(){
  const inv=S.baan?.inventario, aL=almacenesLinea(), aLoc=almacenesLocal(), aExt=almacenesExterno();
  if(!inv&&!hayEscritorio()) return "";
  const todos=[...new Set([...(inv?.almacenes||[]),...aL,...aLoc,...aExt])].sort(ordenNum);
  const tipo=w=>aL.includes(w)?"linea":aLoc.includes(w)?"local":aExt.includes(w)?"externo":"";
  return `<div class="panel" style="margin-top:16px"><div class="ph"><div><h3>Inventario de BAAN</h3><span class="muted small">Primero cuenta el banco de línea; si no alcanza, el banco almacén local y luego el almacén externo (hay que traerlo)</span></div>
    <div class="row">${inv?`<span class="small muted">Inventario al ${esc(fmtCuando(inv.actualizado))}${inv.consultaAl?` · consulta de BAAN ${esc(inv.consultaAl.replace("T"," ").slice(0,16))}`:""}</span>`:""}${hayEscritorio()?'<button class="btn" data-baan-actualizar>Actualizar de BAAN</button>':""}</div></div>
    <div class="pb">${todos.length?`<div class="alm-lista">${todos.map(w=>`<label class="alm"><span class="mono">${esc(w)}</span><select data-alm="${esc(w)}"><option value="">No cuenta</option><option value="linea" ${tipo(w)==="linea"?"selected":""}>Banco de línea</option><option value="local" ${tipo(w)==="local"?"selected":""}>Banco almacén local</option><option value="externo" ${tipo(w)==="externo"?"selected":""}>Almacén externo</option></select></label>`).join("")}</div>
      <div class="row" style="justify-content:flex-end;margin-top:10px"><span class="muted small" style="margin-right:auto">${aL.length} banco de línea · ${aLoc.length} banco almacén local · ${aExt.length} externo · ${todos.length-aL.length-aLoc.length-aExt.length} no cuentan</span><button class="btn pri" id="alm-guardar">Guardar almacenes</button></div>`
      :'<p class="muted" style="margin:0">Aún no se ha traído el inventario. Presiona <b>Actualizar de BAAN</b> (en la versión de escritorio) para ver los almacenes.</p>'}</div></div>`;
}
function bindInventario(app){
  bindBaan(app);
  const g=document.getElementById("alm-guardar"); if(!g) return;
  g.onclick=async()=>{ const sel=[...app.querySelectorAll("[data-alm]")];
    const lineas=sel.filter(x=>x.value==="linea").map(x=>x.dataset.alm), local=sel.filter(x=>x.value==="local").map(x=>x.dataset.alm), externo=sel.filter(x=>x.value==="externo").map(x=>x.dataset.alm);
    if(await safeWrite(()=>Store.set("config","inventario",{lineas,local,externo}))) toast(`Banco de línea ${lineas.join(", ")||"ninguno"} · banco almacén local ${local.join(", ")||"ninguno"} · externo ${externo.join(", ")||"ninguno"}.`); };
}
