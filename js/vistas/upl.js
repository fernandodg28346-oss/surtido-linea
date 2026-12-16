/* ===================== UPL monitor (escritorio) =====================
   Consulta en BAAN los UPL (sl: escritorio/sql.js, consultaUpl) y los muestra con semáforo por antigüedad desde su última
   actualización, gráficas por estatus, por línea y por antigüedad, filtros (estatus con selección múltiple, línea,
   búsqueda) y actualización automática cada N minutos mientras la pantalla está abierta. Los datos no se guardan:
   cada equipo consulta al abrir la pantalla y en cada actualización. */
const UPL_ESTATUS={10:"New",20:"UPL Printed",30:"Cancelled",32:"TB Released",34:"TB Verified",50:"TB Confirmed",52:"TB Received",54:"TB Putaway",60:"Completed"};
const estatusUpl=c=>UPL_ESTATUS[Number(c)]||"Unknown";
const UPL={datos:null,cargando:false,error:"",ultimo:0,todos:false,hayMas:false};
const UPL_INTERVALOS=[0,1,2,5,10,15,30];
const uplLocal=(k,d)=>{ try{ const v=localStorage.getItem(k); return v==null?d:JSON.parse(v); }catch(e){ return d; } };
const uplGuardar=(k,v)=>{ try{ localStorage.setItem(k,JSON.stringify(v)); }catch(e){} };
// Semáforo por horas sin actualizarse: verde < amarillo; amarillo hasta rojo; rojo desde ahí.
const uplSemaforo=()=>Object.assign({amarillo:4,rojo:24},uplLocal("sl_upl_semaforo",{}));
const colorUpl=(min,s)=>min>=s.rojo*60?"rojo":min>=s.amarillo*60?"amarillo":"verde";
const SEM_SERIES=[{key:"verde",label:"En tiempo",color:"var(--c-ok)"},{key:"amarillo",label:"Atención",color:"var(--c-late)"},{key:"rojo",label:"Atrasado",color:"var(--c-miss)"}];
function agingTxt(min){ min=Math.max(0,Math.round(Number(min)||0)); const d=Math.floor(min/1440), h=Math.floor(min%1440/60), m=min%60;
  return (d?d+" d ":"")+(d||h?h+" h ":"")+m+" min"; }
async function cargarUpl(){
  const sql=sqlEscritorio(); if(!sql||UPL.cargando) return;
  UPL.cargando=true; UPL.error=""; if(S.view==="upl") render();
  try{ const r=await sql.upl({todos:UPL.todos});
    if(!r.ok) UPL.error=r.error;
    else{ UPL.datos=r.filas.map(f=>({upl:String(f.UPL_ID??"").trim(),linea:String(f.LINEA??"").trim(),item:String(f.ITEM??"").trim(),usuario:String(f.USUARIO??"").trim(),
        act:String(f.LAST_UPDATE_DATE??"").replace("T"," ").slice(0,16),min:Number(f.AGING_MINUTOS)||0,codigo:Number(f.STATUS),estatus:estatusUpl(f.STATUS),
        de:String(f.WH_FROM??"").trim(),a:String(f.WH_TO??"").trim(),req:Number(f.QTY_REQUERIDA)||0,sur:Number(f.QTY_SURTIDA)||0})).map(x=>Object.assign(x,{pend:Math.max(0,x.req-x.sur)})); UPL.hayMas=!!r.hayMas; }
  }catch(e){ UPL.error=e.message||String(e); }
  UPL.cargando=false; UPL.ultimo=Date.now(); if(S.view==="upl") render();
}
function viewUpl(app){
  const sql=sqlEscritorio(), sem=uplSemaforo(), intervalo=uplLocal("sl_upl_intervalo",5);
  if(!sql){ app.innerHTML=`<div class="view-head"><div><h2>UPL monitor</h2></div></div><div class="panel empty">El monitor de UPL consulta BAAN y solo funciona en la versión de escritorio.</div>`; return; }
  if(!UPL.datos&&!UPL.cargando&&!UPL.error){ cargarUpl(); }
  const todos=UPL.datos||[], estatusHay=[...new Set(todos.map(x=>x.estatus))].sort((a,b)=>Object.values(UPL_ESTATUS).indexOf(a)-Object.values(UPL_ESTATUS).indexOf(b));
  const elegidos=uplLocal("sl_upl_estatus",null), sel=elegidos?estatusHay.filter(e=>elegidos.includes(e)):estatusHay;
  const f=S.sel.upl=S.sel.upl||{linea:"",q:""};
  // Almacén de origen y de destino: selección múltiple. Se guardan los desmarcados: un almacén nuevo aparece incluido.
  const whDe=[...new Set(todos.map(x=>x.de).filter(Boolean))].sort(ordenNum), whA=[...new Set(todos.map(x=>x.a).filter(Boolean))].sort(ordenNum);
  const noDe=uplLocal("sl_upl_no_de",[]), noA=uplLocal("sl_upl_no_a",[]);
  const selDe=whDe.filter(w=>!noDe.includes(w)), selA=whA.filter(w=>!noA.includes(w));
  const lineas=[...new Set(todos.map(x=>x.linea).filter(Boolean))].sort(ordenNum);
  const q=f.q.trim().toUpperCase();
  const vis=todos.filter(x=>sel.includes(x.estatus)&&(!x.de||selDe.includes(x.de))&&(!x.a||selA.includes(x.a))&&(!q||x.upl.toUpperCase().includes(q)||x.item.toUpperCase().includes(q)||x.usuario.toUpperCase().includes(q)))
    .map(x=>Object.assign(x,{color:colorUpl(x.min,sem)})).sort((a,b)=>b.min-a.min);
  const cuenta=k=>vis.filter(x=>x.color===k).length, viejo=vis[0];
  const grupo=(clave,orden)=>{ const g={}; vis.forEach(x=>{ const k=clave(x); const o=g[k]=g[k]||{label:k,verde:0,amarillo:0,rojo:0}; o[x.color]++; }); return Object.values(g).sort(orden); };
  const porEstatus=grupo(x=>x.estatus,(a,b)=>Object.values(UPL_ESTATUS).indexOf(a.label)-Object.values(UPL_ESTATUS).indexOf(b.label));
  const porLinea=grupo(x=>x.linea||"(sin línea)",(a,b)=>(b.verde+b.amarillo+b.rojo)-(a.verde+a.amarillo+a.rojo)).slice(0,15);
  const RANGOS=[["< 1 h",60],["1–4 h",240],["4–8 h",480],["8–24 h",1440],["1–3 d",4320],["> 3 d",Infinity]];
  const porEdad=RANGOS.map(([label,hasta],i)=>{ const desde=i?RANGOS[i-1][1]:0, o={label,verde:0,amarillo:0,rojo:0}; vis.filter(x=>x.min>=desde&&x.min<hasta).forEach(x=>o[x.color]++); return o; });
  const falta=intervalo&&UPL.ultimo?Math.max(0,UPL.ultimo+intervalo*60000-Date.now()):0;
  const dot=c=>`<span class="sem sem-${c}" title="${c==="verde"?"En tiempo":c==="amarillo"?"Atención":"Atrasado"}"></span>`;
  app.innerHTML=`
  <div class="view-head"><div><h2>UPL monitor</h2><p>UPL de BAAN con su antigüedad desde la última actualización. Semáforo: <b>verde</b> menos de ${fmtN(sem.amarillo)} h, <b>amarillo</b> de ${fmtN(sem.amarillo)} a ${fmtN(sem.rojo)} h, <b>rojo</b> ${fmtN(sem.rojo)} h o más.</p></div>
    <div class="row upl-timer"><label class="small" for="upl-int">Actualizar cada</label><select id="upl-int">${UPL_INTERVALOS.map(m=>`<option value="${m}" ${m===intervalo?"selected":""}>${m?m+" min":"Apagado"}</option>`).join("")}</select>
      <span class="small muted" id="upl-cuenta">${UPL.cargando?"Consultando BAAN…":intervalo&&UPL.ultimo?"Próxima en "+mmss(falta):""}</span>
      <button class="btn" id="upl-xls" ${vis.length?"":"disabled"}>Descargar Excel</button>
      <button class="btn pri" id="upl-ya" ${UPL.cargando?"disabled":""}>${UPL.cargando?"Consultando…":"Actualizar ahora"}</button></div></div>
  <div class="filters">
    <div class="fld" style="flex:1 1 100%"><label>Estatus</label><div class="upl-chips">${estatusHay.map(e=>`<label class="upl-chip ${sel.includes(e)?"on":""}"><input type="checkbox" data-upl-est="${esc(e)}" ${sel.includes(e)?"checked":""}> ${esc(e)} <b>${todos.filter(x=>x.estatus===e).length}</b></label>`).join("")||'<span class="muted small">—</span>'}
      ${estatusHay.length?`<button class="btn ghost" id="upl-est-todos">Todos</button><button class="btn ghost" id="upl-est-ninguno">Ninguno</button>`:""}</div></div>
    ${dropUpl("WH inicial (origen)","de",whDe,selDe,w=>todos.filter(x=>x.de===w).length)}
    ${dropUpl("WH destino","a",whA,selA,w=>todos.filter(x=>x.a===w).length)}
    <div class="fld"><label for="upl-q">Buscar UPL, item o usuario</label><input id="upl-q" value="${esc(f.q)}" autocomplete="off"></div>
    <div class="fld"><label>Semáforo (horas)</label><div class="row" style="gap:4px;flex-wrap:nowrap"><input type="number" min="0" step="0.5" id="upl-am" value="${sem.amarillo}" class="w-xs" title="Amarillo desde"><input type="number" min="0" step="0.5" id="upl-ro" value="${sem.rojo}" class="w-xs" title="Rojo desde"></div></div>
    <label class="small" style="align-self:flex-end"><input type="checkbox" id="upl-todos" ${UPL.todos?"checked":""}> Incluir completados y cancelados</label>
    <span class="muted small" style="margin-left:auto;align-self:flex-end">${UPL.ultimo?"Consultado "+fmtT(new Date(UPL.ultimo)):""}</span>
  </div>
  ${UPL.error?`<div class="note" style="margin-bottom:16px;border-color:var(--bad);color:var(--bad)">BAAN: ${esc(UPL.error)}</div>`:""}
  ${UPL.hayMas?`<div class="note" style="margin-bottom:16px">Se muestran los primeros 20,000 UPL.</div>`:""}
  ${!UPL.datos?`<div class="panel empty">${UPL.cargando?"Consultando BAAN…":"Sin datos."}</div>`:`
  <div class="summary">
    <div><div class="lbl">UPL mostrados</div><div class="v">${fmtN(vis.length)}</div></div>
    <div><div class="lbl">${dot("rojo")} Atrasados</div><div class="v ${cuenta("rojo")?"bad":""}">${fmtN(cuenta("rojo"))}</div></div>
    <div><div class="lbl">${dot("amarillo")} Atención</div><div class="v">${fmtN(cuenta("amarillo"))}</div></div>
    <div><div class="lbl">${dot("verde")} En tiempo</div><div class="v ok">${fmtN(cuenta("verde"))}</div></div>
  </div>
  ${viejo?`<div class="note" style="margin-bottom:16px">Más antiguo: <b class="mono">${esc(viejo.upl)}</b> · ${esc(viejo.linea)} · ${esc(viejo.estatus)} · sin actualizarse desde hace <b>${agingTxt(viejo.min)}</b></div>`:""}
  ${botonesSecciones()}
  ${plegable("upl-graficas","","<h3>Gráficas</h3>",`<span class="muted small">Por estatus, línea y antigüedad</span>`,`<div class="upl-graficas">
    <div><h4>Por estatus</h4>${barChart(porEstatus,{titulo:"UPL por estatus",series:SEM_SERIES,vacio:"Sin UPL con estos filtros.",alto:200})}</div>
    <div><h4>Por línea${lineas.length>15?" (15 con más UPL)":""}</h4>${barChart(porLinea,{titulo:"UPL por línea",series:SEM_SERIES,vacio:"Sin UPL con estos filtros.",alto:200})}</div>
    <div><h4>Por antigüedad</h4>${barChart(porEdad.filter(x=>x.verde+x.amarillo+x.rojo),{titulo:"UPL por antigüedad",series:SEM_SERIES,vacio:"Sin UPL con estos filtros.",alto:200})}</div>
  </div>`,'style="margin-bottom:16px"',true)}
  ${plegable("upl-lista","","<h3>UPL</h3>",`<span class="muted small">${fmtN(vis.length)} · más antiguos primero · ${fmtN(vis.reduce((n,x)=>n+x.pend,0))} pzs pendientes</span>${cuenta("rojo")?`<span class="pill p-bad">${cuenta("rojo")} atrasados</span>`:""}`,`<div class="tbl-wrap"><table>
    <thead><tr><th></th><th>UPL</th><th>Línea</th><th>Item</th><th>Usuario</th><th>Estatus</th><th>De</th><th>A</th><th class="num">Requerida</th><th class="num">Surtida</th><th class="num">Pendiente</th><th>Última actualización</th><th class="num">Antigüedad</th></tr></thead>
    <tbody>${vis.slice(0,500).map(x=>`<tr><td>${dot(x.color)}</td><td class="mono">${esc(x.upl)}</td><td>${esc(x.linea)}</td><td class="mono">${esc(x.item)}</td><td class="mono">${esc(x.usuario)}</td><td>${esc(x.estatus)}</td><td class="mono">${esc(x.de)}</td><td class="mono">${esc(x.a)}</td><td class="num">${fmtN(x.req)}</td><td class="num">${fmtN(x.sur)}</td><td class="num" ${x.pend?'style="font-weight:700"':""}>${fmtN(x.pend)}</td><td class="mono small">${esc(x.act)}</td><td class="num" style="white-space:nowrap">${agingTxt(x.min)}</td></tr>`).join("")||`<tr><td colspan="13" class="empty">Sin UPL con estos filtros.</td></tr>`}</tbody></table></div>
    ${vis.length>500?`<p class="small muted" style="margin:8px 16px">Se muestran 500 de ${fmtN(vis.length)}; usa los filtros para acotar.</p>`:""}`,"",true)}`}`;
  bindPlegables(app);
  const on=(id,ev,fn)=>{ const el=document.getElementById(id); if(el) el[ev]=fn; };
  on("upl-ya","onclick",()=>cargarUpl());
  // Excel con todos los UPL que pasan los filtros (no solo los 500 de la tabla).
  on("upl-xls","onclick",()=>{ const sm={verde:"En tiempo",amarillo:"Atención",rojo:"Atrasado"};
    downloadXlsx("upl_"+today()+".xlsx",[["UPL","Línea","Item","Usuario","Estatus","De","A","Requerida","Surtida","Pendiente","Última actualización","Antigüedad (min)","Antigüedad","Semáforo"],
      ...vis.map(x=>[x.upl,x.linea,x.item,x.usuario,x.estatus,x.de,x.a,x.req,x.sur,x.pend,x.act,x.min,agingTxt(x.min),sm[x.color]])]); });
  on("upl-int","onchange",e=>{ uplGuardar("sl_upl_intervalo",Number(e.target.value)); render(); });
  app.querySelectorAll("[data-upl-est]").forEach(c=>c.onchange=()=>{ uplGuardar("sl_upl_estatus",[...app.querySelectorAll("[data-upl-est]")].filter(x=>x.checked).map(x=>x.dataset.uplEst)); render(); });
  on("upl-est-todos","onclick",()=>{ uplGuardar("sl_upl_estatus",estatusHay); render(); });
  on("upl-est-ninguno","onclick",()=>{ uplGuardar("sl_upl_estatus",[]); render(); });
  // Filtros de almacén de origen y destino (listas desplegables).
  app.querySelectorAll("details.upl-drop").forEach(d=>d.addEventListener("toggle",()=>{ if(d.open){ UPL.abierto=d.dataset.drop; app.querySelectorAll("details.upl-drop").forEach(o=>{ if(o!==d) o.open=false; }); } else if(UPL.abierto===d.dataset.drop) UPL.abierto=null; }));
  [["de",whDe],["a",whA]].forEach(([k,lista])=>{
    app.querySelectorAll(`[data-upl-${k}]`).forEach(c=>c.onchange=()=>{ uplGuardar("sl_upl_no_"+k,[...app.querySelectorAll(`[data-upl-${k}]`)].filter(x=>!x.checked).map(x=>x.getAttribute("data-upl-"+k))); render(); });
    on(`upl-${k}-todos`,"onclick",()=>{ uplGuardar("sl_upl_no_"+k,[]); render(); });
    on(`upl-${k}-ninguno`,"onclick",()=>{ uplGuardar("sl_upl_no_"+k,lista); render(); }); });
  const qi=document.getElementById("upl-q"); if(qi) qi.oninput=()=>{ f.q=qi.value; const pos=qi.selectionStart; render(); const n=document.getElementById("upl-q"); n.focus(); n.setSelectionRange(pos,pos); };
  const semCambio=()=>{ const a=Number(ffv("upl-am")), r=Number(ffv("upl-ro")); if(!(a>=0&&r>a)) return toast("El rojo debe ser mayor que el amarillo."); uplGuardar("sl_upl_semaforo",{amarillo:a,rojo:r}); render(); };
  on("upl-am","onchange",semCambio); on("upl-ro","onchange",semCambio);
  on("upl-todos","onchange",e=>{ UPL.todos=e.target.checked; UPL.datos=null; cargarUpl(); });
}
const mmss=ms=>{ const s=Math.ceil(ms/1000); return Math.floor(s/60)+":"+String(s%60).padStart(2,"0"); };
// Temporizador: cuenta regresiva cada segundo y consulta al cumplirse el intervalo (solo con la pantalla abierta).
setInterval(()=>{
  if(!S.ready||S.view!=="upl"||!sqlEscritorio()) return;
  const intervalo=uplLocal("sl_upl_intervalo",5), el=document.getElementById("upl-cuenta");
  if(!intervalo||UPL.cargando||!UPL.ultimo){ return; }
  const falta=UPL.ultimo+intervalo*60000-Date.now();
  if(falta<=0) cargarUpl(); else if(el) el.textContent="Próxima en "+mmss(falta);
},1000);

// Filtro de almacén en lista desplegable: casillas de selección múltiple con Todos / Ninguno y el número de UPL de cada uno.
// Se queda abierta mientras se marcan casillas (la pantalla se redibuja) y se cierra al tocar fuera.
function dropUpl(titulo,k,lista,sel,cuenta){
  const txt=!lista.length?"—":sel.length===lista.length?"Todos":!sel.length?"Ninguno":sel.length<=2?sel.join(", "):`${sel.length} de ${lista.length}`;
  return `<div class="fld"><label>${titulo}</label><details class="upl-drop" data-drop="${k}" ${UPL.abierto===k?"open":""}><summary><span>${esc(txt)}</span></summary>
    <div class="upl-drop-panel panel">${lista.length?`<div class="row" style="gap:4px"><button type="button" class="btn ghost" id="upl-${k}-todos">Todos</button><button type="button" class="btn ghost" id="upl-${k}-ninguno">Ninguno</button></div>
      <div class="upl-drop-lista">${lista.map(w=>`<label><input type="checkbox" data-upl-${k}="${esc(w)}" ${sel.includes(w)?"checked":""}> <span class="mono">${esc(w)}</span> <b>${cuenta(w)}</b></label>`).join("")}</div>`:'<span class="muted small">Sin almacenes</span>'}</div></details></div>`;
}
document.addEventListener("click",e=>{ if(!UPL.abierto||e.target.closest(".upl-drop")) return; UPL.abierto=null; document.querySelectorAll(".upl-drop[open]").forEach(d=>d.open=false); });
