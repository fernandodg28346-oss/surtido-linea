/* ===================== Arranque ===================== */
// Programa de escritorio: avisa a la pantalla de inicio (splash) qué se está cargando y cuándo ya hay algo que mostrar.
const avanceEscritorio=t=>{ try{ window.slEscritorio?.estado?.(t); }catch(e){} };
let _listaAvisada=false, _esperandoDatos=false;
function pantallaLista(motivo){ if(_listaAvisada) return; _listaAvisada=true; try{ window.slEscritorio?.lista?.(motivo); }catch(e){} }
(async function boot(){
  const app=document.getElementById("app");
  avanceEscritorio("Leyendo configuración…");
  // Programa de escritorio en modo local (sin servidor): todo sale de archivos (js/local.js).
  if(LOCAL){ const c=await LOCAL.config().catch(()=>null); if(c?.ok&&c.v.modo==="local") return bootLocal(app); }
  if(!window.supabase||!window.SL_CONFIG){ app.innerHTML='<div class="panel empty">No se pudo cargar la conexión con Supabase. Revisa el internet del equipo y el archivo config.js.'+(LOCAL?'<p><button class="btn pri" id="lc-activar0">Trabajar sin servidor (modo local)</button></p>':'')+'</div>';
    const b=document.getElementById("lc-activar0"); if(b) b.onclick=async()=>{ await LOCAL.guardarConfig({modo:"local"}); location.reload(); }; return; }
  // El enlace de "olvidé mi contraseña" llega con type=recovery; el cliente lo borra de la URL al iniciar.
  const recovery=/type=recovery/.test(location.hash);
  avanceEscritorio("Conectando con el servidor…");
  Store.init();
  Store.sb.auth.onAuthStateChange(ev=>{ if(ev==="SIGNED_OUT") location.reload(); if(ev==="PASSWORD_RECOVERY") renderNewPassword(app); });
  avanceEscritorio("Revisando sesión…");
  const {data:{session}}=await Store.sb.auth.getSession();
  if(S.recovery) return;
  if(session&&recovery) return renderNewPassword(app);
  if(!session) return renderAuth(app,"login");
  if(session.user.user_metadata?.debe_cambiar) return renderNewPassword(app,true);
  Store.session=session; Store.email=session.user.email; S.uid=session.user.id;
  avanceEscritorio("Revisando tu acceso…");
  const {data:mine,error}=await Store.sb.from("sl_gafetes").select("id,data").eq("data->>user_id",S.uid).maybeSingle();
  if(error){ app.innerHTML=authCard(`<h2>No se pudo revisar tu acceso</h2><p class="err">${esc(authError(error))}</p><button class="btn" id="a-out">Cerrar sesión</button>`); return bindOut(); }
  if(!mine) return renderPending(app,session);
  if(mine.data.rol==="receptor"||!ROLES[mine.data.rol]) return renderNoAccess(app,mine.data);
  iniciarDatos();
})().then(()=>{ if(!_esperandoDatos) pantallaLista("inicio"); },e=>{ console.error(e); pantallaLista("error al iniciar"); });
// Empieza a escuchar las tablas (del servidor o, en modo local, de los archivos) y dibuja al tener todo.
function iniciarDatos(){
  const pending=new Set(["gafetes","bom","plan","fijos","baan","config","surtidos","eventos"]);
  _esperandoDatos=true; avanceEscritorio("Leyendo datos…");
  const first=c=>m=>{ S[c]=m; pending.delete(c); if(!pending.size) S.ready=true; if(S.ready){ try{ render(); }finally{ pantallaLista("datos"); } } };
  ["gafetes","bom","plan","fijos","baan"].forEach(c=>Store.watch(c,first(c)));
  // Las imágenes de los mapas del layout son pesadas: se leen aparte, solo en la vista Layout de Líneas.
  Store.watch("config",first("config"),{sinPrefijo:"layout_img"});
  watchDia(first);
  watchAvisos();
  setInterval(()=>{ if(["surtir","surtido","metricas"].includes(S.view)||(S.view==="lineas"&&!LY.edit)) render(true); },30000);
}
// Los surtidos y los eventos (paros, reconteos) se leen solo para la fecha seleccionada.
let diaUnsub=[], surtFecha=null;
function watchDia(first){
  diaUnsub.forEach(u=>u());
  surtFecha=S.sel.fecha; S.surtidos={}; S.eventos={};
  diaUnsub=["surtidos","eventos"].map(c=>Store.watch(c,first?first(c):(m=>{S[c]=m; render(true);}),{field:"fecha",value:surtFecha}));
}
