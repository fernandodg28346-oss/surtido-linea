/* ===================== BOM ===================== */
function viewBom(app){
  const ed=can.editBom();
  const list=Object.values(S.bom).sort((a,b)=>a.ensamble.localeCompare(b.ensamble));
  if(!S.sel.bom||!S.bom[S.sel.bom]) S.sel.bom=list[0]?._id||null;
  const cur=S.sel.bom?S.bom[S.sel.bom]:null;
  const del=S.sel.bomDel; [...del].forEach(id=>{ if(!S.bom[id]) del.delete(id); });
  const allSel=list.length>0&&del.size===list.length;
  // Estaciones del catálogo (se dan de alta en Líneas → Layout → Editar layout). Sin catálogo, se escriben a mano.
  const ests=estacionesCat(), conCat=ests.length>0;
  const estsProd=cur?.produce?.linea?estacionesCat(cur.produce.linea):[];
  app.innerHTML=`
  <div class="view-head"><div><h2>BOM · materiales por ensamble</h2><p>Cada NP con su estación (del catálogo de líneas y estaciones, que se da de alta en Líneas → Layout → Editar layout), cantidad por unidad y cantidad de empaque (lo que cabe en la estación). El UPH se captura en el plan de producción; aquí es opcional y solo se usa si el plan no trae uno. «Se produce en» indica la línea de un subensamble para el flujo entre procesos (también se define en Líneas → Layout → Editar layout → Flujo).</p></div>
  ${ed?`<div class="row">${can.baan()?'<button class="btn" id="bom-baan" title="Trae de BAAN los componentes de nivel 1 del ensamble">Traer de BAAN</button>':""}<button class="btn" id="tpl-bom">Plantilla Excel</button><label class="btn file-btn">Cargar Excel<input type="file" id="xl-bom" accept=".xlsx,.xls,.csv"></label></div>`:""}</div>
  <div class="grid2">
    <div class="panel"><div class="ph"><h3>Ensambles</h3><span class="muted small">${list.length}</span></div>
      ${ed?`<div class="pb" style="border-bottom:1px solid var(--line)"><form id="f-ens" class="row">
        <div class="fld" style="flex:1"><label for="e-id">Ensamble</label><input id="e-id" required></div>
        <div class="fld"><label for="e-uph">UPH <span class="muted">(opcional)</span></label><input id="e-uph" type="number" min="1" class="w-xs" placeholder="Plan"></div>
        <button class="btn pri">Crear</button></form></div>`:""}
      ${ed&&list.length?`<div class="bulk"><label><input type="checkbox" id="bom-all" ${allSel?"checked":""}> Seleccionar todos</label>
        <button class="btn danger" id="bom-del-sel" ${del.size?"":"disabled"}>Eliminar seleccionados (${del.size})</button></div>`:""}
      <div class="tbl-wrap"><table><tbody>${list.length?list.map(b=>`<tr style="cursor:pointer;${b._id===S.sel.bom?"background:var(--accent-soft)":""}" data-sel-bom="${b._id}">
        ${ed?`<td style="width:32px"><input type="checkbox" data-bom-chk="${b._id}" ${del.has(b._id)?"checked":""} aria-label="Seleccionar ${esc(b.ensamble)}"></td>`:""}
        <td class="mono"><b>${esc(b.ensamble)}</b><div class="small muted">${esc(b.desc||"")}</div></td><td class="num small">${(b.items||[]).length} NP${b.produce?.linea?`<div class="muted">${esc(b.produce.linea)}</div>`:""}</td><td class="num small">${b.uph?fmtN(b.uph)+" UPH":"UPH del plan"}</td></tr>`).join(""):`<tr><td class="empty">Sin ensambles. ${ed?"Crea uno o carga el Excel del BOM.":""}</td></tr>`}</tbody></table></div>
    </div>
    <div class="panel">${cur?`
      <div class="ph"><div><h3 class="mono">${esc(cur.ensamble)}</h3>${cur.baan?`<span class="small muted">Traído de BAAN el ${esc(fmtCuando(cur.baan.actualizado))}${cur.baan.por?" por "+esc(cur.baan.por):""}</span>`:""}</div>
        ${ed?`<div class="row"><div class="fld"><label for="cur-pl" title="Se propone al capturar el plan; si el plan dice otra línea, manda el plan">Línea sugerida</label><select id="cur-pl"><option value="">—</option>${[...new Set([...lineasLayout(),cur.produce?.linea].filter(Boolean))].map(l=>`<option ${l===cur.produce?.linea?"selected":""}>${esc(l)}</option>`).join("")}</select></div>
          <div class="fld"><label for="cur-pe">Estación <span class="muted">(opcional)</span></label><select id="cur-pe" ${cur.produce?.linea?"":"disabled"}><option value="">—</option>${[...new Set([...estsProd,cur.produce?.estacion].filter(Boolean))].map(e=>`<option ${e===cur.produce?.estacion?"selected":""}>${esc(e)}</option>`).join("")}</select></div>
          <div class="fld"><label for="cur-uph">UPH <span class="muted">(opcional)</span></label><input id="cur-uph" type="number" min="1" class="w-xs" placeholder="Plan" value="${cur.uph||""}"></div><button class="btn danger" id="del-ens">Eliminar ensamble</button></div>`:`<span class="muted">${cur.uph?fmtN(cur.uph)+" UPH":"UPH del plan"}</span>`}</div>
      ${ed?`<div class="pb" style="border-bottom:1px solid var(--line)"><form id="f-item" class="row">
        <div class="fld"><label for="i-np">NP</label><input id="i-np" class="w-m" required></div>
        <div class="fld"><label for="i-desc">Descripción</label><input id="i-desc" class="w-m"></div>
        <div class="fld"><label for="i-est">Estación</label>${conCat?`<select id="i-est" required><option value="">Elige…</option>${ests.map(e=>`<option>${esc(e)}</option>`).join("")}</select>`
          :`<input id="i-est" class="w-xs" required title="Da de alta las estaciones en Líneas → Layout → Editar layout para elegirlas de una lista">`}</div>
        <div class="fld"><label for="i-q">Cant./unidad</label><input id="i-q" type="number" step="any" min="0.0001" class="w-xs" value="1" required></div>
        <div class="fld"><label for="i-emp">Empaque</label><input id="i-emp" type="number" min="1" class="w-xs" required></div>
        <button class="btn pri">Agregar NP</button></form></div>`:""}
      <div class="tbl-wrap"><table><thead><tr><th>Estación</th><th>NP</th><th>Descripción</th><th class="num">Cant./unidad</th><th class="num">Empaque</th>${ed?"<th></th>":""}</tr></thead>
      <tbody>${(cur.items||[]).length?[...cur.items].map((it,i)=>({it,i})).sort((a,b)=>String(a.it.estacion).localeCompare(String(b.it.estacion),undefined,{numeric:true})).map(({it,i})=>`<tr>
        <td><b>${esc(it.estacion)}</b>${conCat&&!enCatalogo(it.estacion)?`<div><span class="pill p-warn" title="Agrégala a su línea en Líneas → Layout → Editar layout">No está en el catálogo</span></div>`:""}</td><td class="mono">${esc(it.np)}</td><td>${esc(it.desc||"")}</td><td class="num">${fmtN(it.qtyPer,4)}</td><td class="num">${it.empaque?fmtN(it.empaque):"—"}</td>
        ${ed?`<td><button class="btn danger" data-del-item="${i}">Quitar</button></td>`:""}</tr>`).join(""):`<tr><td colspan="6" class="empty">Este ensamble no tiene NP. Agrégalos arriba.</td></tr>`}</tbody></table></div>
    `:`<div class="empty">Selecciona o crea un ensamble.</div>`}</div>
  </div>`;
  app.querySelectorAll("[data-sel-bom]").forEach(r=>r.onclick=()=>{S.sel.bom=r.dataset.selBom;render();});
  if(!ed) return;
  app.querySelectorAll("[data-bom-chk]").forEach(c=>{
    c.onclick=e=>e.stopPropagation();
    c.onchange=()=>{ c.checked?del.add(c.dataset.bomChk):del.delete(c.dataset.bomChk); render(); };
  });
  if(list.length){
    document.getElementById("bom-all").onchange=e=>{ del.clear(); if(e.target.checked) list.forEach(b=>del.add(b._id)); render(); };
    document.getElementById("bom-del-sel").onclick=()=>{
      const ids=[...del]; if(!ids.length) return;
      const enPlan=ids.filter(id=>Object.values(S.plan).some(p=>safeId(p.ensamble)===id)).length;
      confirmBox(`¿Eliminar ${ids.length} ensamble${ids.length>1?"s":""} y su BOM?${enPlan?` ${enPlan} se usa${enPlan>1?"n":""} en el plan de producción y dejará${enPlan>1?"n":""} de calcular surtidos.`:""} No se puede deshacer.`,"Eliminar",async()=>{
        if(await safeWrite(()=>Store.delMany("bom",ids))){ del.clear(); toast(`${ids.length} ensamble${ids.length>1?"s":""} eliminado${ids.length>1?"s":""}.`); }
      });
    };
  }
  const bb=document.getElementById("bom-baan"); if(bb) bb.onclick=()=>openBomBaan(cur?.ensamble||"");
  document.getElementById("tpl-bom").onclick=()=>downloadXlsx("plantilla_bom.xlsx",[["Ensamble","NP","Descripcion","Estacion","CantidadPorUnidad","Empaque"],["ENS-1001","NP-55021","Tornillo M4x10","E10",4,1000],["ENS-1001","NP-30877","Arnés principal","E20",1,40]]);
  document.getElementById("f-ens").onsubmit=async e=>{e.preventDefault(); const id=ffv("e-id"); const k=safeId(id);
    if(S.bom[k]) {S.sel.bom=k; render(); return toast("El ensamble ya existe.");}
    const nb={ensamble:id,uph:Number(ffv("e-uph"))||null,items:[]};
    // Se agrega localmente para que la vista no regrese al primer ensamble si otro dato se refresca antes.
    if(await safeWrite(()=>Store.set("bom",k,nb))){ S.bom[k]=Object.assign({_id:k},nb); S.sel.bom=k; render(); } };
  if(!cur) { bindBomImport(); return; }
  const saveCur=items=>safeWrite(()=>Store.set("bom",cur._id,Object.assign({},cur,items?{items}:{})));
  document.getElementById("cur-uph").onchange=e=>{cur.uph=Number(e.target.value)||null; saveCur(); toast("UPH actualizado");};
  // Dónde se produce: lo usa el flujo entre procesos (subensambles que pasan a la estación de otro ensamble).
  const setProduce=cambioLinea=>{ const linea=ffv("cur-pl"), estacion=cambioLinea?"":ffv("cur-pe"); cur.produce=linea?{linea,estacion}:null; saveCur(); toast("Línea que lo produce actualizada"); };
  document.getElementById("cur-pl").onchange=()=>setProduce(true); document.getElementById("cur-pe").onchange=()=>setProduce(false);
  document.getElementById("del-ens").onclick=()=>confirmBox(`¿Eliminar el ensamble ${cur.ensamble} y su BOM?`,"Eliminar",()=>safeWrite(()=>Store.del("bom",cur._id)));
  document.getElementById("f-item").onsubmit=e=>{e.preventDefault();
    saveCur([...(cur.items||[]),{np:ffv("i-np"),desc:ffv("i-desc"),estacion:ffv("i-est"),qtyPer:Number(ffv("i-q")),empaque:Number(ffv("i-emp"))}]); };
  app.querySelectorAll("[data-del-item]").forEach(b=>b.onclick=()=>{const it=[...cur.items]; it.splice(Number(b.dataset.delItem),1); saveCur(it);});
  bindBomImport();
}
function bindBomImport(){
  document.getElementById("xl-bom").onchange=e=>readXlsx(e.target.files[0],async rows=>{
    const groups={}; let bad=0;
    rows.forEach(r=>{const g=k=>pick(r,k);
      const ens=String(g(["ensamble","assembly","modelo"])||"").trim(), np=String(g(["np","numero de parte","part number","pn"])||"").trim();
      const est=String(g(["estacion","estación","station"])||"").trim();
      if(!ens||!np||!est){bad++;return;}
      const grp=groups[ens]=groups[ens]||{ensamble:ens,uph:null,items:[]};
      const u=Number(g(["uph"])); if(u) grp.uph=u;
      grp.items.push({np,desc:String(g(["descripcion","descripción","desc","descripcionnp"])||""),estacion:est,qtyPer:Number(g(["cantidadporunidad","cant/unidad","qtyper","cantidad","qty"]))||1,empaque:Number(g(["empaque","cantidadempaque","pack","capacidad"]))||null});
    });
    // Estaciones del Excel que no están en el catálogo: se cargan igual, pero se avisan para darlas de alta.
    const fuera=estacionesCat().length?[...new Set(Object.values(groups).flatMap(g=>g.items.map(it=>it.estacion)).filter(e=>!enCatalogo(e)))]:[];
    let n=0; for(const ens of Object.keys(groups)){ const k=safeId(ens), prev=S.bom[k]; const gr=groups[ens]; if(!gr.uph&&prev) gr.uph=prev.uph||null; if(prev?.produce) gr.produce=prev.produce; await Store.set("bom",k,gr); n++; }
    toast(`BOM: ${n} ensambles cargados (reemplazan su lista de NP)${bad?`, ${bad} filas ignoradas`:""}.`);
    if(fuera.length) setTimeout(()=>toast(`${fuera.length} estación${fuera.length>1?"es no están":" no está"} en el catálogo: ${fuera.slice(0,6).join(", ")}${fuera.length>6?"…":""}. Agrégala${fuera.length>1?"s":""} en Líneas → Layout.`),400);
  });
}

/* ---------- BOM desde BAAN (solo escritorio) ----------
   Trae los componentes de nivel 1 del ensamble (CHILD, Child_Desc, Quantity), vigentes hoy (EffectiveDate / ExpireDate).
   La estación y el empaque no vienen de BAAN: se conservan los del BOM actual y se capturan los de NP nuevos. */
function openBomBaan(ensInicial){
  const root=document.getElementById("modal-root"), ests=estacionesCat();
  const paso1=(msg="")=>{ root.innerHTML=`<div class="scrim"><div class="panel modal" role="dialog" aria-modal="true" aria-labelledby="bb-t">
    <div class="ph"><h3 id="bb-t">Traer BOM de BAAN</h3><button class="btn ghost" id="bb-x">Cancelar</button></div>
    <form class="pb" id="f-bb"><div class="fld"><label for="bb-tla">Ensamble (TLA)</label><input id="bb-tla" required autocomplete="off" value="${esc(ensInicial)}" list="dl-bb"><datalist id="dl-bb">${Object.values(S.bom).map(b=>`<option value="${esc(b.ensamble)}">`).join("")}</datalist></div>
      <p class="small muted" style="margin:0">Se traen los componentes de nivel 1 con su cantidad por unidad (Quantity). Antes de guardar puedes revisar y corregir.</p>
      <div class="err" id="bb-err">${esc(msg)}</div>
      <div class="row" style="justify-content:flex-end"><button class="btn pri">Consultar</button></div></form></div></div>`;
    document.getElementById("bb-x").onclick=()=>root.innerHTML="";
    document.getElementById("f-bb").onsubmit=async e=>{ e.preventDefault(); const tla=ffv("bb-tla"); const btn=e.target.querySelector(".btn.pri"); btn.disabled=true; btn.textContent="Consultando…";
      const r=await sqlEscritorio().bom(tla);
      if(!r.ok) return paso1("BAAN: "+r.error);
      if(!r.filas.length) return paso1(`BAAN no tiene componentes de nivel 1 para ${tla}.`);
      paso2(tla,r.filas); };
    document.getElementById("bb-tla").focus(); };
  const paso2=(tla,filas)=>{
    const hoy=today(), dia=v=>txt(v).slice(0,10);
    const vigentes=filas.filter(f=>(!dia(f.EffectiveDate)||dia(f.EffectiveDate)<=hoy)&&(!dia(f.ExpireDate)||dia(f.ExpireDate)>hoy));
    const grupos={}; vigentes.forEach(f=>{ const np=txt(f.CHILD); if(!np) return; const g=grupos[np]=grupos[np]||{np,desc:txt(f.Child_Desc),qty:0,tipo:txt(f.ItemType)}; g.qty+=Number(f.Quantity)||0; });
    const prev=S.bom[safeId(tla)], actuales=prev?.items||[];
    const filasB=[];
    Object.values(grupos).sort((a,b)=>ordenNum(a.np,b.np)).forEach(g=>{
      const ya=actuales.filter(it=>it.np===g.np);
      if(!ya.length) filasB.push({np:g.np,desc:g.desc,qty:g.qty,est:"",emp:"",estado:"nuevo",tipo:g.tipo,incluir:true});
      else if(ya.length===1) filasB.push({np:g.np,desc:g.desc||ya[0].desc,qty:g.qty,est:ya[0].estacion,emp:ya[0].empaque||"",estado:Number(ya[0].qtyPer)===g.qty?"igual":"cantidad",antes:ya[0].qtyPer,tipo:g.tipo,incluir:true});
      else ya.forEach(it=>filasB.push({np:g.np,desc:g.desc||it.desc,qty:Number(it.qtyPer)||0,est:it.estacion,emp:it.empaque||"",estado:"varias",baanQty:g.qty,tipo:g.tipo,incluir:true}));
    });
    actuales.filter(it=>!grupos[it.np]).forEach(it=>filasB.push({np:it.np,desc:it.desc||"",qty:Number(it.qtyPer)||0,est:it.estacion,emp:it.empaque||"",estado:"fuera",incluir:false}));
    const omitidos=filas.length-vigentes.length;
    const ETQ={nuevo:'<span class="pill p-acc">Nuevo</span>',igual:'<span class="muted small">Igual</span>',cantidad:r=>`<span class="pill p-warn">Cantidad (antes ${fmtN(r.antes,4)})</span>`,
      varias:r=>`<span class="pill p-warn" title="El NP está en varias estaciones: se conservan sus cantidades">Varias estaciones · BAAN ${fmtN(r.baanQty,4)}</span>`,fuera:'<span class="pill p-bad">No está en BAAN</span>'};
    const estSel=(i,v)=>ests.length?`<select data-bb-est="${i}"><option value="">Elige…</option>${[...new Set([...ests,v].filter(Boolean))].map(e=>`<option ${e===v?"selected":""}>${esc(e)}</option>`).join("")}</select>`
      :`<input data-bb-est="${i}" value="${esc(v)}" class="w-xs">`;
    root.innerHTML=`<div class="scrim"><div class="panel modal" role="dialog" aria-modal="true" aria-labelledby="bb-t2" style="width:min(1100px,100%)">
      <div class="ph"><div><h3 id="bb-t2">BOM de BAAN · <span class="mono">${esc(tla)}</span></h3><span class="muted small">${Object.keys(grupos).length} NP de nivel 1${omitidos?` · ${omitidos} renglones no vigentes hoy (omitidos)`:""}${prev?"":" · ensamble nuevo en la app"}</span></div><button class="btn ghost" id="bb-x">Cancelar</button></div>
      <div class="pb"><div class="tbl-wrap" style="max-height:60vh"><table class="bb-tabla"><thead><tr><th></th><th>NP</th><th>Descripción</th><th class="num">Cant./unidad</th><th>Estación</th><th class="num">Empaque</th><th>Cambio</th></tr></thead>
        <tbody>${filasB.map((r,i)=>`<tr${r.incluir?"":' class="muted"'}><td><input type="checkbox" data-bb-inc="${i}" ${r.incluir?"checked":""} aria-label="Incluir ${esc(r.np)}"></td>
          <td class="mono">${esc(r.np)}${r.tipo&&r.tipo!=="PUR"?` <span class="small muted">${esc(r.tipo)}</span>`:""}${esEnsamble(r.np)?' <span class="pill p-acc" title="Tiene BOM en la app: se produce en otra línea">Subensamble</span>':""}</td><td class="small">${esc(r.desc)}</td>
          <td class="num"><input type="number" step="any" min="0.0001" data-bb-q="${i}" value="${esc(r.qty)}" class="w-xs"></td><td>${estSel(i,r.est)}</td>
          <td class="num"><input type="number" min="1" data-bb-emp="${i}" value="${esc(r.emp)}" class="w-xs" placeholder="—"></td><td>${typeof ETQ[r.estado]==="function"?ETQ[r.estado](r):ETQ[r.estado]}</td></tr>`).join("")}</tbody></table></div>
        <p class="small muted">La estación y el empaque no vienen de BAAN: se conservan los del BOM actual. Los NP que ya no están en BAAN quedan sin marcar (márcalos para conservarlos). Sin empaque, la capacidad de la estación es 1 h de consumo.</p>
        <div class="err" id="bb-err"></div>
        <div class="row" style="justify-content:flex-end"><button class="btn pri" id="bb-ok">Guardar BOM</button></div></div></div></div>`;
    document.getElementById("bb-x").onclick=()=>root.innerHTML="";
    document.getElementById("bb-ok").onclick=async e=>{
      const v=(attr,i)=>root.querySelector(`[${attr}="${i}"]`);
      const items=[], sinEst=[];
      filasB.forEach((r,i)=>{ if(!v("data-bb-inc",i).checked) return;
        const est=txt(v("data-bb-est",i).value), q=Number(v("data-bb-q",i).value), emp=Number(v("data-bb-emp",i).value)||null;
        if(!est) sinEst.push(r.np);
        items.push({np:r.np,desc:r.desc,estacion:est,qtyPer:q>0?q:1,empaque:emp}); });
      if(!items.length) return document.getElementById("bb-err").textContent="Marca al menos un NP.";
      if(sinEst.length) return document.getElementById("bb-err").textContent=`Asigna estación a ${sinEst.length} NP: ${sinEst.slice(0,6).join(", ")}${sinEst.length>6?"…":""}.`;
      e.target.disabled=true;
      const id=safeId(tla), base=prev?Object.assign({},prev):{ensamble:tla,uph:null};
      const datos=Object.assign(base,{items,baan:{actualizado:Date.now(),por:S.me?.nombre||"",nps:Object.keys(grupos).length}});
      if(await safeWrite(()=>Store.set("bom",id,datos))){ S.bom[id]=Object.assign({_id:id},datos); S.sel.bom=id; root.innerHTML=""; render(); toast(`BOM de ${tla} guardado desde BAAN: ${items.length} NP.`); }
      else e.target.disabled=false; };
  };
  paso1();
}
