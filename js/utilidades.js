/* ===================== Utilidades ===================== */
async function safeWrite(fn){
  try{ await fn(); return true; }
  catch(e){ const code=e&&e.code;
    toast(code==="23505"?"Este surtido ya fue confirmado por otra persona.":
      code==="42501"?"Este equipo no tiene permiso para guardar. Pide al administrador que lo autorice.":
      /fetch|network/i.test(e.message||"")?"Sin conexión. Revisa el internet y vuelve a intentar.":
      "No se pudo guardar ("+(e.message||code)+").");
    return false; }
}
function confirmBox(msg,label,fn,alCancelar){
  const root=document.getElementById("modal-root");
  root.innerHTML=`<div class="scrim"><div class="panel modal" role="dialog" aria-modal="true"><div class="pb"><p style="margin:0">${esc(msg)}</p>
    <div class="row" style="justify-content:flex-end"><button class="btn" id="cb-n">Cancelar</button><button class="btn pri" id="cb-y">${esc(label)}</button></div></div></div></div>`;
  document.getElementById("cb-n").onclick=()=>{root.innerHTML=""; if(alCancelar) alCancelar();};
  document.getElementById("cb-y").onclick=()=>{root.innerHTML=""; fn();};
}
const norm=s=>String(s).toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g,"").replace(/[\s_]/g,"");
function pick(row,keys){ const nk=keys.map(norm); for(const k of Object.keys(row)){ if(nk.includes(norm(k))) return row[k]; } return undefined; }
function xlDate(v){
  if(v==null||v==="") return "";
  if(v instanceof Date) return v.getFullYear()+"-"+String(v.getMonth()+1).padStart(2,"0")+"-"+String(v.getDate()).padStart(2,"0");
  if(typeof v==="number"){ const d=new Date(Math.round((v-25569)*86400000)); return d.toISOString().slice(0,10); }
  const s=String(v).trim(); let m=s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/); if(m) return m[1]+"-"+m[2].padStart(2,"0")+"-"+m[3].padStart(2,"0");
  m=s.match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2,4})$/); if(m){ const y=m[3].length===2?"20"+m[3]:m[3]; return y+"-"+m[2].padStart(2,"0")+"-"+m[1].padStart(2,"0"); }
  return "";
}
function readXlsx(file,cb){
  if(!file) return; if(!window.XLSX) return toast("No se pudo cargar el lector de Excel. Revisa tu conexión.");
  const fr=new FileReader();
  fr.onload=async()=>{ try{ const wb=XLSX.read(new Uint8Array(fr.result),{type:"array",cellDates:true});
      const rows=XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]],{defval:""});
      if(!rows.length) return toast("El archivo no tiene filas.");
      await cb(rows);
    }catch(e){ toast("No se pudo leer el archivo: "+e.message); } };
  fr.readAsArrayBuffer(file);
}
async function downloadXlsx(name,aoa){
  if(!window.XLSX) return toast("No se pudo cargar el generador de Excel.");
  const wb=XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb,XLSX.utils.aoa_to_sheet(aoa),"Datos");
  await saveFile(name,new Uint8Array(XLSX.write(wb,{bookType:"xlsx",type:"array"})),aoa);
}
// Excel con varias hojas: {nombre de hoja: filas}.
async function downloadXlsxHojas(name,hojas){
  if(!window.XLSX) return toast("No se pudo cargar el generador de Excel.");
  const wb=XLSX.utils.book_new(); Object.entries(hojas).forEach(([n,aoa])=>XLSX.utils.book_append_sheet(wb,XLSX.utils.aoa_to_sheet(aoa),n.slice(0,31)));
  await saveFile(name,new Uint8Array(XLSX.write(wb,{bookType:"xlsx",type:"array"})),Object.values(hojas)[0]);
}
// CSV en UTF-8 con BOM para que Excel respete acentos; comas como separador.
async function downloadCsv(name,aoa){
  const cell=v=>{ const s=v==null?"":String(v); return /[",\n\r]/.test(s)?'"'+s.replace(/"/g,'""')+'"':s; };
  const text="\ufeff"+aoa.map(r=>r.map(cell).join(",")).join("\r\n");
  await saveFile(name,new TextEncoder().encode(text),aoa);
}
async function saveFile(name,data,aoa){
  let dl=null; try{ dl=window.claude&&await window.claude.use("downloads"); }catch(e){}
  if(dl){ try{ await dl.save({filename:name,data}); }catch(e){ if(e.code!=="declined") toast("No se pudo descargar ("+e.code+")."); } return; }
  try{ const a=document.createElement("a"); a.href=URL.createObjectURL(new Blob([data])); a.download=name; a.click(); }
  catch(e){ toast("Columnas: "+aoa[0].join(", ")); }
}

/* ---------- Secciones plegables (Surtido, Plan de producción, Cortos) ----------
   Un <details> cuyo título abre o cierra la lista; cerrado muestra un resumen. Cada equipo recuerda cómo dejó cada
   sección ({id: abierta}); sin registro, la sección usa su estado predeterminado. */
let _secs=null;
function estadoSecs(){
  if(_secs) return _secs;
  try{ _secs=JSON.parse(localStorage.getItem("sl_secciones")||"null"); }catch(e){}
  if(!_secs||typeof _secs!=="object"){ _secs={}; try{ JSON.parse(localStorage.getItem("sl_surt_abiertas")||"[]").forEach(id=>_secs[id]=true); }catch(e){} }
  return _secs;
}
function guardarSecs(){ try{ localStorage.setItem("sl_secciones",JSON.stringify(Object.fromEntries(Object.entries(estadoSecs()).slice(-400)))); }catch(e){} }
const secAbierta=(id,def)=>{ const v=estadoSecs()[id]; return v===undefined?!!def:v; };
function marcarSec(id,abierta){ delete estadoSecs()[id]; estadoSecs()[id]=abierta; guardarSecs(); }
const plegable=(id,clase,titulo,resumen,cuerpo,attrs="",abiertaDef=false)=>`<details class="panel plegable ${clase}" data-sec="${esc(id)}" ${secAbierta(id,abiertaDef)?"open":""} ${attrs}>
  <summary class="ph"><span class="pl-tit"><i class="pl-flecha" aria-hidden="true"></i>${titulo}</span><span class="pl-res">${resumen}</span></summary>${cuerpo}</details>`;
const botonesSecciones=()=>`<div class="row" style="justify-content:flex-end;margin-bottom:8px"><button class="btn ghost" id="sec-abrir">Abrir todas</button><button class="btn ghost" id="sec-cerrar">Cerrar todas</button></div>`;
function bindPlegables(app){
  app.querySelectorAll("details[data-sec]").forEach(d=>d.addEventListener("toggle",()=>marcarSec(d.dataset.sec,d.open)));
  const todas=abrir=>{ app.querySelectorAll("details[data-sec]").forEach(d=>{ d.open=abrir; estadoSecs()[d.dataset.sec]=abrir; }); guardarSecs(); };
  const ab=document.getElementById("sec-abrir"), ce=document.getElementById("sec-cerrar");
  if(ab) ab.onclick=()=>todas(true); if(ce) ce.onclick=()=>todas(false);
}

/* ---------- Turno actual ----------
   Por defecto Surtido, Líneas y Layout muestran el turno que está corriendo (y su fecha: el T3 empieza el día anterior)
   y cambian solos al siguiente. Si alguien elige otra fecha o turno, se queda en lo elegido hasta volver a «Turno actual». */
function aplicarTurnoActual(){
  if(!S.sel.turnoAuto) return;
  const a=turnoActual(Date.now()); if(!a) return;
  if(S.sel.fecha!==a.fecha||S.sel.turno!==a.turno){ S.sel.fecha=a.fecha; S.sel.turno=a.turno; }
}
function selectTurno(id){
  const a=turnoActual(Date.now());
  return `<select id="${id}"><option value="__actual__" ${S.sel.turnoAuto?"selected":""}>Turno actual${a?" ("+esc(a.turno)+")":""}</option><option value="" ${!S.sel.turnoAuto&&!S.sel.turno?"selected":""}>Todos</option>${Object.keys(cfg().turnos).map(t=>`<option ${!S.sel.turnoAuto&&S.sel.turno===t?"selected":""}>${t}</option>`).join("")}</select>`;
}
function cambiarTurno(v){ if(v==="__actual__"){ S.sel.turnoAuto=true; aplicarTurnoActual(); } else { S.sel.turnoAuto=false; S.sel.turno=v; } render(); }
function cambiarFecha(v){ S.sel.turnoAuto=false; S.sel.fecha=v; render(); }

// Sin predicciones de escritura: los campos no muestran lo que se tecleó antes (el navegador lo sugiere si no se le
// dice). Solo se respetan los que piden algo a propósito, como el correo y la contraseña al iniciar sesión.
(function sinAutocompletar(){
  const fijar=raiz=>raiz.querySelectorAll?.("input:not([autocomplete]),textarea:not([autocomplete]),form:not([autocomplete])").forEach(el=>{ el.setAttribute("autocomplete","off"); if(el.tagName!=="FORM") el.setAttribute("spellcheck","false"); });
  fijar(document);
  new MutationObserver(ms=>ms.forEach(m=>m.addedNodes.forEach(n=>{ if(n.nodeType===1){ if(n.matches?.("input:not([autocomplete]),textarea:not([autocomplete])")) n.setAttribute("autocomplete","off"); fijar(n); } }))).observe(document.documentElement,{childList:true,subtree:true});
})();
