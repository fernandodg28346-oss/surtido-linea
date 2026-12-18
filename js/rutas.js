/* ===================== Rutas de material =====================
   Una ruta dice por qué áreas pasa un ensamble después de producirse en una línea (sl_config "rutas":
   {items:{"<ensamble>@<línea>": {ensamble, linea, pasos:[{zona, mapa, linea, estacion, etiqueta, tipo, destino,
   contenedor, tiempo}]}}}). El paso 1 es el área donde se produce. Cada paso siguiente es:
   - "proceso": el mismo ensamble sigue en esa área (p. ej. Pintura);
   - "consumo": se consume como material de otro ensamble (destino) en esa área;
   - "almacen": almacén o embarque (fin de la ruta).
   contenedor = piezas por movimiento al paso siguiente; tiempo = minutos que pasa en ese paso antes de moverse.
   Los movimientos se programan con el UPH del plan (y los paros de su línea): el movimiento k de un tramo sale cuando
   ya se produjeron k contenedores, más el tiempo de los pasos intermedios. Al confirmarse se guardan en sl_eventos
   (tipo "movimiento"); con eso se calcula el material en tránsito en cada paso. */
const TIPO_PASO={proceso:"Proceso",consumo:"Se consume en otro ensamble",almacen:"Almacén / embarque"};
const rutasCfg=()=>S.config.rutas?.items||{};
const claveRuta=(ens,linea)=>ens+"@"+linea;
const rutaDe=(ens,linea)=>{ const r=rutasCfg()[claveRuta(ens,linea)]; return r&&(r.pasos||[]).length>1?r:null; };
const nombrePaso=x=>x?.etiqueta||[x?.linea,x?.estacion].filter(Boolean).join(" · ")||"—";
// Ensambles que corren hoy en un área: los del plan de la fecha y los fijos vigentes de su línea, más los que ya
// tienen una ruta que sale de ahí.
function ensamblesEnArea(z,fecha){
  const L=normEst(z.linea), out=new Map();
  activePlans(fecha).filter(p=>normEst(p.linea)===L).forEach(p=>out.set(p.ensamble,{ensamble:p.ensamble,linea:p.linea,como:p.fijo?"Fijo":"Plan "+p.turno}));
  Object.values(S.fijos||{}).filter(f=>normEst(f.linea)===L&&!fijoTerminado(f)).forEach(f=>{ if(!out.has(f.ensamble)) out.set(f.ensamble,{ensamble:f.ensamble,linea:f.linea,como:"Fijo"}); });
  Object.values(rutasCfg()).filter(r=>normEst(r.linea)===L).forEach(r=>{ if(!out.has(r.ensamble)) out.set(r.ensamble,{ensamble:r.ensamble,linea:r.linea,como:"Con ruta"}); });
  return [...out.values()].sort((a,b)=>ordenNum(a.ensamble,b.ensamble));
}
const idMov=(planId,seg,k)=>safeId(planId+"__mov__"+seg+"__"+k);
// Movimientos programados de un plan por su ruta, y material en tránsito en cada paso.
function movimientosDe(p,now){
  const ruta=rutaDe(p.ensamble,p.linea); if(!ruta) return null;
  const uph=planUph(p), start=planStart(p), cant=Math.max(0,Math.round(Number(p.cantidad)||0));
  if(!uph||!start||!cant) return {ruta,p,espera:true,segs:[],transito:[]};
  const tl=timeline(p,start.getTime()), hechos=Object.values(S.eventos).filter(e=>e.tipo==="movimiento"&&e.planId===p._id);
  const pasos=ruta.pasos, segs=[]; let offset=0;
  for(let i=0;i<pasos.length-1;i++){
    const a=pasos[i], b=pasos[i+1]; if(i>0) offset+=Number(a.tiempo)||0;
    const cont=Math.max(1,Math.round(Number(a.contenedor)||Math.ceil(uph))), movs=[];
    for(let k=1,lleva=0;lleva<cant&&k<=500;k++){
      const qty=Math.min(cont,cant-lleva); lleva+=qty;
      const w=tl.wall(lleva/uph*60), at=w===Infinity?null:new Date(w+offset*60000), id=idMov(p._id,i,k);
      const hecho=hechos.find(e=>e._id===id)||null;
      movs.push({k,qty,at,id,hecho,estado:hecho?"hecho":!at?"pausa":at.getTime()<=now?"vencido":at.getTime()-now<15*60000?"proximo":"programado"});
    }
    segs.push({i,a,b,cont,movs,sig:movs.find(m=>!m.hecho)||null,movidas:movs.filter(m=>m.hecho).reduce((n,m)=>n+(Number(m.hecho.cantidad)||m.qty),0)});
  }
  // Un tramo intermedio solo puede mover lo que ya le llegó: sus movimientos pendientes esperan la llegada.
  segs.forEach((s,i)=>{ if(!i) return; let hay=segs[i-1].movidas-s.movidas;
    s.movs.filter(m=>!m.hecho).forEach(m=>{ if(hay>=m.qty) hay-=m.qty; else m.estado="espera"; }); });
  // En tránsito: en el paso 1, lo producido menos lo que ya salió; en los demás, lo que llegó menos lo que salió.
  const producido=Math.min(cant,Math.floor(uph*tl.eff(now)/60));
  const transito=pasos.map((x,i)=>{ const entra=i===0?producido:segs[i-1].movidas, sale=i<segs.length?segs[i].movidas:0;
    return {paso:x,i,entra,sale,hay:Math.max(0,entra-sale),fin:i===pasos.length-1}; });
  return {ruta,p,segs,transito,producido};
}
// Movimientos de los planes de una fecha (y turno / línea, si se indican) que tienen ruta.
function movimientosDelDia(fecha,turno,linea,now){
  return activePlans(fecha).filter(p=>(!turno||p.turno===turno)&&(!linea||p.linea===linea)).map(p=>movimientosDe(p,now)).filter(Boolean);
}
async function confirmarMovimiento(mv,seg,m){
  const p=mv.p;
  const ev={tipo:"movimiento",fecha:p.fecha,planId:p._id,ensamble:p.ensamble,linea:p.linea,turno:p.turno,seg:seg.i,k:m.k,cantidad:m.qty,
    de:nombrePaso(seg.a),a:nombrePaso(seg.b),programado:m.at?m.at.getTime():null,ts:Date.now(),por:S.me.gafete,porNombre:S.me.nombre};
  if(await safeWrite(()=>Store.insert("eventos",m.id,ev))) toast(`Movimiento confirmado: ${fmtN(m.qty)} pzs de ${p.ensamble} a ${nombrePaso(seg.b)}.`);
}
