/* ===================== Cortos =====================
   Listado de materiales del plan en un periodo (fecha y turno de inicio y fin, y línea) contra el inventario de BAAN.
   Requerido de cada plan = cantidad × cantidad por unidad − lo que ya se surtió a la línea para ese plan (no cuenta
   subensambles: se producen en otra línea). Los planes se cubren en orden de arranque y cada NP en cascada: primero el
   banco de línea, luego el banco almacén local, el almacén externo y otros almacenes; lo que no alcanza es corto. */
const CORTOS={res:null, calculando:false, error:"", soloCortos:false};
function periodoCortosDef(){
  const a=turnoActual(Date.now())||{fecha:today(),turno:Object.keys(cfg().turnos)[0]}, n=nextShift(a.fecha,a.turno);
  return {desdeF:a.fecha,desdeT:a.turno,hastaF:n.fecha,hastaT:n.turno,linea:""};
}
// Turnos (fecha y turno) del periodo, en orden; máximo 31 días.
function turnosDelPeriodo(o){
  const ini=shiftStart(o.desdeF,o.desdeT).getTime(), fin=shiftStart(o.hastaF,o.hastaT).getTime(), out=[];
  for(let f=o.desdeF,n=0;f<=o.hastaF&&n<32;f=sumarDias(f,1),n++) Object.keys(cfg().turnos).forEach(t=>{ const s=shiftStart(f,t).getTime(); if(s>=ini&&s<=fin) out.push({fecha:f,turno:t,ini:s}); });
  return out.sort((a,b)=>a.ini-b.ini);
}
async function calcularCortos(o){
  const turnos=turnosDelPeriodo(o); if(!turnos.length) throw new Error("El periodo no tiene turnos: revisa que «Hasta» sea después de «Desde».");
  const clave=new Set(turnos.map(x=>x.fecha+"|"+x.turno)), fechas=[...new Set(turnos.map(x=>x.fecha))];
  // Lo ya surtido de cada plan y NP (surtidos confirmados de esas fechas).
  const sur=await Store.fetchRange("surtidos","fecha",fechas[0],fechas[fechas.length-1]);
  const entregado={}; Object.values(sur).forEach(s=>{ const k=s.planId+"|"+s.np; entregado[k]=(entregado[k]||0)+(Number(s.cantidad)||0); });
  const ini=p=>(planStart(p)||shiftStart(p.fecha,p.turno)).getTime();
  const planes=fechas.flatMap(f=>activePlans(f)).filter(p=>clave.has(p.fecha+"|"+p.turno)&&(!o.linea||p.linea===o.linea)).sort((a,b)=>ini(a)-ini(b)||ordenNum(a.linea,b.linea));
  const inv=S.baan?.inventario, aB=almacenesLinea(), aL=almacenesLocal(), aE=almacenesExterno(), nuestros=[...aB,...aL,...aE];
  const suma=(x,ws)=>ws.reduce((n,w)=>n+(Number(x[w])||0),0);
  // Existencias disponibles por NP, que se van consumiendo plan por plan.
  const pools={}, pool=np=>{ if(pools[np]) return pools[np]; const x=inv?.items?.[np]||{};
    const otros=Object.entries(x).filter(([w])=>!nuestros.includes(w)).map(([w,q])=>({w,q:Number(q)||0})).filter(y=>y.q>0).sort((a,b)=>b.q-a.q);
    return pools[np]={banco:suma(x,aB),local:suma(x,aL),externo:suma(x,aE),otros}; };
  const mats={}, filasPlan=[];
  planes.forEach(p=>{
    const lista=itemsDePlan(p), r={p,estado:"cubre",nivel:0,cortos:[],puede:Number(p.cantidad)||0,sinBom:!lista};
    if(!lista){ r.estado="sinbom"; filasPlan.push(r); return; }
    // Por NP (sumando sus estaciones): cantidad por unidad, requerido y entregado.
    const porNp={}; lista.forEach(it=>{ if(esEnsamble(it.np)) return; const q=Number(it.qtyPer)||1;
      const x=porNp[it.np]=porNp[it.np]||{np:it.np,desc:it.desc||"",qpu:0,entregado:entregado[p._id+"|"+it.np]||0}; x.qpu+=q; });
    Object.values(porNp).forEach(x=>{
      const total=Math.ceil((Number(p.cantidad)||0)*x.qpu), req=Math.max(0,total-x.entregado), pl=pool(x.np);
      let falta=req; const deB=Math.min(falta,pl.banco); pl.banco-=deB; falta-=deB;
      const deL=Math.min(falta,pl.local); pl.local-=deL; falta-=deL;
      const deE=Math.min(falta,pl.externo); pl.externo-=deE; falta-=deE;
      const deO={}; for(const y of pl.otros){ if(!falta) break; const t=Math.min(falta,y.q); if(t>0){ y.q-=t; falta-=t; deO[y.w]=(deO[y.w]||0)+t; } }
      const m=mats[x.np]=mats[x.np]||{np:x.np,desc:x.desc,req:0,deB:0,deL:0,deE:0,deO:{},falta:0,planes:new Set(),lineas:new Set()};
      m.req+=req; m.deB+=deB; m.deL+=deL; m.deE+=deE; Object.entries(deO).forEach(([w,q])=>m.deO[w]=(m.deO[w]||0)+q); m.falta+=falta; m.planes.add(p._id); m.lineas.add(p.linea);
      const nivel=falta?4:Object.keys(deO).length?3:deE?2:deL?1:0; r.nivel=Math.max(r.nivel,nivel);
      if(falta) r.cortos.push({np:x.np,falta});
      // Piezas que sí alcanzan con este NP: lo ya surtido más lo cubierto, entre la cantidad por unidad.
      r.puede=Math.min(r.puede,Math.floor((x.entregado+req-falta)/x.qpu));
    });
    r.estado=["cubre","local","externo","otros","corto"][r.nivel];
    filasPlan.push(r);
  });
  // Existencia inicial por NP (antes de cubrir el plan), para el listado.
  const filasMat=Object.values(mats).map(m=>{ const x=inv?.items?.[m.np]||{};
    m.banco=suma(x,aB); m.local=suma(x,aL); m.externo=suma(x,aE);
    m.otros=Object.entries(x).filter(([w])=>!nuestros.includes(w)).reduce((n,[,q])=>n+(Number(q)||0),0);
    m.totalO=Object.values(m.deO).reduce((a,b)=>a+b,0); m.estado=m.falta?"corto":m.totalO?"otros":m.deE?"externo":m.deL?"local":"cubre";
    m.lineas=[...m.lineas].sort(ordenNum); m.nPlanes=m.planes.size; return m; })
    .sort((a,b)=>ORDEN_CORTO.indexOf(a.estado)-ORDEN_CORTO.indexOf(b.estado)||b.falta-a.falta||ordenNum(a.np,b.np));
  return {o:Object.assign({},o),turnos,planes:filasPlan,mats:filasMat,inv,aB,aL,generado:Date.now()};
}
const ORDEN_CORTO=["corto","otros","externo","local","cubre"];
const ESTADO_CORTO={cubre:{l:"Cubre con banco de línea",c:"p-ok"},local:{l:"Requiere banco almacén local",c:"p-warn"},externo:{l:"Requiere almacén externo",c:"p-warn"},otros:{l:"Requiere otros almacenes",c:"p-warn"},corto:{l:"Corto",c:"p-bad"},sinbom:{l:"Sin BOM",c:"p-bad"}};
function viewCortos(app){
  const o=S.sel.cortos=S.sel.cortos||periodoCortosDef(), c=cfg(), r=CORTOS.res, inv=S.baan?.inventario;
  const lineas=[...new Set([...lineasCat(),...Object.values(S.plan).map(p=>p.linea)])].filter(Boolean).sort(ordenNum);
  const selT=(id,v)=>`<select id="${id}">${Object.keys(c.turnos).map(t=>`<option ${t===v?"selected":""}>${t}</option>`).join("")}</select>`;
  const pill=e=>`<span class="pill ${ESTADO_CORTO[e].c}">${ESTADO_CORTO[e].l}</span>`;
  const conCorto=r?r.planes.filter(x=>x.estado==="corto"||x.estado==="sinbom"):[];
  const mats=r?(CORTOS.soloCortos?r.mats.filter(m=>m.estado!=="cubre"):r.mats):[];
  app.innerHTML=`
  <div class="view-head"><div><h2>Cortos</h2><p>Listado de materiales del plan en el periodo que elijas contra el inventario de BAAN. Cada material se cubre primero con el <b>banco de línea</b>, luego con el <b>banco almacén local</b>, luego con el <b>almacén externo</b> y luego con <b>otros almacenes</b>; lo que no alcanza es <b>corto</b>. Lo requerido es el plan menos lo ya surtido a la línea, y los planes se cubren en orden de arranque.</p></div>
    <div class="row">${can.baan()?'<button class="btn" data-baan-actualizar>Actualizar de BAAN</button>':""}${r?'<button class="btn" id="co-xl">Descargar Excel</button>':""}</div></div>
  <div class="filters">
    <div class="fld"><label for="co-df">Desde</label><div class="row" style="gap:4px;flex-wrap:nowrap"><input type="date" id="co-df" value="${esc(o.desdeF)}">${selT("co-dt",o.desdeT)}</div></div>
    <div class="fld"><label for="co-hf">Hasta</label><div class="row" style="gap:4px;flex-wrap:nowrap"><input type="date" id="co-hf" value="${esc(o.hastaF)}">${selT("co-ht",o.hastaT)}</div></div>
    <div class="fld"><label for="co-l">Línea</label><select id="co-l"><option value="">Todas</option>${lineas.map(l=>`<option ${l===o.linea?"selected":""}>${esc(l)}</option>`).join("")}</select></div>
    <button class="btn pri" id="co-gen" ${CORTOS.calculando?"disabled":""}>${CORTOS.calculando?"Calculando…":"Generar"}</button>
    <span class="muted small" style="margin-left:auto">${inv?`Inventario de BAAN al ${esc(fmtCuando(inv.actualizado))}`:"Sin inventario de BAAN"}</span>
  </div>
  ${materialPanel()}
  ${!coberturaBaan()?`<div class="note" style="margin-bottom:16px;border-color:var(--warn)">El modelo de <b>cobertura por BAAN</b> está apagado en Ajustes: los avisos de material en Plan y Surtido no se muestran. Esta pantalla sigue funcionando si la generas.</div>`:""}
  ${!inv?`<div class="note" style="margin-bottom:16px">Aún no hay inventario de BAAN: ${can.baan()?"presiona <b>Actualizar de BAAN</b>":"actualízalo desde la versión de escritorio"}. Sin inventario, todo el material sale como corto.</div>`
    :!almacenesLinea().length&&!almacenesLocal().length?`<div class="note" style="margin-bottom:16px">Elige en <b>Ajustes → Inventario de BAAN</b> cuál es el banco de línea, el banco almacén local y el almacén externo.</div>`:""}
  ${CORTOS.error?`<div class="note" style="margin-bottom:16px;border-color:var(--bad);color:var(--bad)">${esc(CORTOS.error)}</div>`:""}
  ${!r?`<div class="panel empty">Elige el periodo y presiona <b>Generar</b>.</div>`:`
  <div class="summary">
    <div><div class="lbl">Planes en el periodo</div><div class="v">${r.planes.length}</div></div>
    <div><div class="lbl">Planes con corto</div><div class="v ${conCorto.length?"bad":"ok"}">${conCorto.length}</div></div>
    <div><div class="lbl">Materiales</div><div class="v">${r.mats.length}</div></div>
    <div><div class="lbl">Materiales en corto</div><div class="v ${r.mats.some(m=>m.falta)?"bad":"ok"}">${r.mats.filter(m=>m.falta).length}</div></div>
  </div>
  <div class="note" style="margin-bottom:16px;${conCorto.length?"border-color:var(--bad)":""}">${!r.planes.length?"No hay plan en el periodo.":conCorto.length?`<b style="color:var(--bad)">No cubres el plan:</b> ${conCorto.length} de ${r.planes.length} planes no tienen todo el material.`:`<b style="color:var(--ok)">Cubres el plan</b>${r.planes.some(x=>x.estado!=="cubre")?", pero algunos materiales hay que traerlos de otro almacén.":" con el banco de línea."}`}
    <span class="muted small"> Periodo ${esc(r.o.desdeF)} ${esc(r.o.desdeT)} → ${esc(r.o.hastaF)} ${esc(r.o.hastaT)}${r.o.linea?" · "+esc(r.o.linea):""} · calculado ${esc(fmtT(new Date(r.generado)))}.</span></div>
  ${botonesSecciones()}
  ${plegable("cortos-planes","","<h3>Por plan</h3>",`<span class="muted small">${r.planes.length} plan${r.planes.length===1?"":"es"} · en orden de arranque</span>${conCorto.length?`<span class="pill p-bad">${conCorto.length} con corto</span>`:r.planes.length?'<span class="pill p-ok">Todos cubren</span>':""}`,`
    <div class="tbl-wrap"><table><thead><tr><th>Fecha</th><th>Turno</th><th>Línea</th><th>Ensamble</th><th>WO</th><th class="num">Cantidad</th><th class="num">Alcanza para</th><th>Estado</th><th>NP en corto</th></tr></thead>
    <tbody>${r.planes.length?r.planes.map(x=>`<tr><td class="mono">${esc(x.p.fecha)}</td><td>${esc(x.p.turno)}</td><td><b>${esc(x.p.linea)}</b></td><td class="mono">${esc(x.p.ensamble)}${x.p.fijo?' <span class="pill p-acc">Fijo</span>':""}</td><td class="mono">${esc(x.p.wo||"")}</td>
      <td class="num">${fmtN(x.p.cantidad)}</td><td class="num" ${x.puede<Number(x.p.cantidad)?'style="color:var(--bad);font-weight:700"':""}>${x.sinBom?"—":fmtN(Math.max(0,x.puede))}</td><td>${pill(x.estado)}</td>
      <td class="small">${x.cortos.slice(0,4).map(c=>`<span class="mono">${esc(c.np)}</span> (${fmtN(c.falta)})`).join(", ")}${x.cortos.length>4?` y ${x.cortos.length-4} más`:""}</td></tr>`).join(""):`<tr><td colspan="9" class="empty">No hay plan en el periodo.</td></tr>`}</tbody></table></div>`,'style="margin-bottom:16px"',true)}
  ${plegable("cortos-material","","<h3>Por material</h3>",`<span class="muted small">${r.mats.length} material${r.mats.length===1?"":"es"}</span>${r.mats.some(m=>m.falta)?`<span class="pill p-bad">${r.mats.filter(m=>m.falta).length} en corto</span>`:""}${r.mats.some(m=>m.estado!=="cubre"&&m.estado!=="corto")?`<span class="pill p-warn">${r.mats.filter(m=>m.estado!=="cubre"&&m.estado!=="corto").length} fuera del banco de línea</span>`:""}`,`
    <div class="pb" style="padding-bottom:0"><label class="small"><input type="checkbox" id="co-solo" ${CORTOS.soloCortos?"checked":""}> Solo los que no cubre el banco de línea</label></div>
    <div class="tbl-wrap"><table><thead><tr><th>NP</th><th>Descripción</th><th>Líneas</th><th class="num">Requerido</th><th class="num">Banco de línea</th><th class="num">Banco almacén local</th><th class="num">Almacén externo</th><th class="num">Otros almacenes</th><th>Se cubre con</th><th class="num">Corto</th><th>Estado</th></tr></thead>
    <tbody>${mats.length?mats.map(m=>`<tr><td class="mono"><b>${esc(m.np)}</b></td><td class="small">${esc(m.desc)}</td><td class="small">${m.lineas.map(esc).join(", ")}</td><td class="num">${fmtN(m.req)}</td>
      <td class="num">${fmtN(m.banco)}</td><td class="num">${fmtN(m.local)}</td><td class="num">${fmtN(m.externo)}</td><td class="num">${m.otros?fmtN(m.otros):"—"}</td>
      <td class="small">${[m.deB?`banco de línea ${fmtN(m.deB)}`:"",m.deL?`banco almacén local ${fmtN(m.deL)}`:"",m.deE?`externo ${fmtN(m.deE)}`:"",...Object.entries(m.deO).map(([w,q])=>`<span class="mono">${esc(w)}</span> ${fmtN(q)}`)].filter(Boolean).join(" · ")||"—"}</td>
      <td class="num" ${m.falta?'style="color:var(--bad);font-weight:700"':""}>${m.falta?fmtN(m.falta):"—"}</td><td>${pill(m.estado)}</td></tr>`).join(""):`<tr><td colspan="11" class="empty">${r.mats.length?"Todos los materiales se cubren con el banco de línea.":"Sin materiales."}</td></tr>`}</tbody></table></div>`)}`}`;
  bindBaan(app);
  bindPlegables(app);
  const leer=()=>{ o.desdeF=ffv("co-df"); o.desdeT=ffv("co-dt"); o.hastaF=ffv("co-hf"); o.hastaT=ffv("co-ht"); o.linea=ffv("co-l"); };
  ["co-df","co-dt","co-hf","co-ht","co-l"].forEach(id=>document.getElementById(id).onchange=leer);
  document.getElementById("co-gen").onclick=async()=>{ leer(); CORTOS.calculando=true; CORTOS.error=""; render();
    try{ CORTOS.res=await calcularCortos(o); }catch(e){ CORTOS.error=e.message||String(e); CORTOS.res=null; }
    CORTOS.calculando=false; render(); };
  const solo=document.getElementById("co-solo"); if(solo) solo.onchange=()=>{ CORTOS.soloCortos=solo.checked; render(); };
  const xl=document.getElementById("co-xl"); if(xl) xl.onclick=()=>{
    const per=`${r.o.desdeF}_${r.o.desdeT}_a_${r.o.hastaF}_${r.o.hastaT}`;
    downloadXlsxHojas(`cortos_${per}.xlsx`,{
      Materiales:[["NP","Descripción","Líneas","Requerido","Banco de línea","Banco almacén local","Almacén externo","Otros almacenes","De banco de línea","De banco almacén local","De almacén externo","De otros almacenes","Corto","Estado"],
        ...r.mats.map(m=>[m.np,m.desc,m.lineas.join(", "),m.req,m.banco,m.local,m.externo,m.otros,m.deB,m.deL,m.deE,Object.entries(m.deO).map(([w,q])=>w+": "+q).join(", "),m.falta,ESTADO_CORTO[m.estado].l])],
      Planes:[["Fecha","Turno","Línea","Ensamble","WO","Cantidad","Alcanza para","Estado","NP en corto"],
        ...r.planes.map(x=>[x.p.fecha,x.p.turno,x.p.linea,x.p.ensamble,x.p.wo||"",Number(x.p.cantidad)||0,x.sinBom?"":Math.max(0,x.puede),ESTADO_CORTO[x.estado].l,x.cortos.map(c=>c.np+" ("+c.falta+")").join(", ")])]}); };
  // La primera vez se genera solo, con el periodo por defecto.
  if(!r&&!CORTOS.calculando&&!CORTOS.error&&!CORTOS.auto){ CORTOS.auto=true; document.getElementById("co-gen").click(); }
}
