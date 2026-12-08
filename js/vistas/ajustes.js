/* ===================== Ajustes =====================
   Parámetros de surtido y catálogo de líneas y estaciones (sl_config: "general" y "lineas"). Solo el administrador.
   El catálogo se edita en Líneas → Layout → Editar layout; aquí se consulta y se carga desde Excel. */
function viewAjustes(app){
  const c=cfg(), lineas=lineasCat(), q=(S.sel.qLin||"").toLowerCase();
  const enPlan=l=>Object.values(S.plan).filter(p=>p.linea===l).length;
  const shown=(S.config.lineas?.items||[]).filter(x=>!q||(x.nombre+" "+(x.descripcion||"")+" "+(x.estaciones||[]).map(e=>e.nombre).join(" ")).toLowerCase().includes(q)).sort((a,b)=>a.nombre.localeCompare(b.nombre,undefined,{numeric:true}));
  const fuera=estacionesBom().filter(e=>!enCatalogo(e));
  app.innerHTML=`
  <div class="view-head"><div><h2>Ajustes</h2><p>Parámetros del cálculo de surtido y catálogo de líneas y estaciones. Las líneas del catálogo son las que se eligen en el plan de producción y sus estaciones, las del BOM.</p></div></div>
  <div class="grid2">
    <div class="stack">
      <div class="panel"><div class="ph"><h3>Parámetros de surtido</h3></div><div class="pb"><form id="f-cfg" class="stack">
        <div class="row"><div class="fld"><label for="c-pct">Punto de reorden %</label><input id="c-pct" type="number" min="20" max="90" value="${c.pct}" class="w-xs"></div>
        <div class="fld"><label for="c-tol">Tolerancia min</label><input id="c-tol" type="number" min="0" value="${c.tolerancia}" class="w-xs"></div>
        <div class="fld"><label for="c-ant">Anticipación del plan (horas)</label><input id="c-ant" type="number" min="0" step="0.5" value="${c.anticipacion}" class="w-xs" title="Horas antes del inicio del turno. Altas, cambios o bajas con menos anticipación requieren aprobación de Gerencia. 0 = no se requiere aprobación."></div></div>
        ${Object.entries(c.turnos).map(([t,v])=>`<div class="row"><div class="fld"><label>${t}</label><span class="mono">Turno</span></div>
          <div class="fld"><label for="c-${t}-i">Inicio</label><input type="time" id="c-${t}-i" value="${v.inicio}"></div>
          <div class="fld"><label for="c-${t}-f">Fin</label><input type="time" id="c-${t}-f" value="${v.fin}"></div></div>`).join("")}
        <p class="small muted" style="margin:0">El punto de reorden nunca baja de 20%. Con anticipación 0, el plan se modifica sin aprobación de Gerencia.</p>
        <button class="btn pri">Guardar parámetros</button></form></div></div>
    </div>
    <div class="panel"><div class="ph"><h3>Líneas y estaciones</h3>
      <div class="row"><button class="btn" id="tpl-lin">Plantilla Excel</button><label class="btn file-btn">Cargar Excel<input type="file" id="xl-lin" accept=".xlsx,.xls,.csv"></label><button class="btn pri" id="ir-layout">Editar en el layout</button></div></div>
      <div class="pb" style="border-bottom:1px solid var(--line)"><p class="small muted" style="margin:0">Se agregan y quitan en <b>Líneas → Layout → Editar layout</b>, al marcar cada zona del plano o con <b>Líneas y estaciones</b>. Cada línea indica cuántos operadores de surtido requiere por turno. El Excel agrega las que falten y actualiza los operadores (columnas Linea, Estacion, Descripcion y Operadores).</p>
        ${fuera.length?`<div class="note" style="margin-top:10px;border-color:var(--warn)"><b>${fuera.length}</b> estación${fuera.length>1?"es":""} del BOM no ${fuera.length>1?"están":"está"} en el catálogo: ${fuera.slice(0,12).map(esc).join(", ")}${fuera.length>12?"…":""}. Agréga${fuera.length>1?"las":"la"} a su línea para elegir${fuera.length>1?"las":"la"} de la lista.</div>`:""}</div>
      <div class="pb" style="padding-bottom:0"><div class="row"><input id="l-q" placeholder="Buscar línea o estación" value="${esc(S.sel.qLin||"")}" aria-label="Buscar línea o estación"><span class="muted small">${shown.length} de ${lineas.length}</span></div></div>
      <div class="tbl-wrap"><table>
      <thead><tr><th>Línea</th><th>Estaciones</th><th class="num" title="Operadores de surtido requeridos por turno">Operadores</th><th class="num">Planes</th></tr></thead>
      <tbody>${shown.length?shown.map(x=>`<tr><td><b>${esc(x.nombre)}</b>${x.descripcion?`<div class="small muted">${esc(x.descripcion)}</div>`:""}</td>
        <td>${(x.estaciones||[]).length?[...x.estaciones].sort((a,b)=>ordenNum(a.nombre,b.nombre)).map(e=>`<span class="ct-est" style="padding-right:10px">${esc(e.nombre)}</span>`).join(" "):'<span class="muted small">Sin estaciones</span>'}</td><td class="num">${x.paralelo?'<span class="pill p-acc" title="Corre varios ensambles a la vez">Varios a la vez</span> ':""}${Number(x.operadores)>0?fmtN(x.operadores):'<span class="pill p-warn">Falta</span>'}</td><td class="num">${enPlan(x.nombre)}</td></tr>`).join("")
        :`<tr><td colspan="4" class="empty">${lineas.length?"Ninguna línea coincide con la búsqueda.":"Aún no hay líneas. Agrégalas en Líneas → Layout → Editar layout. Mientras el catálogo esté vacío, la línea del plan se escribe a mano."}</td></tr>`}</tbody></table></div></div>
  </div>
  ${medicionPanel()}
  ${permisosPanel()}
  ${inventarioPanel()}
  ${sqlPanel()}
  ${localPanel()}
  ${datosPanel()}`;
  document.getElementById("f-cfg").onsubmit=async e=>{e.preventDefault();
    const turnos={}; Object.keys(c.turnos).forEach(t=>turnos[t]={inicio:ffv(`c-${t}-i`),fin:ffv(`c-${t}-f`)});
    const pct=Math.max(20,Number(ffv("c-pct"))||20);
    if(await safeWrite(()=>Store.set("config","general",{pct,tolerancia:Number(ffv("c-tol"))||0,anticipacionHoras:Math.max(0,Number(ffv("c-ant"))||0),turnos}))) toast("Parámetros guardados");};
  bindPlegables(app);
  bindMedicion(app);
  bindDatos(app);
  bindLocal(app);
  bindPermisos(app);
  bindSql(app);
  bindInventario(app);
  const lq=document.getElementById("l-q");
  lq.oninput=()=>{ S.sel.qLin=lq.value; const pos=lq.selectionStart; render(); const n=document.getElementById("l-q"); n.focus(); n.setSelectionRange(pos,pos); };
  const items=()=>JSON.parse(JSON.stringify(S.config.lineas?.items||[]));
  const saveLineas=list=>safeWrite(()=>Store.set("config","lineas",{items:list}));
  document.getElementById("ir-layout").onclick=()=>{ S.sel.vistaLineas="layout"; try{ localStorage.setItem("sl_vista_lineas","layout"); }catch(e){} LY.edit=true; LY.modo="estaciones"; LY.draft=null; S.view="lineas"; render(); window.scrollTo(0,0); };
  document.getElementById("tpl-lin").onclick=()=>downloadXlsx("plantilla_lineas.xlsx",[["Linea","Estacion","Descripcion","Operadores"],["L1","E10","Ensamble final",2],["L1","E20","Ensamble final",2],["L2","","SMT",1]]);
  document.getElementById("xl-lin").onchange=e=>readXlsx(e.target.files[0],async rows=>{
    const list=items(); let n=0,ne=0,upd=0,bad=0,nop=0;
    rows.forEach(r=>{ const nombre=String(pick(r,["linea","línea","line","area","área"])??"").trim().toUpperCase(), descripcion=String(pick(r,["descripcion","descripción","desc"])??"").trim();
      const est=String(pick(r,["estacion","estación","station"])??"").trim();
      if(!nombre){bad++;return;}
      let l=list.find(x=>x.nombre.toUpperCase()===nombre);
      if(l){ if(descripcion&&descripcion!==l.descripcion){ l.descripcion=descripcion; upd++; } } else { l={nombre,descripcion,estaciones:[]}; list.push(l); n++; }
      const op=Math.round(Number(pick(r,["operadores","operadoresporturno","personal","headcount"])));
      if(op>=1&&op!==Number(l.operadores)){ l.operadores=op; nop++; }
      l.estaciones=l.estaciones||[];
      if(est&&!l.estaciones.some(e=>e.nombre.toLowerCase()===est.toLowerCase())){ l.estaciones.push({nombre:est}); ne++; } });
    if(await saveLineas(list)) toast(`Catálogo: ${n} líneas y ${ne} estaciones agregadas${upd?`, ${upd} descripciones actualizadas`:""}${nop?`, operadores en ${nop} filas`:""}${bad?`, ${bad} filas sin línea`:""}.`);
  });
}

// Permisos por rol: tabla de privilegios × roles. Los cambios se acumulan en un borrador hasta "Guardar permisos".
function permDraft(){
  if(!S.sel.permDraft) S.sel.permDraft=Object.fromEntries(ROLES_CONFIG.map(r=>[r,permsOf(r)]));
  return S.sel.permDraft;
}
function permisosPanel(){
  const d=permDraft(), saved=Object.fromEntries(ROLES_CONFIG.map(r=>[r,permsOf(r)]));
  const dirty=JSON.stringify(d)!==JSON.stringify(saved);
  const grupos=[...new Set(PRIVS.map(p=>p.g))];
  return `<div class="panel" style="margin-top:16px"><div class="ph"><div><h3>Permisos por rol</h3>
      <p class="small muted" style="margin:2px 0 0">El administrador tiene todos los privilegios y es el único con Usuarios y Ajustes. "Recibe material" no entra a la app.</p></div>
    <div class="row">${dirty?'<span class="pill p-warn">Cambios sin guardar</span>':""}<button class="btn" id="pm-def">Valores por defecto</button><button class="btn pri" id="pm-save" ${dirty?"":"disabled"}>Guardar permisos</button></div></div>
    <div class="tbl-wrap"><table>
      <thead><tr><th>Privilegio</th><th style="text-align:center">${esc(ROLES.admin.label)}</th>${ROLES_CONFIG.map(r=>`<th style="text-align:center">${esc(ROLES[r].label)}</th>`).join("")}</tr></thead>
      <tbody>${grupos.map(g=>`<tr><td colspan="${ROLES_CONFIG.length+2}" class="lbl" style="background:var(--panel-2)">${g}</td></tr>`+
        PRIVS.filter(p=>p.g===g).map(p=>`<tr><td>${esc(p.l)}</td><td style="text-align:center"><input type="checkbox" checked disabled aria-label="${esc(p.l)}: ${esc(ROLES.admin.label)}"></td>${ROLES_CONFIG.map(r=>
          `<td style="text-align:center"><input type="checkbox" data-perm="${r}|${p.k}" ${d[r][p.k]?"checked":""} aria-label="${esc(p.l)}: ${esc(ROLES[r].label)}"></td>`).join("")}</tr>`).join("")).join("")}
      <tr><td class="small muted">Acceso</td><td style="text-align:center" class="small">Todo</td>${ROLES_CONFIG.map(r=>{ const n=TAB_ORDER.filter(t=>d[r]["tab:"+t]).length;
        return `<td style="text-align:center" class="small">${n?`${n} pestaña${n>1?"s":""}`:'<span style="color:var(--bad);font-weight:600">Sin acceso</span>'}</td>`; }).join("")}</tr>
      </tbody></table></div>
    <div class="pb" style="padding-top:8px"><p class="small muted" style="margin:0">Dar una acción también da su pestaña; quitar una pestaña quita las acciones que dependen de ella. Un rol sin pestañas no puede entrar a la app.</p></div></div>`;
}
function bindPermisos(app){
  const d=permDraft();
  app.querySelectorAll("[data-perm]").forEach(c=>c.onchange=()=>{
    const [r,k]=c.dataset.perm.split("|"), p=PRIVS.find(x=>x.k===k);
    d[r][k]=c.checked;
    if(c.checked&&p.tab) d[r]["tab:"+p.tab]=true;
    if(!c.checked&&k.startsWith("tab:")) PRIVS.filter(x=>x.tab===k.slice(4)).forEach(x=>d[r][x.k]=false);
    render();
  });
  document.getElementById("pm-def").onclick=()=>{ S.sel.permDraft=Object.fromEntries(ROLES_CONFIG.map(r=>[r,defaultPerms(r)])); render(); };
  document.getElementById("pm-save").onclick=async()=>{
    const sin=ROLES_CONFIG.filter(r=>!TAB_ORDER.some(t=>d[r]["tab:"+t]));
    const go=async()=>{ if(await safeWrite(()=>Store.set("config","permisos",{roles:d}))){ S.sel.permDraft=null; toast("Permisos guardados."); } };
    if(sin.length) confirmBox(`${sin.map(r=>ROLES[r].label).join(", ")} quedará${sin.length>1?"n":""} sin pestañas y no podrá${sin.length>1?"n":""} entrar a la app. ¿Guardar de todos modos?`,"Guardar",go);
    else go();
  };
}

// Modelos de medición (sl_config "medicion"): cobertura por BAAN y el toque del materialista (gafete o validación).
function medicionPanel(){
  const m=medicion();
  const op=(v,t,d)=>`<label class="fm-np"><input type="radio" name="md-toque" value="${v}" ${m.toque===v?"checked":""}> <span><b>${t}</b><br><span class="muted small">${d}</span></span></label>`;
  return plegable("aj-medicion","","<h3>Modelos de medición</h3>",`<span class="pill p-acc">${{validacion:"Cobertura por validación",conteo:"Cobertura por conteo"}[m.toque]||"Surtido por gafete"}</span>${m.baan?'<span class="pill p-ok">BAAN</span>':""}${m.wip!==false?'<span class="pill p-idle">WIP</span>':""}`,
  `<div class="pb"><form id="f-med" class="stack">
    <label class="fm-np"><input type="checkbox" id="md-baan" ${m.baan?"checked":""}> <span><b>Modelo de cobertura por BAAN</b><br><span class="muted small">Compara el inventario de BAAN contra el plan: «Material para el plan», avisos en Surtido y Cortos.</span></span></label>
    <div class="muted small" style="margin-top:6px">Toque del materialista (elige uno):</div>
    ${op("gafete","Modelo de surtido por gafete","Cada surtido se confirma con el gafete de quien recibe («Entregado»).")}
    ${op("validacion","Modelo de cobertura por validación","El materialista revisa la estación completa y toca «Todo bien» o «Falta material». Si hay de más, cuenta la estación. No se confirma pieza por pieza.")}
    ${op("conteo","Modelo de cobertura por conteo","En cada visita el materialista cuenta las piezas de cada material de la estación y los siguientes surtidos se recalculan con lo contado.")}
    <label class="fm-np"><input type="checkbox" id="md-wip" ${m.wip!==false?"checked":""}> <span><b>Proceso de mover WIP (producto terminado)</b><br><span class="muted small">Botón «Mover producto terminado» en Surtir y Surtido: cuántas piezas salen de la línea y a dónde van.</span></span></label>
    <div class="row"><div class="fld"><label for="md-cada">Validar o contar cada (minutos)</label><input id="md-cada" type="number" min="5" step="5" value="${m.cadaMin}" class="w-xs"></div></div>
    <button class="btn pri">Guardar modelos</button></form></div>`,'style="margin-top:16px"');
}
function bindMedicion(app){
  const f=document.getElementById("f-med"); if(!f) return;
  f.onsubmit=async e=>{ e.preventDefault();
    const toque=f.querySelector('[name="md-toque"]:checked')?.value||"gafete", cadaMin=Math.max(5,Math.round(Number(ffv("md-cada"))||60));
    if(await safeWrite(()=>Store.set("config","medicion",{baan:document.getElementById("md-baan").checked,toque,cadaMin,wip:document.getElementById("md-wip").checked}))) toast("Modelos de medición guardados."); };
}

// Datos guardados: dónde vive cada cosa (tablas sl_* de la base de Supabase) y cuántos registros hay cargados en este
// equipo. Surtidos y eventos son los de la fecha elegida. «Descargar respaldo» baja todo en un Excel, una hoja por tabla.
function datosTablas(){
  const ev=Object.values(S.eventos), n=t=>ev.filter(e=>e.tipo===t).length;
  return [
    {t:"sl_plan",l:"Plan de producción",d:S.plan},
    {t:"sl_fijos",l:"Ensambles fijos",d:S.fijos||{}},
    {t:"sl_bom",l:"BOM (materiales por ensamble)",d:S.bom},
    {t:"sl_gafetes",l:"Usuarios y gafetes",d:S.gafetes},
    {t:"sl_surtidos",l:`Surtidos confirmados (${S.sel.fecha})`,d:S.surtidos},
    {t:"sl_eventos",l:`Eventos (${S.sel.fecha}): ${n("paro")} paros, ${n("reconteo")} reconteos, ${n("validacion")} validaciones, ${n("wip")} producto terminado, ${n("movimiento")} movimientos`,d:S.eventos},
    {t:"sl_baan",l:`Datos de BAAN${S.baan?.inventario?` (inventario al ${fmtCuando(S.baan.inventario.actualizado)})`:""}`,d:S.baan||{}},
    {t:"sl_config",l:"Ajustes (líneas, layout, rutas, permisos, almacenes, modelos)",d:S.config},
  ];
}
function datosPanel(){
  const ts=datosTablas();
  return plegable("aj-datos","","<h3>Datos guardados</h3>",`<span class="muted small">${Store.local?"Archivos locales y carpeta de SharePoint":"Base de datos en la nube (Supabase)"}</span>`,`<div class="pb" style="padding-bottom:0"><p class="small muted" style="margin:0">Todo se guarda en la base de datos de Supabase del proyecto, en tablas que empiezan con <span class="mono">sl_</span> (la app Control de Personal usa otras tablas del mismo proyecto). Cada equipo lee de ahí: lo que ves aquí es lo cargado en este equipo. Lo que se trae de BAAN se guarda en <span class="mono">sl_baan</span>; el servidor de la empresa solo se consulta, nunca se modifica.</p></div>
    <div class="tbl-wrap"><table><thead><tr><th>Qué</th><th>Tabla</th><th class="num">Registros</th></tr></thead>
    <tbody>${ts.map(x=>`<tr><td>${esc(x.l)}</td><td class="mono">${x.t}</td><td class="num">${fmtN(Object.keys(x.d).length)}</td></tr>`).join("")}</tbody></table></div>
    <div class="pb"><button class="btn" id="dt-xl">Descargar respaldo (Excel)</button></div>`,'style="margin-top:16px"');
}
function bindDatos(app){
  const b=document.getElementById("dt-xl"); if(!b) return;
  b.onclick=()=>{ const hojas={};
    datosTablas().forEach(x=>{ const filas=Object.entries(x.d).map(([id,v])=>Object.assign({id},v&&typeof v==="object"?v:{valor:v}));
      const cols=[...new Set(filas.flatMap(f=>Object.keys(f)))].filter(k=>k!=="_id");
      hojas[x.t]=[cols,...filas.map(f=>cols.map(k=>{ const v=f[k]; return v==null?"":typeof v==="object"?JSON.stringify(v).slice(0,32000):v; }))]; });
    downloadXlsxHojas(`respaldo_surtido_${today()}.xlsx`,hojas); };
}
