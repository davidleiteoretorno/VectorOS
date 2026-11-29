(() => {
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('sw.js').catch(error => console.warn('Modo offline indisponível:', error));
  }
  const root = document.getElementById('today-view');
  const bridge = window.plannerBridge;
  const itemQueue = window.calendarItemQueue;
  const keys = ['weekly_planner_data','weekly_planner_history','calendar_events','weekly_planner_schedules','weekly_planner_week_start','weekly_planner_week_order','calendar_november_2026_tasks_imported','weekly_planner_october_2026_imported','life_today'];
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const day = (d = new Date()) => { return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`; };
  const read = () => { try { return JSON.parse(localStorage.getItem('life_today') || '{}'); } catch { return {}; } };
  const save = state => { try { localStorage.setItem('life_today', JSON.stringify(state)); } catch { alert('Não foi possível salvar. Exporte um backup e verifique o espaço disponível.'); location.reload(); } };
  const download = data => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(data,null,2)], {type:'application/json'})); a.download = 'backup-produtividade.json'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000); };
  const snapshot = () => ({format:'produtividade', version:1, storage:Object.fromEntries(keys.filter(k => localStorage.getItem(k) !== null).map(k => [k,localStorage.getItem(k)]))});
  const localBackupKey = 'calendar_local_backup_enabled';
  const localBackupAvailable = location.port === '8765' && ['localhost', '127.0.0.1'].includes(location.hostname);
  const backupHeaders = {'X-Calendar-Local': '1'};
  let lastSavedBackup;
  let backupInProgress = false;
  let backupMessage = '';

  function reportBackup(message) {
    backupMessage = message;
    const output = root.querySelector('#local-backup-status');
    if (output) output.textContent = message;
  }

  async function copyToLocalDatabase() {
    if (!localBackupAvailable || backupInProgress || localStorage.getItem(localBackupKey) !== '1') return;
    const data = snapshot();
    const body = JSON.stringify(data);
    if (!Object.keys(data.storage).length || body === lastSavedBackup) return;
    backupInProgress = true;
    try {
      const response = await fetch('/api/local-snapshot', {
        method: 'POST', headers: {...backupHeaders, 'Content-Type': 'application/json'}, body,
        signal: AbortSignal.timeout(5000)
      });
      if (!response.ok) throw Error('Falha ao gravar a cópia');
      lastSavedBackup = body;
      reportBackup('Cópia local atualizada.');
    } catch {
      reportBackup('Cópia local pendente. Os dados continuam neste navegador.');
    } finally {
      backupInProgress = false;
    }
  }

  async function downloadLocalBackup() {
    try {
      const response = await fetch('/api/local-snapshot', {headers: backupHeaders, signal: AbortSignal.timeout(5000)});
      if (!response.ok) throw Error('Cópia indisponível');
      download(validate(await response.json()));
    } catch {
      reportBackup('Nenhuma cópia local pôde ser baixada. Confira se o Docker está rodando.');
    }
  }
  const validDate = s => !s || /^\d{4}-\d{2}-\d{2}$/.test(s) && (() => { const d = new Date(s+'T12:00:00'); return !isNaN(d) && `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}` === s; })();
  function validate(data) {
    if (!data || data.format !== 'produtividade' || data.version !== 1 || !data.storage || typeof data.storage !== 'object' || Array.isArray(data.storage)) throw Error('Formato ou versão inválida.');
    for (const [k,v] of Object.entries(data.storage)) if (!keys.includes(k) || typeof v !== 'string') throw Error('Campo de armazenamento inválido.');
    for (const k of ['weekly_planner_data','weekly_planner_history','calendar_events','weekly_planner_schedules','life_today']) if (k in data.storage) JSON.parse(data.storage[k]);
    for (const k of ['weekly_planner_history','weekly_planner_schedules','life_today']) if (k in data.storage) { const v=JSON.parse(data.storage[k]); if (!v || typeof v !== 'object' || Array.isArray(v)) throw Error('Estrutura inv?lida: '+k); }
    if ('weekly_planner_data' in data.storage && !Array.isArray(JSON.parse(data.storage.weekly_planner_data))) throw Error('Semana inv?lida.');
    if ('weekly_planner_history' in data.storage) for (const [d,v] of Object.entries(JSON.parse(data.storage.weekly_planner_history))) if (!validDate(d) || !['v','r','x'].includes(v)) throw Error('Hist?rico inv?lido.');
    const validWeek = week => Array.isArray(week) && week.length === 7 && week.every(d => d && typeof d.day === 'string' && Array.isArray(d.subjects) && (d.status === undefined || ['', 'v', 'r', 'x'].includes(d.status)) && d.subjects.every(s => s && typeof s.title === 'string' && Array.isArray(s.subtasks) && s.subtasks.every(t => t && typeof t.text === 'string' && typeof t.done === 'boolean')));
    if ('weekly_planner_data' in data.storage && !validWeek(JSON.parse(data.storage.weekly_planner_data))) throw Error('Semana inválida.');
    if ('weekly_planner_schedules' in data.storage) for (const [date,week] of Object.entries(JSON.parse(data.storage.weekly_planner_schedules))) if (!date || !validDate(date) || !validWeek(week)) throw Error('Cronograma inválido.');
    if ('weekly_planner_week_start' in data.storage && (!data.storage.weekly_planner_week_start || !validDate(data.storage.weekly_planner_week_start))) throw Error('Data semanal inválida.');
    if ('weekly_planner_week_order' in data.storage && !['sunday-first','monday-first'].includes(data.storage.weekly_planner_week_order)) throw Error('Ordem semanal inválida.');
    for (const k of ['calendar_november_2026_tasks_imported','weekly_planner_october_2026_imported']) if (k in data.storage && !['true','false'].includes(data.storage[k])) throw Error('Marcador inválido.');
    if ('life_today' in data.storage) { const v=JSON.parse(data.storage.life_today); if ((v.focus !== undefined && typeof v.focus !== 'string') || (v.energy !== undefined && !['','baixa','normal','alta'].includes(v.energy)) || (v.area !== undefined && typeof v.area !== 'string') || (v.showArchived !== undefined && typeof v.showArchived !== 'boolean') || (v.priorities !== undefined && (!Array.isArray(v.priorities) || v.priorities.length > 3 || new Set(v.priorities).size !== v.priorities.length || v.priorities.some(id=>typeof id !== 'string'))) || (v.habits !== undefined && (!v.habits || typeof v.habits !== 'object' || Array.isArray(v.habits))) || (v.paused !== undefined && (!v.paused || typeof v.paused !== 'object' || Array.isArray(v.paused)))) throw Error('Preferências inválidas.'); }
    if ('calendar_events' in data.storage) {
      const items = JSON.parse(data.storage.calendar_events); const ids = new Set();
      if (!Array.isArray(items)) throw Error('Lista de tarefas inválida.');
      for (const item of items) {
        if (!item || typeof item.id !== 'string' || !item.id || ids.has(item.id) || typeof item.title !== 'string' || !item.title.trim() || !['task','event','appointment'].includes(item.kind) || typeof item.date !== 'string' || !validDate(item.date) || (item.dueDate !== undefined && (typeof item.dueDate !== 'string' || !validDate(item.dueDate))) || (item.done !== undefined && typeof item.done !== 'boolean')) throw Error('Tarefa, data ou ID inválido.');
        if (typeof (item.time ?? '') !== 'string' || !/^(|[0-2][0-9]:[0-5][0-9])$/.test(item.time ?? '') || (item.time && +item.time.slice(0,2)>23) || typeof (item.notes ?? '') !== 'string' || !['exam','deadline','appointment','other',undefined].includes(item.category) || (item.archived !== undefined && typeof item.archived !== 'boolean') || (item.area !== undefined && typeof item.area !== 'string')) throw Error('Campos de tarefa inválidos.');
        for (const key of ['endTime','departureTime']) if (item[key] !== undefined && (typeof item[key] !== 'string' || !/^(|[01][0-9]:[0-5][0-9]|2[0-3]:[0-5][0-9])$/.test(item[key]))) throw Error('Horário inválido.');
        if (item.confirmation !== undefined && !['confirmado','provisório','a confirmar'].includes(item.confirmation)) throw Error('Confirmação inválida.');
        ids.add(item.id);
      }
    }
    return data;
  }
  async function handleImport(event) {
    const preview = root.querySelector('#import-preview');
    try {
      const file = event.target.files[0];
      if (!file) return;
      if (file.size > 5 * 1024 * 1024) throw Error('Arquivo maior que 5 MB.');
      const data = validate(JSON.parse(await file.text()));
      const incoming = JSON.parse(data.storage.calendar_events || '[]');
      preview.textContent = `Arquivo validado: ${incoming.length} tarefas e compromissos, ${Object.keys(data.storage).length} grupos. Exporte um backup antes de continuar. `;
      for (const mode of ['Mesclar', 'Restaurar']) {
        const button = document.createElement('button');
        button.textContent = mode;
        button.onclick = () => {
          if (!confirm(`${mode} dados? Um backup anterior sera baixado. Confira o arquivo baixado.`)) return;
          const before = snapshot().storage;
          download(snapshot());
          const next = mode === 'Restaurar' ? {...data.storage} : {...before};
          if (mode === 'Mesclar') {
            const oldItems = JSON.parse(before.calendar_events || '[]');
            const ids = new Set(oldItems.map(i => i.id));
            next.calendar_events = JSON.stringify(oldItems.concat(incoming.filter(i => !ids.has(i.id))));
            for (const k of ['weekly_planner_history','weekly_planner_schedules']) {
              if (k in data.storage) next[k] = JSON.stringify({...JSON.parse(data.storage[k]), ...JSON.parse(before[k] || '{}')});
            }
            if ('life_today' in data.storage) next.life_today = JSON.stringify({...JSON.parse(data.storage.life_today), ...JSON.parse(before.life_today || '{}')});
            for (const k of keys) if (!(k in next) && k in data.storage) next[k] = data.storage[k];
          }
          try {
            for (const k of keys) if (k in next) localStorage.setItem(k,next[k]); else localStorage.removeItem(k);
            location.reload();
          } catch (error) {
            let recovered = true;
            for (const k of keys) try { if (k in before) localStorage.setItem(k,before[k]); else localStorage.removeItem(k); } catch { recovered = false; }
            preview.textContent = recovered ? 'Falha ao salvar. Dados anteriores restaurados; confira o backup baixado.' : 'Falha ao salvar e recuperar. Use o backup baixado para recuperar seus dados.';
          }
        };
        preview.append(button);
      }
    } catch (error) { preview.textContent = 'Importacao recusada: ' + error.message; }
  }
  let agendaDate;
  function render() {
    const state=read(), items=bridge.getItems(), today=day();
    const tasks=items.filter(i=>i.kind==='task');
    const currentDate = new Date(today + 'T12:00:00');
    const monday = new Date(currentDate);
    monday.setDate(currentDate.getDate() - (currentDate.getDay() + 6) % 7);
    const week = Array.from({length: 7}, (_, index) => {
      const date = new Date(monday);
      date.setDate(monday.getDate() + index);
      return {date, key: day(date)};
    });
    if (!week.some(entry => entry.key === agendaDate)) agendaDate = today;
    const agenda = items.filter(i => i.kind !== 'task' && i.date === agendaDate && !i.archived)
      .sort((a, b) => (a.time || '99').localeCompare(b.time || '99'));
    const weeklyTasks = tasks.filter(i => !i.archived && i.date >= week[0].key && i.date <= week[6].key);
    const weeklyDone = weeklyTasks.filter(i => i.done).length;
    const dateTitle = new Intl.DateTimeFormat('pt-BR', {weekday:'long', day:'numeric', month:'long'});
    const weekday = new Intl.DateTimeFormat('pt-BR', {weekday:'short'});
    const upcoming=items.filter(i=>i.kind!=='task' && !i.archived && (!i.date || i.date>today)).sort((a,b)=>(a.date||'9999').localeCompare(b.date||'9999')).slice(0,12);
    const conflicts=items.filter(i=>i.kind!=='task'&&!i.archived&&i.date&&i.departureTime).flatMap(i=>items.filter(j=>j!==i&&j.kind!=='task'&&!j.archived&&j.date===i.date&&j.time&&j.endTime&&j.time<i.time&&j.endTime>i.departureTime).map(j=>`${i.date}: ${j.title} pode conflitar com a saída para ${i.title}.`));
    const deadlines=tasks.filter(i=>!i.done&&!i.archived&&i.dueDate&&i.area!=='Projetos futuros').sort((a,b)=>a.dueDate.localeCompare(b.dueDate)).slice(0,5);
    const visible=tasks.filter(i => state.showArchived ? i.archived : !i.archived).filter(i => !state.area || (i.area||'Caixa de entrada')===state.area).sort((a,b)=>(state.priorities||[]).includes(b.id)-(state.priorities||[]).includes(a.id));
    const priorities=Array.isArray(state.priorities)?state.priorities:[];
    const selected=priorities.map(id=>tasks.find(t=>t.id===id&&!t.archived)).filter(Boolean);
    const dateLabel=d=>d?d.slice(8,10)+'/'+d.slice(5,7):'Sem data';
    const eventRow=i=>`<li class="life-event"><span class="life-date">${esc(dateLabel(i.date))}<small>${esc(i.time||'—')}</small></span><div><strong>${esc(i.title)}</strong><small>${esc(i.confirmation||'a confirmar')}${i.endTime?' · até '+esc(i.endTime):''}</small>${i.notes?`<small>${esc(i.notes)}</small>`:''}</div><button data-event-edit="${esc(i.id)}" aria-label="Editar compromisso">Editar</button></li>`;
    root.innerHTML=`<header class="life-hero"><h1>${esc(dateTitle.format(currentDate))}</h1><button type="button" id="new-task" class="life-primary">+ Nova tarefa</button></header>
      <section class="life-focus"><label for="today-focus">Foco da semana</label><input id="today-focus" maxlength="200" value="${esc(state.focus||'')}" placeholder="Qual é o foco desta semana?"></section>
      <div class="life-week" role="group" aria-label="Agenda da semana">${week.map(({date, key}) => `<button type="button" data-agenda-date="${key}" aria-pressed="${key === agendaDate}" ${key === today ? 'aria-current="date"' : ''} aria-label="${esc(dateTitle.format(date))}"><small>${esc(weekday.format(date))}</small><strong>${date.getDate()}</strong><span aria-hidden="true">${items.some(i => i.date === key && !i.archived) ? '•' : '&nbsp;'}</span></button>`).join('')}</div>
      <div class="life-grid"><div class="life-stack"><section class="life-card"><h2>Prioridades de hoje <small>${selected.filter(i=>i.done).length} de ${selected.length}</small></h2>${selected.map(i=>`<label class="life-priority"><input type="checkbox" data-done="${esc(i.id)}" ${i.done?'checked':''}><span>${esc(i.title)}<small>${esc(i.notes||i.area||'')}</small></span></label>`).join('')||'<p class="life-empty">Escolha até três tarefas na lista abaixo.</p>'}</section>
      <details class="life-card" id="quick-capture"><summary>Captura rápida</summary><form id="quick-form"><div class="life-capture"><input name="title" aria-label="Nova tarefa" placeholder="O que precisa fazer?" maxlength="120" required><button class="life-primary">Adicionar</button></div><details><summary>Área e datas (opcional)</summary><div class="life-fields"><label>Área <select name="area"><option>Caixa de entrada</option><option>Faculdade</option><option>Financeiro e profissional</option><option>Vida pessoal</option><option>Projetos futuros</option></select></label><label>Execução <input type="date" name="date"></label><label>Prazo <input type="date" name="dueDate"></label></div></details></form></details>
      <section class="life-card"><h2>Tarefas e próximas ações</h2><div class="life-fields"><label>Área <select id="area-filter"><option value="">Todas</option>${['Caixa de entrada','Faculdade','Financeiro e profissional','Vida pessoal','Projetos futuros'].map(a=>`<option ${state.area===a?'selected':''}>${a}</option>`).join('')}</select></label><button id="toggle-archive">${state.showArchived?'Ver ativas':'Ver arquivadas'}</button></div><ul class="today-list">${visible.filter(i=>state.area||i.area!=='Projetos futuros').map(i=>`<li><label class="life-priority"><input type="checkbox" data-done="${esc(i.id)}" ${i.done?'checked':''}><span>${esc(i.title)}<small>${esc(i.area||'Caixa de entrada')} ${i.date?' · '+esc(dateLabel(i.date)):''} ${i.dueDate?' · prazo '+esc(dateLabel(i.dueDate)):''}</small></span></label>${i.notes?`<small>${esc(i.notes)}</small>`:''}<div class="life-actions"><label><input type="checkbox" data-priority="${esc(i.id)}" ${priorities.includes(i.id)?'checked':''}> Prioridade</label><button data-edit="${esc(i.id)}">Editar</button><button data-postpone="${esc(i.id)}">Reagendar</button><button data-archive="${esc(i.id)}">${i.archived?'Recuperar':'Arquivar'}</button></div></li>`).join('')||'<li class="life-empty">Nenhuma tarefa nesta lista.</li>'}</ul></section></div>
      <aside class="life-stack"><section class="life-card"><h2>Agenda <small>${esc(dateLabel(agendaDate))}</small></h2><ul>${agenda.map(eventRow).join('')||'<li class="life-empty">Nenhum compromisso neste dia.</li>'}</ul></section>
      <section class="life-card life-progress"><h2>Progresso semanal</h2>${weeklyTasks.length ? `<strong>${Math.round(100 * weeklyDone / weeklyTasks.length)}%</strong><progress aria-label="Tarefas concluídas na semana" value="${weeklyDone}" max="${weeklyTasks.length}"></progress><small>${weeklyDone} de ${weeklyTasks.length} tarefas com data concluídas</small>` : '<p class="life-empty">Nenhuma tarefa com data nesta semana.</p>'}</section>
      <details class="life-card"><summary>Disposição</summary><label for="today-energy">Como você está hoje?</label> <select id="today-energy"><option value="">Não informar</option>${['baixa','normal','alta'].map(v=>`<option ${state.energy===v?'selected':''}>${v}</option>`).join('')}</select><p>${state.energy==='baixa'?'Escolha uma ação essencial.':state.energy==='alta'?'Avance se houver tempo, sem criar novas obrigações.':''}</p></details><section class="life-card"><h2>Próximos compromissos</h2><ul>${upcoming.slice(0,5).map(eventRow).join('')||'<li class="life-empty">Nenhum compromisso futuro.</li>'}</ul>${upcoming.length>5?`<details><summary>Ver mais</summary><ul>${upcoming.slice(5).map(eventRow).join('')}</ul></details>`:''}</section>
      ${conflicts.length?`<section class="life-card"><h2>Deslocamentos a verificar</h2><ul>${conflicts.map(c=>`<li>${esc(c)}</li>`).join('')}</ul></section>`:''}
      <section class="life-card"><h2>Prazos</h2><ul>${deadlines.map(i=>`<li class="life-event"><span class="life-date">${esc(dateLabel(i.dueDate))}</span>${esc(i.title)}</li>`).join('')||'<li class="life-empty">Nenhum prazo registrado.</li>'}</ul></section>
      <section class="life-card"><h2>Hábitos opcionais</h2><p class="life-empty">Cada dia começa independente.</p>${(Array.isArray(state.habitLabels)&&state.habitLabels.length===3?state.habitLabels:['Leitura','Movimento','Preparar para dormir']).map((h,n)=>`<div class="life-habit"><label><input type="checkbox" data-habit="${n}" ${state.habits?.[today]?.[n]?'checked':''} ${state.paused?.[n]?'disabled':''}> ${esc(h)}</label><button type="button" data-pause="${n}">${state.paused?.[n]?'Retomar':'Pausar'}</button></div>`).join('')}</section></aside></div>
      <details class="life-card life-backup" ${items.length?'':'open'}><summary>Dados e transferência</summary><p>Dados locais neste navegador e endereço.</p><button id="export-data">Exportar JSON</button> <label>Importar JSON <input id="import-data" type="file" accept="application/json,.json"></label><div id="import-preview" aria-live="polite"></div>${localBackupAvailable ? `<p><label><input type="checkbox" id="enable-local-backup" ${localStorage.getItem(localBackupKey)==='1'?'checked':''}> Manter uma cópia atualizada no Docker</label></p><button type="button" id="download-local-backup">Baixar cópia do Docker</button><p id="local-backup-status" role="status">${esc(backupMessage)}</p>` : ''}</details><p id="today-message" role="status"></p>`;
    root.querySelector('#new-task').onclick = () => {
      root.querySelector('#quick-capture').open = true;
      root.querySelector('#quick-form input[name="title"]').focus();
    };
    root.querySelectorAll('[data-agenda-date]').forEach(button => {
      button.onclick = () => {
        agendaDate = button.dataset.agendaDate;
        render();
        root.querySelector('[data-agenda-date][aria-pressed="true"]').focus();
      };
    });
    root.querySelector('#today-focus').onchange=e=>{state.focus=e.target.value;save(state)};
    root.querySelector('#today-energy').onchange=e=>{state.energy=e.target.value;save(state);render()};
    root.querySelector('#area-filter').onchange=e=>{state.area=e.target.value;save(state);render()};
    root.querySelector('#toggle-archive').onclick=()=>{state.showArchived=!state.showArchived;save(state);render()};
    root.querySelectorAll('[data-event-edit]').forEach(el=>el.onclick=()=>bridge.editItem(items.find(i=>i.id===el.dataset.eventEdit)));
    root.querySelector('#quick-form').onsubmit=e=>{e.preventDefault();const f=new FormData(e.target);if(!f.get('title').trim())return;items.push({id:crypto.randomUUID(),kind:'task',title:f.get('title').trim(),date:f.get('date'),dueDate:f.get('dueDate'),area:f.get('area'),time:'',category:'other',notes:'',done:false});bridge.saveItems(items);};
    root.querySelectorAll('[data-done]').forEach(el=>el.onchange=()=>{items.find(i=>i.id===el.dataset.done).done=el.checked;bridge.saveItems(items)});
    root.querySelectorAll('[data-priority]').forEach(el=>el.onchange=()=>{let p=priorities.filter(id=>id!==el.dataset.priority);if(el.checked){if(p.length>=3){alert('Escolha no máximo três prioridades.');el.checked=false;return}p.push(el.dataset.priority)}state.priorities=p;save(state);render()});
    root.querySelectorAll('[data-archive]').forEach(el=>el.onclick=()=>{const i=items.find(x=>x.id===el.dataset.archive);i.archived=!i.archived;if(i.archived){state.priorities=priorities.filter(id=>id!==i.id);save(state)}bridge.saveItems(items)});
    root.querySelectorAll('[data-edit]').forEach(el=>el.onclick=()=>{
      const item=items.find(x=>x.id===el.dataset.edit);
      const dialog=document.createElement('dialog');
      dialog.className='today-edit-dialog';
      dialog.innerHTML=`<form method="dialog"><h2>Editar tarefa</h2><label>Título <input name="title" required maxlength="120" value="${esc(item.title)}"></label><label>Área <select name="area">${['Caixa de entrada','Faculdade','Financeiro e profissional','Vida pessoal','Projetos futuros'].map(a=>`<option ${a===(item.area||'Caixa de entrada')?'selected':''}>${a}</option>`).join('')}</select></label><label>Data de execução <input name="date" type="date" value="${esc(item.date)}"></label><label>Prazo <input name="dueDate" type="date" value="${esc(item.dueDate||'')}"></label><label>Observações <textarea name="notes" maxlength="500">${esc(item.notes||'')}</textarea></label><div><button value="cancel" formnovalidate>Cancelar</button> <button value="save">Salvar</button></div></form>`;
      root.append(dialog);
      dialog.addEventListener('close',()=>{if(dialog.returnValue==='save'){const f=new FormData(dialog.querySelector('form'));const title=f.get('title').trim();if(title && validDate(f.get('date')) && validDate(f.get('dueDate'))){Object.assign(item,{title,area:f.get('area'),date:f.get('date'),dueDate:f.get('dueDate'),notes:f.get('notes')});bridge.saveItems(items);}}dialog.remove()});
      dialog.showModal();
    });
    root.querySelectorAll('[data-postpone]').forEach(el=>el.onclick=()=>{const i=items.find(x=>x.id===el.dataset.postpone);const v=prompt('Nova data de execução (AAAA-MM-DD; vazio para caixa de entrada):',i.date);if(v!==null){if(!validDate(v)){alert('Data inválida.');return}i.date=v;bridge.saveItems(items)}});
    root.querySelectorAll('[data-habit]').forEach(el=>el.onchange=()=>{state.habits=state.habits||{};state.habits[today]=state.habits[today]||{};state.habits[today][el.dataset.habit]=el.checked;save(state)});
    root.querySelectorAll('[data-pause]').forEach(el=>el.onclick=()=>{state.paused=state.paused||{};state.paused[el.dataset.pause]=!state.paused[el.dataset.pause];save(state);render()});
    if (itemQueue?.available) {
      const transfers = root.querySelector('.life-backup');
      transfers.insertAdjacentHTML('beforeend', `<p><label><input type="checkbox" id="enable-item-queue" ${itemQueue.enabled() ? 'checked' : ''}> Sincronizar itens com o Docker local</label></p><button type="button" id="item-queue-import" ${itemQueue.enabled() ? '' : 'disabled'}>Enviar itens existentes ao Docker</button><p id="item-queue-status" role="status">${esc(itemQueue.getStatus())}</p><div id="item-queue-conflict" ${itemQueue.hasConflict() ? '' : 'hidden'}><button type="button" id="item-queue-keep">Manter minhas alterações</button> <button type="button" id="item-queue-use-db" ${itemQueue.canUseDatabase() ? '' : 'disabled'}>Usar versão do banco</button></div>`);
      root.querySelector('#enable-item-queue').onchange = event => {
        itemQueue.setEnabled(event.target.checked);
        root.querySelector('#item-queue-import').disabled = !event.target.checked;
      };
      root.querySelector('#item-queue-import').onclick = itemQueue.importExisting;
      if (itemQueue.selective) {
        transfers.insertAdjacentHTML('beforeend', '<button type="button" id="download-item-history">Baixar histórico de itens do Docker</button><p id="item-history-status" role="status"></p>');
        root.querySelector('#download-item-history').onclick = async event => {
          const button = event.currentTarget;
          const output = root.querySelector('#item-history-status');
          button.disabled = true;
          output.textContent = 'Buscando histórico…';
          try {
            const items = await itemQueue.getCompleteHistory();
            download({format: 'produtividade', version: 1, storage: {calendar_events: JSON.stringify(items)}});
            output.textContent = 'Histórico pronto para baixar.';
          } catch {
            output.textContent = 'O histórico está indisponível. Verifique a conexão com o Docker.';
          } finally {
            button.disabled = false;
          }
        };
      }
      root.querySelector('#item-queue-keep').onclick = () => itemQueue.resolveConflict(false);
      root.querySelector('#item-queue-use-db').onclick = () => itemQueue.resolveConflict(true);
    }
    root.querySelector('#export-data').onclick=()=>download(snapshot());
    root.querySelector('#import-data').onchange=handleImport;
    if (localBackupAvailable) {
      root.querySelector('#enable-local-backup').onchange = event => {
        if (event.target.checked) {
          localStorage.setItem(localBackupKey, '1');
          lastSavedBackup = undefined;
          reportBackup('Gravando a cópia local…');
          void copyToLocalDatabase();
        } else {
          localStorage.removeItem(localBackupKey);
          reportBackup('Atualização automática desativada.');
        }
      };
      root.querySelector('#download-local-backup').onclick = downloadLocalBackup;
    }
  }
  window.renderToday=render; render();
  if (localBackupAvailable) {
    void copyToLocalDatabase();
    setInterval(copyToLocalDatabase, 5000);
    window.addEventListener('online', copyToLocalDatabase);
  }
  let renderedDay=day();
  setInterval(()=>{ if(day()!==renderedDay){renderedDay=day();render();} },30000);
})();
