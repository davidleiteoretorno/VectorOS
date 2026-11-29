import * as M from './trajectory-metrics.mjs';
import {insights} from './trajectory-insights.mjs';

const root=document.getElementById('trajectory-view'), store=window.vectorTrajectoryStore;
const content=root.querySelector('#trajectory-content'), dialog=root.querySelector('dialog');
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
const fmt=(key,options)=>new Date(`${key}T12:00:00Z`).toLocaleDateString('pt-BR',{timeZone:'UTC',...options});
const pct=v=>v===null?'—':`${Math.round(v*100)}%`;
const num=v=>v===null?'—':new Intl.NumberFormat('pt-BR',{maximumFractionDigits:1}).format(v);
const week=['Dom','Seg','Ter','Qua','Qui','Sex','Sáb'];
const modules={heat:'Histórico de consistência',trend:'Tendência de produtividade',week:'Ritmo semanal',recovery:'Retomada do ritmo',balance:'Balanço e cobertura',execution:'Planejado × realizado',mood:'Disposição × resultado',perception:'Percepção × execução',capacity:'Capacidade diária'};
const ids=Object.keys(modules), pref='vector_trajectory_modules';
let active=ids;
try{const saved=JSON.parse(localStorage.getItem(pref));if(Array.isArray(saved))active=ids.filter(id=>saved.includes(id));}catch{}
let selected=M.civil(new Date()), month=selected.slice(0,7), year=+selected.slice(0,4), mode='month', width=7, from=month+'-01', to=selected;
let cards={}, origin, dialogMode='', clickFocus='', lastRender='';
const markLabel=mark=>M.labels[mark]||'Sem registro';
const visualLabels={v:'Produtivo',r:'Dia ruim',x:'Inativo'};
const tone=mark=>Object.hasOwn(M.labels,mark)?mark:'none';
const empty=text=>`<p class="tr-note">${text}</p>`;
const row=(a,b)=>`<div class="tr-row tr-between"><small>${a}</small><b>${b}</b></div>`;
const bar=(counts,n)=>`<div class="tr-bar" aria-hidden="true">${Object.keys(M.labels).map(k=>`<i data-tone="${k}" style="width:${n?100*counts[k]/n:0}%"></i>`).join('')}</div>`;
const legend=()=>`<div class="tr-legend">${Object.entries(visualLabels).map(([s,l])=>`<span data-tone="${s}"><i></i>${s.toUpperCase()} · ${l}</span>`).join('')}<span>○ Sem registro</span></div>`;
const fill=(ratio,tone='accent')=>`<div class="tr-bar" aria-hidden="true"><i class="tr-fill" data-tone="${tone}" style="width:${100*(ratio??0)}%"></i></div>`;
const button=(key,label,attrs='')=>`<button type="button" data-action="${key}" ${attrs}>${label}</button>`;
const period=(a,b)=>a&&b?`${fmt(a)} – ${fmt(b)}`:'Intervalo inválido';
const selectedMonthEnd=()=>M.dayOffset(month==='9999-12'?'9999-12-31':nextMonth(month,1)+'-01',month==='9999-12'?0:-1);
function nextMonth(current,n){const [y,m]=current.split('-').map(Number), i=(y*12+m-1)+n;return `${String(Math.floor(i/12)).padStart(4,'0')}-${String(i%12+1).padStart(2,'0')}`;}
function dayButton(date,records,heat=false,today=M.civil(new Date())){
  const mark=records[date], future=date>today, label=`${fmt(date)} · ${future?'Data futura':markLabel(mark)}`;
  return `<button type="button" class="${heat?'th-cell':'tr-day'}${future?' tr-future':''}" data-day="${date}" data-tone="${tone(mark)}" aria-label="${label}" title="${label}" aria-pressed="${date===selected}" ${heat?'tabindex="-1"':''}>${heat?'':`<b>${Number(date.slice(8))}</b><span class="tr-mark">${mark?.toUpperCase()||'·'}</span>`}</button>`;
}
function calendar(dates,records,today){
  const groups=new Map();
  for(const date of dates){const k=date.slice(0,7);if(!groups.has(k))groups.set(k,[]);groups.get(k).push(date);}
  return `<div class="tr-months ${mode==='year'?'tr-annual':''}">${[...groups].map(([m,keys])=>`<div>${mode!=='month'?`<h3>${fmt(m+'-01',{month:'long',year:'numeric'})}</h3>`:''}<div class="tr-days">${week.map(w=>`<small>${w}</small>`).join('')}${'<span></span>'.repeat(M.weekday(keys[0]))}${keys.map(d=>dayButton(d,records,false,today)).join('')}</div></div>`).join('')}</div>`;
}
function heatmap(records,today){
  const dates=M.daysBetween(`${year}-01-01`,`${year}-12-31`), offset=M.weekday(dates[0]);
  return `<div class="tr-heat-scroll"><div class="tr-heat" aria-label="Histórico anual">${'<span></span>'.repeat(offset)}${dates.map(d=>dayButton(d,records,true,today)).join('')}</div></div><div class="tr-row tr-between"><small>V verde · R vermelho · X laranja · cinza sem registro</small><div class="tr-heat-tools">${button('heat-prev','‹','aria-label="Ano anterior do mapa"')}${button('heat-next','›','aria-label="Próximo ano do mapa"')}${button('heat-focus','Consultar dias')}</div></div>`;
}
function line(points, label='Evolução da proporção de dias produtivos', missing='Ainda não há janelas completas com pelo menos metade dos dias registrados.'){
  if(!points.some(p=>p.value!==null))return empty(missing);
  const x=i=>38+i*510/Math.max(1,points.length-1), y=v=>145-v*120;
  let path='', previous=false;
  const dots=points.map((p,i)=>{if(p.value===null){previous=false;return '';}path+=`${previous?'L':'M'}${x(i)},${y(p.value)} `;previous=true;return `<circle cx="${x(i)}" cy="${y(p.value)}" r="${points.length>100?1:2.5}"><title>${fmt(p.date)}: ${pct(p.value)} (n=${p.n})</title></circle>`;}).join('');
  return `<svg class="tr-chart" viewBox="0 0 570 170" role="img" aria-label="${label}">${[0,.25,.5,.75,1].map(v=>`<line x1="38" x2="550" y1="${y(v)}" y2="${y(v)}"/><text x="32" y="${y(v)+4}" text-anchor="end">${pct(v)}</text>`).join('')}<path d="${path}"/>${dots}</svg><div class="tr-row tr-between"><small>${fmt(points[0].date)}</small><small>${fmt(points.at(-1).date)}</small></div><details><summary>Valores da série</summary><ul class="tr-list">${points.filter(p=>p.value!==null).map(p=>`<li>${fmt(p.date)} · ${pct(p.value)} · n=${p.n}</li>`).join('')}</ul></details>`;
}
function columns(values){
  return `<div class="tr-columns" style="--cols:${values.length}">${values.map(({title,value,ratio,n})=>`<div><b>${value}</b><div class="tr-track"><i style="height:${100*(ratio??0)}%"></i></div><small>${title}</small>${n===undefined?'':`<small>n=${n}</small>`}</div>`).join('')}</div>`;
}
function card(id,title,subtitle,body){cards[id]={title,subtitle,body};return active.includes(id)?`<section class="tr-card tr-${id}"><div class="tr-row tr-between"><h2>${title}</h2>${button('expand','<svg aria-hidden="true" class="vector-icon" viewBox="0 0 24 24"><path d="M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5"/></svg>',`data-module="${id}" aria-label="Expandir ${title}"`)}</div><small>${subtitle}</small>${body}</section>`:'';}
function analytics(dates,records,facts,today,b){
  const w=M.weekly(dates,records), r=M.recovery(dates,records), past=M.previousPeriod(dates), old=M.recovery(past,records), ex=M.execution(dates,facts), oldEx=M.execution(past,facts), init=M.mood(dates,records,facts), per=M.perception(dates,records,facts), cap=M.capacity(dates,facts);
  const ranks=w.days.map((v,i)=>({...v,i})).filter(v=>v.n>=M.policy.weekdayMin).sort((a,b)=>b.rate-a.rate);
  const canCompare=w.work.n>=M.policy.comparisonMin&&w.rest.n>=M.policy.comparisonMin;
  const observations=insights(dates,records,facts);
  const histogram=Object.entries(cap.bins);
  return `<div class="tr-row tr-between tr-science-header"><div><h2>Vector Insights</h2><small>Análise local · regras exploratórias, não diagnósticos</small></div>${button('custom','Personalizar painel')}</div><div class="tr-insights">${observations.map(i=>`<article class="tr-card"><h3>${esc(i.title)}</h3><p>${esc(i.pattern)}</p><p>${esc(i.suggestion)}</p><small>${period(i.from,i.to)}${i.previousFrom?` × ${period(i.previousFrom,i.previousTo)}`:''} · n=${i.n} · ${i.id}</small></article>`).join('')||`<article class="tr-card">${dates.length?'Nenhum padrão ultrapassou os limites exploratórios neste intervalo.':'Selecione um intervalo válido para analisar.'}</article>`}</div><div class="tr-science">
    ${card('heat',`${modules.heat} · ${year}`,'Ano completo · selecione um dia',heatmap(records,today))}
    ${card('trend',modules.trend,'Média móvel de dias produtivos entre registros',`<div class="tr-row tr-tabs">${[7,14,30].map(n=>button('window',`${n} dias`,`data-n="${n}" aria-pressed="${width===n}"`)).join('')}</div>${line(M.moving(dates,records,width))}<small>Janelas com menos de metade dos dias registrados ficam vazias.</small>`)}
    ${card('week',modules.week,'Proporção por dia · tamanho da amostra',columns(w.days.map((v,i)=>({title:week[i],value:pct(v.rate),ratio:v.rate,n:v.n})))+empty(canCompare?`Dias úteis ${pct(w.work.rate)} (n=${w.work.n}) · fim de semana ${pct(w.rest.rate)} (n=${w.rest.n})`:`Dias úteis n=${w.work.n} · fim de semana n=${w.rest.n}. Amostra insuficiente para comparar.`)+(ranks.length>=2&&ranks[0].rate>ranks.at(-1).rate?row(`Maior: ${week[ranks[0].i]} ${pct(ranks[0].rate)}`,`Menor: ${week[ranks.at(-1).i]} ${pct(ranks.at(-1).rate)}`):''))}
    ${card('recovery',modules.recovery,'Dias R/X consecutivos até o próximo V',`<p class="tr-number">${num(r.mean)} <small>dias em média</small></p>${row('Mediana',num(r.median))}${row('Episódios completos',r.closed.length)}${row('Interrompidos ou parciais',r.interrupted.length)}${r.open?row('Ainda em observação',`${r.open.length} dia(s)`):''}${r.closed.length>=M.policy.recoveryMin&&old.closed.length>=M.policy.recoveryMin?row(`Mediana anterior (n=${old.closed.length})`,num(old.median)):''}${r.closed.length?`<details><summary>Histórico de retomadas</summary><ul class="tr-list">${r.closed.map(e=>`<li>${period(e.from,e.to)} · ${e.length} dia(s)</li>`).join('')}</ul></details>`:empty('Sem episódios completos no intervalo. Lacunas interrompem a observação.')}`)}
    ${card('balance',modules.balance,'Somente dias até hoje',`<p class="tr-number">${pct(b.rate)}</p>${Object.entries(visualLabels).map(([k,l])=>row(l,b.counts[k])+fill(M.quotient(b.counts[k],b.n),k)).join('')}<small>Cobertura: ${b.n}/${b.eligible} dias · ${b.quality}</small>`)}
    ${card('execution',modules.execution,'Plano original × conclusão no mesmo dia',ex.series.length?`<p class="tr-number">${pct(ex.rate)}</p>${row('Concluídas do plano',`${ex.done}/${ex.planned}`)}${row('Fora do plano nesses dias',ex.outside)}${row('Dias com plano observado',ex.series.length)}${ex.series.length>=M.policy.comparisonMin&&oldEx.series.length>=M.policy.comparisonMin?row(`Taxa anterior (n=${oldEx.series.length})`,pct(oldEx.rate)):''}${line(dates.map(date=>{const s=ex.series.find(p=>p.date===date);return {date,value:s?M.quotient(s.done,s.planned):null,n:s?.planned||0};}),'Evolução da taxa de execução','Nenhum plano com tarefas neste período.')}`:empty('Aparece à medida que novos planos e conclusões forem registrados. Reagendar não altera o plano original.'))}
    ${card('mood',modules.mood,'Primeira disposição explícita × avaliação do dia',['alta','normal','baixa'].map((k,i)=>`<div class="tr-group"><div class="tr-row tr-between"><b>${['Motivado','Normal','Pra baixo'][i]}</b><small>n=${init[k].n}</small></div>${fill(init[k].rate)}<small>${init[k].n?`${pct(init[k].rate)} produtivos · R ${init[k].counts.r} · X ${init[k].counts.x}`:'Sem pares observados'}</small></div>`).join('')+'<small>Associação descritiva, sem interpretação causal.</small>')}
    ${card('perception',modules.perception,'Tarefas concluídas por avaliação do dia',Object.entries(visualLabels).map(([k,l])=>`<div class="tr-group"><div class="tr-row tr-between"><b>${l}</b><small>${per[k].n?`${num(per[k].median)} · mediana`:'—'} · n=${per[k].n}</small></div>${fill(M.quotient(per[k].median??0,Math.max(1,...Object.values(per).map(v=>v.median??0))),k)}</div>`).join('')+'<small>Só entram dias com avaliação e execução observadas.</small>')}
    ${card('capacity',modules.capacity,'Distribuição de tarefas concluídas por dia',cap.n?`<p class="tr-number">${num(cap.median)} <small>mediana</small></p>${histogram.map(([k,n])=>row(`${k} tarefa(s)`,`${n} dia(s)`)+fill(n/cap.n)).join('')}${row('Contagem mais frequente',cap.modes.join(', '))}${row('Dias analisados',cap.n)}<small>Contagem não mede dificuldade, duração nem qualidade.</small>`:empty('Sem conclusões observadas neste período. Dias sem observação não contam como zero.'))}
  </div>`;
}
function savePreferences(){try{localStorage.setItem(pref,JSON.stringify(active));}catch{root.querySelector('#tr-live').textContent='Preferências não puderam ser salvas.';}}
function renderDialog(){
  if(dialogMode==='custom') dialog.querySelector('.tr-dialog-body').innerHTML=`<p>Escolha as análises que deseja acompanhar.</p><div class="tr-options">${ids.map(id=>`<label><input type="checkbox" data-choice="${id}" ${active.includes(id)?'checked':''}> ${modules[id]}</label>`).join('')}</div>${button('reset','Restaurar configuração padrão')}`;
  else if(cards[dialogMode]) dialog.querySelector('.tr-dialog-body').innerHTML=`<small>${cards[dialogMode].subtitle}</small>${cards[dialogMode].body}`;
}
function showDialog(id,opener){dialogMode=id;origin=opener;dialog.querySelector('h2').textContent=id==='custom'?'Personalizar Trajetória':cards[id].title;renderDialog();dialog.showModal();}
function render(force=false){
  if(root.hidden)return;
  const today=M.civil(new Date()), {records,facts}=store.view(), info=store.info();
  const stamp=JSON.stringify([records,facts,info,today,selected,month,year,mode,width,from,to,active,window.plannerBridge.getRecordedStudyProgress(),window.lifeProjects?.list()]);
  if(!force&&stamp===lastRender)return;lastRender=stamp;
  const scroll=content.querySelector('.tr-heat-scroll')?.scrollLeft||0;
  const dates=mode==='month'?M.daysBetween(month+'-01',selectedMonthEnd()):mode==='year'?M.daysBetween(`${month.slice(0,4)}-01-01`,`${month.slice(0,4)}-12-31`):M.daysBetween(from,to);
  const observed=dates.filter(d=>d<=today), b=M.balance(observed,records), s=M.streaks(records,today), mark=records[selected];
  const stat=(label,val,sub,t='none')=>`<div class="tr-card tr-stat" data-tone="${t}"><small>${label}</small><strong>${val}</strong><small>${sub}</small></div>`;
  const syncText=info.connection==='sqlite'?'Banco local':info.connection==='browser'?'Somente neste navegador':info.connection==='checking'?'Verificando banco local':'Sem conexão com o banco';
  const advances=(window.lifeProjects?.list()||[]).flatMap(project=>project.history.filter(e=>{const d=new Date(e.date);return Number.isFinite(+d)&&observed.includes(M.civil(d));}).map(e=>({...e,project}))).sort((a,b)=>b.date.localeCompare(a.date));
  const study=window.plannerBridge.getRecordedStudyProgress(), studyDone=observed.reduce((n,d)=>n+(Array.isArray(study[d])?new Set(study[d]).size:0),0);
  content.innerHTML=`<div class="tr-row tr-between tr-toolbar"><div class="tr-row tr-tabs" role="group" aria-label="Período">${[['month','Mês'],['year','Ano'],['range','Período']].map(([k,l])=>button('mode',l,`data-mode="${k}" aria-pressed="${mode===k}"`)).join('')}</div>${mode==='range'?`<div class="tr-row"><label>Início <input type="date" data-range="from" value="${esc(from)}"></label><label>Fim <input type="date" data-range="to" value="${esc(to)}"></label></div>`:`<div class="tr-row">${button('prev','‹','aria-label="Período anterior"')}<strong>${mode==='year'?month.slice(0,4):fmt(month+'-01',{month:'long',year:'numeric'})}</strong>${button('next','›','aria-label="Próximo período"')}${button('today','Hoje')}</div>`}</div>
  <div class="tr-metrics">${stat('Sequência atual',`${s.current} dias`,'Dias V consecutivos','accent')}${stat('Recorde histórico',`${s.best} dias`,'Maior sequência V','accent')}${stat('Dias produtivos',b.counts.v,`${s.total} no histórico`,'v')}${stat('Dias ruins',b.counts.r,'R','r')}${stat('Dias inativos',b.counts.x,'X','x')}${stat('Proporção produtiva',pct(b.rate),`Entre ${b.n} dias registrados`,'v')}</div>
  <div class="tr-main"><section class="tr-card"><div class="tr-row tr-between"><h2>Calendário de produtividade</h2><small>${b.n} registros</small></div>${dates.length?calendar(dates,records,today):empty('Selecione um intervalo válido de até 3.660 dias.')}${legend()}</section><section class="tr-card tr-detail"><small>DIA SELECIONADO</small><h2>${fmt(selected,{day:'numeric',month:'long',year:'numeric'})}</h2><p>${selected>today?'Data futura':markLabel(mark)}</p><div class="tr-options">${Object.entries(M.labels).map(([k,l])=>button('mark',`<b>${k.toUpperCase()}</b> ${l}`,`data-mark="${k}" data-tone="${k}" aria-pressed="${mark===k}" ${selected>today?'disabled':''}`)).join('')}${button('mark','Limpar registro',`data-mark="" ${!mark||selected>today?'disabled':''}`)}</div><hr><h2>Distribuição do período</h2>${bar(b.counts,b.n)}${Object.entries(M.labels).map(([k,l])=>row(l,b.counts[k])).join('')}<hr><small>${b.eligible-b.n} dias sem registro até hoje. Dias futuros não entram na cobertura.</small><div class="tr-storage"><small>${syncText}${info.pending?` · ${info.pending} pendente(s)`:''}${info.legacy?` · ${info.legacy} legado(s) deste navegador`:''}</small>${info.connection==='sqlite'&&info.legacy?button('import','Enviar registros legados'):''}</div></section></div>
  ${analytics(observed,records,facts,today,b)}<details class="tr-card tr-history"><summary>Estudos e avanços em projetos</summary><p>${studyDone} conclusão(ões) de estudo no período.</p>${advances.map(e=>`<div>${button('project',esc(e.project.title),`data-project="${esc(e.project.id)}"`)} <small>${fmt(M.civil(new Date(e.date)))}</small><p>${esc(e.note)}</p></div>`).join('')||'<p>Nenhum avanço registrado no período.</p>'}</details>`;
  const heat=content.querySelector('.tr-heat-scroll');if(heat)heat.scrollLeft=scroll;
  if(clickFocus){content.querySelector(clickFocus)?.focus({preventScroll:true});clickFocus='';}
  if(dialog.open&&dialogMode!=='custom')renderDialog();
}
function onClick(event){
  const el=event.target.closest('button');if(!el)return;
  const today=M.civil(new Date()), a=el.dataset.action;
  const focus=`[data-action="${a}"]${el.hasAttribute('data-mode')?`[data-mode="${el.dataset.mode}"]`:el.hasAttribute('data-n')?`[data-n="${el.dataset.n}"]`:el.hasAttribute('data-mark')?`[data-mark="${el.dataset.mark}"]`:''}`;
  if(el.dataset.day){selected=el.dataset.day;if(el.classList.contains('th-cell')){month=selected.slice(0,7);mode='month';if(dialog.open){origin=null;dialog.close();}}clickFocus=`.tr-day[data-day="${selected}"]`;render(true);return;}
  if(a==='expand'||a==='custom'){showDialog(a==='custom'?'custom':el.dataset.module,el);return;}
  if(a==='reset'){active=ids;savePreferences();render();renderDialog();dialog.querySelector('[data-action="reset"]').focus();return;}
  if(a==='heat-focus'){const grid=el.closest('.tr-card,.tr-dialog-body').querySelector('.tr-heat');(grid.querySelector('[aria-pressed="true"]')||grid.querySelector('button'))?.focus();return;}
  if(a==='project'){window.lifeProjects?.open(el.dataset.project);return;}
  if(a==='mark'){try{clickFocus=el.dataset.mark?focus:'.tr-options button';store.status(selected,el.dataset.mark);root.querySelector('#tr-live').textContent='Registro atualizado.';}catch{root.querySelector('#tr-live').textContent='Não foi possível guardar a alteração.';}return;}
  if(a==='import'){if(confirm('Enviar os registros deste navegador ao banco local? Dias já existentes no banco serão preservados.'))store.importLegacy();return;}
  if(a==='mode'){mode=el.dataset.mode;if(mode==='range'){from=month+'-01';to=selectedMonthEnd();}}
  else if(a==='prev'||a==='next'){const m=nextMonth(month,(a==='prev'?-1:1)*(mode==='year'?12:1));if(!M.validDate(m+'-01'))return;month=m;year=+m.slice(0,4);selected=m+'-01';}
  else if(a==='today'){selected=today;month=today.slice(0,7);year=+month.slice(0,4);}
  else if(a==='heat-prev'||a==='heat-next')year=Math.min(9999,Math.max(1000,year+(a==='heat-prev'?-1:1)));
  else if(a==='window')width=Number(el.dataset.n);
  else return;
  if(dialog.open) {render();dialog.querySelector(focus)?.focus();}else{clickFocus=focus;render();}
}
root.addEventListener('click',onClick);
root.addEventListener('change',event=>{const el=event.target;if(el.dataset.range){if(el.dataset.range==='from')from=el.value;else to=el.value;render();content.querySelector(`[data-range="${el.dataset.range}"]`)?.focus();}if(el.dataset.choice){active=ids.filter(id=>id===el.dataset.choice?el.checked:active.includes(id));savePreferences();render();}});
root.addEventListener('keydown',event=>{if(!event.target.matches('.th-cell'))return;const n={ArrowLeft:-7,ArrowRight:7,ArrowUp:-1,ArrowDown:1}[event.key];if(!n)return;event.preventDefault();event.target.parentElement.querySelector(`[data-day="${M.dayOffset(event.target.dataset.day,n)}"]`)?.focus();});
dialog.addEventListener('close',()=>{(origin?.isConnected?origin:content.querySelector(`[data-module="${dialogMode}"]`)||content.querySelector('[data-action="custom"]'))?.focus();dialogMode='';});
window.addEventListener('vector-trajectory-change',()=>render());
window.vectorTrajectory={render};
if(!root.hidden)render();