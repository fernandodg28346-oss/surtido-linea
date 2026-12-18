/* ===================== Líneas: tablero de estado =====================
   Una línea está al 100 % cuando todos los surtidos cuya hora ya llegó están confirmados. */
function lineBoard(fecha,turno,now){
  const L={};
  activePlans(fecha).filter(p=>!turno||p.turno===turno).forEach(p=>{
    const ln=L[p.linea]=L[p.linea]||{linea:p.linea,ens:new Set(),turnos:new Set(),ok:0,due:0,soon:0,total:0,done:0,pend:[],st:{},err:[],waiting:[],paro:activeStop(fecha,p.linea)};
    ln.ens.add(p.ensamble); ln.turnos.add(p.turno);
    const r=computeItems(p); if(r.error) ln.err.push(r.error); if(r.waiting) ln.waiting.push(p);
    r.items.forEach(it=>{
      const st=ln.st[it.estacion]=ln.st[it.estacion]||{due:0,soon:0};
      it.trips.forEach(t=>{ const s=tripStatus(t,now); ln.total++; if(s.done) ln.done++;
        if(t.at&&t.at.getTime()<=now){ if(s.done) ln.ok++; else {ln.due++; st.due++; ln.pend.push({p,it,t,min:(now-t.at.getTime())/60000});} }
        else if(s.key==="soon"){ ln.soon++; st.soon++; }
      });
    });
  });
  // Cobertura por validación: el estado de cada estación sale de sus validaciones (no de los surtidos uno por uno).
  if(modoValidacion()){
    const turnosDia=[...new Set(activePlans(fecha).filter(p=>!turno||p.turno===turno).map(p=>p.turno))];
    Object.values(L).forEach(ln=>{ ln.ok=ln.due=ln.soon=ln.total=ln.done=0; ln.pend=[]; ln.st={}; });
    turnosDia.forEach(t=>estacionesAValidar(fecha,t,"",now).forEach(x=>{ const ln=L[x.linea]; if(!ln) return;
      const st=ln.st[x.estacion]=ln.st[x.estacion]||{due:0,soon:0,val:x.e}; ln.total++;
      if(x.e.k==="ok"){ ln.ok++; ln.done++; }
      else if(x.e.k==="toca"){ ln.soon++; st.soon++; }
      else { ln.due++; st.due++;
        const desde=x.e.k==="falta"?x.e.ult.ts:x.e.toca.getTime();
        if(x.e.k==="falta") x.e.faltan.forEach(np=>ln.pend.push({p:null,it:{estacion:x.estacion,np},t:{qty:0},min:(now-desde)/60000,val:"Falta material"}));
        else ln.pend.push({p:null,it:{estacion:x.estacion,np:"Validar estación"},t:{qty:0},min:(now-desde)/60000,val:"Validación vencida"}); } }));
  }
  return Object.values(L).map(l=>{
    l.pct=l.ok+l.due?Math.floor(l.ok/(l.ok+l.due)*100):100;
    l.state=l.paro?"stop":l.err.length&&!l.total?"err":l.due?"due":l.soon?"soon":l.waiting.length&&!l.total?"wait":"ok";
    l.pend.sort((a,b)=>b.min-a.min); return l;
  }).sort((a,b)=>(b.due-a.due)||a.linea.localeCompare(b.linea,undefined,{numeric:true}));
}
// Vista de Líneas: tarjetas (estado y resurtidos por línea) o layout (mapa de planta). Cada equipo recuerda la elegida.
try{ S.sel.vistaLineas=localStorage.getItem("sl_vista_lineas")==="layout"?"layout":"tarjetas"; }catch(e){ S.sel.vistaLineas="tarjetas"; }
function vistaLineasSwitch(){
  return `<div class="seg" role="group" aria-label="Vista">${[["tarjetas","Tarjetas"],["layout","Layout"]].map(([k,l])=>
    `<button type="button" data-vista="${k}" aria-pressed="${S.sel.vistaLineas===k}">${l}</button>`).join("")}</div>`;
}
function bindVistaLineas(app){
  app.querySelectorAll("[data-vista]").forEach(b=>b.onclick=()=>{ S.sel.vistaLineas=b.dataset.vista; try{ localStorage.setItem("sl_vista_lineas",b.dataset.vista); }catch(e){} render(); });
}
function viewLineas(app){
  if(S.sel.vistaLineas==="layout") return viewLayout(app);
  const c=cfg(), now=Date.now(), lines=lineBoard(S.sel.fecha,S.sel.turno,now);
  const al100=lines.filter(l=>l.state==="ok"||l.state==="soon").length, falt=lines.filter(l=>l.state==="due").length;
  const pendNP=lines.reduce((n,l)=>n+l.due,0);
  const pill={ok:'<span class="pill p-ok">Al 100%</span>',soon:'<span class="pill p-warn">Al 100% · surtido próximo</span>',due:'<span class="pill p-bad">Falta resurtir</span>',err:'<span class="pill p-idle">Falta BOM o UPH en el plan</span>',stop:'<span class="pill p-warn">Línea detenida</span>',wait:'<span class="pill p-idle">Esperando arranque</span>'};
  app.innerHTML=`
  <div class="view-head"><div><h2>Estado de líneas</h2><p>${modoValidacion()?"Una línea está al 100% cuando todas sus estaciones están validadas a tiempo y con material. Las que tienen faltantes o validaciones vencidas aparecen primero.":"Una línea está al 100% cuando todos los surtidos que ya tocaban están confirmados. Las que tienen surtidos vencidos aparecen primero."}</p></div>${vistaLineasSwitch()}</div>
  <div class="filters">
    <div class="fld"><label for="l-fecha">Fecha</label><input type="date" id="l-fecha" value="${S.sel.fecha}"></div>
    <div class="fld"><label for="l-turno">Turno</label>${selectTurno("l-turno")}</div>
    <span class="muted small" style="margin-left:auto">Actualizado ${fmtT(new Date())} · se refresca cada 30 s</span>
  </div>
  <div class="summary">
    <div><div class="lbl">Líneas con plan</div><div class="v">${lines.length}</div></div>
    <div><div class="lbl">Al 100%</div><div class="v ok">${al100}</div></div>
    <div><div class="lbl">${modoValidacion()?"Falta material o validar":"Falta resurtir"}</div><div class="v ${falt?"bad":""}">${falt}</div></div>
    <div><div class="lbl">${modoValidacion()?"Estaciones pendientes":"Surtidos vencidos"}</div><div class="v ${pendNP?"bad":""}">${pendNP}</div></div>
  </div>
  ${lines.length?`${botonesSecciones()}<div class="lines">${lines.map(l=>plegable("lin-"+safeId(l.linea),"line-card st-"+l.state,`<div><div class="lc-name">${esc(l.linea)}</div><div class="small muted">${[...l.ens].map(esc).join(", ")} · ${[...l.turnos].join(", ")}</div>${operadoresDe(l.linea)?`<div class="small lc-ops" title="Personal de surtido que requiere la línea en cada turno">Requiere ${txtOperadores(operadoresDe(l.linea))}</div>`:""}</div>`,`${resumenLinea(l)}<div class="lc-pct num">${l.state==="err"||l.state==="wait"?"—":l.pct+"%"}</div>`,`
      <div class="lc-body">
        ${pill[l.state]}
        ${l.paro?`<div class="small" style="color:var(--warn)">Detenida desde ${fmtT(new Date(l.paro.inicio))} (${ago((now-l.paro.inicio)/60000)})${l.paro.motivo?" · "+esc(l.paro.motivo):""}. Los surtidos siguientes están en pausa.</div>`:""}
        ${l.waiting.length?`<div class="small muted">${l.waiting.length} ensamble${l.waiting.length>1?"s":""} esperando arranque: ${l.waiting.map(p=>esc(p.ensamble)).join(", ")}</div>`:""}
        <div class="meter"><i style="width:${l.pct}%;background:var(${l.state==="due"?"--bad":"--ok"})"></i></div>
        <div class="small muted">${modoValidacion()?`${l.ok} de ${l.total} estaciones validadas${l.soon?` · ${l.soon} toca validar`:""}`:`${l.ok} de ${l.ok+l.due} surtidos al momento · ${l.done}/${l.total} del día${l.soon?` · ${l.soon} en los próximos 15 min`:""}`}</div>
        <div class="st-chips" aria-label="Estaciones">${Object.entries(l.st).sort((a,b)=>a[0].localeCompare(b[0],undefined,{numeric:true})).map(([e,s])=>`<span class="st-chip ${s.due?"due":s.soon?"soon":"ok"}" title="Estación ${esc(e)}: ${s.due?s.due+" vencido(s)":s.soon?"surtido próximo":"al 100%"}">${esc(e)}</span>`).join("")}</div>
        ${l.pend.length?`<div class="pend"><div class="lbl">${modoValidacion()?"Pendiente de validar":"Pendiente de resurtir"}</div>${l.pend.slice(0,6).map(x=>`<div class="pend-row"><span class="mono"><b>${esc(x.it.estacion)}</b> · ${esc(x.it.np)}</span><span class="mono">${x.val?esc(x.val):fmtN(x.t.qty)+" pzs"}</span><span class="late-by">hace ${ago(x.min)}</span></div>`).join("")}${l.pend.length>6?`<div class="small muted">y ${l.pend.length-6} más</div>`:""}</div>`:""}
        ${l.err.length?`<div class="small" style="color:var(--bad)">${[...new Set(l.err)].map(esc).join(" · ")}</div>`:""}
        <div class="row"><button class="btn ${l.state==="due"?"pri":""}" data-go-line="${esc(l.linea)}">Ver surtido de ${esc(l.linea)}</button>${can.ops()?stopBtn(S.sel.fecha,l.linea):""}</div>
      </div>
    `)).join("")}</div>`
  :`<div class="panel empty">No hay plan para ${esc(S.sel.fecha)}${S.sel.turno?" turno "+esc(S.sel.turno):""}. ${can.editPlan()?"Cárgalo en la pestaña Plan de producción.":"Pide al planeador que cargue el plan."}</div>`}`;
  bindVistaLineas(app);
  bindPlegables(app);
  document.getElementById("l-fecha").onchange=e=>cambiarFecha(e.target.value);
  document.getElementById("l-turno").onchange=e=>cambiarTurno(e.target.value);
  app.querySelectorAll("[data-go-line]").forEach(b=>b.onclick=()=>{S.sel.linea=b.dataset.goLine; S.view="surtido"; render();});
  bindLineOps(app);
}
const ago=m=>m<60?Math.max(1,Math.round(m))+" min":Math.floor(m/60)+" h "+String(Math.round(m%60)).padStart(2,"0")+" min";

// Resumen de una línea para su encabezado plegable: estado y surtidos vencidos.
function resumenLinea(l){
  const venc=l.pend.length, txt={due:"Falta resurtir",soon:"Surtido próximo",ok:"Al 100%",stop:"Detenida",wait:"Esperando arranque",err:"Falta BOM o UPH",none:"Sin plan"}, cls={due:"p-bad",soon:"p-warn",ok:"p-ok",stop:"p-warn",wait:"p-idle",err:"p-bad",none:"p-idle"};
  return `${l.paro?'<span class="pill p-warn">Detenida</span>':`<span class="pill ${cls[l.state]||"p-idle"}">${txt[l.state]||l.state}</span>`}${venc?`<span class="pill p-bad">${venc} vencido${venc>1?"s":""}</span>`:""}`;
}
