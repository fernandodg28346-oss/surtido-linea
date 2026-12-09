/* ===================== Modelos de medición =====================
   sl_config "medicion": {baan:true|false, toque:"gafete"|"validacion", cadaMin:60}. Se cambian en Ajustes.
   - Cobertura por BAAN (baan): inventario de BAAN contra el plan (Material para el plan, avisos de Surtido, Cortos).
   - Toque del materialista, uno de dos:
     · Surtido por gafete ("gafete"): cada surtido se confirma con el gafete de quien recibe (como siempre).
     · Cobertura por validación ("validacion"): el materialista valida la estación completa («Todo bien» o «Falta
       material: …») cada cadaMin minutos, sin confirmar NP por NP. Se guarda en sl_eventos (tipo "validacion").
   En el modelo de validación, el estado de cada estación (Líneas, Layout, Surtido, Surtir) sale de sus validaciones. */
const medicion=()=>Object.assign({baan:true,toque:"gafete",cadaMin:60,wip:true},S.config.medicion||{});
// Modelos por estación: «validacion» (Todo bien / Falta material) y «conteo» (se cuentan las piezas en cada visita).
const modoValidacion=()=>["validacion","conteo"].includes(medicion().toque);
const modoConteo=()=>medicion().toque==="conteo";
const wipActivo=()=>medicion().wip!==false;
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
const pillVal=e=>{ const c=modoConteo();
  return e.k==="falta"?`<span class="pill p-bad">Falta material</span>`:e.k==="due"?`<span class="pill p-bad">${c?"Conteo vencido":"Validación vencida"}</span>`
  :e.k==="toca"?`<span class="pill p-warn">${c?"Toca contar":"Toca validar"}</span>`:`<span class="pill p-ok">${c?"Contada":"Validada"} ${e.ult?fmtT(new Date(e.ult.ts)):""}</span>`; };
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
function openContarEstacion(x,todos=modoConteo()){
  const root=document.getElementById("modal-root"), now=Date.now(), filas=filasEstacion(x);
  const varios=new Set(filas.map(f=>f.p._id)).size>1;
  filas.forEach(f=>f.est=estimateOnHand(f.it,now));
  root.innerHTML=`<div class="scrim"><div class="panel modal mc-sencillo" role="dialog" aria-modal="true" aria-labelledby="ce-t">
    <div class="ph"><h3 id="ce-t">Contar la estación</h3><button class="btn ghost" id="ce-x">Cancelar</button></div>
    <div class="pb"><div class="mc-que">Línea <b>${esc(x.linea)}</b> · estación <b>${esc(x.estacion)}</b></div>
      <p class="mc-instr">${todos?"Escribe cuántas piezas hay de cada material (0 si no hay). Los siguientes surtidos se recalculan con lo contado.":"Escribe cuántas piezas hay de cada material. Si hay más de lo esperado, el siguiente surtido se recorre."}</p>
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
    const ts=Date.now(), conN=filas.map((f,i)=>Object.assign(f,{n:Math.round(Number(vals[i]))})), mas=todos?conN:conN.filter(f=>f.n>f.est);
    const faltan=todos?[...new Set(conN.filter(f=>f.n===0).map(f=>f.it.np))]:[];
    const ok=await safeWrite(async()=>{
      for(const f of mas){
        const kDesde=f.it.trips.filter(t=>S.surtidos[t.id]).reduce((m,t)=>Math.max(m,t.k+1),0);
        await Store.insert("eventos",newId(),{tipo:"reconteo",fecha:f.p.fecha,planId:f.p._id,linea:f.p.linea,ensamble:f.p.ensamble,estacion:f.it.estacion,np:f.it.np,
          cantidad:f.n,esperado:f.est,kDesde,ts,motivo:todos?"Conteo de la estación":"Hay de más (conteo de la estación)",por:S.me.gafete,porNombre:S.me.nombre});
      }
      await Store.insert("eventos",newId(),{tipo:"validacion",fecha:x.fecha,turno:x.turno,linea:x.linea,estacion:x.estacion,ok:!faltan.length,faltan,conteo:true,ts,por:S.me.gafete,porNombre:S.me.nombre});
    });
    if(!ok){ e.target.disabled=false; return; }
    close();
    if(todos) return toast(`Conteo guardado: ${mas.length} material${mas.length===1?"":"es"} recalculado${mas.length===1?"":"s"}${faltan.length?` · sin material: ${faltan.join(", ")}`:""}.`);
    toast(mas.length?`Conteo guardado: ${mas.length} material${mas.length>1?"es":""} con más piezas; su siguiente surtido se recalculó.`:"Conteo guardado: no había más de lo esperado, el programa sigue igual.");
  };
}

// Validación con dos conceptos: físico (lo que valida o cuenta el materialista) y BAAN (si el inventario cubre los NP de
// la estación hasta el fin del turno siguiente). Sin inventario o sin almacenes configurados no se muestra.
function baanEstacion(x){
  if(!coberturaBaan()) return null;
  const m=materialDelPlan(); if(!m.inv||!m.alms.length) return null;
  const nps=new Set(x.nps.map(n=>n.np)), f=m.faltantes.filter(r=>nps.has(r.np)), t=m.delLocal.filter(r=>nps.has(r.np));
  return f.length?{k:"falta",nps:f.map(r=>r.np),txt:`BAAN: no alcanza ${f.length} NP`}:t.length?{k:"traer",nps:t.map(r=>r.np),txt:`BAAN: traer de almacén ${t.length} NP`}:{k:"ok",nps:[],txt:"BAAN: hay material"};
}
const pillBaan=b=>!b?"":`<span class="pill ${b.k==="falta"?"p-bad":b.k==="traer"?"p-warn":"p-ok"}" title="${esc(b.nps.join(", "))}">${esc(b.txt)}</span>`;

/* ===================== Mover producto terminado (WIP) =====================
   Registro de lo que sale de la línea: cantidad, ensamble y WO, y a dónde va (otra línea o almacén). Se guarda en
   sl_eventos (tipo "wip"). Se puede apagar en Ajustes → Modelos de medición. */
function wipDe(planId){ return Object.values(S.eventos).filter(e=>e.tipo==="wip"&&e.planId===planId).reduce((n,e)=>n+(Number(e.cantidad)||0),0); }
function destinosWip(linea){
  const alms=[...almacenesLocal(),...almacenesExterno()];
  return [...lineasCat().filter(l=>l!==linea).map(l=>({v:l,t:"Línea "+l})),...alms.map(w=>({v:w,t:"Almacén "+w})),{v:"Almacén",t:"Almacén (otro)"}];
}
function openWip(p){
  const root=document.getElementById("modal-root"), movido=wipDe(p._id), dest=destinosWip(p.linea), ult=leerLocal("sl_wip_destino","");
  root.innerHTML=`<div class="scrim"><div class="panel modal mc-sencillo" role="dialog" aria-modal="true" aria-labelledby="wp-t">
    <div class="ph"><h3 id="wp-t">Mover producto terminado</h3><button class="btn ghost" id="wp-x">Cancelar</button></div>
    <div class="pb"><div class="mc-que">Línea <b>${esc(p.linea)}</b> · <span class="mono">${esc(p.ensamble)}</span>${p.wo?` · WO <span class="mono">${esc(p.wo)}</span>`:""}</div>
      <p class="mc-instr">Ya se movieron <b>${fmtN(movido)}</b> de ${fmtN(p.cantidad)} pzs.</p>
      <div class="fld"><label for="wp-q">Piezas que se mueven</label><input id="wp-q" type="number" min="1" step="1" inputmode="numeric" class="badge-in" style="margin-top:0" autocomplete="off"></div>
      <div class="fld"><label for="wp-d">¿A dónde van?</label><select id="wp-d">${dest.map(d=>`<option value="${esc(d.v)}" ${d.v===ult?"selected":""}>${esc(d.t)}</option>`).join("")}</select></div>
      <div class="err" id="wp-err"></div>
      <button class="sr-boton" id="wp-ok">MOVER</button></div></div></div>`;
  const close=()=>root.innerHTML="";
  document.getElementById("wp-x").onclick=close;
  const q=document.getElementById("wp-q"); q.focus();
  q.onkeydown=e=>{ if(e.key==="Enter"){ e.preventDefault(); document.getElementById("wp-ok").click(); } };
  document.getElementById("wp-ok").onclick=async e=>{
    const n=Math.round(Number(q.value)), destino=ffv("wp-d");
    if(!(n>0)) return document.getElementById("wp-err").textContent="Escribe cuántas piezas se mueven.";
    e.target.disabled=true; guardarLocal("sl_wip_destino",destino);
    const ev={tipo:"wip",fecha:p.fecha,turno:p.turno,planId:p._id,linea:p.linea,ensamble:p.ensamble,wo:p.wo||"",cantidad:n,destino,ts:Date.now(),por:S.me.gafete,porNombre:S.me.nombre};
    if(await safeWrite(()=>Store.insert("eventos",newId(),ev))){ close(); toast(`Movidas ${fmtN(n)} pzs de ${p.ensamble} a ${destino}.`); } else e.target.disabled=false;
  };
}
