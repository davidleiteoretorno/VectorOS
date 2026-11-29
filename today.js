(() => {
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('sw.js').catch(error => console.warn('Modo offline indisponível:', error));
  }
  const root = document.getElementById('today-view');
  const taskRoot = document.getElementById('tasks-view');
  const bridge = window.plannerBridge;
  const itemQueue = window.calendarItemQueue;
  const projects = window.lifeProjects;
  const keys = ['weekly_planner_data','weekly_planner_history','calendar_events','weekly_planner_schedules','weekly_planner_week_start','weekly_planner_week_order','calendar_november_2026_tasks_imported','weekly_planner_october_2026_imported','life_today',projects.key,'study_week_template','study_daily_progress','vector_trajectory_records'];
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const day = (d = new Date()) => { return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`; };
  const read = () => { try { return JSON.parse(localStorage.getItem('life_today') || '{}'); } catch { return {}; } };
  const save = state => { try { localStorage.setItem('life_today', JSON.stringify(state)); } catch { alert('Não foi possível salvar. Exporte um backup e verifique o espaço disponível.'); location.reload(); } };
  const download = data => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(data,null,2)], {type:'application/json'})); a.download = 'backup-vectoros.json'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000); };
  const snapshot = (portable=true) => ({format:'produtividade', version:1, storage:Object.fromEntries(keys.filter(k => localStorage.getItem(k) !== null).map(k => [k,k==='vector_trajectory_records'&&portable?JSON.stringify(window.vectorTrajectoryStore.backup()):localStorage.getItem(k)]))});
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
      const historyKey='vector_trajectory_records';
      const importedHistory=data.storage[historyKey]&&window.vectorTrajectoryStore.validateBackup(JSON.parse(data.storage[historyKey]));
      const incoming = JSON.parse(data.storage.calendar_events || '[]');
      const portfolio = data.storage[projects.key] && JSON.parse(data.storage[projects.key]);
      preview.textContent = `Arquivo validado: ${incoming.length} tarefas e compromissos${portfolio ? `, ${portfolio.projects.length} projetos e ${portfolio.ideas.length} ideias` : ''}. Para adicionar sem apagar os dados atuais, use Mesclar. `;
      for (const mode of ['Mesclar', 'Restaurar']) {
        const button = document.createElement('button');
        button.textContent = mode;
        button.onclick = () => {
          if (!confirm(`${mode} dados? Um backup anterior sera baixado. Confira o arquivo baixado.`)) return;
           const before = snapshot(false).storage;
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
           // A portable import is not allowed to replace a confirmed cursor or pending operations.
           const previousHistory=JSON.parse(before[historyKey]||'{}');
           if(importedHistory || before[historyKey]) {
             const keep=mode==='Mesclar' || !!previousHistory.cursor || !!previousHistory.pending?.length;
             next[historyKey]=JSON.stringify(keep?{...previousHistory,statuses:{...importedHistory?.statuses,...previousHistory.statuses},facts:{...importedHistory?.facts,...previousHistory.facts}}:importedHistory||{statuses:{},facts:{}});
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
  let taskFilter = 'all';
  let areaFilter;
  let projectFilter = 'all';
  let taskQuery = '';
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

  function studyBlock(subjects, completed, total, energy) {
    const subjectLabel = subject => subject.title.trim() || 'Matéria sem título';
    const topicLabel = topic => topic.text.trim() || 'Subtópico sem descrição';
    const first = subjects.map(subject => ({subject, item: subject.subtasks.length ? subject.subtasks.find(topic => !topic.done) : (!subject.done ? subject : null)})).find(entry => entry.item);
    const suggestedLabel = first && (first.item === first.subject ? subjectLabel(first.subject) : `${subjectLabel(first.subject)} — ${topicLabel(first.item)}`);
    const checkbox = (item, label) => `<label class="life-priority${energy === 'baixa' && item === first?.item ? ' is-study-start' : ''}"><input type="checkbox" data-study-check="${esc(item.id)}" ${item.done ? 'checked' : ''}><span>${esc(label)}</span></label>`;
    return `<section class="life-study-card" aria-labelledby="today-study-title">
      <div class="life-section-heading"><h3 id="today-study-title">Estudos de hoje <small>· 1 ação do plano</small></h3><button type="button" id="today-open-studies">Editar cronograma ↗</button></div>
      ${energy === 'baixa' && first ? `<p>Comece por <strong>${esc(suggestedLabel)}</strong>. O restante continua no cronograma, sem precisar concluir tudo hoje.</p>` : ''}
      ${energy === 'alta' ? '<p>Se sobrar energia, faça uma revisão curta de um assunto de hoje. É opcional e não conta como outra ação.</p>' : ''}
      <p role="status">${completed} de ${total} conteúdos concluídos</p><progress aria-label="Progresso dos estudos de hoje" value="${completed}" max="${total}"></progress>
      <div class="life-study-subjects">${subjects.map(subject => `<article>${subject.subtasks.length
        ? `<h4>${esc(subjectLabel(subject))}</h4><ul>${subject.subtasks.map(topic => `<li>${checkbox(topic, topicLabel(topic))}</li>`).join('')}</ul>`
        : checkbox(subject, subjectLabel(subject))}</article>`).join('')}</div>
    </section>`;
  }

  const isUrgent = (item,today) => !!item.dueDate && item.dueDate <= today;
  const taskDeadline = (item,today) => !item.dueDate ? '' : `<span class="${!item.done && isUrgent(item,today)?'life-warning':''}">${!item.done && item.dueDate===today?'Vence hoje':!item.done && item.dueDate<today?`Atrasada · ${dateLabel(item.dueDate)}`:`Prazo ${dateLabel(item.dueDate)}`}</span>`;

  function renderTaskRow(item,today,chosen,portfolio,inPlan=false) {
    const id = esc(item.id);
    const project = portfolio.find(p=>p.id===item.projectId);
    const meta = [!inPlan && esc(item.area || areas[0]), !inPlan && project && esc(project.title), !inPlan && item.date && `Execução ${dateLabel(item.date)}`,taskDeadline(item,today)].filter(Boolean).join(' · ');
    const primary = `<label class="life-priority"><input type="checkbox" data-done="${id}" ${item.done?'checked':''}><span>${esc(item.title)}${meta?`<small>${meta}</small>`:''}</span></label>`;
    const actions = `<div class="life-actions">
      ${project?`<button data-open-project="${esc(project.id)}">${esc(project.title)} ↗</button>`:''}
      ${!item.archived?`<button data-plan-task="${id}">${chosen.has(item.id)?'Tirar do plano':'Adicionar ao plano'}</button>${inPlan?'':`<button data-edit="${id}">Editar</button><button data-postpone="${id}">Reagendar</button>`}`:''}
      ${inPlan?'':`${calendarLink(item)}<button data-archive="${id}">${item.archived?'Recuperar':'Arquivar'}</button>`}</div>`;
    return `<li class="${inPlan?'plan-task-row':'task-row'}">${primary}<details class="row-disclosure"><summary aria-label="Ações de ${esc(item.title)}">⋯</summary><div class="row-disclosure-body">${!inPlan&&item.notes?`<p>${esc(item.notes)}</p>`:''}${actions}</div></details></li>`;
  }

  function openTasks(filter) {
    taskFilter = filter;
    taskQuery = '';
    areaFilter = '';
    projectFilter = 'all';
    bridge.openView('tasks');
    taskRoot.querySelector('h1')?.focus();
  }

  function renderTaskList() {
    const today = day(), state = read(), portfolio = projects.list();
    const tasks = bridge.getItems().filter(i=>i.kind==='task');
    const chosen = new Set(getPlan(state,today));
    const area = areaFilter ?? state.area ?? '';
    const projectOptions = [['all','Todos os projetos'],['none','Sem projeto'],...portfolio.map(p=>[`id:${p.id}`,p.title])];
    if (!projectOptions.some(([value])=>value===projectFilter)) projectFilter='all';
    const visible = tasks.filter(item=>{
      if (taskFilter==='archived' ? !item.archived : item.archived) return false;
      if (area && (item.area||areas[0])!==area) return false;
      if (projectFilter==='none' && item.projectId) return false;
      if (projectFilter.startsWith('id:') && item.projectId!==projectFilter.slice(3)) return false;
      if (taskFilter==='open') return !item.done;
      if (taskFilter==='done') return !!item.done;
      if (taskFilter==='today-open') return item.date===today && !item.done;
      if (taskFilter==='today-done') return item.date===today && !!item.done;
      if (taskFilter==='scheduled') return !!item.date;
      if (taskFilter==='today') return item.date===today;
      if (taskFilter==='undated') return !item.date;
      if (taskFilter==='urgent') return !item.done && isUrgent(item,today);
      if (taskFilter==='plan') return chosen.has(item.id);
      return true;
    }).sort((a,b)=>Number(!b.done&&isUrgent(b,today))-Number(!a.done&&isUrgent(a,today)) || Number(chosen.has(b.id))-Number(chosen.has(a.id)));
    taskRoot.innerHTML = `<header class="life-hero"><h1 tabindex="-1">Tarefas</h1><button class="life-primary" id="tasks-new-task">+ Nova tarefa</button></header>
      <div class="task-toolbar"><label class="task-query">${window.vectorIcon('search')}<input id="task-search" aria-label="Buscar tarefas" placeholder="Buscar tarefas…" type="search" maxlength="120" value="${esc(taskQuery)}"></label><button id="task-filters" type="button" aria-haspopup="dialog">Filtros</button></div>
      <div class="life-actions task-tabs" role="group" aria-label="Visões rápidas">${[['today','Hoje'],['scheduled','Agendadas'],['done','Concluídas'],['all','Todas']].map(([value,label])=>`<button type="button" data-task-tab="${value}" aria-pressed="${taskFilter===value}">${label}</button>`).join('')}</div>
      <section aria-label="Lista completa de tarefas"><dialog id="task-filter-panel" class="event-dialog" aria-labelledby="task-filter-title"><div class="event-dialog-header"><h2 id="task-filter-title">Filtros de tarefas</h2><form method="dialog"><button aria-label="Fechar filtros">Fechar</button></form></div><div class="life-fields">
      <label>Mostrar <select id="task-filter">${options([['all','Não arquivadas'],['open','Abertas'],['done','Concluídas'],['today-open','A fazer hoje'],['today-done','Concluídas de hoje'],['scheduled','Agendadas'],['plan','Selecionadas para o plano de hoje'],['today','Execução hoje'],['undated','Sem data de execução'],['urgent','Prazo vencido ou vence hoje'],['archived','Arquivadas']],taskFilter)}</select></label>
      <label>Projeto <select id="task-project-filter">${options(projectOptions,projectFilter)}</select></label>
      <label>Área <select id="area-filter">${options([['','Todas as áreas'],...[...new Set([...areas, ...tasks.map(i=>i.area).filter(Boolean)])].map(a=>[a,a])],area)}</select></label></div></dialog>
      <p role="status">${visible.length} ${visible.length===1?'tarefa':'tarefas'}</p>
      <ul class="today-list">${visible.map(i=>renderTaskRow(i,today,chosen,portfolio)).join('')}<li class="life-empty" id="task-empty" hidden>Nenhuma tarefa corresponde aos filtros.</li></ul></section>`;
    const filterChange = (id, apply) => {
      taskRoot.querySelector(`#${id}`).onchange = e => { apply(e.target.value); const wasOpen=taskRoot.querySelector('#task-filter-panel').open; renderTaskList(); if(wasOpen){taskRoot.querySelector('#task-filters').focus(); taskRoot.querySelector('#task-filter-panel').showModal(); taskRoot.querySelector(`#${id}`).focus();} };
    };
    filterChange('task-filter', value=>{taskFilter=value;});
    filterChange('task-project-filter', value=>{projectFilter=value;});
    filterChange('area-filter', value=>{areaFilter=value;});
    taskRoot.querySelector('#tasks-new-task').onclick = () => editTask();
    taskRoot.querySelector('#task-filters').onclick = () => taskRoot.querySelector('#task-filter-panel').showModal();
    taskRoot.querySelectorAll('[data-task-tab]').forEach(button=>{button.onclick=()=>{taskFilter=button.dataset.taskTab;renderTaskList();taskRoot.querySelector(`[data-task-tab="${taskFilter}"]`).focus();};});
    const applySearch = () => {
      const ids = new Set(visible.filter(item => matchesTask(item, portfolio)).map(item=>item.id));
      for (const row of taskRoot.querySelectorAll('.task-row')) row.hidden = !ids.has(row.querySelector('[data-done]').dataset.done);
      const count = taskRoot.querySelectorAll('.task-row:not([hidden])').length;
      taskRoot.querySelector('[role="status"]').textContent = `${count} ${count===1?'tarefa':'tarefas'}`;
      taskRoot.querySelector('#task-empty').hidden = count > 0;
    };
    taskRoot.querySelector('#task-search').oninput = e => { taskQuery = e.target.value; applySearch(); };
    applySearch();
    bindTaskActions(taskRoot,today,bridge.getStudies(today).length ? 2 : 3);
  }

  function matchesTask(item, portfolio) {
    const normalize = value => String(value ?? '').normalize('NFD').replace(/\p{M}/gu,'').toLowerCase();
    const text = normalize([item.title, item.notes, item.area || areas[0], portfolio.find(p=>p.id===item.projectId)?.title].join(' '));
    return normalize(taskQuery).trim().split(/\s+/).every(word => text.includes(word));
  }

  function bindTaskActions(container,today,maxTasks) {
    const find = id => bridge.getItems().find(i=>i.id===id);
    const change = (id, props) => bridge.saveItems(bridge.getItems().map(i=>i.id===id?{...i,...props}:i));
    const removeFromPlan = id => {
      const current=read();
      if (!current.priorities?.includes(id)) return;
      current.priorities=current.priorities.filter(entry=>entry!==id);
      save(current);
    };
    const click = (attr, action) => container.querySelectorAll(`[data-${attr}]`).forEach(button=>button.onclick=()=>action(button.getAttribute(`data-${attr}`)));
    click('open-project', id=>projects.open(id));
    click('calendar-item', id=>{const item=find(id);if(item?.date)bridge.openCalendarDay(item.date,id);});
    click('edit', id=>{const item=find(id);if(item)editTask(item);});
    container.querySelectorAll('[data-done]').forEach(box=>box.onchange=()=>{
      const id=box.dataset.done;
      change(id,{done:box.checked});
      container.querySelector(`[data-done="${CSS.escape(id)}"]`)?.focus();
    });
    click('plan-task', id=>{
      const current=read();
      const ids=getPlan(current,today).filter(entry=>{const item=find(entry);return item?.kind==='task'&&!item.archived;});
      if (!ids.includes(id) && ids.length>=maxTasks) {
        alert(maxTasks===2?'O plano comporta os estudos e até duas tarefas. Retire uma tarefa do plano para adicionar outra.':'Escolha no máximo três ações no plano.');
        return;
      }
      current.planDate=today;
      current.priorities=ids.includes(id)?ids.filter(entry=>entry!==id):[...ids,id];
      save(current);try{window.vectorTrajectoryStore.plan(current.priorities);}catch{console.warn('Plano analítico não gravado.');}render();
      (container.querySelector(`[data-plan-task="${CSS.escape(id)}"]`) || container.querySelector('#review-plan, #task-filter'))?.focus();
    });
    click('archive', id=>{const item=find(id);if(item){removeFromPlan(id);change(id,{archived:!item.archived});}});
    click('postpone', id=>{
      const item=find(id);if(!item)return;
      const date=prompt('Nova data de execução (AAAA-MM-DD; vazio para sem data). O prazo não será alterado.',item.date);
      if(date===null)return;
      if(!validDate(date)){alert('Data inválida.');return;}
      if(date!==today)removeFromPlan(id);
      change(id,{date});
    });
  }

  function render() {
    const habitsOpen = root.querySelector('#today-habits')?.open || false;
    const transfersOpen = root.querySelector('.life-backup')?.open ?? false;
    const state = read(), items = bridge.getItems(), today = day();
    const tasks = items.filter(i => i.kind==='task');
    const active = tasks.filter(i => !i.archived && !i.done);
    const subjects = bridge.getStudies(today);
    const studyEntries = subjects.flatMap(subject => subject.subtasks.length ? subject.subtasks : [subject]);
    const studyCompleted = studyEntries.filter(entry => entry.done).length;
    const hasStudy = studyEntries.length > 0;
    const studyDone = hasStudy && studyCompleted === studyEntries.length;
    const maxTasks = hasStudy ? 2 : 3;
    const status = bridge.getDayStatus(today);
    const statusOpen = root.querySelector('#today-day-status')?.open ?? !!status;
    const chosen = getPlan(state,today).map(id=>tasks.find(i=>i.id===id && !i.archived)).filter(Boolean);
    const selected = chosen.slice(0,maxTasks);
    const actionTotal = selected.length + Number(hasStudy);
    const actionDone = selected.filter(item => item.done).length + Number(studyDone);
    const overflow = chosen.slice(maxTasks);
    const priorities = selected.map(item=>item.id);
    const chosenIds = new Set(chosen.map(item=>item.id));
    const focused = projects.focus();
    const portfolio = projects.list();
    const urgent = item => isUrgent(item,today);
    const due = item => taskDeadline(item,today);
    const available = active.filter(i => i.area !== 'Projetos futuros' && (!i.date || i.date<=today || urgent(i)));
    const ordered = [...new Set([...available.filter(urgent).sort((a,b)=>a.dueDate.localeCompare(b.dueDate)),...selected.filter(i=>!i.done),...available.filter(i=>i.date===today),...available])];
    const energy = state.energyDate === today && Object.hasOwn(energyModes,state.energy) ? state.energy : 'normal';
    const essential = ordered[0];
    const candidate = i => i && available.includes(i) && !chosenIds.has(i.id);
    const extra = focused.map(projects.nextTask).find(candidate) || ordered.find(candidate);
    const suggested = energy==='baixa' ? (essential && (!hasStudy || studyDone || urgent(essential))?[essential]:[]) : energy==='alta' ? (extra?[extra]:[]) : ordered.filter(candidate).slice(0,Math.max(0,maxTasks-selected.length));
    const sortEvents = (a,b) => (a.date||'9999').localeCompare(b.date||'9999') || (a.time||'99').localeCompare(b.time||'99') || a.title.localeCompare(b.title);
    const events = items.filter(i=>i.kind!=='task' && !i.archived);
    const now = new Date();
    const clock = `${String(now.getHours()).padStart(2,'0')}:${String(now.getMinutes()).padStart(2,'0')}`;
    const appointment = events.filter(i=>i.date>today || (i.date===today && (!i.time || (i.endTime || i.time)>=clock))).sort(sortEvents)[0];
    const eventRow = i => {
      const conflict = i.date && i.departureTime && i.time && events.find(j=>j!==i && j.date===i.date && j.time && j.endTime && j.time<i.time && j.endTime>i.departureTime);
      return `<li class="life-event"><span class="life-date">${esc(dateLabel(i.date))}<small>${esc(i.time||'—')}</small></span><div><strong>${esc(i.title)}</strong><small>${esc(i.confirmation||'a confirmar')}${i.endTime?' · até '+esc(i.endTime):''}${i.departureTime?' · saída às '+esc(i.departureTime):''}</small>${conflict?`<p class="life-warning">Possível conflito com ${esc(conflict.title)}.</p>`:''}${i.notes?`<small>${esc(i.notes)}</small>`:''}<div class="life-actions">${calendarLink(i)}<button data-event-edit="${esc(i.id)}">Editar</button></div></div></li>`;
    };
    const streak = bridge.getConsistency();
    root.innerHTML = `<header class="life-hero"><div class="life-day-heading"><p class="life-today-date"><time datetime="${today}">${esc(new Date(today+'T12:00:00').toLocaleDateString('pt-BR',{weekday:'long',day:'numeric',month:'long'}))}</time></p><h1>Sua direção, hoje.</h1><p>Pequenos avanços. Grandes conquistas.</p></div>${streak ? `<div class="today-streak">${window.vectorIcon('spark')} <strong>${streak} ${streak===1?'dia produtivo':'dias produtivos'}</strong><small>Sequência atual</small></div>`:''}</header><div class="life-actions today-quick"><button id="capture-idea" class="life-ghost">+ Capturar ideia</button><button id="today-new-project" class="life-ghost">+ Novo projeto</button><button id="new-task" class="life-primary">+ Nova tarefa</button></div>
      <div class="today-bento"><div class="bento-lead">
      <section class="life-card direction-card"><div class="direction-heading"><span aria-hidden="true" class="direction-mark">${window.vectorIcon('compass')}</span><div><label for="today-focus">Direção da semana</label><input id="today-focus" maxlength="200" value="${esc(state.focus||'')}" placeholder="Defina seu foco da semana"></div></div><div id="week-direction"></div></section>
      <div class="today-indicators" aria-label="Indicadores de hoje"><div class="life-card today-metric"><small>${window.vectorIcon('check')} Tarefas do dia</small><button data-today-indicator="today-done"><strong>${tasks.filter(i=>!i.archived && i.done && i.date===today).length}<em> / ${tasks.filter(i=>!i.archived && i.date===today).length}</em></strong> Concluídas</button><button class="life-ghost" data-today-indicator="today-open">${active.filter(i=>i.date===today).length} a fazer</button></div><div class="life-card today-metric"><small>${window.vectorIcon('folder')} Portfólio</small><button data-open-project=""><strong>${portfolio.filter(p=>['active','developing'].includes(p.status)).length}</strong> Projetos ativos</button><small>${focused.length} em foco</small></div></div>
      </div><section class="life-card" id="today-plan" aria-labelledby="today-plan-title">
      <div class="today-plan-heading"><h2 id="today-plan-title">${window.vectorIcon('target')} Prioridades de hoje</h2><small aria-live="polite">${actionTotal ? `${actionDone} de ${actionTotal} ações concluídas` : 'Nenhuma ação planejada'}</small></div>
      ${actionTotal ? `<progress class="today-plan-progress" value="${actionDone}" max="${actionTotal}" aria-label="Ações concluídas no plano de hoje"></progress>` : ''}
      <ul class="life-plan-list">${selected.map(i=>renderTaskRow(i,today,chosenIds,portfolio,true)).join('')||(!hasStudy?'<li class="life-empty">Nenhuma tarefa escolhida para o plano de hoje.</li>':'')}</ul>
      ${hasStudy ? `<details class="today-study-fold" ${root.querySelector('.today-study-fold')?.open?'open':''}><summary>Estudos planejados · ${studyCompleted}/${studyEntries.length}</summary>${studyBlock(subjects,studyCompleted,studyEntries.length,energy)}</details>` : ''}
      ${overflow.map(i=>`<div class="life-actions life-plan-overflow"><small>Fora do limite de hoje: <strong>${esc(i.title)}</strong>. Continua salva e entra no plano se uma vaga abrir.</small><button type="button" data-plan-task="${esc(i.id)}">Remover da seleção</button></div>`).join('')}
      <details class="today-plan-guidance" ${energy!=='normal'?'open':''}><summary>Energia, sugestões e prazos</summary><div class="life-actions"><button data-today-indicator="urgent">${active.filter(urgent).length} prazos urgentes</button><button data-today-indicator="studies">${studyCompleted}/${studyEntries.length} estudos</button></div>
      <div class="life-actions today-energy-controls" role="group" aria-label="Como você está hoje?"><strong>Como você está hoje?</strong>${Object.entries(energyModes).map(([value,label])=>`<button type="button" data-energy="${value}" aria-pressed="${energy===value}">${label}</button>`).join('')}</div>
      <div class="life-plan-suggestion"><p>${energy==='baixa' && (!hasStudy || studyDone)?'Comece por uma ação essencial. As outras continuam no plano.':hasStudy?'Os estudos ocupam uma vaga. Você pode incluir até duas tarefas.':energy==='alta'?'Mantenha seu plano. Se sobrar energia, considere uma ação extra.':'Escolha até três prioridades que caibam no seu dia.'}</p>
      ${suggested.map(i=>`<div class="life-actions"><strong>${esc(i.title)}</strong>${due(i)}${candidate(i)&&selected.length<maxTasks?`<button data-plan-task="${esc(i.id)}">Adicionar ao plano</button>`:''}</div>`).join('')}
      ${energy==='baixa' && suggested.includes(essential) ? `<form id="small-step" class="life-actions"><label>Primeiro passo <input name="step" maxlength="180" value="${esc(state.stepDate===today && state.stepTask===essential.id?state.step:'')}" placeholder="Qual é o menor passo?"></label><button>Salvar passo</button><span id="step-status" role="status"></span></form>`:''}</div>
      ${active.some(i=>urgent(i)&&!priorities.includes(i.id)) ? '<p class="life-warning"><button id="review-due" type="button">Ver tarefas vencidas ou que vencem hoje</button></p>' : ''}
      </details>
      <div class="life-actions today-plan-links"><button type="button" id="open-all-tasks" class="life-ghost">Ver todas as tarefas ↗</button>${chosen.length?'<button type="button" id="review-plan" class="life-ghost">Rever prioridades</button>':''}${hasStudy?'':'<button type="button" id="today-open-studies" class="life-ghost">Ver cronograma de estudos ↗</button>'}</div></section>
      <details class="life-card" id="today-day-status" ${statusOpen?'open':''}><summary>Status do dia (opcional)</summary><div class="life-actions" role="group" aria-label="Status na visão de produtividade">${[['v','Produtivo'],['r','Dia ruim'],['x','Inativo']].map(([value,label])=>`<button type="button" data-day-status="${value}" aria-pressed="${status===value}" class="${status===value?'life-primary':''}">${label}</button>`).join('')}</div></details>
       <aside class="life-stack today-context" aria-label="Compromissos e projetos"><section class="life-card today-context-card"><div class="today-context-heading"><h2>Próximo compromisso</h2><button type="button" id="today-open-calendar" class="life-ghost">Abrir calendário ↗</button></div><ul>${appointment?eventRow(appointment):'<li class="life-empty">Nenhum compromisso com data a partir de hoje.</li>'}</ul><details><summary>Outras visualizações</summary><div class="life-actions"><button id="today-open-tracking">Produtividade</button></div></details></section>
      <section class="life-card today-context-card"><div class="today-context-heading"><h2>Retomar projeto</h2><button type="button" data-open-project="" class="life-ghost">Ver portfólio ↗</button></div>${focused.length?focused.map(p=>`<div class="life-resume"><strong>${esc(p.title)}</strong>${p.stage?` <small>· ${esc(p.stage)}</small>`:''}<p>${esc(p.resume || 'Nenhuma nota de retomada registrada.')}</p>${p.milestone?`<small>Próximo marco: ${esc(p.milestone)}</small>`:''}<div class="life-actions"><button data-open-project="${esc(p.id)}">Abrir projeto ↗</button></div></div>`).join(''):'<p class="life-empty">Fixe até três projetos no portfólio para lembrar onde parou.</p>'}</section>
      <details id="today-habits" class="life-card" ${habitsOpen?'open':''}><summary>Hábitos opcionais</summary>${(Array.isArray(state.habitLabels)&&state.habitLabels.length===3?state.habitLabels:['Leitura','Movimento','Preparar para dormir']).map((h,n)=>`<div class="life-habit"><label><input type="checkbox" data-habit="${n}" ${state.habits?.[today]?.[n]?'checked':''} ${state.paused?.[n]?'disabled':''}> ${esc(h)}</label><button data-pause="${n}">${state.paused?.[n]?'Retomar':'Pausar'}</button></div>`).join('')}</details></aside></div>
      <details class="life-card life-backup" ${transfersOpen?'open':''}><summary>Dados e transferência</summary><p>Projetos e ideias ficam neste navegador e no backup completo; não sincronizam automaticamente entre aparelhos.</p><button id="export-data">Exportar JSON</button> <label>Importar JSON <input id="import-data" type="file" accept="application/json,.json"></label><div id="import-preview" aria-live="polite"></div>${localBackupAvailable ? `<p><label><input type="checkbox" id="enable-local-backup" ${localStorage.getItem(localBackupKey)==='1'?'checked':''}> Manter uma cópia atualizada no Docker</label></p><button type="button" id="download-local-backup">Baixar cópia do Docker</button><p id="local-backup-status" role="status">${esc(backupMessage)}</p>`:''}</details>`;
    const context = root.querySelector('.today-context');
    root.querySelector('.bento-lead').append(context.firstElementChild);
    const agendaDate = appointment?.date || today;
    root.querySelector('#today-open-calendar').onclick = () => bridge.openCalendarDay(agendaDate);
    root.querySelector('#today-open-studies')?.addEventListener('click', () => bridge.openStudyDay(today));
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
    root.querySelector('#today-new-project').onclick = () => projects.create();
    root.querySelector('#new-task').onclick = () => editTask();
    root.querySelector('#open-all-tasks').onclick = () => openTasks('all');
    root.querySelector('#review-plan')?.addEventListener('click', () => openTasks('plan'));
    root.querySelector('#review-due')?.addEventListener('click', () => openTasks('urgent'));
    root.querySelector('#today-focus').onchange = e => { const current=read(); current.focus=e.target.value; save(current); };
    root.querySelector('#small-step')?.addEventListener('submit', e=>{e.preventDefault();const current=read();Object.assign(current,{step:new FormData(e.target).get('step').trim(),stepDate:today,stepTask:essential.id});save(current);root.querySelector('#step-status').textContent='Passo salvo.';});
    root.querySelectorAll('[data-energy]').forEach(b=>b.onclick=()=>{const current=read();Object.assign(current,{energy:b.dataset.energy,energyDate:today});save(current);try{window.vectorTrajectoryStore.energy(b.dataset.energy);}catch{console.warn('Disposição analítica não gravada.');}render();root.querySelector(`[data-energy="${b.dataset.energy}"]`).focus();});
    bindTaskActions(root,today,maxTasks);
    root.querySelectorAll('[data-event-edit]').forEach(b=>b.onclick=()=>{const i=bridge.getItems().find(x=>x.id===b.dataset.eventEdit);if(i)bridge.editItem(i);});
    root.querySelectorAll('[data-habit]').forEach(el=>el.onchange=()=>{const current=read();current.habits=current.habits||{};current.habits[today]=current.habits[today]||{};current.habits[today][el.dataset.habit]=el.checked;save(current);});
    root.querySelectorAll('[data-pause]').forEach(el=>el.onclick=()=>{const current=read();current.paused=current.paused||{};current.paused[el.dataset.pause]=!current.paused[el.dataset.pause];save(current);render();});
    if (!taskRoot.hidden) renderTaskList();
    root.querySelectorAll('[data-today-indicator]').forEach(button => { button.onclick = () => button.dataset.todayIndicator === 'studies' ? bridge.openStudyDay(today) : openTasks(button.dataset.todayIndicator); });
    window.vectorWorkspace?.renderWeek();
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
  window.renderTaskList=renderTaskList;
  window.renderToday=render; render();
  if (localBackupAvailable) {
    void copyToLocalDatabase();
    setInterval(copyToLocalDatabase, 5000);
    window.addEventListener('online', copyToLocalDatabase);
  }
  let renderedDay=day();
  setInterval(()=>{ if(day()!==renderedDay){renderedDay=day();render();} },30000);
})();
