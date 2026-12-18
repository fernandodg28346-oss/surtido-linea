/* ===================== Almacén: Supabase (tablas sl_*, una fila = {id, data jsonb}) =====================
   Cada tabla se lee completa (o filtrada por fecha) y se vuelve a leer cuando Realtime avisa de un cambio. */
const Store={
  sb:null, session:null, equipo:"", local:false,
  init(){ this.sb=window.supabase.createClient(SL_CONFIG.supabaseUrl,SL_CONFIG.supabaseKey,{auth:{persistSession:true,autoRefreshToken:true}}); },
  async fetch(col,filter){
    const out={}; let from=0;
    for(;;){
      let q=this.sb.from("sl_"+col).select("id,data");
      if(filter?.field) q=q.eq("data->>"+filter.field,filter.value);
      if(filter?.sinPrefijo) q=q.not("id","like",filter.sinPrefijo+"%");
      const {data,error}=await q.order("id").range(from,from+999);
      if(error) throw error;
      data.forEach(r=>{out[r.id]=Object.assign({},r.data,{_id:r.id});});
      if(data.length<1000) break; from+=1000;
    }
    return out;
  },
  // Filas cuyo data->>field (texto, p. ej. fecha AAAA-MM-DD) está entre from y to, inclusive.
  async fetchRange(col,field,from,to){
    const out={}; let start=0;
    for(;;){
      const {data,error}=await this.sb.from("sl_"+col).select("id,data").gte("data->>"+field,from).lte("data->>"+field,to).order("id").range(start,start+999);
      if(error) throw error;
      data.forEach(r=>{out[r.id]=Object.assign({},r.data,{_id:r.id});});
      if(data.length<1000) break; start+=1000;
    }
    return out;
  },
  // Escucha una tabla: la lee completa y la vuelve a leer cuando Realtime avisa de un cambio.
  // Si la conexión en vivo se cae (red, suspensión del equipo, servidor), se reconecta sola; además se vuelve
  // a leer al regresar a la ventana, al volver el internet y cada pocos minutos, para que nada se quede congelado.
  watch(col,cb,filter){
    let alive=true, timer=null, ch=null, reintento=null, espera=2000, vivo=false, ultima=0;
    const load=async()=>{ ultima=Date.now();
      try{ const m=await this.fetch(col,filter); if(alive){ cb(m); Store.marcarEnLinea(true); } }
      catch(e){ if(alive){ Store.marcarEnLinea(false); if(!load.avisado){ load.avisado=true; toast("No se pudieron leer los datos ("+(e.message||e.code)+"). Se reintentará solo."); } } } };
    const soon=()=>{ clearTimeout(timer); timer=setTimeout(load,250); };
    const conectar=()=>{
      if(!alive) return;
      if(ch){ try{ this.sb.removeChannel(ch); }catch(e){} }
      vivo=false;
      ch=this.sb.channel("sl_"+col+"_"+newId())
        .on("postgres_changes",{event:"*",schema:"public",table:"sl_"+col},soon)
        .subscribe(st=>{
          if(!alive) return;
          if(st==="SUBSCRIBED"){ vivo=true; espera=2000; load.avisado=false; soon(); }
          else if(st==="CHANNEL_ERROR"||st==="TIMED_OUT"||st==="CLOSED"){
            vivo=false; clearTimeout(reintento);
            reintento=setTimeout(conectar,espera); espera=Math.min(espera*2,60000);
          }
        });
    };
    conectar(); load();
    // Al volver a la ventana o al regresar el internet: leer de nuevo y, si la conexión en vivo se perdió, reconectar.
    const revivir=()=>{ if(!alive) return; if(!vivo){ clearTimeout(reintento); espera=2000; conectar(); } soon(); };
    const onVis=()=>{ if(document.visibilityState==="visible") revivir(); };
    window.addEventListener("focus",revivir); window.addEventListener("online",revivir); document.addEventListener("visibilitychange",onVis);
    // Red de seguridad: si en 5 min (o 20 s sin conexión en vivo) no se ha leído nada, se lee de nuevo.
    const reloj=setInterval(()=>{ if(!alive||document.visibilityState==="hidden") return;
      const lim=vivo?300000:20000; if(Date.now()-ultima>lim){ if(!vivo) revivir(); else load(); } },10000);
    return ()=>{ alive=false; clearTimeout(timer); clearTimeout(reintento); clearInterval(reloj); try{ this.sb.removeChannel(ch); }catch(e){}
      window.removeEventListener("focus",revivir); window.removeEventListener("online",revivir); document.removeEventListener("visibilitychange",onVis); };
  },
  // Indicador «en línea / sin conexión» en la barra superior.
  enLinea:true,
  marcarEnLinea(v){ if(this.enLinea===v) return; this.enLinea=v; const el=document.getElementById("estado-red"); if(el){ el.dataset.ok=v?"1":"0"; el.textContent=v?"● En línea":"● Sin conexión"; } },
  async get(col,id){
    const {data,error}=await this.sb.from("sl_"+col).select("data").eq("id",id).maybeSingle();
    if(error) throw error; return data?.data??null;
  },
  async set(col,id,data){
    const body=JSON.parse(JSON.stringify(data)); delete body._id;
    // Un turno generado de un ensamble fijo se guarda como plan normal (conserva "fijo" para saber de cuál viene).
    delete body.virtual; delete body.horasLibres;
    const {error}=await this.sb.from("sl_"+col).upsert({id,data:body,actualizado:new Date().toISOString()});
    if(error) throw error;
  },
  async insert(col,id,data){
    const body=JSON.parse(JSON.stringify(data)); delete body._id;
    const {error}=await this.sb.from("sl_"+col).insert({id,data:body});
    if(error) throw error;
  },
  async del(col,id){
    const {error}=await this.sb.from("sl_"+col).delete().eq("id",id);
    if(error) throw error;
  },
  async delMany(col,ids){
    for(let i=0;i<ids.length;i+=200){
      const {error}=await this.sb.from("sl_"+col).delete().in("id",ids.slice(i,i+200));
      if(error) throw error;
    }
  }
};
const safeId=s=>String(s).trim().replace(/[^A-Za-z0-9_\-.~:@+]/g,"-").slice(0,120)||"x";
const newId=()=>Date.now().toString(36)+Math.random().toString(36).slice(2,7);
