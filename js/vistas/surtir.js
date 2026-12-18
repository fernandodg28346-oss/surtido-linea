/* ===================== Surtir (pantalla sencilla del materialista) =====================
   Una sola tarjeta grande con el siguiente surtido del turno actual: qué NP, cuántas piezas, a qué línea y estación y a
   qué hora, con el botón «Entregado» (pide el gafete de quien recibe, como Surtido). Colores: rojo = ya es tarde,
   amarillo = ya casi (menos de 15 min), verde = a tiempo. Debajo, los que siguen. Solo el turno actual. */
function pendientesTurno(linea,now){
  const a=turnoActual(now); if(!a) return {turno:null,lista:[]};
  const lista=[];
  activePlans(a.fecha).filter(p=>p.turno===a.turno&&(!linea||p.linea===linea)).forEach(p=>{
    computeItems(p).items.forEach(it=>it.trips.forEach(t=>{ if(S.surtidos[t.id]||!t.at) return;
      lista.push({p,it,t,estado:tripStatus(t,now).key}); })); });
  lista.sort((x,y)=>x.t.at-y.t.at);
  return {turno:a,lista};
}
function viewSurtir(app){
  const now=Date.now(), c=cfg();
  const lineasTurno=(()=>{ const a=turnoActual(now); return a?[...new Set(activePlans(a.fecha).filter(p=>p.turno===a.turno).map(p=>p.linea))].sort(ordenNum):[]; })();
  let linea=leerLocal("sl_surtir_linea",""); if(linea&&!lineasTurno.includes(linea)) linea="";
  if(modoValidacion()) return viewValidar(app,now,lineasTurno,linea);
  const {turno,lista}=pendientesTurno(linea,now), sig=lista[0], resto=lista.slice(1,4);
  const tarde=lista.filter(x=>x.estado==="due").length;
  const hora=d=>fmtT(d), cuando=d=>{ const m=Math.round((d.getTime()-now)/60000); return m<0?`hace ${ago(-m)}`:m===0?"ahora":`en ${ago(m)}`; };
  const color=e=>e==="due"?"rojo":e==="soon"?"amarillo":"verde";
  const paro=sig?activeStop(sig.p.fecha,sig.p.linea):null;
  app.innerHTML=`
  <div class="sr-cab"><div><div class="sr-hola">Hola, ${esc((S.me?.nombre||"").split(" ")[0])}</div>
    <div class="muted">${turno?`Turno ${esc(turno.turno)} · ${esc(c.turnos[turno.turno]?.inicio||"")} a ${esc(c.turnos[turno.turno]?.fin||"")}`:"Fuera de turno"}</div></div>
    ${lista.length?`<div class="sr-faltan"><b>${lista.length}</b> surtido${lista.length>1?"s":""} por hacer${tarde?` · <span class="sr-tarde">${tarde} tarde</span>`:""}</div>`:""}</div>
  ${lineasTurno.length>1?`<div class="sr-lineas"><span class="muted">¿Qué línea surtes?</span>${["",...lineasTurno].map(l=>`<button class="sr-linea ${l===linea?"on":""}" data-sr-linea="${esc(l)}">${l?esc(l):"Todas"}</button>`).join("")}</div>`:""}
  ${!sig?`<div class="sr-card sr-listo"><div class="sr-icono">✓</div><div class="sr-grande">Todo surtido</div><div class="sr-medio">No hay surtidos pendientes en este turno${linea?" para "+esc(linea):""}.</div></div>`
  :`<div class="sr-card sr-${color(sig.estado)}">
      <div class="sr-estado">${sig.estado==="due"?"YA ES TARDE":sig.estado==="soon"?"YA CASI":"A TIEMPO"}</div>
      <div class="sr-medio">Lleva</div>
      <div class="sr-grande">${fmtN(sig.t.qty)} piezas</div>
      <div class="sr-np">${esc(sig.it.np)}</div>${sig.it.desc?`<div class="sr-desc">${esc(sig.it.desc)}</div>`:""}
      <div class="sr-medio">a la línea <b>${esc(sig.p.linea)}</b> · estación <b>${esc(sig.it.estacion)}</b></div>
      <div class="sr-hora">${hora(sig.t.at)} <span>(${cuando(sig.t.at)})</span></div>
      ${paro?`<div class="sr-aviso">La línea está detenida: espera a que reanude.</div>`
        :can.confirm()?`<button class="sr-boton" id="sr-ok">ENTREGADO</button>`:`<div class="sr-aviso">Pide a quien confirma surtidos que lo registre.</div>`}
    </div>
    ${resto.length?`<div class="sr-sigue"><div class="muted">Después:</div>${resto.map(x=>`<div class="sr-fila"><span class="sem sem-${color(x.estado)}"></span><b>${hora(x.t.at)}</b><span>${fmtN(x.t.qty)} pzs de <span class="mono">${esc(x.it.np)}</span></span><span class="muted">${esc(x.p.linea)} · est. ${esc(x.it.estacion)}</span></div>`).join("")}</div>`:""}`}${wipSurtir(linea,now)}`;
  app.querySelectorAll("[data-sr-linea]").forEach(b=>b.onclick=()=>{ guardarLocal("sl_surtir_linea",b.dataset.srLinea); render(); });
  const ok=document.getElementById("sr-ok"); if(ok) ok.onclick=()=>openConfirm(sig.p,sig.it,sig.t,true);
  bindWipSurtir(app);
}

// Modelo de cobertura por validación: la tarjeta pide validar la estación completa con un toque.
function viewValidar(app,now,lineasTurno,linea){
  const c=cfg(), turno=turnoActual(now);
  const xs=turno?estacionesAValidar(turno.fecha,turno.turno,linea,now):[];
  const tiempo=x=>x.e.k==="falta"?x.e.ult.ts:x.e.toca?x.e.toca.getTime():0;
  xs.sort((a,b)=>ORDEN_VAL[a.e.k]-ORDEN_VAL[b.e.k]||tiempo(a)-tiempo(b)||ordenNum(a.linea+a.estacion,b.linea+b.estacion));
  const sig=xs.find(x=>x.e.k!=="ok"), pend=xs.filter(x=>x.e.k!=="ok").length, prox=xs.filter(x=>x.e.k==="ok").sort((a,b)=>tiempo(a)-tiempo(b))[0];
  const color=k=>k==="falta"||k==="due"?"rojo":k==="toca"?"amarillo":"verde";
  const puede=can.validar();
  app.innerHTML=`
  <div class="sr-cab"><div><div class="sr-hola">Hola, ${esc((S.me?.nombre||"").split(" ")[0])}</div>
    <div class="muted">${turno?`Turno ${esc(turno.turno)} · ${esc(c.turnos[turno.turno]?.inicio||"")} a ${esc(c.turnos[turno.turno]?.fin||"")}`:"Fuera de turno"}</div></div>
    ${xs.length?`<div class="sr-faltan"><b>${pend}</b> ${pend===1?"estación":"estaciones"} por ${modoConteo()?"contar":"validar"} de ${xs.length}</div>`:""}</div>
  ${lineasTurno.length>1?`<div class="sr-lineas"><span class="muted">¿Qué línea surtes?</span>${["",...lineasTurno].map(l=>`<button class="sr-linea ${l===linea?"on":""}" data-sr-linea="${esc(l)}">${l?esc(l):"Todas"}</button>`).join("")}</div>`:""}
  ${!xs.length?`<div class="sr-card sr-listo"><div class="sr-icono">✓</div><div class="sr-grande">Sin estaciones</div><div class="sr-medio">No hay ensambles corriendo en este turno${linea?" en "+esc(linea):""}.</div></div>`
  :!sig?`<div class="sr-card sr-listo"><div class="sr-icono">✓</div><div class="sr-grande">Todo validado</div><div class="sr-medio">${prox?`Siguiente validación: <b>${esc(prox.linea)} · estación ${esc(prox.estacion)}</b> a las <b>${fmtT(prox.e.toca)}</b>`:""}</div></div>`
  :`<div class="sr-card sr-${color(sig.e.k)}">
      <div class="sr-estado">${sig.e.k==="falta"?"FALTA MATERIAL":sig.e.k==="due"?"YA ES TARDE":modoConteo()?"TOCA CONTAR":"TOCA VALIDAR"}</div>
      <div class="sr-medio">Revisa la estación</div>
      <div class="sr-grande">${esc(sig.estacion)}</div>
      <div class="sr-medio">de la línea <b>${esc(sig.linea)}</b></div>
      ${sig.e.k==="falta"?`<div class="sr-aviso">Faltaba: ${sig.e.faltan.map(n=>`<span class="mono">${esc(n)}</span>`).join(", ")}</div>`:""}
      <div class="sr-nps">${sig.nps.map(n=>`<span class="mono">${esc(n.np)}</span>`).join("")}</div>
      ${sig.sig?`<div class="sr-medio">Siguiente surtido: <b>${fmtT(sig.sig.at)}</b> · ${fmtN(sig.sig.qty)} pzs de <span class="mono">${esc(sig.sig.np)}</span></div>`:""}
      ${pillBaan(baanEstacion(sig))?`<div class="sr-baan">Físico: ${pillVal(sig.e)} ${pillBaan(baanEstacion(sig))}</div>`:""}
      ${puede&&modoConteo()?`<div class="sr-botones sr-uno"><button class="sr-boton" id="vl-contar">CONTAR LA ESTACIÓN</button></div>`
        :puede?`<div class="sr-botones"><button class="sr-boton" id="vl-ok">TODO BIEN</button><button class="sr-boton sr-boton-rojo" id="vl-falta">FALTA MATERIAL</button><button class="sr-boton sr-boton-sec" id="vl-mas">HAY DE MÁS · CONTAR</button></div>`
        :`<div class="sr-aviso">Pide a quien valida estaciones que lo registre.</div>`}
    </div>`}
  ${xs.length?`<div class="sr-sigue"><div class="muted">Estaciones del turno:</div>${xs.filter(x=>x!==sig).slice(0,8).map(x=>`<div class="sr-fila"><span class="sem sem-${color(x.e.k)}"></span><b>${esc(x.linea)} · ${esc(x.estacion)}</b>${pillVal(x.e)}${pillBaan(baanEstacion(x))}<span class="muted">${x.e.k==="ok"?"validar "+fmtT(x.e.toca):x.e.k==="falta"?"falta "+x.e.faltan.length+" NP":""}${x.sig?` · surtir ${fmtT(x.sig.at)}`:""}</span></div>`).join("")}</div>`:""}${wipSurtir(linea,now)}`;
  app.querySelectorAll("[data-sr-linea]").forEach(b=>b.onclick=()=>{ guardarLocal("sl_surtir_linea",b.dataset.srLinea); render(); });
  const ok=document.getElementById("vl-ok"), falta=document.getElementById("vl-falta");
  if(ok) ok.onclick=()=>registrarValidacion(sig,true);
  if(falta) falta.onclick=()=>openFaltaMaterial(sig);
  const mas=document.getElementById("vl-mas"); if(mas) mas.onclick=()=>openContarEstacion(sig,false);
  const contar=document.getElementById("vl-contar"); if(contar) contar.onclick=()=>openContarEstacion(sig,true);
  bindWipSurtir(app);
}

// Producto terminado (WIP): los ensambles que ya arrancaron en el turno, con su botón para moverlo.
function wipSurtir(linea,now){
  if(!can.wip()) return "";
  const a=turnoActual(now); if(!a) return "";
  const ps=activePlans(a.fecha).filter(p=>p.turno===a.turno&&(!linea||p.linea===linea)&&planStart(p));
  if(!ps.length) return "";
  return `<div class="sr-sigue"><div class="muted">Producto terminado:</div>${ps.map(p=>`<div class="sr-fila"><b>${esc(p.linea)}</b><span class="mono">${esc(p.ensamble)}</span><span class="muted">movido ${fmtN(wipDe(p._id))} de ${fmtN(p.cantidad)}</span><button class="btn" style="margin-left:auto" data-wip="${esc(p._id)}">Mover producto terminado</button></div>`).join("")}</div>`;
}
function bindWipSurtir(app){
  app.querySelectorAll("[data-wip]").forEach(b=>b.onclick=()=>{ const p=activePlans().find(x=>x._id===b.dataset.wip)||S.plan[b.dataset.wip]; if(p) openWip(p); });
}
