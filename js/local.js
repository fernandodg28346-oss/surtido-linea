/* ===================== Modo local (sin servidor) =====================
   Solo en el programa de escritorio. En lugar de Supabase, los datos van a archivos (escritorio/local.js):
   · usuarios y registros de entregas/eventos por equipo, en la carpeta del equipo (Documentos\Surtido de Linea);
   · plan, BOM, ajustes e inventario en una carpeta de SharePoint sincronizada con OneDrive (o en la del equipo).
   Las pantallas son las mismas: aquí se cambia el almacén, la entrada (gafete + PIN) y Usuarios (UserMaster). */
const LOCAL=window.slEscritorio?.local||null;
let LOCAL_EST=null;
async function lc(fn,...a){
  const r=await LOCAL[fn](...a);
  if(!r||!r.ok){ const e=new Error(r?.error||"Error al leer o guardar los archivos"); if(/Ya existe/.test(r?.error||"")) e.code="23505"; throw e; }
  return r.v;
}
const conId=m=>{ const out={}; Object.entries(m||{}).forEach(([id,d])=>{ out[id]=Object.assign({},d,{_id:id}); }); return out; };
const cuerpoLimpio=data=>{ const b=JSON.parse(JSON.stringify(data)); delete b._id; delete b.virtual; delete b.horasLibres; return b; };

// Cambia el almacén de Supabase por los archivos. Cada tabla se revisa cada 4 s (solo se relee si cambió algún archivo).
function activarStoreLocal(){
  const vigilantes={};
  const avisar=col=>(vigilantes[col]||[]).forEach(f=>f());
  Object.assign(Store,{
    local:true, sb:null,
    init(){},
    async fetch(col,filter){ return conId(await lc("listar",col,filter||{})); },
    async fetchRange(col,campo,desde,hasta){ return conId(await lc("rango",col,campo,desde,hasta)); },
    async get(col,id){ return lc("uno",col,id); },
    watch(col,cb,filter){
      let alive=true, huella=null, timer=null;
      const revisar=async(forzar)=>{ if(!alive) return;
        try{ const h=await lc("firma",col,filter||{}); if(!forzar&&h===huella) return; huella=h; const m=await Store.fetch(col,filter); if(alive) cb(m); }
        catch(e){ if(!revisar.avisado){ revisar.avisado=true; toast("No se pudieron leer los archivos ("+e.message+")."); } } };
      const pronto=()=>{ clearTimeout(timer); timer=setTimeout(()=>revisar(true),120); };
      (vigilantes[col]=vigilantes[col]||[]).push(pronto);
      revisar(true);
      const reloj=setInterval(()=>revisar(false),4000);
      const onFocus=()=>revisar(false); window.addEventListener("focus",onFocus);
      return ()=>{ alive=false; clearInterval(reloj); clearTimeout(timer); window.removeEventListener("focus",onFocus); vigilantes[col]=(vigilantes[col]||[]).filter(f=>f!==pronto); };
    },
    async set(col,id,data){ await lc("guardar",col,id,cuerpoLimpio(data),false); avisar(col); },
    async insert(col,id,data){ await lc("guardar",col,id,cuerpoLimpio(data),true); avisar(col); },
    async del(col,id){ await lc("borrar",col,[id]); avisar(col); },
    async delMany(col,ids){ if(ids.length) await lc("borrar",col,ids); avisar(col); },
  });
}

/* ---------- Arranque en modo local ---------- */
async function bootLocal(app){
  activarStoreLocal();
  let est;
  try{ est=await lc("estado"); }catch(e){ app.innerHTML=authCard(`<h2>No se pudieron revisar los archivos</h2><p class="err">${esc(e.message)}</p>${botonServidor()}`); return bindServidor(); }
  Store.equipo=est.equipo; Store.email="Equipo "+est.equipo;
  // Sin archivo de usuarios (o sin administrador): primera vez en este equipo.
  if(!est.usuarios.existe||!est.usuarios.admins) return renderLocalInicio(app,est);
  // Si falta el registro de entregas o de eventos del mes, se crea vacío.
  if(!est.entregas.existe||!est.eventos.existe){ try{ est=await lc("crearArchivos"); toast("Se creó el registro de entregas de este mes."); }catch(e){ toast("No se pudo crear el registro de entregas ("+e.message+")."); } }
  LOCAL_EST=est;
  const us=await lc("listar","gafetes",{});
  let uid=null; try{ uid=localStorage.getItem("sl_local_uid"); }catch(e){}
  const me=uid&&Object.values(us).find(u=>u.user_id===uid);
  if(!me) return renderLocalLogin(app,us,est);
  if(me.rol==="receptor"||!ROLES[me.rol]) return renderNoAccess(app,me);
  S.uid=uid;
  iniciarDatos();
}
const marca=ok=>ok?'<span class="pill p-ok">Sí existe</span>':'<span class="pill p-bad">No existe</span>';
function checklistLocal(est){
  return `<div class="tbl-wrap"><table class="small"><tbody>
    <tr><td>Equipo</td><td class="mono">${esc(est.equipo)}</td></tr>
    <tr><td>Carpeta del equipo</td><td><span class="mono">${esc(est.carpetaLocal)}</span> ${marca(est.carpetaLocalExiste)}</td></tr>
    <tr><td>Archivo de usuarios</td><td>${marca(est.usuarios.existe)}${est.usuarios.existe?` <span class="muted">${est.usuarios.total} usuario${est.usuarios.total===1?"":"s"}</span>`:""}</td></tr>
    <tr><td>Registro de entregas (este mes)</td><td>${marca(est.entregas.existe)}</td></tr>
    <tr><td>Carpeta de SharePoint</td><td>${est.carpetaCompartida?`<span class="mono">${esc(est.carpetaCompartida)}</span> ${marca(est.compartidaExiste)}`:'<span class="muted">Sin elegir (los datos quedan solo en este equipo)</span>'}</td></tr>
  </tbody></table></div>`;
}
const botonServidor=()=>`<p class="hint"><button type="button" class="btn ghost" id="lc-nube" style="padding:2px 8px">Usar el servidor (con internet)</button></p>`;
function bindServidor(){ const b=document.getElementById("lc-nube"); if(b) b.onclick=async()=>{ await lc("guardarConfig",{modo:"nube"}); location.reload(); }; }

// Primera vez: revisa los archivos, deja elegir la carpeta de SharePoint y crea el primer administrador.
function renderLocalInicio(app,est){
  app.innerHTML=authCard(`<div class="lbl">Surtido de Línea · modo local</div><h2>Preparar este equipo</h2>
    <p class="muted">Sin servidor, este equipo guarda sus usuarios y sus entregas en archivos propios. El plan se comparte con una carpeta de SharePoint sincronizada con OneDrive (opcional).</p>
    ${checklistLocal(est)}
    <div class="row" style="margin:10px 0 14px"><button type="button" class="btn" id="lc-comp">${est.carpetaCompartida?"Cambiar":"Elegir"} carpeta de SharePoint</button><button type="button" class="btn ghost" id="lc-dir">Cambiar carpeta del equipo</button></div>
    <h3 style="margin:0 0 8px">Primer administrador de este equipo</h3>
    <form id="f-lc" class="stack">
      <div class="row"><div class="fld"><label for="lc-g">Gafete</label><input id="lc-g" required autocomplete="off" class="w-sm"></div>
      <div class="fld" style="flex:1"><label for="lc-n">Nombre</label><input id="lc-n" required></div></div>
      <div class="row"><div class="fld"><label for="lc-p">PIN (4 a 8 números)</label><input id="lc-p" type="password" inputmode="numeric" pattern="\\d{4,8}" required class="w-sm"></div>
      <div class="fld"><label for="lc-p2">Repite el PIN</label><input id="lc-p2" type="password" inputmode="numeric" required class="w-sm"></div></div>
      <button class="btn pri">Crear archivos y entrar</button></form>
    <div class="err" id="lc-err"></div>${botonServidor()}`);
  bindServidor();
  document.getElementById("lc-comp").onclick=async()=>{ const d=await lc("elegirCarpeta","Carpeta de SharePoint sincronizada con OneDrive"); if(d){ await lc("guardarConfig",{carpetaCompartida:d}); bootLocal(app); } };
  document.getElementById("lc-dir").onclick=async()=>{ const d=await lc("elegirCarpeta","Carpeta de este equipo"); if(d){ await lc("guardarConfig",{carpetaLocal:d}); bootLocal(app); } };
  document.getElementById("f-lc").onsubmit=async e=>{ e.preventDefault(); const err=document.getElementById("lc-err"); err.textContent="";
    const g=ffv("lc-g"), pin=ffv("lc-p");
    if(pin!==ffv("lc-p2")) return err.textContent="Los dos PIN no coinciden.";
    try{
      await lc("crearArchivos");
      const id=safeId(g), uid="local:"+g;
      await lc("guardar","gafetes",id,{gafete:g,nombre:ffv("lc-n"),area:"",rol:"admin",user_id:uid},false);
      await lc("fijarPin",id,pin);
      try{ localStorage.setItem("sl_local_uid",uid); }catch(x){}
      location.reload();
    }catch(x){ err.textContent=x.message; }
  };
}
function renderLocalLogin(app,us,est){
  app.innerHTML=authCard(`<div class="lbl">Surtido de Línea · equipo ${esc(est.equipo)}</div><h2>Entrar</h2>
    <form id="f-ll" class="stack">
      <div class="fld"><label for="ll-g">Gafete</label><input id="ll-g" required autocomplete="off" placeholder="Escanea o teclea"></div>
      <div class="fld"><label for="ll-p">PIN</label><input id="ll-p" type="password" inputmode="numeric" required></div>
      <button class="btn pri">Entrar</button></form>
    <div class="err" id="ll-err"></div>
    <p class="small muted">Modo local: sin servidor. Si no tienes PIN en este equipo, pide al administrador que te dé de alta en <b>Usuarios</b>.</p>${botonServidor()}`);
  bindServidor();
  document.getElementById("ll-g").focus();
  document.getElementById("f-ll").onsubmit=async e=>{ e.preventDefault(); const err=document.getElementById("ll-err"); err.textContent="";
    const g=ffv("ll-g"), u=Object.values(us).find(x=>String(x.gafete)===g);
    if(!u||!u.user_id) return err.textContent="Ese gafete no tiene acceso en este equipo.";
    if(!await lc("verificarPin",u._id||safeId(g),ffv("ll-p")).catch(()=>false)) return err.textContent="PIN incorrecto.";
    try{ localStorage.setItem("sl_local_uid",u.user_id); }catch(x){}
    location.reload(); };
}

/* ---------- UserMaster: alta y baja de usuarios de este equipo ---------- */
function viewUsuariosLocal(app){
  const q=(S.sel.qGaf||"").toLowerCase();
  const all=Object.values(S.gafetes).sort((a,b)=>a.nombre.localeCompare(b.nombre));
  const us=all.filter(u=>!q||(u.gafete+" "+u.nombre+" "+(u.area||"")).toLowerCase().includes(q));
  const admins=all.filter(u=>u.rol==="admin").length;
  const roleOpts=sel=>Object.entries(ROLES).map(([k,v])=>`<option value="${k}" ${sel===k?"selected":""}>${v.label}</option>`).join("");
  app.innerHTML=`
  <div class="view-head"><div><h2>Usuarios de este equipo</h2><p>UserMaster del modo local: cada equipo tiene su propia lista. Quien tenga PIN entra con su gafete; quien solo recibe material no necesita PIN.
    <br><span class="small muted">Archivo: <span class="mono">${esc(LOCAL_EST?.usuarios?.archivo||"usuarios.json")}</span></span></p></div></div>
  <div class="grid2">
    <div class="panel"><div class="ph"><h3>Dar de alta</h3></div><div class="pb"><form id="f-ul" class="stack">
      <div class="fld"><label for="ul-g">Gafete</label><input id="ul-g" required autocomplete="off" placeholder="Escanea o teclea"></div>
      <div class="fld"><label for="ul-n">Nombre</label><input id="ul-n" required></div>
      <div class="fld"><label for="ul-a">Línea</label><input id="ul-a" list="dl-areas-l" placeholder="Ej. L1, Almacén"><datalist id="dl-areas-l">${lineasCat().map(l=>`<option value="${esc(l)}">`).join("")}</datalist></div>
      <div class="fld"><label for="ul-r">Rol</label><select id="ul-r">${roleOpts("materialista")}</select></div>
      <div class="fld"><label for="ul-p">PIN (4 a 8 números; vacío si solo recibe material)</label><input id="ul-p" type="password" inputmode="numeric" class="w-sm"></div>
      <button class="btn pri">Dar de alta</button></form></div></div>
    <div class="panel"><div class="ph"><h3>Usuarios registrados</h3>
      <div class="row"><input id="g-q" placeholder="Buscar gafete, nombre o línea" value="${esc(S.sel.qGaf||"")}" aria-label="Buscar gafete"><span class="muted small">${us.length} de ${all.length}</span></div></div>
      <div class="tbl-wrap"><table><thead><tr><th>Gafete</th><th>Nombre</th><th>Línea</th><th>Rol</th><th>Entra</th><th></th></tr></thead>
      <tbody>${us.length?us.map(u=>{ const yo=u.user_id===S.uid, ultimoAdmin=u.rol==="admin"&&admins<=1;
        return `<tr><td class="mono">${esc(u.gafete)}</td><td>${esc(u.nombre)}</td><td>${esc(u.area||"")}</td>
        <td><select data-rol-l="${esc(u._id)}" aria-label="Rol de ${esc(u.nombre)}" ${yo?"disabled":""}>${roleOpts(u.rol)}</select></td>
        <td>${u.user_id?'<span class="pill p-ok">Con PIN</span>':'<span class="muted small">No</span>'}</td>
        <td><div class="row" style="flex-wrap:nowrap;justify-content:flex-end"><button class="btn ghost" data-pin-l="${esc(u._id)}">${u.user_id?"Cambiar PIN":"Dar PIN"}</button>
          ${yo?'<span class="muted small">Tú</span>':`<button class="btn ghost" data-baja-l="${esc(u._id)}" ${ultimoAdmin?"disabled title=\"Debe quedar al menos un administrador\"":""}>Dar de baja</button>`}</div></td></tr>`; }).join("")
        :`<tr><td colspan="6" class="empty">${all.length?"Nadie coincide con la búsqueda.":"Aún no hay usuarios."}</td></tr>`}</tbody></table></div></div>
  </div>`;
  const gq=document.getElementById("g-q");
  gq.oninput=()=>{ S.sel.qGaf=gq.value; const pos=gq.selectionStart; render(); const n=document.getElementById("g-q"); n.focus(); n.setSelectionRange(pos,pos); };
  document.getElementById("f-ul").onsubmit=async e=>{ e.preventDefault();
    const g=ffv("ul-g"), pin=ffv("ul-p"), rol=ffv("ul-r");
    if(userByBadge(g)) return toast("Ese gafete ya está dado de alta en este equipo.");
    if(pin&&!/^\d{4,8}$/.test(pin)) return toast("El PIN debe tener de 4 a 8 números.");
    if(!pin&&rol!=="receptor") return toast("Ponle un PIN para que pueda entrar (o elige el rol «Recibe material»).");
    const id=safeId(g);
    if(await safeWrite(async()=>{ await Store.set("gafetes",id,{gafete:g,nombre:ffv("ul-n"),area:ffv("ul-a"),rol,user_id:pin?"local:"+g:null}); if(pin) await lc("fijarPin",id,pin); })){ toast("Usuario dado de alta."); e.target.reset(); }
  };
  app.querySelectorAll("[data-rol-l]").forEach(s=>s.onchange=async()=>{ const u=S.gafetes[s.dataset.rolL]; if(!u) return;
    if(u.rol==="admin"&&s.value!=="admin"&&admins<=1){ toast("Debe quedar al menos un administrador."); return render(); }
    await safeWrite(()=>Store.set("gafetes",u._id,Object.assign({},u,{rol:s.value}))); });
  app.querySelectorAll("[data-baja-l]").forEach(b=>b.onclick=()=>{ const u=S.gafetes[b.dataset.bajaL]; if(!u) return;
    confirmBox(`¿Dar de baja a ${u.nombre} (gafete ${u.gafete}) en este equipo?`,"Dar de baja",async()=>{ if(await safeWrite(()=>Store.del("gafetes",u._id))) toast("Usuario dado de baja."); }); });
  app.querySelectorAll("[data-pin-l]").forEach(b=>b.onclick=()=>{ const u=S.gafetes[b.dataset.pinL]; if(u) openCambiarPin(u); });
}
// Cambiar PIN: el propio (desde la barra) o el de otro usuario (UserMaster, solo administrador).
function openCambiarPin(u){
  u=u||S.me; const root=document.getElementById("modal-root"), propio=u.user_id===S.uid;
  root.innerHTML=`<div class="scrim"><div class="panel modal" role="dialog" aria-modal="true" aria-labelledby="cp-t" style="max-width:420px">
    <div class="ph"><h3 id="cp-t">${propio?"Cambiar mi PIN":"PIN de "+esc(u.nombre)}</h3><button class="btn ghost" id="cp-x">Cancelar</button></div>
    <div class="pb"><form id="f-cp" class="stack">
      <div class="fld"><label for="cp-1">PIN nuevo (4 a 8 números)</label><input id="cp-1" type="password" inputmode="numeric" required></div>
      <div class="fld"><label for="cp-2">Repite el PIN</label><input id="cp-2" type="password" inputmode="numeric" required></div>
      <div class="err" id="cp-err"></div><button class="btn pri">Guardar PIN</button></form></div></div></div>`;
  const close=()=>{ root.innerHTML=""; render(); };
  document.getElementById("cp-x").onclick=close; document.getElementById("cp-1").focus();
  document.getElementById("f-cp").onsubmit=async e=>{ e.preventDefault(); const p=ffv("cp-1"), err=document.getElementById("cp-err");
    if(p!==ffv("cp-2")) return err.textContent="Los dos PIN no coinciden.";
    try{ if(!u.user_id) await Store.set("gafetes",u._id,Object.assign({},u,{user_id:"local:"+u.gafete})); await lc("fijarPin",u._id,p); toast("PIN guardado."); close(); }
    catch(x){ err.textContent=x.message; } };
}

/* ---------- Ajustes: captura local (solo escritorio) ---------- */
function localPanel(){
  if(!LOCAL) return "";
  return plegable("aj-local","","<h3>Captura local (sin servidor)</h3>",`<span class="pill ${Store.local?"p-acc":""}">${Store.local?"Modo local activo":"Usando el servidor"}</span>`,
    `<div class="pb" id="lc-panel"><span class="muted small">Revisando archivos…</span></div>`,'style="margin-top:16px"');
}
async function bindLocal(app){
  const box=document.getElementById("lc-panel"); if(!box||!LOCAL) return;
  let est; try{ est=await lc("estado"); }catch(e){ box.innerHTML=`<p class="err">${esc(e.message)}</p>`; return; }
  if(!document.body.contains(box)) return;
  box.innerHTML=`<p class="small muted" style="margin-top:0">Sin servidor, cada equipo guarda sus usuarios y sus entregas en archivos propios. El plan, el BOM y los ajustes se comparten en una carpeta de SharePoint sincronizada con OneDrive (en el Explorador: biblioteca de SharePoint → «Sincronizar» o «Agregar acceso directo a Mis archivos»).</p>
    ${checklistLocal(est)}
    <div class="small muted" style="margin:6px 0">Plan en la carpeta: <b>${est.datos.plan}</b> registro${est.datos.plan===1?"":"s"} · <span class="mono">${esc(est.datos.carpeta)}</span></div>
    <div class="row" style="margin-top:10px">
      <button class="btn" id="lc-comp">${est.carpetaCompartida?"Cambiar":"Elegir"} carpeta de SharePoint</button>
      ${est.carpetaCompartida?'<button class="btn ghost" id="lc-quitar">Quitar carpeta de SharePoint</button>':""}
      <button class="btn ghost" id="lc-dir">Cambiar carpeta del equipo</button>
      <button class="btn" id="lc-crear">Crear archivos que falten</button>
      ${Store.local?'<button class="btn" id="lc-nube">Volver a usar el servidor</button>':'<button class="btn" id="lc-copiar">Copiar plan, BOM y ajustes a la carpeta</button><button class="btn pri" id="lc-activar">Trabajar sin servidor</button>'}
    </div>`;
  const recargar=()=>bindLocal(app);
  const elegir=(campo,titulo)=>async()=>{ const d=await lc("elegirCarpeta",titulo); if(d){ await lc("guardarConfig",{[campo]:d}); if(Store.local) location.reload(); else recargar(); } };
  document.getElementById("lc-comp").onclick=elegir("carpetaCompartida","Carpeta de SharePoint sincronizada con OneDrive");
  document.getElementById("lc-dir").onclick=elegir("carpetaLocal","Carpeta de este equipo");
  const q=document.getElementById("lc-quitar"); if(q) q.onclick=async()=>{ await lc("guardarConfig",{carpetaCompartida:""}); if(Store.local) location.reload(); else recargar(); };
  document.getElementById("lc-crear").onclick=async()=>{ try{ await lc("crearArchivos"); toast("Archivos revisados: se creó lo que faltaba."); }catch(e){ toast(e.message); } recargar(); };
  const n=document.getElementById("lc-nube"); if(n) n.onclick=()=>confirmBox("¿Volver a usar el servidor? Lo capturado en modo local se queda en los archivos.","Usar el servidor",async()=>{ await lc("guardarConfig",{modo:"nube"}); location.reload(); });
  const a=document.getElementById("lc-activar"); if(a) a.onclick=()=>confirmBox("¿Trabajar sin servidor en este equipo? La app se reinicia y pide preparar el equipo la primera vez.","Trabajar sin servidor",async()=>{ await lc("guardarConfig",{modo:"local"}); try{ localStorage.removeItem("sl_local_uid"); }catch(e){} location.reload(); });
  const c=document.getElementById("lc-copiar"); if(c) c.onclick=()=>copiarALocal(c,recargar);
}
// Copia lo que hoy está en el servidor (plan, fijos, BOM, ajustes con imágenes del layout, BAAN) a la carpeta de datos.
async function copiarALocal(btn,listo){
  btn.disabled=true; const txt=btn.textContent; let n=0;
  try{
    const tablas={plan:S.plan,fijos:S.fijos||{},bom:S.bom,config:S.config,baan:S.baan||{}};
    for(const [t,m] of Object.entries(tablas)) for(const [id,d] of Object.entries(m)){ await lc("guardar",t,id,cuerpoLimpio(d),false); if(++n%50===0) btn.textContent=`Copiando… ${n}`; }
    for(const m of mapasDe(S.config.layout)){ const k=m.img?.key; if(!k) continue; const d=await Store.get("config",k); if(d){ await lc("guardar","config",k,d,false); n++; } }
    toast(`Copiados ${n} registros a la carpeta.`);
  }catch(e){ toast("No se pudo copiar ("+e.message+")."); }
  btn.disabled=false; btn.textContent=txt; listo();
}
