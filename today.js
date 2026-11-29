(() => {
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('sw.js').catch(error => console.warn('Modo offline indisponível:', error));
  }
  const root = document.getElementById('today-view');
  const bridge = window.plannerBridge;
  const itemQueue = window.calendarItemQueue;
  const projects = window.lifeProjects;
  const keys = ['weekly_planner_data','weekly_planner_history','calendar_events','weekly_planner_schedules','weekly_planner_week_start','weekly_planner_week_order','calendar_november_2026_tasks_imported','weekly_planner_october_2026_imported','life_today',projects.key,'study_week_template','study_daily_progress'];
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
    if (projects.key in data.storage) projects.validate(JSON.parse(data.storage[projects.key]));
    const studyId = id => typeof id === 'string' && /^[\w-]{1,128}$/.test(id);
    if ('study_week_template' in data.storage) {
      const template = JSON.parse(data.storage.study_week_template);
      const days = ['Domingo','Segunda-feira','Terça-feira','Quarta-feira','Quinta-feira','Sexta-feira','Sábado'];
      const ids = new Set();
      const entry = (item, key) => {
        if (!item || !studyId(item.id) || ids.has(item.id) || typeof item[key] !== 'string') return false;
        ids.add(item.id);
        return true;
      };
      if (!Array.isArray(template) || template.length !== 7 || !template.every((d,i) => d?.day === days[i] && Array.isArray(d.subjects)
        && d.subjects.every(s => entry(s,'title') && Array.isArray(s.subtasks) && s.subtasks.every(t => entry(t,'text'))))) throw Error('Cronograma fixo inválido.');
    }
    if ('study_daily_progress' in data.storage) {
      const progress = JSON.parse(data.storage.study_daily_progress);
      if (!progress || typeof progress !== 'object' || Array.isArray(progress) || !Object.entries(progress).every(([date, ids]) =>
        !!date && validDate(date) && Array.isArray(ids) && ids.every(studyId) && new Set(ids).size === ids.length)) throw Error('Progresso dos estudos inválido.');
    }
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
        if (item.projectId !== undefined && (typeof item.projectId !== 'string' || item.projectId.length > 128)) throw Error('Vínculo de projeto inválido.');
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
      const portfolio = data.storage[projects.key] && JSON.parse(data.storage[projects.key]);
      preview.textContent = `Arquivo validado: ${incoming.length} tarefas e compromissos${portfolio ? `, ${portfolio.projects.length} projetos e ${portfolio.ideas.length} ideias` : ''}. Para adicionar sem apagar os dados atuais, use Mesclar. `;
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
            for (const k of ['weekly_planner_history','weekly_planner_schedules','study_daily_progress']) {
              if (k in data.storage) next[k] = JSON.stringify({...JSON.parse(data.storage[k]), ...JSON.parse(before[k] || '{}')});
            }
            if ('life_today' in data.storage) next.life_today = JSON.stringify({...JSON.parse(data.storage.life_today), ...JSON.parse(before.life_today || '{}')});
            if (portfolio && before[projects.key]) next[projects.key] = JSON.stringify(projects.merge(portfolio, projects.validate(JSON.parse(before[projects.key]))));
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
  let agendaMode = 'today';
  let taskFilter = 'all';
  const energyModes = { baixa: 'Pra baixo', normal: 'Normal', alta: 'Motivado' };
  const areas = ['Caixa de entrada','Faculdade','Financeiro e profissional','Vida pessoal','Projetos futuros'];
  const dateLabel = d => d ? d.slice(8,10)+'/'+d.slice(5,7) : 'Sem data';
  const getPlan = (state, today) => state.planDate === today || !state.planDate ? (state.priorities || []) : [];
  const options = (values, selected) => values.map(([value,label]) => `<option value="${esc(value)}" ${value===selected?'selected':''}>${esc(label)}</option>`).join('');
  const calendarLink = item => item.date && !item.archived ? `<button type="button" data-calendar-item="${esc(item.id)}">Ver no calendário</button>` : '';

  function editTask(item, projectId = '') {
    const dialog = document.createElement('dialog');
    dialog.className = 'today-panel today-edit-dialog life-work-dialog';
    dialog.setAttribute('aria-labelledby', 'task-editor-title');
    const linkedProject = item?.projectId || projectId;
    const projectOptions = projects.list().map(p=>[p.id,p.title]);
    if (linkedProject && !projectOptions.some(([id]) => id === linkedProject)) projectOptions.push([linkedProject,'Projeto não disponível neste dispositivo']);
    dialog.innerHTML = `<form><h2 id="task-editor-title">${item?'Editar tarefa':'Nova tarefa'}</h2>
      <label>Título <input name="title" required maxlength="120" value="${esc(item?.title)}"></label>
      <label>Área <select name="area">${options(areas.map(a=>[a,a]),item?.area||areas[0])}</select></label>
      <label>Projeto <select name="projectId">${options([['','Sem projeto'],...projectOptions],linkedProject)}</select></label>
      <div class="life-form-columns"><label>Execução <input name="date" type="date" value="${esc(item?.date)}"></label><label>Prazo <input name="dueDate" type="date" value="${esc(item?.dueDate)}"></label></div>
      <label>Observações <textarea name="notes" maxlength="500">${esc(item?.notes)}</textarea></label>
      ${projectId && !item ? '<label class="life-inline-label"><input name="next" type="checkbox" checked> Definir como próxima ação</label>' : ''}
      <div class="life-actions"><button type="button" data-cancel>Cancelar</button><button class="life-primary">Salvar tarefa</button></div></form>`;
    document.body.append(dialog);
    const form = dialog.querySelector('form');
    form.querySelector('[data-cancel]').onclick = () => dialog.close();
    form.onsubmit = event => {
      event.preventDefault();
      const f = new FormData(form), title = f.get('title').trim(), items = bridge.getItems();
      const current = item && items.find(i => i.id === item.id);
      if (!title || !validDate(f.get('date')) || !validDate(f.get('dueDate'))) return;
      if (item && !current) { alert('A tarefa não está mais disponível.'); return; }
      const next = { ...(current || {id:crypto.randomUUID(),kind:'task',time:'',category:'other',done:false}), title,
        date:f.get('date'),dueDate:f.get('dueDate'),area:f.get('area'),notes:f.get('notes').trim(),projectId:f.get('projectId') };
      bridge.saveItems(current ? items.map(i => i.id === next.id ? next : i) : [...items,next]);
      if (f.get('next') && next.projectId && projects.setNextTask({id:next.projectId},next.id)) projects.renderIfVisible();
      dialog.close();
    };
    dialog.addEventListener('close',()=>dialog.remove(),{once:true});
    dialog.showModal();
  }
  window.lifeTaskEditor = editTask;

  function studiesCard(today) {
    const subjects = bridge.getStudies(today);
    const entries = subjects.flatMap(subject => subject.subtasks.length ? subject.subtasks : [subject]);
    const completed = entries.filter(item => item.done).length;
    const status = bridge.getDayStatus(today);
    const checkbox = (item, label) => `<label class="life-priority"><input type="checkbox" data-study-check="${esc(item.id)}" ${item.done ? 'checked' : ''}><span>${esc(label)}</span></label>`;
    return `<section class="life-card life-study-card" aria-labelledby="today-study-title">
      <h2 id="today-study-title">Estudos de hoje <button type="button" id="today-open-studies">Editar cronograma ↗</button></h2>
      ${entries.length ? `<p role="status">${completed} de ${entries.length} concluídos</p><progress aria-label="Progresso dos estudos de hoje" value="${completed}" max="${entries.length}"></progress>
      <div class="life-study-subjects">${subjects.map(subject => `<article>${subject.subtasks.length
        ? `<h3>${esc(subject.title.trim() || 'Matéria sem título')}</h3><ul>${subject.subtasks.map(topic => `<li>${checkbox(topic, topic.text.trim() || 'Subtópico sem descrição')}</li>`).join('')}</ul>`
        : checkbox(subject, subject.title.trim() || 'Matéria sem título')}</article>`).join('')}</div>` : '<p class="life-empty">Nenhum estudo previsto no cronograma para hoje.</p>'}
      <details ${status ? 'open' : ''}><summary>Status do dia (opcional)</summary><div class="life-actions" role="group" aria-label="Status na visão de produtividade">${[['v','Produtivo'],['r','Dia ruim'],['x','Inativo']].map(([value,label])=>`<button type="button" data-day-status="${value}" aria-pressed="${status===value}" class="${status===value?'life-primary':''}">${label}</button>`).join('')}</div></details>
    </section>`;
  }

  function render() {
    const taskScroll = root.querySelector('.today-list')?.scrollTop ?? 0;
    const agendaScroll = root.querySelector('.today-upcoming-list')?.scrollTop ?? 0;
    const tasksOpen = root.querySelector('#today-tasks')?.open || false;
    const habitsOpen = root.querySelector('#today-habits')?.open || false;
    const transfersOpen = root.querySelector('.life-backup')?.open ?? false;
    const state = read(), items = bridge.getItems(), today = day();
    const tasks = items.filter(i => i.kind==='task');
    const active = tasks.filter(i => !i.archived && !i.done);
    const priorities = getPlan(state,today);
    const selected = priorities.map(id=>tasks.find(i=>i.id===id && !i.archived)).filter(Boolean);
    const focused = projects.focus();
    const allProjects = projects.list();
    const projectLink = item => { const project = allProjects.find(p=>p.id===item.projectId); return project ? `<button type="button" data-open-project="${esc(project.id)}">${esc(project.title)} ↗</button>` : ''; };
    const urgent = item => !!item.dueDate && item.dueDate <= today;
    const due = item => !item.dueDate ? '' : `<span class="${!item.done && urgent(item)?'life-warning':''}">${!item.done && item.dueDate===today?'Vence hoje':!item.done && item.dueDate<today?`Atrasada · ${dateLabel(item.dueDate)}`:`Prazo ${dateLabel(item.dueDate)}`}</span>`;
    const available = active.filter(i => i.area !== 'Projetos futuros' && (!i.date || i.date<=today || urgent(i)));
    const ordered = [...new Set([...available.filter(urgent).sort((a,b)=>a.dueDate.localeCompare(b.dueDate)),...selected.filter(i=>!i.done),...available.filter(i=>i.date===today),...available])];
    const energy = state.energyDate === today && Object.hasOwn(energyModes,state.energy) ? state.energy : 'normal';
    const essential = ordered[0];
    const candidate = i => i && available.includes(i) && !priorities.includes(i.id);
    const extra = focused.map(projects.nextTask).find(candidate) || ordered.find(candidate);
    const suggested = energy==='baixa' ? (essential?[essential]:[]) : energy==='alta' ? (extra?[extra]:[]) : ordered.filter(candidate).slice(0,Math.max(0,3-selected.length));
    const sortEvents = (a,b) => (a.date||'9999').localeCompare(b.date||'9999') || (a.time||'99').localeCompare(b.time||'99') || a.title.localeCompare(b.title);
    const events = items.filter(i=>i.kind!=='task' && !i.archived);
    const agenda = events.filter(i=>agendaMode==='today'?i.date===today:!i.date || i.date>today).sort(sortEvents);
    const eventRow = i => {
      const conflict = i.date && i.departureTime && i.time && events.find(j=>j!==i && j.date===i.date && j.time && j.endTime && j.time<i.time && j.endTime>i.departureTime);
      return `<li class="life-event"><span class="life-date">${esc(dateLabel(i.date))}<small>${esc(i.time||'—')}</small></span><div><strong>${esc(i.title)}</strong><small>${esc(i.confirmation||'a confirmar')}${i.endTime?' · até '+esc(i.endTime):''}${i.departureTime?' · saída às '+esc(i.departureTime):''}</small>${conflict?`<p class="life-warning">Possível conflito com ${esc(conflict.title)}.</p>`:''}${i.notes?`<small>${esc(i.notes)}</small>`:''}<div class="life-actions">${calendarLink(i)}<button data-event-edit="${esc(i.id)}">Editar</button></div></div></li>`;
    };
    const visible = tasks.filter(i => taskFilter==='archived'?i.archived:!i.archived && (taskFilter==='all' || (taskFilter==='today'?i.date===today:!i.date)))
      .filter(i=>!state.area || (i.area||areas[0])===state.area)
      .sort((a,b)=>Number(urgent(b))-Number(urgent(a))||Number(priorities.includes(b.id))-Number(priorities.includes(a.id)));
    const taskRow = (i, plan=false) => `<li><label class="life-priority"><input type="checkbox" data-done="${esc(i.id)}" ${i.done?'checked':''}><span>${esc(i.title)}<small>${[!plan && i.date ? `Execução ${dateLabel(i.date)}` : '',due(i)].filter(Boolean).join(' · ')}</small></span></label>
      ${!plan && i.notes?`<small>${esc(i.notes)}</small>`:''}<div class="life-actions">${projectLink(i)}${!i.archived?`<button data-plan-task="${esc(i.id)}" aria-pressed="${priorities.includes(i.id)}">${priorities.includes(i.id)?'Tirar do plano':'Adicionar ao plano'}</button><button data-edit="${esc(i.id)}">Editar</button><button data-postpone="${esc(i.id)}">Reagendar</button>`:''}${!plan?`${calendarLink(i)}<button data-archive="${esc(i.id)}">${i.archived?'Recuperar':'Arquivar'}</button>`:''}</div></li>`;
    root.innerHTML = `<header class="life-hero"><h1>${esc(new Date(today+'T12:00:00').toLocaleDateString('pt-BR',{weekday:'long',day:'numeric',month:'long'}))}</h1><div class="life-actions"><button id="capture-idea">+ Capturar ideia</button><button id="new-task" class="life-primary">+ Nova tarefa</button></div></header>
      <section class="life-focus"><label for="today-focus">Foco da semana</label><input id="today-focus" maxlength="200" value="${esc(state.focus||'')}" placeholder="Qual é o foco desta semana?"></section>
      ${studiesCard(today)}
      <div class="life-grid"><div class="life-stack">
      <section class="life-card"><h2>Plano de hoje <small>${selected.filter(i=>i.done).length} de ${selected.length} concluídas</small></h2>
      <div class="life-actions" role="group" aria-label="Como você está hoje?"><strong>Como você está hoje?</strong>${Object.entries(energyModes).map(([value,label])=>`<button data-energy="${value}" aria-pressed="${energy===value}" class="${energy===value?'life-primary':''}">${label}</button>`).join('')}</div>
      <div class="life-plan-suggestion"><p>${energy==='baixa'?'Comece por uma ação essencial. As outras continuam no plano.':energy==='alta'?'Mantenha seu plano. Se sobrar energia, considere uma ação extra.':'Escolha até três prioridades que caibam no seu dia.'}</p>
      ${suggested.map(i=>`<div class="life-actions"><strong>${esc(i.title)}</strong>${due(i)}${!priorities.includes(i.id)&&priorities.length<3?`<button data-plan-task="${esc(i.id)}">Adicionar ao plano</button>`:''}</div>`).join('')}
      ${energy==='baixa' && essential ? `<form id="small-step" class="life-actions"><label>Primeiro passo <input name="step" maxlength="180" value="${esc(state.stepDate===today && state.stepTask===essential.id?state.step:'')}" placeholder="Qual é o menor passo?"></label><button>Salvar passo</button><span id="step-status" role="status"></span></form>`:''}</div>
      ${active.some(i=>urgent(i)&&!priorities.includes(i.id)) ? '<p class="life-warning"><button id="review-due" type="button">Ver tarefas vencidas ou que vencem hoje</button></p>' : ''}
      <ul class="life-plan-list">${selected.map(i=>taskRow(i,true)).join('')||'<li class="life-empty">Nenhuma prioridade escolhida para hoje.</li>'}</ul><button id="review-plan">Rever prioridades</button></section>
      <details id="today-tasks" class="life-card" ${tasksOpen?'open':''}><summary>Tarefas · Ver todas as tarefas</summary><div class="life-fields"><label>Mostrar <select id="task-filter">${options([['all','Todas'],['today','Hoje'],['undated','Sem data'],['archived','Arquivadas']],taskFilter)}</select></label><label>Área <select id="area-filter">${options([['','Todas'],...areas.map(a=>[a,a])],state.area||'')}</select></label></div><ul class="today-list">${visible.map(i=>taskRow(i)).join('')||'<li class="life-empty">Nenhuma tarefa nesta lista.</li>'}</ul></details></div>
      <aside class="life-stack"><section class="life-card"><h2 id="today-upcoming-title">Agenda <button id="today-open-calendar">Abrir calendário ↗</button></h2><div class="life-actions" role="group" aria-label="Intervalo da agenda"><button data-agenda-mode="today" aria-pressed="${agendaMode==='today'}" class="${agendaMode==='today'?'life-primary':''}">Hoje</button><button data-agenda-mode="upcoming" aria-pressed="${agendaMode==='upcoming'}" class="${agendaMode==='upcoming'?'life-primary':''}">Próximos dias</button></div><div class="today-upcoming-list" role="region" aria-labelledby="today-upcoming-title" ${agenda.length?'tabindex="0"':''}><ul>${agenda.map(eventRow).join('')||'<li class="life-empty">Nenhum compromisso neste intervalo.</li>'}</ul></div><details><summary>Outras visualizações</summary><div class="life-actions"><button id="today-open-tracking">Produtividade</button></div></details></section>
      <section class="life-card"><h2>Retomar projeto <button data-open-project="">Ver portfólio ↗</button></h2>${focused.length?focused.map(p=>`<div class="life-resume"><strong>${esc(p.title)}</strong>${p.stage?` <small>· ${esc(p.stage)}</small>`:''}<p>${esc(p.resume || 'Nenhuma nota de retomada registrada.')}</p>${p.milestone?`<small>Próximo marco: ${esc(p.milestone)}</small>`:''}<div class="life-actions"><button data-open-project="${esc(p.id)}">Abrir projeto ↗</button></div></div>`).join(''):'<p class="life-empty">Fixe até três projetos no portfólio para lembrar onde parou.</p>'}</section>
      <details id="today-habits" class="life-card" ${habitsOpen?'open':''}><summary>Hábitos opcionais</summary>${(Array.isArray(state.habitLabels)&&state.habitLabels.length===3?state.habitLabels:['Leitura','Movimento','Preparar para dormir']).map((h,n)=>`<div class="life-habit"><label><input type="checkbox" data-habit="${n}" ${state.habits?.[today]?.[n]?'checked':''} ${state.paused?.[n]?'disabled':''}> ${esc(h)}</label><button data-pause="${n}">${state.paused?.[n]?'Retomar':'Pausar'}</button></div>`).join('')}</details></aside></div>
      <details class="life-card life-backup" ${transfersOpen?'open':''}><summary>Dados e transferência</summary><p>Projetos e ideias ficam neste navegador e no backup completo; não sincronizam automaticamente entre aparelhos.</p><button id="export-data">Exportar JSON</button> <label>Importar JSON <input id="import-data" type="file" accept="application/json,.json"></label><div id="import-preview" aria-live="polite"></div>${localBackupAvailable ? `<p><label><input type="checkbox" id="enable-local-backup" ${localStorage.getItem(localBackupKey)==='1'?'checked':''}> Manter uma cópia atualizada no Docker</label></p><button type="button" id="download-local-backup">Baixar cópia do Docker</button><p id="local-backup-status" role="status">${esc(backupMessage)}</p>`:''}</details>`;
    root.querySelector('.today-list').scrollTop = taskScroll;
    root.querySelector('.today-upcoming-list').scrollTop = agendaScroll;
    const agendaDate = agendaMode==='upcoming' ? agenda.find(i=>i.date)?.date || today : today;
    root.querySelector('#today-open-calendar').onclick = () => bridge.openCalendarDay(agendaDate);
    root.querySelector('#today-open-studies').onclick = () => bridge.openStudyDay(today);
    root.querySelectorAll('[data-study-check]').forEach(input => input.onchange = () => {
      try { bridge.trackStudy(today,input.dataset.studyCheck,input.checked); }
      catch { alert('Não foi possível salvar o progresso dos estudos.'); }
      render();
      root.querySelector(`[data-study-check="${CSS.escape(input.dataset.studyCheck)}"]`)?.focus();
    });
    root.querySelectorAll('[data-day-status]').forEach(button => button.onclick = () => {
      try { bridge.setDayStatus(today,button.dataset.dayStatus); }
      catch { alert('Não foi possível salvar o status do dia.'); }
      render();
      const next = root.querySelector(`[data-day-status="${button.dataset.dayStatus}"]`);
      next.closest('details').open = true;
      next.focus();
    });
    root.querySelector('#today-open-tracking').onclick = () => bridge.openTrackingDay(agendaDate);
    root.querySelector('#capture-idea').onclick = () => projects.editIdea();
    root.querySelector('#new-task').onclick = () => editTask();
    const review = reset => { const area = root.querySelector('#today-tasks'); area.open = true; if (reset) { root.querySelector('.today-list').scrollTop=0; } area.querySelector('summary').focus(); };
    root.querySelector('#review-plan').onclick = () => review(false);
    root.querySelector('#review-due')?.addEventListener('click', () => { taskFilter='all'; const current=read(); current.area=''; save(current); render(); review(true); });
    root.querySelector('#today-focus').onchange = e => { const current=read(); current.focus=e.target.value; save(current); };
    root.querySelector('#task-filter').onchange = e => {taskFilter=e.target.value; root.querySelector('.today-list').scrollTop=0;render();root.querySelector('#task-filter').focus();};
    root.querySelector('#area-filter').onchange = e => {const current=read();current.area=e.target.value;save(current);root.querySelector('.today-list').scrollTop=0;render();root.querySelector('#area-filter').focus();};
    root.querySelector('#small-step')?.addEventListener('submit', e=>{e.preventDefault();const current=read();Object.assign(current,{step:new FormData(e.target).get('step').trim(),stepDate:today,stepTask:essential.id});save(current);root.querySelector('#step-status').textContent='Passo salvo.';});
    root.querySelectorAll('[data-energy]').forEach(b=>b.onclick=()=>{const current=read();Object.assign(current,{energy:b.dataset.energy,energyDate:today});save(current);render();root.querySelector(`[data-energy="${b.dataset.energy}"]`).focus();});
    root.querySelectorAll('[data-agenda-mode]').forEach(b=>b.onclick=()=>{agendaMode=b.dataset.agendaMode;root.querySelector('.today-upcoming-list').scrollTop=0;render();root.querySelector(`[data-agenda-mode="${agendaMode}"]`).focus();});
    root.querySelectorAll('[data-open-project]').forEach(b=>b.onclick=()=>projects.open(b.dataset.openProject));
    root.querySelectorAll('[data-calendar-item]').forEach(b=>b.onclick=()=>{const i=bridge.getItems().find(x=>x.id===b.dataset.calendarItem);if(i?.date)bridge.openCalendarDay(i.date,i.id);});
    root.querySelectorAll('[data-event-edit]').forEach(b=>b.onclick=()=>{const i=bridge.getItems().find(x=>x.id===b.dataset.eventEdit);if(i)bridge.editItem(i);});
    root.querySelectorAll('[data-edit]').forEach(b=>b.onclick=()=>{const i=bridge.getItems().find(x=>x.id===b.dataset.edit);if(i)editTask(i);});
    const changeItem = (id, props) => bridge.saveItems(bridge.getItems().map(i=>i.id===id?{...i,...props}:i));
    root.querySelectorAll('[data-done]').forEach(el=>el.onchange=()=>changeItem(el.dataset.done,{done:el.checked}));
    root.querySelectorAll('[data-plan-task]').forEach(b=>b.onclick=()=>{const current=read(), ids=getPlan(current,today), id=b.dataset.planTask;if(!ids.includes(id)&&ids.length>=3){alert('Escolha no máximo três ações no plano.');return;}current.planDate=today;current.priorities=ids.includes(id)?ids.filter(i=>i!==id):[...ids,id];save(current);render();});
    root.querySelectorAll('[data-archive]').forEach(b=>b.onclick=()=>{const i=bridge.getItems().find(i=>i.id===b.dataset.archive);if(!i)return;const current=read();current.priorities=(current.priorities||[]).filter(id=>id!==i.id);save(current);changeItem(i.id,{archived:!i.archived});});
    root.querySelectorAll('[data-postpone]').forEach(b=>b.onclick=()=>{const i=bridge.getItems().find(x=>x.id===b.dataset.postpone);if(!i)return;const v=prompt('Nova data de execução (AAAA-MM-DD; vazio para sem data). O prazo não será alterado.',i.date);if(v===null)return;if(!validDate(v)){alert('Data inválida.');return;} if(v!==today){const current=read();current.priorities=(current.priorities||[]).filter(id=>id!==i.id);save(current);}changeItem(i.id,{date:v});});
    root.querySelectorAll('[data-habit]').forEach(el=>el.onchange=()=>{const current=read();current.habits=current.habits||{};current.habits[today]=current.habits[today]||{};current.habits[today][el.dataset.habit]=el.checked;save(current);});
    root.querySelectorAll('[data-pause]').forEach(el=>el.onclick=()=>{const current=read();current.paused=current.paused||{};current.paused[el.dataset.pause]=!current.paused[el.dataset.pause];save(current);render();});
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
