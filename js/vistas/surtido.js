/* ===================== Surtido ===================== */
// Secciones plegables (cerradas por defecto): plegable() y bindPlegables() en utilidades.js.
// Resumen del estado de una estación para su encabezado.
function resumenEstacion(st){
  const pend=st.rows.filter(r=>r.nxt), venc=st.rows.reduce((n,r)=>n+r.statuses.filter(x=>x.s.key==="due").length,0);
  const prox=pend.map(r=>r.nxt).filter(x=>x.t.at).sort((a,b)=>a.t.at-b.t.at)[0];
  const est=!pend.length?'<span class="pill p-ok">Completo</span>'
    :venc?`<span class="pill p-bad">${venc} vencido${venc>1?"s":""}</span>`
    :!prox?'<span class="pill p-warn">En pausa</span>'
    :prox.s.key==="soon"?`<span class="pill p-warn">Próximo ${fmtT(prox.t.at)}</span>`:`<span class="pill p-idle">Siguiente ${fmtT(prox.t.at)}</span>`;
  return `<span class="muted small">${st.rows.length} NP</span>${est}`;
}
function viewSurtido(app){
  const c=cfg(), now=Date.now();
  const plans=activePlans(S.sel.fecha);
  const lineas=[...new Set(plans.map(p=>p.linea))].sort();
  if(S.sel.linea && !lineas.includes(S.sel.linea)) S.sel.linea="";
  const shown=plans.filter(p=>(!S.sel.turno||p.turno===S.sel.turno)&&(!S.sel.linea||p.linea===S.sel.linea));
  // agrupa por línea+estación
  const stations={}; const errors=[]; let tot=0,done=0,due=0,next=null;
  shown.forEach(p=>{ const r=computeItems(p); if(r.error) errors.push(r.error);
    r.items.forEach(it=>{ const key=p.linea+"|"+it.estacion;
      const st=stations[key]=stations[key]||{linea:p.linea,estacion:it.estacion,rows:[]};
      const statuses=it.trips.map(t=>({t,s:tripStatus(t,now)}));
      tot+=statuses.length; done+=statuses.filter(x=>x.s.done).length; due+=statuses.filter(x=>x.s.key==="due").length;
      const nxt=statuses.find(x=>!x.s.done); if(nxt&&nxt.t.at&&(!next||nxt.t.at<next)) next=nxt.t.at;
      st.rows.push({p,it,statuses,nxt});
    });
  });
  // Primero lo próximo a surtir: dentro de cada estación los NP por hora del siguiente surtido, y las estaciones por su
  // NP más próximo (vencidos arriba). Las estaciones sin pendientes (o en pausa) van al final.
  const atOf=r=>r.nxt&&r.nxt.t.at?r.nxt.t.at.getTime():r.nxt?Infinity-1:Infinity;
  const stList=Object.values(stations);
  stList.forEach(s=>{ s.rows.sort((a,b)=>atOf(a)-atOf(b)); s.prox=s.rows.length?atOf(s.rows[0]):Infinity; });
  stList.sort((a,b)=>a.prox-b.prox||(a.linea+a.estacion).localeCompare(b.linea+b.estacion,undefined,{numeric:true}));
  const ctlLines=[...new Set(shown.map(p=>p.linea))].sort((a,b)=>a.localeCompare(b,undefined,{numeric:true}));
  const fv=flujoVivo(), prods=shown.map(p=>fv.porProductor[p._id]).filter(Boolean);
  const porMover=prods.reduce((n,r)=>n+r.asign.reduce((m,a)=>m+a.movs.filter(x=>!S.surtidos[x.t.id]).reduce((k,x)=>k+x.qty,0),0),0);
  const alAlmacen=prods.reduce((n,r)=>n+r.excedente,0);
  // Cobertura por validación: estado de cada estación (por línea y estación) de los turnos mostrados.
  const val=modoValidacion()?(()=>{ const m={}; [...new Set(shown.map(p=>p.turno))].forEach(t=>estacionesAValidar(S.sel.fecha,t,S.sel.linea,now).forEach(x=>{ m[x.linea+"|"+x.estacion]=x; })); return m; })():null;
  // Rutas de material de los planes mostrados.
  const ids=new Set(shown.map(p=>p._id)), mvs=movimientosDelDia(S.sel.fecha,S.sel.turno,S.sel.linea,now).filter(v=>ids.has(v.p._id));
  app.innerHTML=`
  <div class="view-head"><div><h2>Surtido de línea</h2><p>NP a surtir por estación según el plan. Punto de reorden al ${c.pct}% de la capacidad de la estación; cada surtido repone el ${100-c.pct}%. ${can.confirm()?"Confirma cada surtido con tu gafete y el de quien recibe.":""}</p></div></div>
  <div class="filters">
    <div class="fld"><label for="s-fecha">Fecha</label><input type="date" id="s-fecha" value="${S.sel.fecha}"></div>
    <div class="fld"><label for="s-turno">Turno</label>${selectTurno("s-turno")}</div>
    <div class="fld"><label for="s-linea">Línea</label><select id="s-linea"><option value="">Todas</option>${lineas.map(l=>`<option ${S.sel.linea===l?"selected":""}>${esc(l)}</option>`).join("")}</select></div>
    <span class="muted small" style="margin-left:auto">Actualizado ${fmtT(new Date())}</span>
  </div>
  ${val?(()=>{ const xs=Object.values(val), ok=xs.filter(x=>x.e.k==="ok").length, mal=xs.filter(x=>x.e.k==="falta"||x.e.k==="due").length, sig=xs.filter(x=>x.e.toca).map(x=>x.e.toca).sort((a,b)=>a-b).find(d=>d.getTime()>=now);
    return `<div class="summary">
    <div><div class="lbl">Estaciones</div><div class="v">${xs.length}</div></div>
    <div><div class="lbl">Validadas</div><div class="v ok">${ok}</div></div>
    <div><div class="lbl">Falta material o vencidas</div><div class="v ${mal?"bad":""}">${mal}</div></div>
    <div><div class="lbl">Siguiente validación</div><div class="v">${sig?fmtT(sig):"—"}</div></div>
  </div>`; })():`<div class="summary">
    <div><div class="lbl">Surtidos programados</div><div class="v">${tot}</div></div>
    <div><div class="lbl">Confirmados</div><div class="v ok">${done}</div></div>
    <div><div class="lbl">Vencidos</div><div class="v ${due?"bad":""}">${due}</div></div>
    <div><div class="lbl">Siguiente surtido</div><div class="v">${next?fmtT(next):"—"}</div></div>
  </div>`}
  ${avisoMaterial()}
  ${errors.length?`<div class="note" style="margin-bottom:16px;border-color:var(--bad);color:var(--bad)">${[...new Set(errors)].map(esc).join(" · ")}. Corrígelo en BOM o Plan.</div>`:""}
  ${prods.length?`<div class="note flujo-aviso" style="margin-bottom:16px">${porMover?`Deberás mover <b>${fmtN(porMover)} pzs</b> de producto terminado a la siguiente estación.`:"Sin movimientos pendientes de producto terminado."}${alAlmacen?` <b>${fmtN(alAlmacen)} pzs</b> no tienen consumo en las siguientes estaciones: envíalas al almacén.`:""}</div>`:""}
  ${stList.length||prods.length||ctlLines.length||mvs.length?`${botonesSecciones()}`:""}
  ${prods.length?plegable("producto","","<h3>Producto terminado</h3>",porMover?`<span class="pill p-acc">Mover ${fmtN(porMover)} pzs</span>`:'<span class="muted small">Sin movimientos pendientes</span>',
    `<p class="muted small" style="margin:8px 16px 0">Se mueve directo a la estación que lo consume, al llegar a su punto de reorden.</p>${prods.map(r=>flujoProd(r,now)).join("")}`,'style="margin-bottom:16px"'):""}
  ${mvs.length?panelMovimientos(mvs):""}
  ${ctlLines.length?(()=>{ const det=ctlLines.filter(l=>activeStop(S.sel.fecha,l)).length, esp=shown.filter(p=>!planStart(p)).length;
    return plegable("control","","<h3>Control de línea</h3>",`<span class="muted small">${ctlLines.length} línea${ctlLines.length>1?"s":""}</span>${det?`<span class="pill p-warn">${det} detenida${det>1?"s":""}</span>`:""}${esp?`<span class="pill p-idle">${esp} esperando arranque</span>`:""}`,
      `<p class="muted small" style="margin:8px 16px 0">Paros y arranques recorren el programa de surtido.</p>${ctlLines.map(l=>lineCtl(l,shown.filter(p=>p.linea===l),now)).join("")}`,'style="margin-bottom:16px"'); })():""}
  ${stList.length?`<div class="stations">${stList.map(st=>{ const id="st-"+safeId(st.linea+"|"+st.estacion);
    const v=val?.[st.linea+"|"+st.estacion];
    return plegable(id,"station",`<h3><span class="st-id">${esc(st.linea)}</span> Estación ${esc(st.estacion)}</h3>`,v?`<span class="muted small">${st.rows.length} NP</span>${pillVal(v.e)}${pillBaan(baanEstacion(v))}`:resumenEstacion(st),(v?barraValidacion(v):"")+st.rows.map(r=>npRow(r,now)).join(""),`id="${esc(id)}"`); }).join("")}</div>`
  :shown.length?"":`<div class="panel empty">No hay plan para ${esc(S.sel.fecha)}${S.sel.turno?" turno "+esc(S.sel.turno):""}. ${can.editPlan()?"Cárgalo en la pestaña Plan de producción.":"Pide al planeador que cargue el plan."}</div>`}`;
  document.getElementById("s-fecha").onchange=e=>cambiarFecha(e.target.value);
  document.getElementById("s-turno").onchange=e=>cambiarTurno(e.target.value);
  document.getElementById("s-linea").onchange=e=>{S.sel.linea=e.target.value;render();};
  app.querySelectorAll("[data-confirm]").forEach(b=>b.onclick=()=>{
    const [pid,idx,est,np]=JSON.parse(b.dataset.confirm); const p=planPorId(pid);
    const it=computeItems(p).items.find(x=>x.estacion===est&&x.np===np); openConfirm(p,it,it.trips.find(t=>t.k===idx));
  });
  bindDeshacer(app);
  app.querySelectorAll("[data-mover]").forEach(b=>b.onclick=()=>{
    const [pid,est,np,k]=JSON.parse(b.dataset.mover); const p=planPorId(pid);
    const it=computeItems(p).items.find(x=>x.estacion===est&&x.np===np); openConfirm(p,it,it?.trips.find(t=>t.k===k));
  });
  app.querySelectorAll("[data-recount]").forEach(b=>b.onclick=()=>{
    const [pid,est,np]=JSON.parse(b.dataset.recount); const p=planPorId(pid);
    openRecount(p,computeItems(p).items.find(x=>x.estacion===est&&x.np===np));
  });
  bindLineOps(app);
  app.querySelectorAll("[data-mov]").forEach(b=>b.onclick=()=>{ const [pid,i,k]=JSON.parse(b.dataset.mov);
    const v=movimientosDelDia(S.sel.fecha,"","",Date.now()).find(x=>x.p._id===pid), seg=v?.segs[i], m=seg?.movs.find(x=>x.k===k); if(!m||m.hecho) return;
    confirmBox(`¿Confirmar que se movieron ${fmtN(m.qty)} pzs de ${v.p.ensamble} de ${nombrePaso(seg.a)} a ${nombrePaso(seg.b)}?`,"Confirmar",()=>confirmarMovimiento(v,seg,m)); });
  bindPlegables(app);
  app.querySelectorAll("[data-val-ok],[data-val-falta],[data-val-mas],[data-val-contar]").forEach(b=>b.onclick=()=>{ const k=b.dataset.valOk||b.dataset.valFalta||b.dataset.valMas||b.dataset.valContar, x=val?.[k]; if(!x) return;
    if(b.dataset.valOk) registrarValidacion(x,true); else if(b.dataset.valContar) openContarEstacion(x,true); else if(b.dataset.valMas) openContarEstacion(x,false); else openFaltaMaterial(x); });
  // Desde el layout: lleva a la estación tocada en el plano (y la abre).
  if(S.sel.focoSt){ const el=document.getElementById("st-"+safeId(S.sel.focoSt)); S.sel.focoSt=""; if(el){ el.open=true; marcarSec(el.dataset.sec,true); el.scrollIntoView({block:"start"}); el.classList.add("foco"); } }
}
// Producto terminado de un plan: a qué estaciones se mueve, cuánto y cuándo, y cuánto va al almacén.
function flujoProd(r,now){
  const p=r.p, hz=fmtFechaHora(r.horizonte);
  const pend=x=>!S.surtidos[x.t.id];
  return `<div class="flujo-prod">
    <div class="flujo-cab"><span class="st-id">${esc(p.linea)}</span><b class="mono">${esc(r.sub)}</b><span class="muted">· ${esc(p.turno)} · ${fmtN(r.total)} pzs</span>
      ${r.asignado?`<span class="pill p-acc">A la siguiente estación ${fmtN(r.asignado)}</span>`:""}
      ${r.excedente?`<span class="pill p-warn" title="Sin consumo planeado hasta ${esc(hz)} (fin del turno siguiente)">${r.asignado?"Excedente":"Sin consumo"} ${fmtN(r.excedente)} → almacén</span>`:""}</div>
    ${!r.asignado?`<p class="small muted" style="margin:4px 0 0">No hay plan que lo consuma en sus siguientes estaciones hasta el fin del turno siguiente (${esc(hz)}). Envía lo producido al almacén.</p>`:""}
    ${r.asign.map(a=>{ const d=a.d, c=d.c, sig=a.movs.find(pend), hechas=a.movs.filter(x=>!pend(x)).reduce((n,x)=>n+x.qty,0);
      const espera=sig&&sig.lista&&sig.t.at&&sig.lista>sig.t.at, st=sig?tripStatus(sig.t,now):null;
      return `<div class="flujo-dest">
        <div style="min-width:0">→ <b>${esc(c.linea)}</b> · Est. ${esc(d.estacion)} · <span class="mono">${esc(c.ensamble)}</span> <span class="muted small">${esc(c.fecha)} ${esc(c.turno)}</span>
          <div class="small muted">${fmtN(a.qty)} pzs para su plan${hechas?` · movidas ${fmtN(hechas)}`:""}${d.resta?` · el resto (${fmtN(d.resta)}) llega del almacén`:""}</div></div>
        <div class="np-act">${sig?`<span class="pill ${st.key==="due"?"p-bad":st.key==="stop"?"p-warn":"p-idle"}">Mover ${fmtN(sig.qty)} pzs</span><span class="mono small">${sig.hora?fmtT(sig.hora):sig.t.at?fmtT(sig.t.at):"En pausa"}</span>
          ${espera?`<span class="small" style="color:var(--warn)" title="La estación las necesita a las ${fmtT(sig.t.at)}; la línea las tiene listas a las ${fmtT(sig.lista)}">espera producción</span>`:!sig.lista?`<span class="small muted">${r.inicio?"":"espera arranque"}</span>`:""}
          ${can.confirm()&&sig.t.at?`<button class="btn pri" data-mover='${esc(JSON.stringify([c._id,d.estacion,d.np,sig.t.k]))}'>Confirmar movimiento</button>`:""}`
          :'<span class="pill p-ok">Movido</span>'}</div>
      </div>`; }).join("")}
  </div>`;
}
// Fila de control por línea: paro/reanudación y arranque de cada ensamble del plan.
function lineCtl(linea,plans,now){
  const paro=activeStop(S.sel.fecha,linea), ops=can.ops();
  const paros=lineStops(S.sel.fecha,linea).filter(e=>e.fin), perdido=paros.reduce((n,e)=>n+(e.fin-e.inicio),0)/60000;
  return `<div class="ctl-row">
    <div class="ctl-line"><span class="st-id">${esc(linea)}</span>
      ${paro?`<span class="pill p-warn">Detenida desde ${fmtT(new Date(paro.inicio))} · ${ago((now-paro.inicio)/60000)}</span>${paro.motivo?`<span class="small muted">${esc(paro.motivo)}</span>`:""}`:'<span class="pill p-ok">En operación</span>'}
      ${paros.length?`<span class="small muted">${paros.length} paro${paros.length>1?"s":""} hoy · ${ago(perdido)}</span>`:""}
      ${operadoresDe(linea)?`<span class="small muted" title="Personal de surtido que requiere la línea en cada turno">Requiere ${txtOperadores(operadoresDe(linea))}</span>`:""}</div>
    <div>${ops?stopBtn(S.sel.fecha,linea):""}</div>
    <div class="ctl-plans">${plans.map(p=>{
      const confirmed=Object.values(S.surtidos).some(r=>r.planId===p._id);
      const act=!ops?"":!planStart(p)?`<button class="btn ok" data-start-plan="${p._id}">Iniciar ensamble</button>`
        :(!p.inicioReal&&!p.despuesDe&&!confirmed?`<button class="btn ghost" data-unstart-plan="${p._id}" title="El ensamble no arrancó al inicio del turno: deja sus surtidos en espera hasta que se inicie">No ha arrancado</button>`:"");
      const wip=can.wip()&&planStart(p)?`<button class="btn" data-wip="${p._id}" title="Registrar producto terminado que sale de la línea">Mover producto terminado${wipDe(p._id)?` · ${fmtN(wipDe(p._id))} movidas`:""}</button>`:"";
      return `<div class="ctl-plan"><span class="grow"><b class="mono">${esc(p.ensamble)}</b> <span class="muted">·${p.wo?` WO <span class="mono">${esc(p.wo)}</span> ·`:""} ${esc(p.turno)} · ${fmtN(p.cantidad)} pzs</span></span>${startLabel(p)}${act}${wip}</div>`;
    }).join("")}</div>
  </div>`;
}
function startLabel(p){
  if(p.inicioReal) return `<span class="pill p-acc">Iniciado ${fmtT(new Date(p.inicioReal))}</span>`;
  if(p.despuesDe){ const a=planPorId(p.despuesDe), s=planStart(p);
    return a?`<span class="pill p-idle" title="Entra sola cuando termina la WO anterior">${s?`Entra ${fmtT(s)}`:"Entra"} al terminar WO ${esc(a.wo||a.ensamble)}</span>`:'<span class="pill p-warn">La WO anterior ya no está: iníciala a mano</span>'; }
  if(p.arranque==="manual") return '<span class="pill p-idle">Esperando arranque</span>';
  return `<span class="small muted">Inicio de turno ${esc(cfg().turnos[p.turno]?.inicio||"")}</span>`;
}
function stopBtn(fecha,linea){
  const paro=activeStop(fecha,linea);
  return paro?`<button class="btn ok" data-resume="${paro._id}">Reanudar línea</button>`
    :`<button class="btn" data-stop="${esc(linea)}" style="border-color:var(--warn);color:var(--warn)">Línea detenida</button>`;
}
function bindLineOps(app){
  bindWipSurtir(app);
  app.querySelectorAll("[data-stop]").forEach(b=>b.onclick=()=>openStop(b.dataset.stop));
  app.querySelectorAll("[data-resume]").forEach(b=>b.onclick=()=>{
    const e=S.eventos[b.dataset.resume]; if(!e) return;
    confirmBox(`¿Reanudar la línea ${e.linea}? Estuvo detenida ${ago((Date.now()-e.inicio)/60000)}; los surtidos pendientes se recorren ese tiempo.`,"Reanudar",async()=>{
      if(await safeWrite(()=>Store.set("eventos",e._id,Object.assign({},e,{fin:Date.now(),finPor:S.me.gafete,finPorNombre:S.me.nombre})))) toast(`Línea ${e.linea} reanudada.`);
    });
  });
  app.querySelectorAll("[data-start-plan]").forEach(b=>b.onclick=()=>{
    const p=planPorId(b.dataset.startPlan);
    confirmBox(`¿Iniciar el ensamble ${p.ensamble} en ${p.linea} ahora (${fmtT(new Date())})? El primer surtido, con la estación llena, queda programado a esta hora.`,"Iniciar ensamble",async()=>{
      if(await safeWrite(()=>Store.set("plan",p._id,Object.assign({},p,{arranque:"manual",inicioReal:Date.now(),inicioPor:S.me.gafete,inicioPorNombre:S.me.nombre})))) toast(`${p.ensamble} iniciado en ${p.linea}.`);
    });
  });
  app.querySelectorAll("[data-unstart-plan]").forEach(b=>b.onclick=()=>{
    const p=planPorId(b.dataset.unstartPlan);
    confirmBox(`¿${p.ensamble} no arrancó al inicio del turno? Sus surtidos quedan en espera hasta que alguien presione "Iniciar ensamble".`,"Dejar en espera",
      ()=>safeWrite(()=>Store.set("plan",p._id,Object.assign({},p,{arranque:"manual",inicioReal:null}))));
  });
}
function openStop(linea){
  const root=document.getElementById("modal-root");
  const motivos=["Falla de máquina","Falta de material","Calidad","Cambio de modelo","Junta o comida","Otro"];
  root.innerHTML=`<div class="scrim"><div class="panel modal" role="dialog" aria-modal="true" aria-labelledby="st-t">
    <div class="ph"><h3 id="st-t">Línea ${esc(linea)} detenida</h3><button class="btn ghost" id="st-x">Cancelar</button></div>
    <div class="pb">
      <div class="note">Desde ahora (${fmtT(new Date())}) los surtidos de la línea quedan en pausa y no se pueden confirmar. Al reanudar, los pendientes se recorren el tiempo que estuvo detenida.</div>
      <div class="fld"><label for="st-m">Motivo</label><select id="st-m">${motivos.map(m=>`<option>${m}</option>`).join("")}</select></div>
      <div class="fld"><label for="st-n">Nota <span class="muted">(opcional)</span></label><input id="st-n" autocomplete="off"></div>
      <div class="row" style="justify-content:flex-end"><button class="btn pri" id="st-ok">Registrar paro</button></div>
    </div></div></div>`;
  const close=()=>root.innerHTML="";
  document.getElementById("st-x").onclick=close;
  document.getElementById("st-ok").onclick=async e=>{
    if(activeStop(S.sel.fecha,linea)){ close(); return toast(`La línea ${linea} ya está detenida.`); }
    e.target.disabled=true; const nota=ffv("st-n");
    const ev={tipo:"paro",fecha:S.sel.fecha,linea,inicio:Date.now(),fin:null,motivo:ffv("st-m")+(nota?" · "+nota:""),por:S.me.gafete,porNombre:S.me.nombre};
    if(await safeWrite(()=>Store.set("eventos",newId(),ev))){ close(); toast(`Paro registrado en ${linea}.`); } else e.target.disabled=false;
  };
}
function openRecount(p,it){
  const root=document.getElementById("modal-root"), now=Date.now();
  const est=estimateOnHand(it,now);
  const kDesde=it.trips.filter(t=>S.surtidos[t.id]).reduce((m,t)=>Math.max(m,t.k+1),0);
  const motivos=["Material entregado por otra línea (purga)","Conteo distinto al esperado","Material dañado o retirado","Otro"];
  root.innerHTML=`<div class="scrim"><div class="panel modal" role="dialog" aria-modal="true" aria-labelledby="rc-t">
    <div class="ph"><h3 id="rc-t">Recontar material</h3><button class="btn ghost" id="rc-x">Cancelar</button></div>
    <div class="pb">
      <div class="note"><b class="mono">${esc(it.np)}</b> · Línea <b>${esc(p.linea)}</b>, estación <b>${esc(it.estacion)}</b> · ${esc(p.ensamble)}<br>
        Estimado en estación según el programa: <b class="mono">≈ ${fmtN(est)} pzs</b> · punto de reorden ${fmtN(it.rop)} / ${fmtN(it.cap)}</div>
      <div class="fld"><label for="rc-q">Piezas contadas en la estación</label><input id="rc-q" type="number" min="0" step="1" class="badge-in" style="margin-top:0" inputmode="numeric" autocomplete="off"></div>
      <div class="fld"><label for="rc-m">Motivo</label><select id="rc-m">${motivos.map(m=>`<option>${m}</option>`).join("")}</select></div>
      <div class="fld"><label for="rc-n">Nota <span class="muted">(opcional)</span></label><input id="rc-n" autocomplete="off"></div>
      <p class="small muted" style="margin:0">Los surtidos ya confirmados se conservan; los pendientes se recalculan a partir de lo contado.</p>
      <div class="err" id="rc-err"></div>
      <div class="row" style="justify-content:flex-end"><button class="btn pri" id="rc-ok">Guardar reconteo</button></div>
    </div></div></div>`;
  const close=()=>root.innerHTML="";
  document.getElementById("rc-x").onclick=close;
  const q=document.getElementById("rc-q"); q.focus();
  q.onkeydown=e=>{ if(e.key==="Enter"){ e.preventDefault(); document.getElementById("rc-ok").click(); } };
  document.getElementById("rc-ok").onclick=async e=>{
    const n=Number(q.value);
    if(q.value===""||!(n>=0)) return document.getElementById("rc-err").textContent="Escribe cuántas piezas hay en la estación.";
    e.target.disabled=true; const nota=ffv("rc-n");
    const ev={tipo:"reconteo",fecha:p.fecha,planId:p._id,linea:p.linea,ensamble:p.ensamble,estacion:it.estacion,np:it.np,cantidad:Math.round(n),esperado:est,kDesde,
      ts:Date.now(),motivo:ffv("rc-m")+(nota?" · "+nota:""),por:S.me.gafete,porNombre:S.me.nombre};
    if(await safeWrite(()=>Store.insert("eventos",newId(),ev))){ close(); toast(`Reconteo guardado: ${fmtN(n)} pzs de ${it.np}. Surtidos recalculados.`); }
    else e.target.disabled=false;
  };
}
function npRow({p,it,statuses,nxt},now){
  const cls={done:"done",late:"late",due:"due",soon:"",sched:"",stop:"stop"};
  const pillOf=k=>({due:'<span class="pill p-bad">Vencido</span>',soon:'<span class="pill p-warn">Próximo</span>',sched:'<span class="pill p-idle">Programado</span>',stop:'<span class="pill p-warn">Línea detenida</span>'}[k]);
  const allDone=!nxt, rc=it.recs[it.recs.length-1];
  return `<div class="np-row">
    <div style="min-width:0"><div class="np">${esc(it.np)} <span class="muted" style="font-family:var(--f-body);font-weight:400;font-size:13px">${esc(it.desc||"")}</span></div>
      <div class="plan-line">${esc(p.ensamble)}${p.wo?` · WO <span class="mono">${esc(p.wo)}</span>`:""} · ${esc(p.turno)} · ${fmtN(p.cantidad)} pzs</div>
      <div class="np-meta"><span>Cada <b>${fmtInterval(it.intervalMin)}</b></span><span>Surtir <b>${fmtN(it.repl)}</b></span><span>Reorden en <b>${fmtN(it.rop)}</b> / ${fmtN(it.cap)}</span><span>Consumo <b>${fmtN(it.rate,1)}</b>/h</span></div></div>
    <div class="np-act">${allDone?'<span class="pill p-ok">Completo</span>':`${pillOf(nxt.s.key)}<span class="mono small">${nxt.t.at?fmtT(nxt.t.at):"En pausa"} · ${fmtN(nxt.t.qty)} pzs</span>
      ${can.confirm()&&nxt.t.at&&!modoValidacion()?`<button class="btn ${nxt.s.key==="due"?"ok":"pri"}" data-confirm='${esc(JSON.stringify([p._id,nxt.t.k,it.estacion,it.np]))}'>Confirmar surtido</button>`:""}`}
      ${can.ops()?`<button class="btn ghost" data-recount='${esc(JSON.stringify([p._id,it.estacion,it.np]))}'>Recontar material</button>`:""}</div>
    ${flujoTag(p,it)}
    ${rc?`<div class="recount-line">Reconteo ${fmtT(new Date(rc.ts))}: ${fmtN(rc.cantidad)} pzs (esperado ≈ ${fmtN(rc.esperado)}) · ${esc(rc.motivo)} · ${esc(rc.porNombre)}</div>`:""}
    <div class="trips" aria-label="Surtidos del turno">${statuses.map(x=>`<span class="trip ${cls[x.s.key]} ${nxt&&x===nxt?"next":""}" ${x.s.done&&puedeDeshacer(x.s.done)?`data-deshacer="${esc(x.t.id)}" role="button" tabindex="0"`:""} title="${x.s.done?"Surtió "+esc(x.s.done.surtioNombre)+" · recibió "+esc(x.s.done.recibioNombre)+" · "+fmtT(new Date(x.s.done.ts))+(puedeDeshacer(x.s.done)?" · toca para deshacer":""):x.t.at?"Programado "+fmtT(x.t.at):"En pausa: línea detenida"}">${x.s.done&&!x.t.at?fmtT(new Date(x.s.done.ts)):x.t.at?fmtT(x.t.at):"pausa"}</span>`).join("")}</div>
  </div>`;
}
// Deshacer un surtido confirmado (por error o en la línea equivocada): quien lo surtió, un líder o un administrador.
// En modo local funciona aunque se haya confirmado en otro equipo.
const puedeDeshacer=d=>!!d&&(can.admin()||S.me?.rol==="lider"||d.surtio===S.me?.gafete);
function bindDeshacer(app){
  app.querySelectorAll("[data-deshacer]").forEach(b=>{ const ir=()=>{ const d=S.surtidos[b.dataset.deshacer]; if(!d) return;
    confirmBox(`¿Deshacer el surtido de ${fmtN(d.cantidad)} pzs de ${d.np} (${d.linea} / ${d.estacion}) que surtió ${d.surtioNombre} a las ${fmtT(new Date(d.ts))}? Vuelve a quedar pendiente.`,"Deshacer surtido",
      async()=>{ if(await safeWrite(()=>Store.del("surtidos",d._id||b.dataset.deshacer))) toast("Surtido deshecho: vuelve a quedar pendiente."); }); };
    b.onclick=ir; b.onkeydown=e=>{ if(e.key==="Enter"||e.key===" "){ e.preventDefault(); ir(); } }; });
}
// En la estación que consume un subensamble: de qué línea viene y cuánto llega del almacén.
function flujoTag(p,it){
  const d=flujoVivo().porConsumo[p._id+"|"+it.estacion+"|"+it.np]; if(!d||!d.de.length) return "";
  const de={}; d.de.forEach(a=>de[a.p.linea]=(de[a.p.linea]||0)+a.qty);
  return `<div class="recount-line flujo-de">Viene de ${Object.entries(de).map(([l,q])=>`<b>${esc(l)}</b> (${fmtN(q)} pzs)`).join(", ")}${d.resta?` · ${fmtN(d.resta)} pzs del almacén`:""}</div>`;
}
const fmtInterval=m=>m>=60?(Math.floor(m/60)+" h "+String(Math.round(m%60)).padStart(2,"0")+" min"):Math.max(1,Math.round(m))+" min";

// sencillo: versión de la pantalla Surtir (letras grandes, una sola instrucción).
function openConfirm(p,it,trip,sencillo){
  const root=document.getElementById("modal-root");
  // Quien surte es el materialista con sesión; quien recibe solo escanea su gafete y con eso queda registrado.
  const s=S.me;
  if(!trip||!trip.at) return toast("La línea está detenida: el surtido queda en pausa hasta reanudarla.");
  if(sencillo) root.innerHTML=`<div class="scrim"><div class="panel modal mc-sencillo" role="dialog" aria-modal="true" aria-labelledby="mc-t">
    <div class="ph"><h3 id="mc-t">¿Quién lo recibe?</h3><button class="btn ghost" id="mc-x">Cancelar</button></div>
    <div class="pb">
      <div class="mc-que"><b>${fmtN(trip.qty)} piezas</b> de <span class="mono">${esc(it.np)}</span><br>a la línea <b>${esc(p.linea)}</b> · estación <b>${esc(it.estacion)}</b></div>
      <label for="mc-r" class="mc-instr">Pide a quien recibe que escanee su gafete aquí</label>
      <input id="mc-r" class="badge-in mc-gafete" autocomplete="off" inputmode="numeric" placeholder="Gafete">
      <div class="err" id="mc-err"></div>
    </div></div></div>`;
  else root.innerHTML=`<div class="scrim"><div class="panel modal" role="dialog" aria-modal="true" aria-labelledby="mc-t">
    <div class="ph"><h3 id="mc-t">Confirmar surtido</h3><button class="btn ghost" id="mc-x">Cancelar</button></div>
    <div class="pb">
      <div class="note"><b class="mono">${esc(it.np)}</b> · ${fmtN(trip.qty)} pzs → Línea <b>${esc(p.linea)}</b>, estación <b>${esc(it.estacion)}</b>${p.wo?` · WO <b class="mono">${esc(p.wo)}</b>`:""}<br>Programado ${fmtT(trip.at)} · surtido ${it.trips.indexOf(trip)+1} de ${it.trips.length} · Surte <b>${esc(s.nombre)}</b></div>
      <div class="fld"><label for="mc-r">Quien recibe: escanea su gafete</label><input id="mc-r" class="badge-in" style="margin-top:0" autocomplete="off" inputmode="numeric" placeholder="••••••"></div>
      <div class="err" id="mc-err"></div>
    </div></div></div>`;
  const close=()=>root.innerHTML="";
  document.getElementById("mc-x").onclick=close;
  const inp=document.getElementById("mc-r"), err=document.getElementById("mc-err");
  inp.focus();
  inp.onkeydown=async e=>{
    if(e.key!=="Enter") return; e.preventDefault(); err.textContent="";
    const r=userByBadge(inp.value);
    const fail=m=>{ err.textContent=m; inp.select(); };
    if(!r) return fail(`El gafete ${inp.value} no está registrado. Regístralo en la sección Usuarios.`);
    if(r.gafete===s.gafete) return fail("Quien recibe debe ser una persona distinta a quien surte.");
    const rec={planId:p._id,fecha:p.fecha,turno:p.turno,linea:p.linea,ensamble:p.ensamble,wo:p.wo||"",estacion:it.estacion,np:it.np,k:trip.k,
      programado:trip.at.getTime(),cantidad:trip.qty,ts:Date.now(),surtio:s.gafete,surtioNombre:s.nombre,recibio:r.gafete,recibioNombre:r.nombre};
    inp.disabled=true;
    const ok=await safeWrite(()=>Store.insert("surtidos",trip.id,rec));
    if(ok){ close(); toast(`Surtido registrado: ${it.np} en ${p.linea}/${it.estacion}. Recibió ${r.nombre}.`); }
    else { inp.disabled=false; inp.select(); }
  };
}

// Movimientos de material por ruta: siguiente movimiento de cada tramo y material en tránsito en cada paso.
function panelMovimientos(mvs){
  const segs=mvs.flatMap(v=>v.segs), venc=segs.reduce((n,s)=>n+s.movs.filter(m=>m.estado==="vencido").length,0);
  const prox=segs.map(s=>s.sig).filter(m=>m&&m.at&&m.estado!=="vencido").sort((a,b)=>a.at-b.at)[0];
  const puede=can.mover();
  const pillMov={vencido:"p-bad",proximo:"p-warn",programado:"p-idle",pausa:"p-warn",espera:"p-idle"}, txtMov={vencido:"Vencido",proximo:"Próximo",programado:"Programado",pausa:"En pausa",espera:"Espera llegada"};
  const cuerpo=mvs.map(v=>`<div class="flujo-prod">
    <div class="flujo-cab"><span class="st-id">${esc(v.p.linea)}</span><b class="mono">${esc(v.p.ensamble)}</b><span class="muted">· ${esc(v.p.turno)} · ${fmtN(v.p.cantidad)} pzs</span>${v.espera?'<span class="pill p-idle">Esperando arranque</span>':""}</div>
    ${v.espera?"":`<div class="ru-transito">${v.transito.map(t=>`<span class="ru-t"><b>${t.i+1}</b> ${esc(nombrePaso(t.paso))}: ${t.fin?`<b>${fmtN(t.entra)}</b> recibidas`:`<b>${fmtN(t.hay)}</b> ${t.i===0?"producidas sin mover":"en tránsito"}`}</span>`).join('<span class="muted">→</span>')}</div>
    ${v.segs.map(s=>{ const m=s.sig; return `<div class="flujo-dest"><div style="min-width:0">${s.i+1}→${s.i+2} <b>${esc(nombrePaso(s.a))}</b> → <b>${esc(nombrePaso(s.b))}</b> <span class="muted small">${esc(TIPO_PASO[s.b.tipo]||"")}${s.b.destino?" · "+esc(s.b.destino):""}</span>
        <div class="small muted">${fmtN(s.cont)} pzs por movimiento · movidas ${fmtN(s.movidas)} de ${fmtN(v.p.cantidad)}</div></div>
      <div class="np-act">${m?`<span class="pill ${pillMov[m.estado]}">${txtMov[m.estado]}</span><span class="mono small">Mover ${fmtN(m.qty)} pzs${m.at?" · "+fmtT(m.at):""}</span>${puede&&m.at&&m.estado!=="espera"?`<button class="btn pri" data-mov='${esc(JSON.stringify([v.p._id,s.i,m.k]))}'>Confirmar movimiento</button>`:""}`:'<span class="pill p-ok">Movido</span>'}</div></div>`; }).join("")}`}
  </div>`).join("");
  return plegable("movimientos","","<h3>Movimientos de material</h3>",`<span class="muted small">${mvs.length} ensamble${mvs.length>1?"s":""} con ruta</span>${venc?`<span class="pill p-bad">${venc} vencido${venc>1?"s":""}</span>`:prox?`<span class="pill p-idle">Siguiente ${fmtT(prox.at)}</span>`:""}`,
    `<p class="muted small" style="margin:8px 16px 0">Según la ruta configurada en el layout: cada movimiento sale al producirse sus piezas (UPH del plan).</p>${cuerpo}`,'style="margin-bottom:16px"');
}

// Barra de validación de una estación (modelo de cobertura por validación).
function barraValidacion(x){
  const e=x.e, k=x.linea+"|"+x.estacion;
  return `<div class="val-bar">${pillVal(e)}<span class="small muted">${e.ult?`Última: ${fmtT(new Date(e.ult.ts))} · ${esc(e.ult.porNombre||"")}`:"Sin validar en este turno"}${e.k==="falta"?` · falta ${e.faltan.map(esc).join(", ")}`:e.toca?` · siguiente ${fmtT(e.toca)}`:""}</span>
    ${can.validar()&&modoConteo()?`<span class="row" style="margin-left:auto;gap:6px"><button class="btn ok" data-val-contar="${esc(k)}">Contar la estación</button></span>`
    :can.validar()?`<span class="row" style="margin-left:auto;gap:6px"><button class="btn ok" data-val-ok="${esc(k)}">Todo bien</button><button class="btn danger" data-val-falta="${esc(k)}">Falta material</button><button class="btn" data-val-mas="${esc(k)}">Hay de más · contar</button></span>`:""}</div>`;
}
