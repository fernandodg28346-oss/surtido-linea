/* ===================== Plan de producción =====================
   Un plan se postea cfg().anticipacion horas antes del inicio de su turno. Altas, cambios y bajas de planes que arrancan
   dentro de ese plazo (o ya arrancaron) quedan pendientes hasta que Gerencia o el administrador las aprueba: mientras tanto el plan vigente
   no cambia y un alta pendiente no genera surtidos. */
const PLAN_CAMPOS={wo:"WO",cantidad:"Cantidad",uph:"UPH",turno:"Turno",linea:"Línea"};
// Work order del ensamble, p. ej. CTI002647: letras y números (guion permitido), 4 a 20 caracteres, en mayúsculas.
const normWO=v=>String(v??"").trim().toUpperCase();
const validWO=v=>/^[A-Z0-9][A-Z0-9-]{3,19}$/.test(v);
// Línea: lista del catálogo de Ajustes (conserva el valor actual aunque ya no esté); sin catálogo, texto libre.
function lineField(id,cur){
  const cat=lineasCat();
  if(!cat.length) return `<input id="${id}" class="w-s" value="${esc(cur||"")}" required title="Agrega líneas en Ajustes para elegirlas de una lista">`;
  const opts=cur&&!cat.includes(cur)?[cur,...cat]:cat;
  return `<select id="${id}" required>${cur?"":`<option value="">Elige…</option>`}${opts.map(l=>`<option ${l===cur?"selected":""}>${esc(l)}</option>`).join("")}</select>`;
}
// Con catálogo, la línea de un Excel debe existir en él (sin importar mayúsculas); regresa el nombre del catálogo o "".
function catalogLine(v){ const cat=lineasCat(); if(!cat.length) return v; return cat.find(l=>l.toUpperCase()===String(v).toUpperCase())||""; }
const PEND_LABEL={alta:"Alta",cambio:"Cambio",baja:"Baja"};
function hoursAhead(p){ return (shiftStart(p.fecha,p.turno).getTime()-Date.now())/3600000; }
// Rolar: un plan posteado en tiempo y forma (creado con la anticipación requerida respecto a su turno original)
// se puede recorrer a un turno posterior sin aprobación, mientras no haya arrancado.
function planOrigen(p){ return p.original||{fecha:p.fecha,turno:p.turno}; }
function postedOnTime(p){ const o=planOrigen(p); return !!p.creado && (shiftStart(o.fecha,o.turno).getTime()-p.creado)/3600000>=cfg().anticipacion; }
function rollBlock(p){
  if(p.fijo) return "Es un turno de un ensamble fijo: edítalo o márcalo como «No corre».";
  if(p.pendiente) return "Tiene una solicitud pendiente de aprobación.";
  if(!postedOnTime(p)) return `No se posteó con ${fmtHoras(cfg().anticipacion)} de anticipación; para moverlo usa Editar (requiere aprobación).`;
  if(p.inicioReal) return "El ensamble ya se inició.";
  return "";
}
function nextShift(fecha,turno){
  const ts=Object.keys(cfg().turnos), i=ts.indexOf(turno);
  if(i>=0&&i<ts.length-1) return {fecha,turno:ts[i+1]};
  const d=new Date(fecha+"T00:00:00"); d.setDate(d.getDate()+1);
  return {fecha:d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0")+"-"+String(d.getDate()).padStart(2,"0"),turno:ts[0]};
}
// Requiere aprobación si alguno de los planes (p. ej. el actual y el editado) inicia dentro del plazo.
function needsApproval(...plans){ return !can.approve() && plans.some(p=>hoursAhead(p)<cfg().anticipacion); }
const fmtHoras=h=>fmtN(h,1)+" h";
const fmtFechaHora=d=>d.toLocaleString("es-MX",{weekday:"short",day:"numeric",month:"short",hour:"2-digit",minute:"2-digit"});
// Planes vigentes (sin altas pendientes ni turnos omitidos), más los generados de los ensambles fijos: de una fecha, o
// alrededor de hoy y de la fecha elegida si no se indica.
function activePlans(fecha){
  const reales=Object.values(S.plan).filter(p=>p.pendiente?.tipo!=="alta"&&!p.omitido&&(!fecha||p.fecha===fecha));
  return [...reales,...(fecha?[fecha]:ventanaFijos()).flatMap(fijosEn)];
}
function histEntry(accion,extra){ return Object.assign({accion,ts:Date.now(),por:S.me.gafete,porNombre:S.me.nombre},extra||{}); }
function solicitud(tipo,extra){ return Object.assign({tipo,ts:Date.now(),por:S.me.gafete,porNombre:S.me.nombre},extra||{}); }
function withoutPend(p,accion){ const n=Object.assign({},p,{historial:[...(p.historial||[]),histEntry(accion,{solicito:p.pendiente?.porNombre||""})]}); delete n.pendiente; return n; }
function pendDetail(p){
  const q=p.pendiente;
  if(q.tipo==="alta") return `Agregar ${fmtN(p.cantidad)} pzs${planUph(p)?` a ${fmtN(planUph(p))} UPH`:""}${p.wo?` · WO <span class="mono">${esc(p.wo)}</span>`:""}`;
  if(q.tipo==="baja") return "Quitar del plan";
  return Object.entries(q.cambios||{}).map(([k,v])=>`${PLAN_CAMPOS[k]||k}: <span class="mono">${esc(p[k]??"—")}</span> → <b class="mono">${esc(v??"—")}</b>`).join("<br>");
}
async function resolvePlan(p,ok){
  const q=p.pendiente; if(!q) return;
  const accion=(ok?"aprobó ":"rechazó ")+q.tipo;
  if(q.tipo==="alta") return ok?Store.set("plan",p._id,withoutPend(p,accion)):Store.del("plan",p._id);
  // La baja de un turno de un ensamble fijo lo marca como «no corre» (si se borrara, se volvería a generar).
  if(q.tipo==="baja") return ok?(p.fijo?Store.set("plan",p._id,Object.assign(withoutPend(p,accion),{omitido:true})):Store.del("plan",p._id)):Store.set("plan",p._id,withoutPend(p,accion));
  return Store.set("plan",p._id,Object.assign(withoutPend(p,accion),ok?q.cambios:{}));
}
function viewPlan(app){
  const ed=can.editPlan(), ap=can.approve(), c=cfg();
  // Los turnos generados de los ensambles fijos se listan de hoy a pasado mañana (y en la fecha elegida).
  const fechasFijos=[...new Set([today(),sumarDias(today(),1),sumarDias(today(),2),S.sel.fecha])];
  const rows=[...Object.values(S.plan),...fechasFijos.flatMap(fijosEn)].sort((a,b)=>(b.fecha+a.turno+a.linea).localeCompare(a.fecha+b.turno+b.linea));
  const pend=rows.filter(p=>p.pendiente).sort((a,b)=>a.pendiente.ts-b.pendiente.ts);
  // Por defecto solo lo que corre ahora y lo que viene (los turnos que ya terminaron se ven con «Ver también…»).
  const ahora=Date.now(), vis=S.sel.planTodos?rows:rows.filter(p=>p.pendiente||shiftEnd(p.fecha,p.turno).getTime()>ahora).sort((a,b)=>shiftStart(a.fecha,a.turno)-shiftStart(b.fecha,b.turno)||ordenNum(a.linea,b.linea));
  const ens=Object.values(S.bom).map(b=>b.ensamble).sort();
  const libreTxt=fmtFechaHora(new Date(Date.now()+c.anticipacion*3600000));
  app.innerHTML=`
  <div class="view-head"><div><h2>Plan de producción</h2><p>Qué ensambles corren: en qué línea y turno, cuántas piezas y a qué UPH. El material del plan está en <b>Cortos</b>.</p></div>
  ${ed?`<div class="row">${can.baan()?'<button class="btn" data-baan-actualizar title="Trae de BAAN las WO del plan y el inventario">Actualizar de BAAN</button>':""}<button class="btn" id="tpl-plan">Plantilla Excel</button><label class="btn file-btn">Cargar Excel<input type="file" id="xl-plan" accept=".xlsx,.xls,.csv"></label></div>`:""}</div>
  ${ed&&c.anticipacion>0?`<div class="note" style="margin-bottom:16px">El plan se postea con <b>${fmtHoras(c.anticipacion)}</b> de anticipación al inicio del turno: ahora entran sin aprobación los turnos que inician del <b>${esc(libreTxt)}</b> en adelante. ${ap?"Como Gerencia, tus altas, cambios y bajas se aplican directo.":"Altas, cambios o bajas de turnos que inician antes se envían a <b>aprobación de Gerencia</b> y no cuentan en el surtido hasta aprobarse."}</div>`:""}
  ${botonesSecciones()}
  ${pend.length&&(ed||ap)?plegable("plan-pend","","<h3>Pendientes de aprobación de Gerencia</h3>",`<span class="pill p-warn">${pend.length}</span>`,`
    <div class="tbl-wrap"><table><thead><tr><th>Solicitud</th><th>Plan</th><th>Detalle</th><th>Solicitó</th><th></th></tr></thead>
    <tbody>${pend.map(p=>`<tr><td><span class="pill p-warn">${PEND_LABEL[p.pendiente.tipo]}</span></td>
      <td><span class="mono">${esc(p.fecha)}</span> · ${esc(p.turno)} · <b>${esc(p.linea)}</b> · <span class="mono">${esc(p.ensamble)}</span></td>
      <td class="small">${pendDetail(p)}</td>
      <td>${esc(p.pendiente.porNombre||"")}<div class="small muted">${new Date(p.pendiente.ts).toLocaleString("es-MX",{day:"numeric",month:"short",hour:"2-digit",minute:"2-digit"})}</div></td>
      <td><div class="row" style="justify-content:flex-end;flex-wrap:nowrap">${ap?`<button class="btn ok" data-aprobar="${p._id}">Aprobar</button><button class="btn" data-rechazar="${p._id}">Rechazar</button>`
        :`<button class="btn ghost" data-cancelar="${p._id}">Cancelar solicitud</button>`}</div></td></tr>`).join("")}</tbody></table></div>`,'style="margin-bottom:16px;border-color:var(--warn)"',true):""}
  ${fijosPanel()}
  ${ed?plegable("plan-agregar","","<h3>Agregar al plan</h3>",`<span class="muted small">${can.baan()?"Por WO de BAAN o a mano":"A mano o por Excel"}</span>`,`<div class="pb">
    <form id="f-plan" class="row">
      <div class="fld"><label for="p-fecha">Fecha</label><input type="date" id="p-fecha" value="${S.sel.fecha}" required></div>
      <div class="fld"><label for="p-ens">Ensamble</label><input id="p-ens" class="w-m" list="dl-ens" required><datalist id="dl-ens">${ens.map(e=>`<option value="${esc(e)}">`).join("")}</datalist></div>
      <div class="fld"><label for="p-wo">WO</label><div class="row" style="gap:4px;flex-wrap:nowrap"><input id="p-wo" class="w-m" required autocomplete="off" style="text-transform:uppercase" title="Una WO, o varias separadas por coma: entran una tras otra" placeholder="WO o WO1, WO2…">${can.baan()?'<button type="button" class="btn pri" id="p-wo-baan" title="Trae de BAAN el ensamble y sus componentes, y lo postea con lo que falta por surtir">Cargar WO</button>':""}</div></div>
      <div class="fld"><label for="p-cant">Cantidad</label><input id="p-cant" type="number" min="1" class="w-s" required></div>
      <div class="fld"><label for="p-turno">Turno</label><select id="p-turno">${Object.keys(c.turnos).map(t=>`<option>${t}</option>`).join("")}</select></div>
      <div class="fld"><label for="p-linea">Línea</label>${lineField("p-linea","")}</div>
      <div class="fld"><label for="p-uph">UPH</label><input id="p-uph" type="number" min="1" class="w-xs" title="Unidades por hora del ensamble; con él se calcula el consumo de cada NP"></div>
      <button class="btn pri">Agregar al plan</button>
    </form></div>`,'style="margin-bottom:16px"',true):""}
  ${plegable("plan-tabla","",`<h3>${S.sel.planTodos?"Plan completo":"Ensambles que corren"}</h3>`,resumenPlan(vis),`<div class="pb" style="padding-bottom:0"><label class="small"><input type="checkbox" id="pl-todos" ${S.sel.planTodos?"checked":""}> Ver también los turnos que ya terminaron</label></div><div class="tbl-wrap"><table>
    <thead><tr><th>Fecha</th><th>Turno</th><th>Línea</th><th>Ensamble</th><th>WO</th><th class="num">Cantidad</th><th class="num">UPH</th><th class="num">Horas</th><th>BOM</th><th>Arranque</th>${ed?"<th></th>":""}</tr></thead>
    <tbody>${vis.length?vis.map(p=>{const u=planUph(p),hasB=!!S.bom[safeId(p.ensamble)];return`<tr${p.pendiente?.tipo==="alta"||p.omitido?' style="opacity:.6"':""}>
      <td class="mono" style="white-space:nowrap">${esc(p.fecha)}</td><td>${esc(p.turno)}</td><td><b>${esc(p.linea)}</b></td><td class="mono">${esc(p.ensamble)}${p.pendiente?`<div><span class="pill p-warn" title="Pendiente de aprobación de Gerencia">${PEND_LABEL[p.pendiente.tipo]} pendiente</span></div>`:""}${p.original?`<div class="small muted" style="font-family:var(--f-body);white-space:nowrap">Rolado desde ${esc(p.original.fecha)} ${esc(p.original.turno)}</div>`:""}${p.items&&!p.fijo?`<div><span class="pill p-acc" title="Cargado desde la WO de BAAN: surte sus componentes">WO · ${p.items.length} comp.</span></div>`:""}${p.despuesDe?`<div class="small muted" style="font-family:var(--f-body)">Después de WO ${esc(planPorId(p.despuesDe)?.wo||"—")}</div>`:""}${p.fijo?`<div><span class="pill p-acc" title="${p.virtual?"Generado del ensamble fijo: UPH × horas libres del turno":"Turno de un ensamble fijo, guardado al iniciarlo o editarlo"}">Fijo</span>${p.omitido?' <span class="pill p-warn">No corre</span>':""}</div>`:""}${p.pendiente?.tipo==="alta"||p.omitido?"":flujoPlanTag(p)}</td>
      <td class="mono">${p.wo?esc(p.wo)+woInfo(p):'<span class="pill p-bad">Falta</span>'}</td><td class="num">${fmtN(p.cantidad)}</td><td class="num">${u?fmtN(u):'<span class="pill p-bad">Falta</span>'}</td><td class="num">${u?fmtN(p.cantidad/u,1):"—"}</td>
      <td>${hasB?'<span class="pill p-ok">Cargado</span>':'<span class="pill p-bad">Falta BOM</span>'}</td>
      <td>${startLabel(p)}</td>
      ${ed?`<td><div class="row" style="flex-wrap:nowrap">${p.pendiente?'<span class="small muted">En aprobación</span>':p.omitido?`<button class="btn ghost" data-restaurar="${p._id}" ${needsApproval(p)?`disabled title="Inicia en menos de ${fmtHoras(cfg().anticipacion)}: pide a Gerencia que lo restaure"`:'title="Vuelve a correr este turno"'}>Restaurar</button>`:p.fijo?`<button class="btn ghost" data-edit-plan="${p._id}" title="Cambia solo este turno">Editar</button><button class="btn danger" data-del-plan="${p._id}" title="Este turno no corre; el ensamble fijo sigue en los demás">No corre</button>`:`${(rb=>`<button class="btn ghost" data-roll-plan="${p._id}" ${rb?`disabled title="${esc(rb)}"`:'title="Recorrer a otro turno sin aprobación"'}>Rolar</button>`)(rollBlock(p))}<button class="btn ghost" data-edit-plan="${p._id}">Editar</button><button class="btn danger" data-del-plan="${p._id}">Quitar</button>`}</div></td>`:""}</tr>`}).join(""):`<tr><td colspan="11" class="empty">${rows.length?"No hay ensambles corriendo ni por correr. Marca «Ver también los turnos que ya terminaron» para ver los anteriores.":`No hay plan cargado. ${ed?"Agrega una fila arriba o carga el Excel del plan.":""}`}</td></tr>`}</tbody>
  </table></div>`,"",true)}`;
  bindBaan(app);
  bindPlegables(app);
  bindFijos(app);
  const tod=document.getElementById("pl-todos"); if(tod) tod.onchange=()=>{ S.sel.planTodos=tod.checked; render(); };
  app.querySelectorAll("[data-aprobar],[data-rechazar]").forEach(b=>b.onclick=()=>{
    const ok=!!b.dataset.aprobar, p=S.plan[b.dataset.aprobar||b.dataset.rechazar]; if(!p?.pendiente) return;
    const t=p.pendiente.tipo, que=`${PEND_LABEL[t].toLowerCase()} de ${p.ensamble} (${p.fecha}, ${p.linea})`;
    confirmBox(ok?`¿Aprobar ${que}?${t==="baja"?" La fila se quitará del plan.":t==="cambio"?" El cambio se aplica al plan vigente.":" Empezará a generar surtidos."}`:`¿Rechazar ${que}?${t==="alta"?" La fila se descarta.":" El plan vigente se queda como está."}`,
      ok?"Aprobar":"Rechazar",async()=>{ if(await safeWrite(()=>resolvePlan(p,ok))) toast(`${ok?"Aprobado":"Rechazado"}: ${que}.`); });
  });
  if(!ed) return;
  app.querySelectorAll("[data-cancelar]").forEach(b=>b.onclick=()=>{
    const p=S.plan[b.dataset.cancelar]; if(!p?.pendiente) return;
    confirmBox(`¿Cancelar la solicitud de ${PEND_LABEL[p.pendiente.tipo].toLowerCase()} de ${p.ensamble}?`,"Cancelar solicitud",
      ()=>safeWrite(()=>p.pendiente.tipo==="alta"?Store.del("plan",p._id):Store.set("plan",p._id,withoutPend(p,"canceló "+p.pendiente.tipo))));
  });
  // Lo capturado en el formulario se conserva aunque la pantalla se redibuje (cambios en tiempo real, consulta a BAAN).
  const fp=document.getElementById("f-plan"), CAMPOS=["p-fecha","p-ens","p-wo","p-cant","p-turno","p-linea","p-uph"];
  if(S.sel.formPlan) CAMPOS.forEach(id=>{ const el=document.getElementById(id), v=S.sel.formPlan[id]; if(el&&v!=null&&v!=="") el.value=v; });
  const recordar=()=>{ S.sel.formPlan={}; CAMPOS.forEach(id=>{ const el=document.getElementById(id); if(el) S.sel.formPlan[id]=el.value; }); };
  fp.addEventListener("input",recordar); fp.addEventListener("change",recordar);
  // La línea del BOM se propone al elegir el ensamble (si aún no hay línea); manda lo que se capture en el plan.
  document.getElementById("p-ens").addEventListener("change",()=>{ const l=bomDe(ffv("p-ens"))?.produce?.linea, el=document.getElementById("p-linea");
    if(l&&el&&!el.value){ el.value=l; recordar(); } });
  // Cargar el plan por WO (escritorio): trae de BAAN el ensamble y sus componentes; fecha, turno, línea y UPH del formulario.
  const woB=document.getElementById("p-wo-baan");
  if(woB) woB.onclick=()=>{ recordar(); openPlanWo(); };
  document.getElementById("f-plan").onsubmit=async e=>{e.preventDefault();
    const p={fecha:ffv("p-fecha"),ensamble:ffv("p-ens"),wo:normWO(ffv("p-wo")),cantidad:Number(ffv("p-cant")),turno:ffv("p-turno"),linea:ffv("p-linea"),uph:Number(ffv("p-uph"))||null,arranque:"manual",creado:Date.now(),por:S.me.gafete};
    if(/[,\s;]/.test(ffv("p-wo").trim())) return toast("Para varias WO usa el botón Cargar WO.");
    if(!validWO(p.wo)) return toast("Captura la WO del ensamble (letras y números, p. ej. CTI002647).");
    if(!planUph(p)) return toast(`Captura el UPH de ${p.ensamble}: con él se calcula el consumo de cada NP.`);
    const req=needsApproval(p);
    if(req) p.pendiente=solicitud("alta");
    p.historial=[histEntry(req?"solicitó alta":"alta")];
    S.sel.fecha=p.fecha;
    if(!await safeWrite(()=>Store.set("plan",newId(),p))) return;
    S.sel.formPlan=null; document.getElementById("f-plan")?.reset(); const fe=document.getElementById("p-fecha"); if(fe) fe.value=p.fecha;
    toast(req?`Enviado a aprobación de Gerencia: ${p.ensamble} en ${p.linea} (menos de ${fmtHoras(c.anticipacion)} antes del inicio del turno).`:"Agregado: "+p.ensamble+" en "+p.linea);
  };
  app.querySelectorAll("[data-del-plan]").forEach(b=>b.onclick=()=>{
    const p=planPorId(b.dataset.delPlan); if(!p) return;
    if(p.fijo){ const que=`${p.ensamble} del ${p.fecha} (${p.turno}) en ${p.linea}`;
      if(needsApproval(p)) return confirmBox(`${que} inicia en menos de ${fmtHoras(cfg().anticipacion)}. ¿Solicitar a Gerencia que este turno no corra?`,"Solicitar",
        async()=>{ if(await safeWrite(()=>Store.set("plan",p._id,Object.assign({},p,{pendiente:solicitud("baja")})))) toast("Enviado a aprobación de Gerencia."); });
      return confirmBox(`¿${que} no corre? El ensamble fijo sigue en sus demás turnos.`,"No corre",
        ()=>safeWrite(()=>Store.set("plan",p._id,Object.assign({},p,{omitido:true,historial:[...(p.historial||[]),histEntry("no corre")]})))); }
    if(needsApproval(p)) confirmBox(`${p.ensamble} del ${p.fecha} (${p.turno}) inicia en menos de ${fmtHoras(cfg().anticipacion)}. ¿Solicitar a Gerencia quitarlo del plan?`,"Solicitar baja",
      async()=>{ if(await safeWrite(()=>Store.set("plan",p._id,Object.assign({},p,{pendiente:solicitud("baja")})))) toast("Baja enviada a aprobación de Gerencia."); });
    else confirmBox("¿Quitar esta fila del plan?","Quitar",()=>safeWrite(()=>Store.del("plan",p._id)));
  });
  app.querySelectorAll("[data-edit-plan]").forEach(b=>b.onclick=()=>{ const p=planPorId(b.dataset.editPlan); if(p) openPlanEdit(p); });
  // Restaurar un turno omitido de un ensamble fijo: se borra lo guardado y se vuelve a generar.
  app.querySelectorAll("[data-restaurar]").forEach(b=>b.onclick=()=>{ const p=S.plan[b.dataset.restaurar]; if(!p) return;
    confirmBox(`¿Volver a correr ${p.ensamble} el ${p.fecha} (${p.turno})? Se recalcula con las horas libres del turno.`,"Restaurar",()=>safeWrite(()=>Store.del("plan",p._id))); });

  app.querySelectorAll("[data-roll-plan]").forEach(b=>b.onclick=()=>openPlanRoll(S.plan[b.dataset.rollPlan]));
  document.getElementById("tpl-plan").onclick=()=>downloadXlsx("plantilla_plan.xlsx",[["Fecha","Ensamble","WO","Cantidad","Turno","Linea","UPH"],[today(),"ENS-1001","CTI002647",480,"T1",lineasCat()[0]||"L1",60],[today(),"ENS-2002","CTI002648",200,"T1",lineasCat()[1]||"L2",40]]);
  document.getElementById("xl-plan").onchange=e=>readXlsx(e.target.files[0],async rows=>{
    let n=0, bad=0, sinUph=0, nPend=0, sinWo=0, sinLinea=0;
    for(const r of rows){
      const g=k=>pick(r,k);
      const p={fecha:xlDate(g(["fecha","date"])),ensamble:String(g(["ensamble","assembly","modelo"])||"").trim(),wo:normWO(g(["wo","workorder","work order","orden","ot"])),cantidad:Number(g(["cantidad","qty","piezas"])),turno:String(g(["turno","shift"])||"").trim().toUpperCase(),linea:String(g(["linea","línea","line"])||"").trim(),uph:Number(g(["uph"]))||null,arranque:"manual",creado:Date.now(),por:S.me.gafete};
      if(/^\d$/.test(p.turno)) p.turno="T"+p.turno;
      if(!p.fecha||!p.ensamble||!(p.cantidad>0)||!p.turno||!p.linea){bad++;continue;}
      if(!validWO(p.wo)){sinWo++;continue;}
      p.linea=catalogLine(p.linea); if(!p.linea){sinLinea++;continue;}
      const req=needsApproval(p); if(req){ p.pendiente=solicitud("alta"); nPend++; }
      p.historial=[histEntry(req?"solicitó alta":"alta",{origen:"Excel"})];
      await Store.set("plan",newId(),p); n++; if(!planUph(p)) sinUph++;
    }
    toast(`Plan: ${n} filas cargadas${nPend?` (${nPend} enviadas a aprobación de Gerencia)`:""}${bad?`, ${bad} ignoradas por datos incompletos`:""}${sinWo?`, ${sinWo} ignoradas por no traer WO válida`:""}${sinLinea?`, ${sinLinea} ignoradas por línea fuera del catálogo`:""}${sinUph?`, ${sinUph} sin UPH (no calculan surtido hasta capturarlo)`:""}.`);
  });
}
function openPlanRoll(p){
  const root=document.getElementById("modal-root"), c=cfg(), nx=nextShift(p.fecha,p.turno), o=planOrigen(p);
  root.innerHTML=`<div class="scrim"><div class="panel modal" role="dialog" aria-modal="true" aria-labelledby="pr-t">
    <div class="ph"><h3 id="pr-t">Rolar plan</h3><button class="btn ghost" id="pr-x">Cancelar</button></div>
    <form class="pb" id="f-pr">
      <div class="note"><b class="mono">${esc(p.ensamble)}</b> · ${fmtN(p.cantidad)} pzs · Línea <b>${esc(p.linea)}</b><br>
        Turno actual: <b>${esc(p.fecha)} ${esc(p.turno)}</b>${p.original?` (posteado para ${esc(o.fecha)} ${esc(o.turno)})`:""}.
        Se posteó en tiempo, así que se recorre a un turno posterior <b>sin aprobación</b>.</div>
      <div class="row">
        <div class="fld"><label for="pr-fecha">Nueva fecha</label><input type="date" id="pr-fecha" value="${nx.fecha}" min="${esc(p.fecha)}" required></div>
        <div class="fld"><label for="pr-turno">Nuevo turno</label><select id="pr-turno">${Object.keys(c.turnos).map(t=>`<option ${nx.turno===t?"selected":""}>${t}</option>`).join("")}</select></div>
      </div>
      <div class="err" id="pr-err"></div>
      <div class="row" style="justify-content:flex-end"><button class="btn pri">Rolar plan</button></div>
    </form></div></div>`;
  const close=()=>root.innerHTML="", err=m=>document.getElementById("pr-err").textContent=m;
  document.getElementById("pr-x").onclick=close;
  document.getElementById("f-pr").onsubmit=async e=>{e.preventDefault();
    const fecha=ffv("pr-fecha"), turno=ffv("pr-turno");
    if(shiftStart(fecha,turno)<=shiftStart(p.fecha,p.turno)) return err("Elige un turno posterior al actual.");
    const btn=e.target.querySelector("button.pri"); btn.disabled=true;
    // Los surtidos ya confirmados quedan ligados a la fecha del plan; si ya hay alguno, el plan ya arrancó.
    let usados=0; try{ usados=Object.keys(await Store.fetch("surtidos",{field:"planId",value:p._id})).length; }catch(x){ btn.disabled=false; return err("No se pudo comprobar los surtidos del plan. Revisa la conexión."); }
    if(usados){ btn.disabled=false; return err(`Ya tiene ${usados} surtido${usados>1?"s":""} confirmado${usados>1?"s":""}: el plan ya arrancó y no se puede rolar.`); }
    const next=Object.assign({},p,{fecha,turno,original:o,historial:[...(p.historial||[]),histEntry("roló",{de:p.fecha+" "+p.turno,a:fecha+" "+turno})]});
    if(await safeWrite(()=>Store.set("plan",p._id,next))){ close(); toast(`${p.ensamble} rolado a ${fecha} ${turno}.`); } else btn.disabled=false;
  };
}
function openPlanEdit(p){
  const root=document.getElementById("modal-root"), c=cfg(), req=needsApproval(p);
  root.innerHTML=`<div class="scrim"><div class="panel modal" role="dialog" aria-modal="true" aria-labelledby="pe-t">
    <div class="ph"><h3 id="pe-t">Editar plan</h3><button class="btn ghost" id="pe-x">Cancelar</button></div>
    <form class="pb" id="f-pe">
      <div class="note"><b class="mono">${esc(p.ensamble)}</b> · ${esc(p.fecha)}${p.fijo?` ${esc(p.turno)} · <b>turno de un ensamble fijo</b>: el cambio aplica solo a este turno.`:""}${req?`<br>Inicia en menos de ${fmtHoras(c.anticipacion)}: el cambio se envía a <b>aprobación de Gerencia</b> y el plan vigente no cambia hasta aprobarse.`:""}</div>
      <div class="row">
        <div class="fld"><label for="pe-wo">WO</label><input id="pe-wo" class="w-s" value="${esc(p.wo||"")}" required autocomplete="off" style="text-transform:uppercase"></div>
        <div class="fld"><label for="pe-cant">Cantidad</label><input id="pe-cant" type="number" min="1" class="w-s" value="${esc(p.cantidad)}" required></div>
        <div class="fld"><label for="pe-uph">UPH</label><input id="pe-uph" type="number" min="1" class="w-xs" value="${esc(p.uph||"")}" placeholder="${S.bom[safeId(p.ensamble)]?.uph?"BOM":""}"></div>
        <div class="fld"><label for="pe-turno">Turno</label><select id="pe-turno" ${p.fijo?'disabled title="Un turno de un ensamble fijo no cambia de turno ni de línea"':""}>${Object.keys(c.turnos).map(t=>`<option ${p.turno===t?"selected":""}>${t}</option>`).join("")}</select></div>
        <div class="fld"><label for="pe-linea">Línea</label>${lineField("pe-linea",p.linea)}</div>
      </div>
      <div class="err" id="pe-err"></div>
      <div class="row" style="justify-content:flex-end"><button class="btn pri">${req?"Enviar a aprobación":"Guardar cambios"}</button></div>
    </form></div></div>`;
  const close=()=>root.innerHTML="";
  document.getElementById("pe-x").onclick=close;
  if(p.fijo){ const l=document.getElementById("pe-linea"); l.disabled=true; }
  document.getElementById("f-pe").onsubmit=async e=>{e.preventDefault();
    const nv={wo:normWO(ffv("pe-wo")),cantidad:Number(ffv("pe-cant")),uph:Number(ffv("pe-uph"))||null,turno:p.fijo?p.turno:ffv("pe-turno"),linea:p.fijo?p.linea:ffv("pe-linea")};
    const cambios={}; Object.keys(nv).forEach(k=>{ if((p[k]??null)!==nv[k]) cambios[k]=nv[k]; });
    if(!Object.keys(cambios).length) return close();
    if(!validWO(nv.wo)) return document.getElementById("pe-err").textContent="Captura la WO del ensamble (letras y números, p. ej. CTI002647).";
    if(!planUph(Object.assign({},p,nv))) return document.getElementById("pe-err").textContent=`Captura el UPH de ${p.ensamble}.`;
    const req=needsApproval(p,Object.assign({},p,nv));
    const next=req?Object.assign({},p,{pendiente:solicitud("cambio",{cambios})})
      :Object.assign({},p,cambios,{historial:[...(p.historial||[]),histEntry("cambio",{cambios})]});
    if(await safeWrite(()=>Store.set("plan",p._id,next))){ close(); toast(req?"Cambio enviado a aprobación de Gerencia.":"Plan actualizado."); }
  };
}

// Flujo del plan: lo que produce sin consumo en sus siguientes estaciones (va al almacén) y de dónde recibe subensambles.
function flujoPlanTag(p){
  const {prod,cons}=flujoDePlan(p), out=[], st='style="font-family:var(--f-body);white-space:normal"';
  if(prod){
    const dest=[...new Set(prod.asign.map(a=>a.d.c.linea))];
    if(!prod.asignado) out.push(`<span class="pill p-warn" ${st} title="Sin plan que lo consuma hasta ${esc(fmtFechaHora(prod.horizonte))} (fin del turno siguiente)">Sin consumo en las siguientes estaciones: ${fmtN(prod.excedente)} pzs → almacén</span>`);
    else{
      out.push(`<span class="pill p-acc" ${st}>Pasa a ${dest.map(esc).join(", ")}: ${fmtN(prod.asignado)} pzs</span>`);
      if(prod.excedente) out.push(`<span class="pill p-warn" ${st} title="Sin consumo planeado hasta ${esc(fmtFechaHora(prod.horizonte))}">Excedente ${fmtN(prod.excedente)} pzs → almacén</span>`);
    }
  }
  const de=[...new Set(cons.flatMap(d=>d.de.map(a=>a.p.linea)))];
  if(de.length) out.push(`<span class="small muted" ${st}>Recibe subensambles de ${de.map(esc).join(", ")}</span>`);
  return out.length?`<div class="row" style="gap:4px;margin-top:4px">${out.join("")}</div>`:"";
}

/* ---------- Ensambles fijos (sl_fijos) ----------
   Altas: quien modifica el plan; si el primer turno inicia dentro del plazo de anticipación, solo Gerencia.
   Cambios (salvo la WO) y bajas: solo Gerencia, porque cambian turnos que pueden estar dentro del plazo. */
function fijosPanel(){
  const ed=can.fijos(), ap=can.approve(), hoy=today();
  const lista=Object.values(S.fijos||{}).filter(f=>!fijoTerminado(f)).sort((a,b)=>ordenNum(a.linea+a.ensamble,b.linea+b.ensamble));
  const terminados=Object.values(S.fijos||{}).length-lista.length;
  if(!lista.length&&!ed) return "";
  const hoyDe=f=>{ const ps=activePlans(hoy).filter(p=>p.fijo===f._id); return ps.length?ps.map(p=>`${esc(p.turno)} <b>${fmtN(p.cantidad)}</b>`).join(" · "):'<span class="muted">No corre hoy</span>'; };
  const hoyTxt=lista.map(f=>activePlans(hoy).filter(p=>p.fijo===f._id).length).reduce((a,b)=>a+b,0);
  return plegable("plan-fijos","","<h3>Ensambles fijos</h3>",`<span class="muted small">${lista.length} vigente${lista.length===1?"":"s"}</span>${hoyTxt?`<span class="pill p-acc">${hoyTxt} turno${hoyTxt>1?"s":""} hoy</span>`:""}`,`<div class="pb" style="padding-bottom:0"><div class="row" style="justify-content:space-between"><span class="muted small">Corren siempre en su línea; una línea puede tener varios a la vez. En cada turno elegido se planean UPH × horas libres (descontando los planes normales de la línea), o el turno completo si la línea está marcada «Varios ensambles a la vez»</span>${ed?'<button class="btn pri" id="fj-nuevo">Agregar ensamble fijo</button>':""}</div></div>
    <div class="tbl-wrap"><table><thead><tr><th>Línea</th><th>Ensamble</th><th>WO</th><th class="num">UPH</th><th>Turnos</th><th>Días</th><th>Vigencia</th><th>Hoy (pzs)</th>${ed?"<th></th>":""}</tr></thead>
    <tbody>${lista.length?lista.map(f=>{ const u=Number(f.uph)||Number(S.bom[safeId(f.ensamble)]?.uph)||0; return `<tr>
      <td><b>${esc(f.linea)}</b></td><td class="mono">${esc(f.ensamble)}${Array.isArray(f.items)&&f.items.length?`<div><span class="pill p-acc" title="Surte los componentes de la WO">WO · ${f.items.length} comp.</span></div>`:S.bom[safeId(f.ensamble)]?"":'<div><span class="pill p-bad">Falta BOM</span></div>'}</td><td class="mono">${esc(f.wo||"")}</td>
      <td class="num">${u?fmtN(u):'<span class="pill p-bad">Falta</span>'}${f.uph?"":u?'<div class="small muted">del BOM</div>':""}</td>
      <td>${(f.turnos||[]).map(esc).join(", ")}</td><td>${esc(textoDias(f.dias))}</td>
      <td class="small" style="white-space:nowrap">Desde ${esc(f.desde)}${f.hasta?`<br>hasta ${esc(f.hasta)}`:"<br>sin fin"}</td>
      <td class="small">${f.desde>hoy?`<span class="muted">Inicia ${esc(f.desde)}</span>`:hoyDe(f)}</td>
      ${ed?`<td><div class="row" style="flex-wrap:nowrap"><button class="btn ghost" data-fj-edit="${f._id}">${ap?"Editar":"Cambiar WO"}</button>${ap?`<button class="btn danger" data-fj-baja="${f._id}">Dar de baja</button>`:""}</div></td>`:""}</tr>`; }).join("")
      :`<tr><td colspan="${ed?9:8}" class="empty">No hay ensambles fijos. ${ed?"Agrega uno para que se planee solo en cada turno.":""}</td></tr>`}</tbody></table></div>
    ${terminados?`<p class="small muted" style="margin:8px 16px">${terminados} ensamble${terminados>1?"s":""} fijo${terminados>1?"s":""} ya terminado${terminados>1?"s":""} (no se muestra${terminados>1?"n":""}).</p>`:""}`,'style="margin-bottom:16px"');
}
function bindFijos(app){
  const nuevo=document.getElementById("fj-nuevo"); if(nuevo) nuevo.onclick=()=>openFijo(null);
  app.querySelectorAll("[data-fj-edit]").forEach(b=>b.onclick=()=>openFijo(S.fijos[b.dataset.fjEdit]));
  app.querySelectorAll("[data-fj-baja]").forEach(b=>b.onclick=()=>bajaFijo(S.fijos[b.dataset.fjBaja]));
}
// Primer turno de un ensamble fijo a partir de una fecha (revisa dos semanas), o null.
function primerTurnoFijo(f,desde){
  for(let i=0;i<14;i++){ const fecha=sumarDias(desde,i);
    for(const t of Object.keys(cfg().turnos)) if(fijoCorre(f,fecha,t)) return {fecha,turno:t,inicio:shiftStart(fecha,t)}; }
  return null;
}
// borrador: valores del formulario y de la WO de BAAN (al volver de «Cargar WO»).
function openFijo(f,borrador){
  const root=document.getElementById("modal-root"), c=cfg(), nuevo=!f, ap=can.approve(), soloWO=!nuevo&&!ap;
  const ens=Object.values(S.bom).map(b=>b.ensamble).sort(ordenNum);
  // Por defecto empieza el primer día cuyo turno queda fuera del plazo de anticipación.
  const limite=new Date(Date.now()+c.anticipacion*3600000), desdeDef=ap?today():sumarDias(limite.getFullYear()+"-"+String(limite.getMonth()+1).padStart(2,"0")+"-"+String(limite.getDate()).padStart(2,"0"),1);
  const v=Object.assign({},f||{ensamble:"",linea:"",uph:null,wo:"",turnos:Object.keys(c.turnos).slice(0,2),dias:[1,2,3,4,5,6],desde:desdeDef,hasta:""},borrador||{});
  const dis=soloWO?"disabled":"";
  let items=Array.isArray(v.items)?v.items:null;
  root.innerHTML=`<div class="scrim"><div class="panel modal" role="dialog" aria-modal="true" aria-labelledby="fj-t" style="width:min(640px,100%)">
    <div class="ph"><h3 id="fj-t">${nuevo?"Agregar ensamble fijo":soloWO?"Cambiar WO del ensamble fijo":"Editar ensamble fijo"}</h3><button class="btn ghost" id="fj-x">Cancelar</button></div>
    <form class="pb" id="f-fj">
      <div class="row">
        <div class="fld" style="flex:1"><label for="fj-ens">Ensamble</label><input id="fj-ens" list="dl-fj-ens" required autocomplete="off" value="${esc(v.ensamble)}" ${nuevo?"":"disabled"}><datalist id="dl-fj-ens">${ens.map(e=>`<option value="${esc(e)}">`).join("")}</datalist></div>
        <div class="fld"><label for="fj-linea">Línea</label>${lineField("fj-linea",v.linea)}</div>
      </div>
      <div class="row">
        <div class="fld"><label for="fj-wo">WO</label><div class="row" style="gap:4px;flex-wrap:nowrap"><input id="fj-wo" class="w-s" required autocomplete="off" style="text-transform:uppercase" value="${esc(v.wo||"")}" title="Una WO para todo el periodo">${can.baan()?'<button type="button" class="btn" id="fj-wo-baan" title="Trae de BAAN el ensamble y los componentes de la WO">Cargar WO</button>':""}</div></div>
        <div class="fld"><label for="fj-uph">UPH</label><input id="fj-uph" type="number" min="1" class="w-xs" value="${esc(v.uph||"")}" placeholder="BOM" ${dis}></div>
        <div class="fld"><label for="fj-desde">Desde</label><input id="fj-desde" type="date" required value="${esc(v.desde)}" ${nuevo?"":"disabled"}></div>
        <div class="fld"><label for="fj-hasta">Hasta <span class="muted">(opcional)</span></label><input id="fj-hasta" type="date" value="${esc(v.hasta||"")}" ${dis}></div>
      </div>
      <div id="fj-comp">${items?`<div class="note">Surte los <b>${items.length} componentes de la WO</b> (${[...new Set(items.map(x=>x.estacion))].map(esc).join(", ")}) en lugar del BOM. <button type="button" class="btn ghost" id="fj-sin-comp">Usar el BOM</button></div>`:""}</div>
      <div class="fld"><label>Turnos</label><div class="row" style="gap:14px">${Object.keys(c.turnos).map(t=>`<label class="small"><input type="checkbox" data-fj-turno="${t}" ${(v.turnos||[]).includes(t)?"checked":""} ${dis}> ${t} <span class="muted">${esc(c.turnos[t].inicio)}–${esc(c.turnos[t].fin)}</span></label>`).join("")}</div></div>
      <div class="fld"><label>Días</label><div class="row" style="gap:12px">${[1,2,3,4,5,6,0].map(d=>`<label class="small"><input type="checkbox" data-fj-dia="${d}" ${(v.dias||[]).includes(d)?"checked":""} ${dis}> ${DIAS_SEM[d]}</label>`).join("")}</div></div>
      <p class="small muted" style="margin:0">En cada turno elegido se planean UPH × horas libres del turno: si ese turno la línea tiene otros planes, se descuenta su tiempo. Un turno se puede editar o marcar como «No corre» en la tabla del plan.${ap?"":` Sin permiso de aprobación, el primer turno debe iniciar con al menos ${fmtHoras(c.anticipacion)} de anticipación.`}</p>
      <div class="err" id="fj-err"></div>
      <div class="row" style="justify-content:flex-end"><button class="btn pri">${nuevo?"Agregar":"Guardar"}</button></div>
    </form></div></div>`;
  const close=()=>root.innerHTML="", err=m=>{ document.getElementById("fj-err").textContent=m; };
  document.getElementById("fj-x").onclick=close;
  if(!nuevo&&!ap) document.getElementById("fj-linea").disabled=true;
  // Lo capturado en el formulario, para volver a él después de consultar la WO.
  const leer=()=>{ const marc=sel=>[...root.querySelectorAll(sel)].filter(x=>x.checked);
    return {ensamble:ffv("fj-ens"),linea:ffv("fj-linea"),wo:normWO(ffv("fj-wo")),uph:Number(ffv("fj-uph"))||null,turnos:marc("[data-fj-turno]").map(x=>x.dataset.fjTurno),
      dias:marc("[data-fj-dia]").map(x=>Number(x.dataset.fjDia)),desde:ffv("fj-desde"),hasta:ffv("fj-hasta")||"",items,baanWo:v.baanWo}; };
  const sinComp=document.getElementById("fj-sin-comp"); if(sinComp) sinComp.onclick=()=>{ items=null; document.getElementById("fj-comp").innerHTML='<p class="small muted" style="margin:0">Surtirá el BOM del ensamble.</p>'; };
  const woBtn=document.getElementById("fj-wo-baan");
  if(woBtn) woBtn.onclick=()=>{ const d=leer();
    if(!validWO(d.wo)) return err("Escribe la WO.");
    if(!d.linea) return err("Elige la línea.");
    woDialog({wo:d.wo,linea:d.linea,titulo:"Ensamble fijo por WO",subtitulo:`línea <b>${esc(d.linea)}</b>`,uphDef:d.uph,boton:"Usar en el ensamble fijo",
      onCancelar:()=>openFijo(f,d),
      onListo:async({ens,qrdr,qdlv,items:its,uph})=>{
        if(!nuevo&&ens!==f.ensamble){ toast(`La WO ${d.wo} es de ${ens}; este ensamble fijo es ${f.ensamble}.`); return false; }
        if(!await safeWrite(()=>recordarWo(d.wo,ens,qrdr,qdlv,its,uph))) return false;
        openFijo(f,Object.assign(d,{ensamble:ens,uph:uph||d.uph,items:its,baanWo:{qrdr,qdlv,actualizado:Date.now()}})); return true; }}); };
  document.getElementById("f-fj").onsubmit=async e=>{ e.preventDefault(); err("");
    const marcados=sel=>[...root.querySelectorAll(sel)].filter(x=>x.checked);
    const d={ensamble:nuevo?ffv("fj-ens"):f.ensamble,linea:ffv("fj-linea"),wo:normWO(ffv("fj-wo")),uph:Number(ffv("fj-uph"))||null,
      turnos:marcados("[data-fj-turno]").map(x=>x.dataset.fjTurno),dias:marcados("[data-fj-dia]").map(x=>Number(x.dataset.fjDia)),
      desde:nuevo?ffv("fj-desde"):f.desde,hasta:ffv("fj-hasta")||null};
    // Componentes de la WO (si se cargó de BAAN); sin ellos, el fijo surte el BOM del ensamble.
    if(items){ d.items=items; d.baanWo=v.baanWo||null; } else { d.items=null; }
    if(!d.ensamble||!d.linea) return err("Elige el ensamble y la línea.");
    if(!validWO(d.wo)) return err("Captura la WO (letras y números, p. ej. CTI002647).");
    if(!d.items&&!S.bom[safeId(d.ensamble)]) return err(`${d.ensamble} no tiene BOM: carga la WO de BAAN para traer sus componentes.`);
    if(!(d.uph||Number(S.bom[safeId(d.ensamble)]?.uph))) return err(`Captura el UPH de ${d.ensamble}: con él se calcula la cantidad de cada turno.`);
    if(!d.turnos.length) return err("Elige al menos un turno.");
    if(!d.dias.length) return err("Elige al menos un día.");
    if(d.hasta&&d.hasta<d.desde) return err("«Hasta» no puede ser antes de «Desde».");
    // Un solo ensamble fijo por línea, turno y día en el mismo periodo.
    // Una línea puede tener varios ensambles fijos a la vez; solo se bloquea el mismo ensamble repetido en la línea.
    const choca=Object.values(S.fijos||{}).find(x=>x._id!==f?._id&&x.activo!==false&&!fijoTerminado(x)&&x.linea===d.linea&&x.ensamble===d.ensamble&&x.turnos.some(t=>d.turnos.includes(t))&&x.dias.some(y=>d.dias.includes(y))
      &&x.desde<=(d.hasta||"9999-12-31")&&(x.hasta||"9999-12-31")>=d.desde);
    if(choca) return err(`${d.ensamble} ya es ensamble fijo en ${d.linea} en ${choca.turnos.filter(t=>d.turnos.includes(t)).join(", ")} esos días. Edítalo en lugar de agregarlo otra vez.`);
    if(nuevo&&!ap){ const pt=primerTurnoFijo(d,d.desde);
      if(pt&&pt.inicio<new Date(Date.now()+c.anticipacion*3600000)) return err(`El primer turno (${pt.fecha} ${pt.turno}) inicia en menos de ${fmtHoras(c.anticipacion)}. Elige una fecha posterior o pide a Gerencia que lo agregue.`); }
    const id=f?._id||newId();
    const datos=nuevo?Object.assign(d,{activo:true,creado:Date.now(),por:S.me.gafete,porNombre:S.me.nombre,historial:[histEntry("alta")]})
      :Object.assign({},f,soloWO?{wo:d.wo,items:d.items,baanWo:d.baanWo}:d,{historial:[...(f.historial||[]),histEntry("cambio")]});
    const btn=e.submitter||e.target.querySelector(".btn.pri"); btn.disabled=true;
    if(await safeWrite(()=>Store.set("fijos",id,datos))){ close(); toast(nuevo?`Ensamble fijo agregado: ${d.ensamble} en ${d.linea}.`:"Ensamble fijo actualizado."); } else btn.disabled=false;
  };
}
// Baja de un ensamble fijo:
// - Eliminar: si ninguno de sus turnos tiene surtidos registrados, se borra con sus turnos guardados.
// - Retirar ahora: ya no corre ningún turno que no haya empezado (los que ya empezaron conservan sus surtidos).
// - Último día: corre hasta esa fecha (hoy o después si ya empezó).
// En los tres casos se borran sus turnos guardados (editados u omitidos) que aún no inician.
async function bajaFijo(f){
  const root=document.getElementById("modal-root"), hoy=today(), empezo=f.desde<=hoy, min=empezo?hoy:f.desde;
  root.innerHTML=`<div class="scrim"><div class="panel modal" role="dialog" aria-modal="true"><div class="pb muted">Revisando surtidos del ensamble fijo…</div></div></div>`;
  // ¿Tiene surtidos registrados en alguno de sus turnos? (ids "fijo__<id>__…")
  let conSurtidos=null;
  if(Store.local){ try{ conSurtidos=Object.keys(await Store.fetchRange("surtidos","planId","fijo__"+f._id+"__","fijo__"+f._id+"__~")).length>0; }catch(e){ conSurtidos=null; } }
  else try{ const {data,error}=await Store.sb.from("sl_surtidos").select("id").gte("data->>planId","fijo__"+f._id+"__").lte("data->>planId","fijo__"+f._id+"__~").limit(1);
    if(error) throw error; conSurtidos=data.length>0; }catch(e){ conSurtidos=null; }
  const puedeEliminar=conSurtidos===false, def=puedeEliminar?"eliminar":"ahora";
  root.innerHTML=`<div class="scrim"><div class="panel modal" role="dialog" aria-modal="true" aria-labelledby="fb-t">
    <div class="ph"><h3 id="fb-t">Dar de baja ensamble fijo</h3><button class="btn ghost" id="fb-x">Cancelar</button></div>
    <form class="pb" id="f-fb">
      <div class="note"><b class="mono">${esc(f.ensamble)}</b> en <b>${esc(f.linea)}</b> · ${esc((f.turnos||[]).join(", "))} · ${esc(textoDias(f.dias))} · desde ${esc(f.desde)}</div>
      ${puedeEliminar?`<label class="small fb-op"><input type="radio" name="fb-op" value="eliminar" ${def==="eliminar"?"checked":""}> <b>Eliminarlo</b> — no tiene surtidos registrados; desaparece del plan.</label>`:""}
      <label class="small fb-op"><input type="radio" name="fb-op" value="ahora" ${def==="ahora"?"checked":""}> <b>Retirarlo ahora</b> — ya no corre ningún turno que no haya empezado (tampoco los de más tarde hoy).${conSurtidos?" Los turnos que ya corrieron conservan sus surtidos.":""}</label>
      <label class="small fb-op"><input type="radio" name="fb-op" value="fecha"> <b>Último día que corre:</b> <input id="fb-h" type="date" value="${esc(min)}" min="${esc(min)}" style="margin-left:6px"></label>
      <div class="err" id="fb-err"></div>
      <div class="row" style="justify-content:flex-end"><button class="btn danger">Dar de baja</button></div>
    </form></div></div>`;
  const close=()=>root.innerHTML="";
  document.getElementById("fb-x").onclick=close;
  document.getElementById("fb-h").onfocus=()=>{ root.querySelector('[name="fb-op"][value="fecha"]').checked=true; };
  document.getElementById("f-fb").onsubmit=async e=>{ e.preventDefault();
    const op=root.querySelector('[name="fb-op"]:checked')?.value, ahora=Date.now(), err=m=>{ document.getElementById("fb-err").textContent=m; };
    let hasta=hoy;
    if(op==="fecha"){ hasta=ffv("fb-h"); if(!hasta||hasta<min) return err(`El último día no puede ser antes del ${min}.`); }
    // Turnos guardados que ya no van a correr y aún no inician.
    const sobran=Object.values(S.plan).filter(p=>p.fijo===f._id&&!p.inicioReal&&shiftStart(p.fecha,p.turno).getTime()>ahora&&(op!=="fecha"||p.fecha>hasta)).map(p=>p._id);
    const todos=Object.values(S.plan).filter(p=>p.fijo===f._id).map(p=>p._id);
    const btn=e.submitter||e.target.querySelector(".btn.danger"); btn.disabled=true;
    const ok=await safeWrite(async()=>{
      if(op==="eliminar"){ if(todos.length) await Store.delMany("plan",todos); await Store.del("fijos",f._id); return; }
      if(sobran.length) await Store.delMany("plan",sobran);
      const cambio=op==="ahora"?{hasta,retiradoTs:ahora}:{hasta};
      await Store.set("fijos",f._id,Object.assign({},f,cambio,{historial:[...(f.historial||[]),histEntry(op==="ahora"?"retiró":"baja",cambio)]})); });
    if(!ok){ btn.disabled=false; return; }
    close(); toast(op==="eliminar"?`Ensamble fijo ${f.ensamble} eliminado.`:op==="ahora"?`${f.ensamble} retirado: ya no corre en ${f.linea}.`:`${f.ensamble} corre hasta el ${hasta}.`);
  };
}

// Datos de la WO en BAAN (si ya se trajeron): orden, entregado y lo que falta por correr; avisa si el plan pide más.
function woInfo(p){
  const w=woBaan(p.wo); if(!w) return "";
  const d=porCorrer(w), mas=!p.omitido&&Number(p.cantidad)>d;
  return `<div class="small" style="font-family:var(--f-body);white-space:nowrap" title="BAAN al ${esc(fmtCuando(w.actualizado))}${w.item&&w.item!==p.ensamble?` · ensamble en BAAN: ${esc(w.item)}`:""}">
    <span class="muted">BAAN ${fmtN(w.qrdr)} · entregado ${fmtN(w.qdlv)} ·</span> por correr <b>${fmtN(d)}</b></div>
    ${mas?`<span class="pill p-warn" title="La cantidad del plan es mayor que lo que falta por correr de la WO">Plan &gt; por correr</span>`:""}
    ${w.item&&w.item!==p.ensamble?'<span class="pill p-warn" title="El ensamble de la WO en BAAN es otro">Otro ensamble en BAAN</span>':""}`;
}

/* ---------- Plan por WO (escritorio) ----------
   La WO trae de BAAN el ensamble (HEADER_ITEM), la cantidad de la orden y lo ya construido, y cada componente con su
   cantidad requerida para toda la orden (T$QUNE). Por unidad = requerida ÷ orden; lo que falta por surtir de cada
   componente = requerida − construido × por unidad. El plan guarda sus componentes (items) con la estación y el máximo
   en estación (capacidad: cada surtido llena hasta ahí y se repone en el punto de reorden); estación y máximo se
   recuerdan en el BOM del ensamble para la próxima WO. */
// Ventana común de una WO de BAAN (plan por WO y ensamble fijo por WO): trae el ensamble y sus componentes, y pide
// estación y máximo en estación de cada uno (prellenados del BOM). conCantidad: además cantidad a planear y UPH.
// onListo({ens,qrdr,qdlv,items,cantidad,uph}) guarda y regresa true si todo salió bien.
async function woDialog({wo,linea,titulo,subtitulo="",conCantidad=false,uphDef="",boton="Guardar",onListo,onCancelar}){
  const root=document.getElementById("modal-root"), cancelar=()=>{ root.innerHTML=""; if(onCancelar) onCancelar(); };
  root.innerHTML=`<div class="scrim"><div class="panel modal"><div class="pb muted">Consultando la WO ${esc(wo)} en BAAN…</div></div></div>`;
  const r=await sqlEscritorio().woComp(wo);
  if(!r.ok){ cancelar(); return toast("BAAN: "+r.error); }
  if(!r.filas.length){ cancelar(); return toast(`La WO ${wo} no tiene componentes en BAAN.`); }
  const t=v=>String(v??"").trim(), f0=r.filas[0];
  const ens=t(f0.HEADER_ITEM), qrdr=Number(f0.QTY_ORDEN)||0, qdlv=Number(f0.QTY_CONSTRUIDA)||0, delta=Math.max(0,qrdr-qdlv);
  const comp={}; r.filas.forEach(x=>{ const np=t(x.COMPONENT_ITEM); if(!np) return; comp[np]=(comp[np]||0)+(Number(x.QTY_REQUERIDA)||0); });
  const bom=S.bom[safeId(ens)], previo=np=>(bom?.items||[]).find(it=>it.np===np)||Object.values(S.bom).flatMap(b=>b.items||[]).find(it=>it.np===np)||null;
  const filas=Object.entries(comp).sort((a,b)=>ordenNum(a[0],b[0])).map(([np,req])=>{ const pv=previo(np), qpu=qrdr?req/qrdr:0;
    return {np,req,qpu,falta:Math.max(0,Math.ceil(req-qdlv*qpu)),est:pv?.estacion||"",max:pv?.empaque||"",desc:pv?.desc||"",sub:esEnsamble(np)}; });
  const ests=estacionesCat(linea).length?estacionesCat(linea):estacionesCat();
  const uph0=Number(uphDef)||Number(bom?.uph)||"";
  const estSel=(i,v)=>ests.length?`<select data-wo-est="${i}"><option value="">Elige…</option>${[...new Set([...ests,v].filter(Boolean))].map(e=>`<option ${e===v?"selected":""}>${esc(e)}</option>`).join("")}</select>`:`<input data-wo-est="${i}" value="${esc(v)}" class="w-xs">`;
  root.innerHTML=`<div class="scrim"><div class="panel modal" role="dialog" aria-modal="true" aria-labelledby="pw-t" style="width:min(1000px,100%)">
    <div class="ph"><div><h3 id="pw-t">${esc(titulo)} · <span class="mono">${esc(wo)}</span></h3><span class="muted small">${subtitulo}</span></div><button class="btn ghost" id="pw-x">Cancelar</button></div>
    <div class="pb">
      <div class="note"><b class="mono">${esc(ens)}</b> · orden <b>${fmtN(qrdr)}</b> · construido <b>${fmtN(qdlv)}</b> · por correr <b>${fmtN(delta)}</b></div>
      <div class="row">${conCantidad?`<div class="fld"><label for="pw-cant">Cantidad a planear</label><input id="pw-cant" type="number" min="1" class="w-s" value="${delta||""}"></div>`:""}
        <div class="fld"><label for="pw-uph">UPH</label><input id="pw-uph" type="number" min="1" class="w-xs" value="${esc(uph0)}"></div>
        <span class="small muted" style="align-self:flex-end">${conCantidad?"Lo que falta por surtir sale de requerida − construido × por unidad; con otra cantidad se recalcula.":"En cada turno el ensamble fijo surte estos componentes con su cantidad por unidad."}</span></div>
      <div class="tbl-wrap" style="max-height:50vh"><table class="bb-tabla"><thead><tr><th></th><th>Componente</th><th class="num">Requerida WO</th><th class="num">Por unidad</th><th class="num">Falta surtir</th><th>Estación</th><th class="num" title="Capacidad de la estación: cada surtido llena hasta aquí">Máximo en estación</th></tr></thead>
      <tbody>${filas.map((x,i)=>`<tr><td><input type="checkbox" data-wo-inc="${i}" checked aria-label="Incluir ${esc(x.np)}"></td>
        <td class="mono">${esc(x.np)}${x.sub?' <span class="pill p-acc" title="Tiene BOM en la app: se produce en otra línea">Subensamble</span>':""}${x.desc?`<div class="small muted" style="font-family:var(--f-body)">${esc(x.desc)}</div>`:""}</td>
        <td class="num">${fmtN(x.req,2)}</td><td class="num">${fmtN(x.qpu,4)}</td><td class="num" data-wo-falta="${i}">${fmtN(x.falta)}</td>
        <td>${estSel(i,x.est)}</td><td class="num"><input type="number" min="1" data-wo-max="${i}" value="${esc(x.max)}" class="w-xs" placeholder="—"></td></tr>`).join("")}</tbody></table></div>
      <p class="small muted">La estación y el máximo no vienen de BAAN: se toman del BOM del ensamble y lo que captures aquí se guarda para la próxima WO. Sin máximo, la estación guarda 1 h de consumo.</p>
      <div class="err" id="pw-err"></div>
      <div class="row" style="justify-content:flex-end"><button class="btn pri" id="pw-ok">${esc(boton)}</button></div>
    </div></div></div>`;
  const err=m=>{ document.getElementById("pw-err").textContent=m; };
  document.getElementById("pw-x").onclick=cancelar;
  const cantEl=document.getElementById("pw-cant");
  if(cantEl) cantEl.oninput=()=>{ const c=Number(cantEl.value)||0; filas.forEach((x,i)=>{ const el=root.querySelector(`[data-wo-falta="${i}"]`); if(el) el.textContent=fmtN(c===delta?x.falta:Math.ceil(c*x.qpu)); }); };
  document.getElementById("pw-ok").onclick=async e=>{
    const cantidad=cantEl?Math.round(Number(cantEl.value)):null, uph=Number(document.getElementById("pw-uph").value)||null, v=(a,i)=>root.querySelector(`[${a}="${i}"]`);
    if(cantEl&&!(cantidad>0)) return err("Captura la cantidad a planear.");
    if(!uph&&!Number(bom?.uph)) return err(`Captura el UPH de ${ens}: con él se calcula cuándo surtir.`);
    const items=[], sinEst=[];
    filas.forEach((x,i)=>{ if(!v("data-wo-inc",i).checked) return; const est=String(v("data-wo-est",i).value||"").trim(), max=Number(v("data-wo-max",i).value)||null;
      if(!est) sinEst.push(x.np); items.push({np:x.np,desc:x.desc,estacion:est,qtyPer:x.qpu||1,empaque:max}); });
    if(!items.length) return err("Marca al menos un componente.");
    if(sinEst.length) return err(`Asigna estación a ${sinEst.length} componente${sinEst.length>1?"s":""}: ${sinEst.slice(0,6).join(", ")}${sinEst.length>6?"…":""}.`);
    e.target.disabled=true;
    if(!await onListo({ens,qrdr,qdlv,items,cantidad,uph})) e.target.disabled=false;
  };
}
// Guarda los datos de la WO (para la tabla del plan) y recuerda estación y máximo en el BOM del ensamble.
async function recordarWo(wo,ens,qrdr,qdlv,items,uph){
  await Store.set("baan","wo__"+safeId(wo),{pdno:wo,item:ens,qrdr,qdlv,actualizado:Date.now(),por:S.me?.nombre||""});
  if(!can.editBom()) return;
  const bom=S.bom[safeId(ens)], b=Object.assign({ensamble:ens,uph:null,items:[]},bom?JSON.parse(JSON.stringify(bom)):{});
  items.forEach(it=>{ const k=b.items.findIndex(x=>x.np===it.np); if(k>=0) Object.assign(b.items[k],{estacion:it.estacion,empaque:it.empaque,qtyPer:it.qtyPer}); else b.items.push(Object.assign({},it)); });
  if(uph&&!b.uph) b.uph=uph; await Store.set("bom",safeId(ens),b);
}
// Plan por WO. Con varias WO (separadas por coma o espacio) se cargan una por una y quedan en fila: cada una entra
// sola al terminar la anterior.
function openPlanWo(){
  const f=S.sel.formPlan||{}, lista=String(f["p-wo"]||"").toUpperCase().split(/[\s,;]+/).map(normWO).filter(Boolean);
  if(!lista.length) return toast("Escribe la WO.");
  const malas=lista.filter(w=>!validWO(w)); if(malas.length) return toast("WO no válida: "+malas.join(", "));
  if(new Set(lista).size<lista.length) return toast("Hay una WO repetida.");
  if(!f["p-linea"]) return toast("Elige la línea.");
  const cargar=(i,anterior,postedas)=>{
    if(i>=lista.length){ S.sel.formPlan=null; render(); if(postedas.length>1) toast(`${postedas.length} WO en fila en ${f["p-linea"]}: ${postedas.join(" → ")}.`); return; }
    const wo=lista[i];
    woDialog({wo,linea:f["p-linea"],titulo:lista.length>1?`WO ${i+1} de ${lista.length}`:"Plan por WO",
      subtitulo:`${esc(f["p-fecha"]||S.sel.fecha)} · ${esc(f["p-turno"]||"")} · línea <b>${esc(f["p-linea"])}</b>${anterior?` · entra al terminar <b class="mono">${esc(anterior.wo)}</b>`:""}`,
      conCantidad:true,uphDef:f["p-uph"],boton:i<lista.length-1?"Postear y seguir":"Postear plan",
      onCancelar:()=>{ if(postedas.length) toast(`Se postearon ${postedas.length} de ${lista.length} WO.`); },
      onListo:async({ens,qrdr,qdlv,items,cantidad,uph})=>{
        const id=newId();
        const p={fecha:f["p-fecha"]||S.sel.fecha,turno:f["p-turno"]||Object.keys(cfg().turnos)[0],linea:f["p-linea"],ensamble:ens,wo,cantidad,uph,items,
          baanWo:{qrdr,qdlv,actualizado:Date.now()},arranque:"manual",creado:Date.now(),por:S.me.gafete};
        if(anterior) p.despuesDe=anterior.id;
        const req=needsApproval(p); if(req) p.pendiente=solicitud("alta");
        p.historial=[histEntry(req?"solicitó alta":"alta",{origen:"WO de BAAN"+(anterior?", después de "+anterior.wo:"")})];
        const ok=await safeWrite(async()=>{ await Store.set("plan",id,p); await recordarWo(wo,ens,qrdr,qdlv,items,uph); });
        if(!ok) return false;
        S.plan[id]=Object.assign({_id:id},p); S.sel.fecha=p.fecha; document.getElementById("modal-root").innerHTML="";
        toast(req?`Enviado a aprobación de Gerencia: ${ens} (WO ${wo}).`:`Posteado: ${ens} (WO ${wo}), ${fmtN(cantidad)} pzs.`);
        cargar(i+1,{id,wo},[...postedas,wo]); return true; }});
  };
  cargar(0,null,[]);
}

// Resumen de la tabla del plan para su encabezado plegable: cuántos planes, cuántos hoy y cuántos pendientes.
function resumenPlan(rows){
  const hoy=today(), deHoy=rows.filter(p=>p.fecha===hoy&&!p.omitido).length, pend=rows.filter(p=>p.pendiente).length;
  return `<span class="muted small">${rows.length} plan${rows.length===1?"":"es"}</span>${deHoy?`<span class="pill p-acc">${deHoy} hoy</span>`:""}${pend?`<span class="pill p-warn">${pend} en aprobación</span>`:""}`;
}
