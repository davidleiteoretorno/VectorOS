(() => {
  const key='vector_trajectory_records', historyKey='weekly_planner_history';
  const read=(name,fallback)=>{try{return JSON.parse(localStorage.getItem(name))||fallback;}catch{return fallback;}};
  let state=read(key,{});
  let statuses=state.statuses||{}, facts=state.facts||{}, pending=state.pending||[];
  let cursor=state.cursor||0, syncing=false, rerun=false, connection='checking';
  const legacy=read(historyKey,{});
  const headers={'X-Calendar-Local':'1','Content-Type':'application/json'};
  const endpoint=new URL('/api/local-trajectory',location.href);
  const staticSite=location.protocol==='file:' || location.hostname.endsWith('.github.io');
  if(staticSite) connection='browser';
  const today=()=>{const d=new Date();return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;};
  const validDay=k=>/^\d{4}-\d\d-\d\d$/.test(k)&&k>='0001-01-01'&&!Number.isNaN(Date.parse(k))&&new Date(k).toISOString().slice(0,10)===k;
  const emit=()=>window.dispatchEvent(new Event('vector-trajectory-change'));
  function apply(op,marks,days) {
    const {day,type,value}=op;
    if(type==='seed'||type==='status'){
      if(type==='status'||!Object.hasOwn(marks,day)) marks[day]=value;
      return;
    }
    const row=days[day]??={};
    if(type==='plan'&&!row.started) row.plan=[...new Set([...(row.plan||[]),...value])].slice(0,3);
    if(type==='energy'&&!Object.hasOwn(row,type)) row.energy=value;
    if(type==='done'){row.started=true;row.done=[...new Set([...(row.done||[]),value])];}
    if(type==='undo'&&row.done) row.done=row.done.filter(id=>id!==value);
    if(type==='move') (row.rescheduled??=[]).push(value);
  }
  function view() {
    const marks={...statuses}, days=structuredClone(facts);
    for(const op of pending) apply(op,marks,days);
    return {records:Object.fromEntries(Object.entries({...legacy,...marks}).filter(([,v])=>['v','r','x'].includes(v))),facts:days};
  }
  function validateBackup(input){
    const obj=o=>o&&typeof o==='object'&&!Array.isArray(o);
    const day=validDay;
    const list=a=>Array.isArray(a)&&a.every(v=>typeof v==='string'&&v.length<=128);
    if(!obj(input)||!obj(input.statuses)||!obj(input.facts)||!Object.entries(input.statuses).every(([k,v])=>day(k)&&['','v','r','x'].includes(v))||!Object.entries(input.facts).every(([k,v])=>day(k)&&obj(v)&&Object.entries(v).every(([f,x])=>f==='energy'?['baixa','normal','alta'].includes(x):f==='started'?typeof x==='boolean':['plan','done','rescheduled'].includes(f)&&list(x))))throw Error('Histórico da Trajetória inválido.');
    return {statuses:input.statuses,facts:input.facts};
  }
  let previousInfo='';
  function persist(){
    const next=JSON.stringify({statuses,facts,pending,cursor}), info=JSON.stringify([connection,pending.length]);
    if(next!==localStorage.getItem(key)){localStorage.setItem(key,next);previousInfo=info;emit();}
    else if(info!==previousInfo){previousInfo=info;emit();}
  }
  function add(entries){
    if(!entries.length)return;
    const original=pending.length;
    for(const [day,type,value] of entries){
      if(typeof value==='string'&&value.length>128) continue;
      const op={id:crypto.randomUUID?.()||`${Date.now()}-${Math.random()}`,day,type,value};
      if(connection==='browser')apply(op,statuses,facts);else pending.push(op);
    }
    try{persist();}catch(error){pending.splice(original);throw error;}
    void sync();
  }
  async function sync(){
    if(staticSite||!navigator.onLine)return;
    if(syncing){rerun=true;return;}
    syncing=true;
    rerun=false;
    try{
      async function pull(){
        let page;
        do{
          const response=await fetch(`${endpoint}?after=${cursor}`,{headers,cache:'no-store',signal:AbortSignal.timeout(5000)});
          if(response.status===404){
            if(cursor)throw Error('Banco local indisponível');
            connection='browser';
            for(const op of pending)apply(op,statuses,facts);
            pending.length=0;
            return false;
          }
          if(!response.ok)throw Error('Histórico indisponível');
          page=await response.json();
          for(const op of page.changes){apply(op,statuses,facts);const i=pending.findIndex(entry=>entry.id===op.id);if(i>=0)pending.splice(i,1);}
          cursor=page.cursor;
        }while(page.more);
        return true;
      }
      if(!await pull())return;
      connection='sqlite';
      for(const op of [...pending]){
        const response=await fetch(endpoint,{method:'POST',headers,body:JSON.stringify(op),signal:AbortSignal.timeout(5000)});
        if(!response.ok)throw Error('Não foi possível enviar o registro');
      }
      await pull();
    }catch{connection='offline';}
    finally{syncing=false;try{persist();}catch{connection='offline';emit();}if(rerun&&connection==='sqlite')void sync();}
  }
  window.vectorTrajectoryStore={
    view,sync,validateBackup,
    backup(){const marks={...statuses}, days=structuredClone(facts);for(const op of pending)apply(op,marks,days);return {statuses:marks,facts:days};},
    info:()=>({connection,pending:pending.length,legacy:Object.keys(legacy).filter(day=>!Object.hasOwn(statuses,day)&&!pending.some(op=>op.day===day&&['status','seed'].includes(op.type))&&['v','r','x'].includes(legacy[day])).length}),
    importLegacy(){add(Object.entries(legacy).filter(([day,v])=>validDay(day)&&day<=today()&&['v','r','x'].includes(v)&&!Object.hasOwn(statuses,day)&&!pending.some(op=>op.day===day&&['status','seed'].includes(op.type))).map(([day,v])=>[day,'seed',v]));},
    status(day,value){add([[day,'status',value]]);},
    plan(ids){const row=view().facts[today()]||{};if(!row.started&&(!row.plan||ids.some(id=>!row.plan.includes(id))))add([[today(),'plan',ids]]);},
    energy(value){if(!view().facts[today()]?.energy)add([[today(),'energy',value]]);},
    items(before,after){
      const day=today(), old=new Map(before.filter(i=>i.kind==='task').map(i=>[i.id,i])), entries=[];
      for(const item of after){
        if(item.kind!=='task'||!old.has(item.id))continue;
        const previous=old.get(item.id);
        if(!!previous.done!==!!item.done) entries.push([day,item.done?'done':'undo',item.id]);
        if((previous.date||'')!==(item.date||''))entries.push([day,'move',item.id]);
      }
      add(entries);
    }
  };
  window.addEventListener('online',sync);
  window.addEventListener('focus',sync);
  window.addEventListener('storage',event=>{
    if(event.key!==key||syncing)return;
    state=read(key,{});statuses=state.statuses||{};facts=state.facts||{};pending=state.pending||[];cursor=state.cursor||0;emit();
  });
  void sync();
})();