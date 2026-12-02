/* ===================== Datos de BAAN (sl_baan) =====================
   La versión de escritorio consulta el SQL Server de la empresa (solo lectura) y guarda aquí lo que trae, para que la web
   y los demás equipos lo vean: "wo__<orden>" {pdno, item, qrdr, qdlv, osta, cwar, prdt, dldt, actualizado} e
   "inventario" {actualizado, consultaAl, almacenes, items:{np:{almacén:cantidad}}, noNet:{np:cantidad}}.
   Los almacenes que cuentan como nuestros se eligen en Ajustes (sl_config "inventario": {almacenes:[…]}). */
const sqlEscritorio=()=>window.slEscritorio?.sql||null;
const woBaan=wo=>wo?S.baan?.["wo__"+safeId(normWO(wo))]||null:null;
const porCorrer=w=>Math.max(0,(Number(w.qrdr)||0)-(Number(w.qdlv)||0));
const almacenesNuestros=()=>S.config.inventario?.almacenes||[];
const txt=v=>String(v??"").trim();

// Trae de BAAN las WO indicadas y las guarda. Regresa {ok, n, faltan:[WO no encontradas], error}.
async function actualizarWos(lista){
  const sql=sqlEscritorio(); if(!sql) return {ok:false,error:"Solo desde la versión de escritorio."};
  const wos=[...new Set(lista.map(normWO).filter(validWO))]; if(!wos.length) return {ok:true,n:0,faltan:[]};
  const r=await sql.wo(wos); if(!r.ok) return r;
  const vistas=new Set();
  for(const f of r.filas){
    const pdno=txt(f["T$PDNO"]).toUpperCase(); if(!pdno) continue; vistas.add(pdno);
    const d={pdno,item:txt(f["T$MITM"]),qrdr:Number(f["T$QRDR"])||0,qdlv:Number(f["T$QDLV"])||0,osta:txt(f["T$OSTA"]),cwar:txt(f["T$CWAR"]),
      prdt:txt(f["T$PRDT"]),dldt:txt(f["T$DLDT"]),actualizado:Date.now(),por:S.me?.nombre||""};
    await Store.set("baan","wo__"+safeId(pdno),d);
  }
  return {ok:true,n:vistas.size,faltan:wos.filter(w=>!vistas.has(w))};
}
// NP de todos los BOM (los únicos que se guardan del inventario).
const npsDeBom=()=>[...new Set(Object.values(S.bom).flatMap(b=>(b.items||[]).map(it=>txt(it.np))).filter(Boolean))];
async function actualizarInventario(){
  const sql=sqlEscritorio(); if(!sql) return {ok:false,error:"Solo desde la versión de escritorio."};
  const nps=npsDeBom(); if(!nps.length) return {ok:false,error:"No hay NP en los BOM."};
  const r=await sql.inventario(nps); if(!r.ok) return r;
  const items={}, noNet={}; let consultaAl="";
  r.filas.forEach(f=>{ const np=txt(f.item), w=txt(f.whs), q=Number(f.Qty)||0; if(!np) return;
    if(txt(f.Query_Updated)>consultaAl) consultaAl=txt(f.Query_Updated);
    // Solo el inventario disponible para planear (Nettable = Net); el resto se guarda aparte.
    if(/^net/i.test(txt(f.Nettable))){ const x=items[np]=items[np]||{}; x[w]=(x[w]||0)+q; } else noNet[np]=(noNet[np]||0)+q; });
  const d={actualizado:Date.now(),consultaAl,almacenes:[...new Set(r.almacenes||[])].sort(ordenNum),items,noNet,nps:nps.length,por:S.me?.nombre||""};
  await Store.set("baan","inventario",d);
  return {ok:true,n:Object.keys(items).length,filas:r.filas.length,ms:r.ms};
}
// WO de los planes desde ayer y de los ensambles fijos vigentes.
function wosDelPlan(){
  const desde=sumarDias(today(),-1);
  return [...Object.values(S.plan).filter(p=>p.fecha>=desde).map(p=>p.wo),...Object.values(S.fijos||{}).filter(f=>!f.hasta||f.hasta>=today()).map(f=>f.wo)].filter(Boolean);
}
// Actualiza WO e inventario (botón «Actualizar de BAAN» y actualización automática del escritorio).
async function actualizarDeBaan(silencioso){
  const partes=[];
  const w=await actualizarWos(wosDelPlan());
  partes.push(w.ok?`${w.n} WO${w.faltan?.length?` (no encontradas: ${w.faltan.slice(0,5).join(", ")}${w.faltan.length>5?"…":""})`:""}`:"WO: "+w.error);
  const inv=await actualizarInventario(); partes.push(inv.ok?`inventario de ${inv.n} NP`:"Inventario: "+inv.error);
  if(!silencioso||!w.ok||!inv.ok) toast("BAAN: "+partes.join(" · ")+".");
  return w.ok&&inv.ok;
}

/* ---------- Material para el plan ----------
   Requerido = surtidos pendientes de cada NP (los mismos que calcula Surtido) desde ahora hasta el fin del turno
   siguiente; no cuenta los subensambles (se producen en otra línea). Existencia = inventario Net de nuestros almacenes. */
function turnoActual(now){
  for(const fecha of [sumarDias(today(),-1),today()]) for(const t of Object.keys(cfg().turnos)){
    if(shiftStart(fecha,t).getTime()<=now&&now<shiftEnd(fecha,t).getTime()) return {fecha,turno:t}; }
  return null;
}
function horizonteMaterial(now){ const a=turnoActual(now); if(!a) return new Date(now+16*3600000); const n=nextShift(a.fecha,a.turno); return shiftEnd(n.fecha,n.turno); }
let _material={llave:null,r:null};
function materialDelPlan(){
  const now=Date.now(), llave=[S.plan,S.fijos,S.bom,S.surtidos,S.eventos,S.baan,S.config.inventario,S.config.general,Math.floor(now/60000)];
  if(_material.llave&&_material.llave.every((x,i)=>x===llave[i])) return _material.r;
  const hz=horizonteMaterial(now).getTime(), req={};
  [sumarDias(today(),-1),today(),sumarDias(today(),1)].forEach(fecha=>activePlans(fecha).forEach(p=>{
    if(shiftEnd(p.fecha,p.turno).getTime()<=now) return; // turno ya terminado
    computeItems(p).items.forEach(it=>{ if(esEnsamble(it.np)) return;
      it.trips.forEach(t=>{ if(S.surtidos[t.id]) return; const at=t.at?t.at.getTime():now;
        if(at>hz) return; if(at<now&&p.fecha!==surtFecha) return; // de otro día no sabemos si ya se surtió
        const r=req[it.np]=req[it.np]||{np:it.np,desc:it.desc||"",req:0,lineas:new Set()}; r.req+=t.qty; r.lineas.add(p.linea); }); });
  }));
  const inv=S.baan?.inventario, alms=almacenesNuestros();
  const filas=Object.values(req).map(r=>{ const x=inv?.items?.[r.np]||{};
    const exist=alms.reduce((n,w)=>n+(Number(x[w])||0),0), otros=Object.entries(x).filter(([w])=>!alms.includes(w)).reduce((n,[,q])=>n+q,0);
    return Object.assign(r,{exist,otros,falta:Math.max(0,Math.ceil(r.req-exist)),lineas:[...r.lineas].sort(ordenNum)}); })
    .sort((a,b)=>b.falta-a.falta||ordenNum(a.np,b.np));
  return _material.r={horizonte:new Date(hz),inv,alms,filas,faltantes:filas.filter(f=>f.falta>0)};
}
const fmtCuando=ms=>ms?new Date(ms).toLocaleString("es-MX",{day:"numeric",month:"short",hour:"2-digit",minute:"2-digit"}):"—";
// Panel del plan y aviso de Surtido.
function materialPanel(){
  const m=materialDelPlan(), esc_=sqlEscritorio()&&can.editPlan();
  if(!m.inv&&!esc_) return "";
  const viejo=m.inv&&Date.now()-m.inv.actualizado>2*3600000;
  return `<div class="panel" style="margin-bottom:16px"><div class="ph"><div><h3>Material para el plan</h3><span class="muted small">Surtidos pendientes hasta ${esc(fmtT(m.horizonte))} (fin del turno siguiente) contra el inventario de BAAN en nuestros almacenes</span></div>
    <div class="row">${m.inv?`<span class="small ${viejo?"":"muted"}" ${viejo?'style="color:var(--warn)"':""}>Inventario al ${esc(fmtCuando(m.inv.actualizado))}${viejo?" · desactualizado":""}</span>`:""}${esc_?'<button class="btn" data-baan-actualizar>Actualizar de BAAN</button>':""}</div></div>
    ${!m.inv?`<div class="pb muted">Aún no se ha traído el inventario. Presiona <b>Actualizar de BAAN</b>.</div>`
    :!m.alms.length?`<div class="pb"><div class="note">Elige en <b>Ajustes → Inventario de BAAN</b> qué almacenes cuentan como nuestros.</div></div>`
    :!m.filas.length?`<div class="pb muted">No hay surtidos pendientes en ese periodo.</div>`
    :`<div class="pb" style="padding-bottom:0">${m.faltantes.length?`<span class="pill p-bad">${m.faltantes.length} NP sin material suficiente</span>`:'<span class="pill p-ok">Hay material para todo el periodo</span>'} <span class="muted small">${m.filas.length} NP revisados · almacenes ${m.alms.map(esc).join(", ")}</span></div>
      ${m.faltantes.length?`<div class="tbl-wrap"><table><thead><tr><th>NP</th><th>Descripción</th><th>Líneas</th><th class="num">Requerido</th><th class="num">En nuestros almacenes</th><th class="num">Falta</th><th class="num" title="Inventario Net en otros almacenes">En otros almacenes</th></tr></thead>
      <tbody>${m.faltantes.slice(0,100).map(f=>`<tr><td class="mono"><b>${esc(f.np)}</b></td><td class="small">${esc(f.desc)}</td><td class="small">${f.lineas.map(esc).join(", ")}</td><td class="num">${fmtN(f.req)}</td><td class="num">${fmtN(f.exist)}</td><td class="num" style="color:var(--bad);font-weight:700">${fmtN(f.falta)}</td><td class="num">${f.otros?fmtN(f.otros):"—"}</td></tr>`).join("")}</tbody></table></div>`:""}`}
  </div>`;
}
function avisoMaterial(){
  const m=materialDelPlan(); if(!m.inv||!m.alms.length||!m.faltantes.length) return "";
  return `<div class="note" style="margin-bottom:16px;border-color:var(--bad)"><b style="color:var(--bad)">Material insuficiente en almacén:</b> ${m.faltantes.length} NP no alcanzan hasta ${esc(fmtT(m.horizonte))} — ${m.faltantes.slice(0,6).map(f=>`<span class="mono">${esc(f.np)}</span> (faltan ${fmtN(f.falta)})`).join(", ")}${m.faltantes.length>6?"…":""}. Detalle en Plan de producción.</div>`;
}
function bindBaan(app){
  app.querySelectorAll("[data-baan-actualizar]").forEach(b=>b.onclick=async()=>{ b.disabled=true; b.textContent="Consultando BAAN…";
    try{ await actualizarDeBaan(false); }finally{ b.disabled=false; b.textContent="Actualizar de BAAN"; } });
}
// Escritorio: actualización automática cada 30 min si este equipo lo tiene activado (Ajustes → Conexión a SQL Server).
const BAAN_AUTO_MIN=30;
function baanAutoActivo(){ try{ return localStorage.getItem("sl_baan_auto")==="1"; }catch(e){ return false; } }
setInterval(()=>{ if(S.ready&&sqlEscritorio()&&baanAutoActivo()) actualizarDeBaan(true); },BAAN_AUTO_MIN*60000);
