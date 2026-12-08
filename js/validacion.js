/* ===================== Modelos de medición =====================
   sl_config "medicion": {baan:true|false, toque:"gafete"|"validacion", cadaMin:60}. Se cambian en Ajustes.
   - Cobertura por BAAN (baan): inventario de BAAN contra el plan (Material para el plan, avisos de Surtido, Cortos).
   - Toque del materialista, uno de dos:
     · Surtido por gafete ("gafete"): cada surtido se confirma con el gafete de quien recibe (como siempre).
     · Cobertura por validación ("validacion"): el materialista valida la estación completa («Todo bien» o «Falta
       material: …») cada cadaMin minutos, sin confirmar NP por NP. Se guarda en sl_eventos (tipo "validacion").
   En el modelo de validación, el estado de cada estación (Líneas, Layout, Surtido, Surtir) sale de sus validaciones. */
const medicion=()=>Object.assign({baan:true,toque:"gafete",cadaMin:60},S.config.medicion||{});
const modoValidacion=()=>medicion().toque==="validacion";
const coberturaBaan=()=>medicion().baan!==false;
function validacionesDe(linea,estacion,fecha,turno){
  return Object.values(S.eventos).filter(e=>e.tipo==="validacion"&&e.fecha===fecha&&e.turno===turno&&e.linea===linea&&e.estacion===estacion).sort((a,b)=>a.ts-b.ts);
}
// Estado de una estación: "falta" (la última validación dijo que falta material), "due" (ya tocaba validar y pasó la
// tolerancia), "toca" (ya toca validar), "ok" (validada a tiempo). La primera validación toca al arrancar la estación.
function estadoEstacion(linea,estacion,fecha,turno,desde,now){
  const vs=validacionesDe(linea,estacion,fecha,turno), ult=vs[vs.length-1]||null, cada=Math.max(5,Number(medicion().cadaMin)||60)*60000;
  if(ult&&!ult.ok) return {k:"falta",ult,faltan:ult.faltan||[],toca:null,vs};
  const toca=ult?ult.ts+cada:desde, tol=cfg().tolerancia*60000;
  return {k:now>toca+tol?"due":now>=toca?"toca":"ok",ult,faltan:[],toca:new Date(toca),vs};
}
// Estaciones que corren en una fecha y turno (de los planes que ya arrancaron), con su estado de validación.
function estacionesAValidar(fecha,turno,linea,now){
  const m={};
  activePlans(fecha).filter(p=>p.turno===turno&&(!linea||p.linea===linea)).forEach(p=>{
    const s=planStart(p); if(!s) return;
    computeItems(p).items.forEach(it=>{ const k=p.linea+"|"+it.estacion;
      const x=m[k]=m[k]||{linea:p.linea,estacion:it.estacion,fecha:p.fecha,turno:p.turno,desde:s.getTime(),nps:[],planes:new Set()};
      x.desde=Math.min(x.desde,s.getTime()); x.planes.add(p.ensamble);
      if(!x.nps.some(n=>n.np===it.np)) x.nps.push({np:it.np,desc:it.desc||""});
      // Siguiente surtido programado de la estación (se recalcula con cada conteo).
      const t=it.trips.find(t=>t.at&&t.at.getTime()>=now&&!S.surtidos[t.id]);
      if(t&&(!x.sig||t.at<x.sig.at)) x.sig={at:t.at,np:it.np,qty:t.qty}; }); });
  return Object.values(m).map(x=>Object.assign(x,{e:estadoEstacion(x.linea,x.estacion,x.fecha,x.turno,x.desde,now)}));
}
const ORDEN_VAL={falta:0,due:1,toca:2,ok:3};
const pillVal=e=>e.k==="falta"?`<span class="pill p-bad">Falta material</span>`:e.k==="due"?'<span class="pill p-bad">Validación vencida</span>'
  :e.k==="toca"?'<span class="pill p-warn">Toca validar</span>':`<span class="pill p-ok">Validada ${e.ult?fmtT(new Date(e.ult.ts)):""}</span>`;
// Registrar una validación (todo bien o lo que falta).
async function registrarValidacion(x,ok,faltan){
  const ev={tipo:"validacion",fecha:x.fecha,turno:x.turno,linea:x.linea,estacion:x.estacion,ok,faltan:ok?[]:faltan,ts:Date.now(),por:S.me.gafete,porNombre:S.me.nombre};
  if(await safeWrite(()=>Store.insert("eventos",newId(),ev))) toast(ok?`Estación ${x.estacion} de ${x.linea}: todo bien.`:`Estación ${x.estacion} de ${x.linea}: falta ${faltan.length} material${faltan.length>1?"es":""}.`);
}
// Ventana «¿Qué falta?»: marca los NP sin material de la estación.
function openFaltaMaterial(x){
  const root=document.getElementById("modal-root");
  root.innerHTML=`<div class="scrim"><div class="panel modal mc-sencillo" role="dialog" aria-modal="true" aria-labelledby="fm-t">
    <div class="ph"><h3 id="fm-t">¿Qué material falta?</h3><button class="btn ghost" id="fm-x">Cancelar</button></div>
    <div class="pb"><div class="mc-que">Línea <b>${esc(x.linea)}</b> · estación <b>${esc(x.estacion)}</b></div>
      <div class="fm-lista">${x.nps.map((n,i)=>`<label class="fm-np"><input type="checkbox" data-fm="${i}"> <span><b class="mono">${esc(n.np)}</b>${n.desc?`<br><span class="muted">${esc(n.desc)}</span>`:""}</span></label>`).join("")}</div>
      <div class="err" id="fm-err"></div>
      <button class="sr-boton sr-boton-rojo" id="fm-ok">REGISTRAR FALTANTE</button></div></div></div>`;
  document.getElementById("fm-x").onclick=()=>root.innerHTML="";
  document.getElementById("fm-ok").onclick=async()=>{ const faltan=x.nps.filter((n,i)=>root.querySelector(`[data-fm="${i}"]`).checked).map(n=>n.np);
    if(!faltan.length) return document.getElementById("fm-err").textContent="Marca el material que falta.";
    root.innerHTML=""; await registrarValidacion(x,false,faltan); };
}

// «Hay de más»: el materialista cuenta toda la estación. Cada NP con más piezas de las esperadas guarda un reconteo, que
// reprograma sus surtidos según su factor de uso (UPH × cantidad por pieza); los demás siguen igual. Cuenta como «Todo bien».
function filasEstacion(x){
  const out=[];
  activePlans(x.fecha).filter(p=>p.turno===x.turno&&p.linea===x.linea&&planStart(p)).forEach(p=>
    computeItems(p).items.filter(it=>it.estacion===x.estacion).forEach(it=>out.push({p,it})));
  return out;
}
function openContarEstacion(x){
  const root=document.getElementById("modal-root"), now=Date.now(), filas=filasEstacion(x);
  const varios=new Set(filas.map(f=>f.p._id)).size>1;
  filas.forEach(f=>f.est=estimateOnHand(f.it,now));
  root.innerHTML=`<div class="scrim"><div class="panel modal mc-sencillo" role="dialog" aria-modal="true" aria-labelledby="ce-t">
    <div class="ph"><h3 id="ce-t">Contar la estación</h3><button class="btn ghost" id="ce-x">Cancelar</button></div>
    <div class="pb"><div class="mc-que">Línea <b>${esc(x.linea)}</b> · estación <b>${esc(x.estacion)}</b></div>
      <p class="mc-instr">Escribe cuántas piezas hay de cada material. Si hay más de lo esperado, el siguiente surtido se recorre.</p>
      <div class="fm-lista">${filas.map((f,i)=>`<label class="fm-np ce-fila"><span><b class="mono">${esc(f.it.np)}</b>${varios?` <span class="muted small">${esc(f.p.ensamble)}</span>`:""}<br><span class="muted small">Se esperan ≈ ${fmtN(f.est)} pzs</span></span>
        <input type="number" min="0" step="1" inputmode="numeric" autocomplete="off" data-ce="${i}" aria-label="Piezas de ${esc(f.it.np)}"></label>`).join("")}</div>
      <div class="err" id="ce-err"></div>
      <button class="sr-boton" id="ce-ok">GUARDAR CONTEO</button></div></div></div>`;
  const close=()=>root.innerHTML="";
  document.getElementById("ce-x").onclick=close;
  root.querySelector("[data-ce]")?.focus();
  document.getElementById("ce-ok").onclick=async e=>{
    const vals=filas.map((f,i)=>root.querySelector(`[data-ce="${i}"]`).value);
    if(vals.some(v=>v===""||!(Number(v)>=0))) return document.getElementById("ce-err").textContent="Escribe las piezas de todos los materiales (0 si no hay).";
    e.target.disabled=true;
    const ts=Date.now(), mas=filas.map((f,i)=>Object.assign(f,{n:Math.round(Number(vals[i]))})).filter(f=>f.n>f.est);
    const ok=await safeWrite(async()=>{
      for(const f of mas){
        const kDesde=f.it.trips.filter(t=>S.surtidos[t.id]).reduce((m,t)=>Math.max(m,t.k+1),0);
        await Store.insert("eventos",newId(),{tipo:"reconteo",fecha:f.p.fecha,planId:f.p._id,linea:f.p.linea,ensamble:f.p.ensamble,estacion:f.it.estacion,np:f.it.np,
          cantidad:f.n,esperado:f.est,kDesde,ts,motivo:"Hay de más (conteo de la estación)",por:S.me.gafete,porNombre:S.me.nombre});
      }
      await Store.insert("eventos",newId(),{tipo:"validacion",fecha:x.fecha,turno:x.turno,linea:x.linea,estacion:x.estacion,ok:true,faltan:[],conteo:true,ts,por:S.me.gafete,porNombre:S.me.nombre});
    });
    if(!ok){ e.target.disabled=false; return; }
    close();
    toast(mas.length?`Conteo guardado: ${mas.length} material${mas.length>1?"es":""} con más piezas; su siguiente surtido se recalculó.`:"Conteo guardado: no había más de lo esperado, el programa sigue igual.");
  };
}
