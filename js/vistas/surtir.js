/* ===================== Surtir (pantalla sencilla del materialista) =====================
   Una sola tarjeta grande con el siguiente surtido del turno actual: qué NP, cuántas piezas, a qué línea y estación y a
   qué hora, con el botón «Ya lo entregué» (pide el gafete de quien recibe, como Surtido). Colores: rojo = ya es tarde,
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
        :can.confirm()?`<button class="sr-boton" id="sr-ok">YA LO ENTREGUÉ</button>`:`<div class="sr-aviso">Pide a quien confirma surtidos que lo registre.</div>`}
    </div>
    ${resto.length?`<div class="sr-sigue"><div class="muted">Después:</div>${resto.map(x=>`<div class="sr-fila"><span class="sem sem-${color(x.estado)}"></span><b>${hora(x.t.at)}</b><span>${fmtN(x.t.qty)} pzs de <span class="mono">${esc(x.it.np)}</span></span><span class="muted">${esc(x.p.linea)} · est. ${esc(x.it.estacion)}</span></div>`).join("")}</div>`:""}`}`;
  app.querySelectorAll("[data-sr-linea]").forEach(b=>b.onclick=()=>{ guardarLocal("sl_surtir_linea",b.dataset.srLinea); render(); });
  const ok=document.getElementById("sr-ok"); if(ok) ok.onclick=()=>openConfirm(sig.p,sig.it,sig.t,true);
}
