(() => {
  const bridge = window.plannerBridge, projects = window.lifeProjects, queue = window.calendarItemQueue;
  const byId = id => document.getElementById(id);
  const dialog = byId('workspace-dialog'), content = byId('workspace-content');
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const normalize = value => String(value ?? '').normalize('NFD').replace(/\p{M}/gu,'').toLowerCase();
  const key = d => `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
  const shift = (date, days) => { const d = new Date(date); d.setDate(d.getDate()+days); return d; };
  const label = date => new Date(date+'T12:00:00').toLocaleDateString('pt-BR');
  const weekdays = ['Domingo','Segunda-feira','Terça-feira','Quarta-feira','Quinta-feira','Sexta-feira','Sábado'];
  const dateOf = stamp => { const d = new Date(stamp); return Number.isNaN(+d) ? '' : key(d); };
  let opener;
  function show(title, markup) {
    opener = document.activeElement;
    byId('workspace-title').textContent = title;
    content.innerHTML = markup;
    dialog.showModal();
  }
  dialog.addEventListener('close', () => { if (document.activeElement === document.body) opener?.focus(); });

  function search() {
    if (document.querySelector('dialog[open]')) return;
    show('Busca global', '<label for="workspace-query">Buscar no VectorOS</label><input type="search" id="workspace-query" maxlength="160" placeholder="Tarefas, agenda, projetos, ideias e estudos"><p id="search-status" role="status"></p><ul class="life-history" id="search-results"></ul>');
    const input = byId('workspace-query'), out = byId('search-results');
    const entries = [];
    const add = (type, title, extra, fields, open) => entries.push({type,title,extra, index:normalize([title,type,...fields].join(' ')),open});
    for (const item of bridge.getItems()) {
      const type = item.kind === 'task' ? 'Tarefa' : item.kind === 'appointment' ? 'Compromisso' : 'Evento';
      add(type, item.title, [item.date && label(item.date),item.archived && 'Arquivado'].filter(Boolean).join(' · '), [item.notes,item.area,item.date,item.dueDate], () => item.kind === 'task' ? window.lifeTaskEditor(item) : bridge.editItem(item));
    }
    for (const p of projects.list()) add('Projeto',p.title,p.stage,[p.goal,p.objectives,p.notes,p.resume,p.milestone],() => projects.open(p.id));
    for (const i of projects.ideas()) add('Ideia',i.title || i.body.slice(0,100),i.archived ? 'Arquivada' : i.tags,[i.body,i.tags],() => projects.openIdea(i.id));
    const now = new Date();
    for (let offset=0; offset<7; offset++) {
      const date = shift(now,offset), day = key(date);
      for (const s of bridge.getStudies(day)) add('Estudos',s.title,weekdays[date.getDay()],s.subtasks.map(t=>t.text),() => bridge.openStudyDay(day));
    }
    let shown = [];
    const render = () => {
      const words = normalize(input.value).trim().split(/\s+/).filter(Boolean);
      const found = words.length ? entries.filter(entry=>words.every(word=>entry.index.includes(word))) : [];
      shown = found.slice(0,40);
      byId('search-status').textContent = !words.length ? 'Digite para pesquisar nos registros deste navegador.' : found.length ? `${found.length} resultado(s)${found.length>shown.length?' · refine para ver os demais':''}` : 'Nenhum resultado.';
      out.innerHTML = shown.map((entry,index)=>`<li><button type="button" data-result="${index}"><strong>${esc(entry.title)}</strong><small>${esc(entry.type)}${entry.extra?' · '+esc(entry.extra):''}</small></button></li>`).join('');
    };
    input.addEventListener('input',render);
    input.addEventListener('keydown',event=>{ if (event.key==='ArrowDown' && shown.length) { event.preventDefault(); out.querySelector('button')?.focus(); } });
    out.addEventListener('click',event=>{ const button = event.target.closest('[data-result]'); if (button) { dialog.close(); shown[Number(button.dataset.result)].open(); } });
    render(); input.focus();
  }

  function metrics(first,last) {
    const from = key(first), to = key(last), current = key(new Date());
    const tasks = bridge.getItems().filter(i=> i.kind==='task' && !i.archived && i.date && i.date>=from && i.date<=to);
    let planned = 0, done = 0;
    const studyProgress = bridge.getRecordedStudyProgress();
    for (let date = first; date <= last; date = shift(date,1)) {
      const entries = bridge.getStudies(key(date), studyProgress).flatMap(s=>s.subtasks.length?s.subtasks:[s]);
      planned += entries.length;
      const completed = entries.filter(i=>i.done).length;
      done += completed;
    }
    const advances = projects.list().flatMap(project=>project.history.map(entry=>({...entry, project})));
    const recordedStudies = Object.entries(studyProgress).filter(([date, ids])=>date>=from && date<=to && date<=current && Array.isArray(ids) && ids.length);
    return {tasks:tasks.length, taskDone:tasks.filter(i=>i.done).length, planned, done, studyDays:recordedStudies.length, recordedDone:recordedStudies.reduce((sum,[, ids])=>sum+new Set(ids).size,0),
      advances:advances.filter(entry=>{const date=dateOf(entry.date); return date>=from && date<=to;}).sort((a,b)=>b.date.localeCompare(a.date))};
  }
  const progress = (title, done, total) => `<div><strong>${title}</strong><span>${total ? `${done} de ${total}` : 'Nada planejado'}</span>${total ? `<progress aria-label="${title}" value="${done}" max="${total}"></progress>` : ''}</div>`;
  function renderWeek() {
    const section = byId('week-direction');
    if (!section) return;
    const now = new Date(), monday = shift(now,-((now.getDay()+6)%7)), sunday = shift(monday,6);
    const m = metrics(monday,sunday);
    const total=m.tasks+m.planned, done=m.taskDone+m.done;
    section.innerHTML = `<div class="direction-progress">${total?`<progress aria-label="Tarefas e estudos da semana" value="${done}" max="${total}"></progress><strong>${Math.round(100*done/total)}%</strong>`:'<small>Sem tarefas ou estudos planejados para esta semana.</small>'}</div><details><summary>Ver composição do progresso</summary><div class="workspace-progress">${progress('Tarefas da semana',m.taskDone,m.tasks)}${progress('Estudos da semana',m.done,m.planned)}<div><strong>Avanços em projetos</strong><span>${m.advances.length} registrado(s)</span></div></div><small>Tarefas pela data de execução; estudos pelo cronograma atual.</small></details>`;
  }
  function renderTrajectory() {
    const select = byId('trajectory-range');
    const render = () => {
      const last=new Date(), first=shift(last,1-Number(select.value)), m=metrics(first,last);
      const days=bridge.getRecordedDays().filter(date=>date>=key(first) && date<=key(last));
      const status={v:'Produtivo',r:'Dia ruim',x:'Dia inativo'};
      byId('trajectory-content').innerHTML = `<p>${label(key(first))} a ${label(key(last))}</p><div class="workspace-progress">${progress('Tarefas concluídas com execução no período',m.taskDone,m.tasks)}<div><strong>Estudos</strong><span>${m.recordedDone} item(ns) concluído(s) em ${m.studyDays} dia(s)</span></div><div><strong>Produtividade</strong><span>${days.length} dia(s) com status registrado</span></div></div><details><summary>Dias registrados</summary><ul class="life-history">${days.sort().reverse().map(date=>`<li>${label(date)} · ${esc(status[bridge.getDayStatus(date)])}</li>`).join('')||'<li>Sem registros no período.</li>'}</ul></details><h3>Avanços em projetos</h3><ul class="life-history">${m.advances.map((entry,index)=>`<li><button type="button" data-advance="${index}">${esc(entry.project.title)}</button> <small>${label(dateOf(entry.date))}</small><p>${esc(entry.note)}</p></li>`).join('')||'<li>Nenhum avanço registrado no período.</li>'}</ul>`;
      const dates=Array.from({length:Number(select.value)},(_,i)=>key(shift(first,i)));
      byId('trajectory-content').insertAdjacentHTML('beforeend',`<section class="life-card trajectory-heat"><h2>Mapa de produtividade</h2>${days.length?`<div class="heat-grid">${dates.map(date=>{const state=bridge.getDayStatus(date);return `<span class="heat-cell" data-status="${esc(state)}" title="${label(date)} · ${status[state]||'Sem registro'}"></span>`;}).join('')}</div><p>Produtivo · Dia ruim · Inativo · Sem registro. Datas e estados disponíveis em “Dias registrados”.</p>`:'<p>Sem registros no período.</p>'}</section>`);
      byId('trajectory-content').onclick=event=>{const button=event.target.closest('[data-advance]'); if(button) projects.open(m.advances[Number(button.dataset.advance)].project.id);};
    };
    select.onchange=render; render();
  }
  const badge=byId('workspace-sync');
  byId('nav-secondary').append(badge);
  function syncBadge() {
    const state = !queue?.available || !queue.enabled() ? 'local' : queue.hasConflict() ? 'conflict' : !navigator.onLine ? 'offline' : queue.getSyncState();
    const text={local:'Dados locais',conflict:'Conflito de sincronização',offline:'Sem conexão',pending:'Sincronização pendente',synced:'Itens sincronizados'}[state];
    if (badge.textContent!==text) {
      badge.textContent=text;
      byId('workspace-sync-status').textContent=text;
    }
    badge.dataset.state=state;
  }
  badge.onclick=()=>{bridge.openView('today'); const transfers=document.querySelector('#today-view .life-backup'); transfers.open=true; transfers.querySelector('summary').focus();};
  byId('workspace-search').onclick=search;
  byId('workspace-history').removeAttribute('aria-haspopup');
  byId('workspace-history').onclick=()=>{bridge.openView('trajectory'); byId('trajectory-view').querySelector('h1').focus();};
  byId('workspace-search').insertAdjacentHTML('afterbegin',window.vectorIcon('search'));
  window.addEventListener('vector-sync-status',syncBadge);
  window.addEventListener('online',syncBadge);
  window.addEventListener('offline',syncBadge);
  document.addEventListener('keydown',event=>{if ((event.ctrlKey||event.metaKey) && !event.altKey && event.key.toLowerCase()==='k' && !document.querySelector('dialog[open]')) {event.preventDefault();search();}});
  window.vectorWorkspace={renderWeek,renderTrajectory};
  syncBadge(); renderWeek();
})();