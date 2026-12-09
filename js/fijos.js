/* ===================== Ensambles fijos =====================
   Un ensamble fijo corre siempre en su línea (sl_fijos): {ensamble, linea, uph, wo, turnos:["T1",…], dias:[1..6] (0 = domingo),
   desde, hasta (vacío = sin fin)}. Para cada fecha y turno que le toca, la app genera su plan: cantidad = UPH × horas libres
   del turno (las horas del turno menos las de los demás planes de esa línea en ese turno). Ese plan no se guarda; solo se
   guarda en sl_plan, con el mismo id, cuando alguien lo inicia, lo edita o lo marca como «no corre» (omitido). */
const DIAS_SEM=["Dom","Lun","Mar","Mié","Jue","Vie","Sáb"];
const idTurnoFijo=(fijoId,fecha,turno)=>"fijo__"+fijoId+"__"+fecha+"__"+turno;
const diaSemana=fecha=>new Date(fecha+"T00:00:00").getDay();
const horasTurno=(fecha,turno)=>(shiftEnd(fecha,turno)-shiftStart(fecha,turno))/3600000;
function sumarDias(fecha,n){ const d=new Date(fecha+"T00:00:00"); d.setDate(d.getDate()+n);
  return d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0")+"-"+String(d.getDate()).padStart(2,"0"); }
const fijoVigente=(f,fecha)=>f.activo!==false&&f.desde<=fecha&&(!f.hasta||fecha<=f.hasta);
// retiradoTs: se retiró en ese momento; ya no corre ningún turno que empiece después.
const fijoCorre=(f,fecha,turno)=>fijoVigente(f,fecha)&&(f.dias||[]).includes(diaSemana(fecha))&&(f.turnos||[]).includes(turno)
  &&!(f.retiradoTs&&shiftStart(fecha,turno).getTime()>=f.retiradoTs);
// Un ensamble fijo ya terminado: pasó su último día, o se retiró y no le queda ningún turno por correr.
const fijoTerminado=f=>(f.hasta&&f.hasta<today())||(!!f.retiradoTs&&f.retiradoTs<=Date.now());
// Horas que ocupan en una línea y turno los planes normales. Los ensambles fijos de una misma línea corren a la vez,
// así que no se descuentan entre ellos.
function horasOcupadas(fecha,turno,linea){
  return Object.values(S.plan).filter(p=>p.fecha===fecha&&p.turno===turno&&p.linea===linea&&!p.fijo&&!p.omitido&&p.pendiente?.tipo!=="alta")
    .reduce((h,p)=>{ const u=planUph(p); return h+(u?(Number(p.cantidad)||0)/u:0); },0);
}
let _fijos={llave:null,porFecha:{}};
// Planes generados de los ensambles fijos en una fecha (los que no se han guardado en sl_plan).
function fijosEn(fecha){
  const llave=[S.plan,S.fijos,S.bom,S.config.general];
  if(!_fijos.llave||_fijos.llave.some((x,i)=>x!==llave[i])) _fijos={llave,porFecha:{}};
  if(_fijos.porFecha[fecha]) return _fijos.porFecha[fecha];
  const out=[];
  Object.values(S.fijos||{}).forEach(f=>Object.keys(cfg().turnos).forEach(turno=>{
    if(!fijoCorre(f,fecha,turno)) return;
    const id=idTurnoFijo(f._id,fecha,turno); if(S.plan[id]) return; // ya guardado: se usa ese
    const uph=Number(f.uph)||Number(S.bom[safeId(f.ensamble)]?.uph)||0; if(!uph) return;
    // En una línea que corre varios ensambles a la vez, el fijo usa el turno completo; si no, solo las horas libres.
    const libres=lineaParalela(f.linea)?horasTurno(fecha,turno):Math.max(0,horasTurno(fecha,turno)-horasOcupadas(fecha,turno,f.linea));
    const cantidad=Math.floor(uph*libres); if(cantidad<=0) return;
    const p={_id:id,fijo:f._id,virtual:true,fecha,turno,linea:f.linea,ensamble:f.ensamble,wo:f.wo||"",uph,cantidad,horasLibres:libres,creado:f.creado||0};
    // Fijo cargado por WO: surte los componentes de la WO en lugar del BOM.
    if(Array.isArray(f.items)&&f.items.length) p.items=f.items;
    out.push(p);
  }));
  return _fijos.porFecha[fecha]=out;
}
// Plan por id, incluidos los generados de los ensambles fijos.
function planPorId(id){
  if(S.plan[id]) return S.plan[id];
  const m=/^fijo__(.+)__(\d{4}-\d{2}-\d{2})__(.+)$/.exec(String(id||""));
  return m?fijosEn(m[2]).find(p=>p._id===id)||null:null;
}
// Fechas para las que se generan los ensambles fijos cuando no se pide una fecha: alrededor de hoy y de la fecha elegida.
function ventanaFijos(){ const s=new Set(); [today(),S.sel.fecha].forEach(f=>[-1,0,1,2].forEach(d=>s.add(sumarDias(f,d)))); return [...s].sort(); }
// Texto de los días de un ensamble fijo: "Lun–Sáb", "Todos los días", "Lun, Mié, Vie".
function textoDias(dias){
  const d=[...new Set(dias||[])].sort((a,b)=>((a+6)%7)-((b+6)%7));
  if(d.length===7) return "Todos los días";
  const orden=d.map(x=>(x+6)%7), seguidos=orden.length>2&&orden.every((x,i)=>!i||x===orden[i-1]+1);
  return seguidos?DIAS_SEM[d[0]]+"–"+DIAS_SEM[d[d.length-1]]:d.map(x=>DIAS_SEM[x]).join(", ");
}
