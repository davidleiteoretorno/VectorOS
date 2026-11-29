(() => {
  const root = document.getElementById('projects-view');
  const bridge = window.plannerBridge;
  const key = 'life_projects';
  const statuses = { active: 'Ativo', developing: 'Em desenvolvimento', pending: 'Pendente', paused: 'Pausado', idea: 'Em idealização', completed: 'Concluído' };
  const priorities = { critical: 'Crítica', high: 'Alta', medium: 'Média', low: 'Baixa', future: 'Futura' };
  const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[char]);
  const text = (value, max) => typeof value === 'string' && value.length <= max;
  const id = value => text(value, 128) && !!value.trim();
  const stamp = value => text(value, 32) && Number.isFinite(Date.parse(value));
  const fields = { objectives: ['Macro-objetivos', 240], goal: ['Objetivo do projeto', 500], notes: ['Frentes de trabalho e referências', 3000], stage: ['Etapa atual', 160], resume: ['Onde parei', 800], milestone: ['Próximo marco', 300], blocker: ['Impedimento', 500] };
  const live = project => ['active', 'developing'].includes(project.status);
  const icons = {folder:'Pasta',code:'Código',book:'Livro',spark:'Estrela',compass:'Bússola'};
  const colors = {accent:'Cor do tema',green:'Verde',blue:'Azul',purple:'Roxo',orange:'Laranja'};
  let view = 'portfolio', selectedId = '', filter = 'all', archived = false;

  function validate(data) {
    const unique = (list, check) => Array.isArray(list) && list.every(check) && new Set(list.map(row => row.id)).size === list.length;
    if (!data || data.version !== 1 || !unique(data.projects, p => p && id(p.id) && text(p.title, 120) && p.title.trim()
        && Object.hasOwn(statuses, p.status) && Object.hasOwn(priorities, p.priority)
        && Object.entries(fields).every(([name, [, max]]) => text(p[name], max))
        && text(p.nextTaskId, 128) && stamp(p.createdAt) && stamp(p.updatedAt)
        && unique(p.history, h => h && id(h.id) && stamp(h.date) && text(h.note, 800) && h.note.trim()))
      || !unique(data.ideas, i => i && id(i.id) && text(i.title, 120) && text(i.body, 2500) && i.body.trim() && text(i.tags, 160)
        && stamp(i.createdAt) && typeof i.archived === 'boolean' && text(i.projectId, 128))
      || !Array.isArray(data.focus) || data.focus.length > 3 || new Set(data.focus).size !== data.focus.length || !data.focus.every(id)) {
      throw Error('Portfólio ou caixa de ideias inválidos.');
    }
    return data;
  }

  function read() {
    const raw = localStorage.getItem(key);
    return raw ? validate(JSON.parse(raw)) : { version: 1, projects: [], ideas: [], focus: [] };
  }

  function merge(incoming, local) {
    const append = (current, added) => {
      const ids = new Set(current.map(row => row.id));
      return current.concat(added.filter(row => !ids.has(row.id)));
    };
    return { version: 1, projects: append(local.projects, incoming.projects), ideas: append(local.ideas, incoming.ideas), focus: [...new Set([...local.focus, ...incoming.focus])].slice(0, 3) };
  }

  function update(change) {
    try {
      const data = read();
      change(data);
      localStorage.setItem(key, JSON.stringify(validate(data)));
      return true;
    } catch (error) {
      alert(`Não foi possível salvar: ${error.message}`);
      return false;
    }
  }

  const taskList = projectId => bridge.getItems().filter(item => item.kind === 'task' && item.projectId === projectId && !item.archived);
  const nextTask = project => taskList(project.id).find(item => item.id === project.nextTaskId && !item.done);
  const ideaTitle = idea => idea.title || idea.body.split('\n', 1)[0].slice(0, 90);
  const dateLabel = date => new Date(date).toLocaleDateString('pt-BR');
  const paragraph = value => esc(value).replace(/\n/g, '<br>');
  const options = (rows, current, empty) => `${empty ? `<option value="">${esc(empty)}</option>` : ''}${rows.map(([value, label]) => `<option value="${esc(value)}" ${value === current ? 'selected' : ''}>${esc(label)}</option>`).join('')}`;
  const switchButton = (action, label, active) => `<button type="button" data-project-action="${action}" class="${active ? 'life-primary' : ''}" aria-pressed="${active}">${label}</button>`;

  function refresh() {
    renderIfVisible();
    window.renderToday?.();
  }

  function open(projectId, mode = 'portfolio') {
    view = mode;
    if (mode === 'portfolio') {
      selectedId = projectId || '';
      if (projectId) filter = 'all';
    }
    bridge.openView('projects');
    root.querySelector('h2')?.focus();
  }

  function modal(title, content, onSave, submitLabel = 'Salvar') {
    const dialog = document.createElement('dialog');
    dialog.className = 'today-panel today-edit-dialog life-work-dialog';
    dialog.setAttribute('aria-labelledby', 'life-work-dialog-title');
    dialog.innerHTML = `<form><h2 id="life-work-dialog-title">${esc(title)}</h2>${content}<div class="life-actions"><button type="button" data-cancel>Cancelar</button><button class="life-primary" type="submit">${esc(submitLabel)}</button></div></form>`;
    document.body.append(dialog);
    const form = dialog.querySelector('form');
    form.querySelector('[data-cancel]').onclick = () => dialog.close();
    form.onsubmit = event => {
      event.preventDefault();
      if (onSave(new FormData(form))) { dialog.close(); refresh(); }
    };
    dialog.addEventListener('close', () => dialog.remove(), { once: true });
    dialog.showModal();
  }

  function editProject(project, idea) {
    const title = project?.title || (idea ? ideaTitle(idea) : '');
    const field = ([name, [label, max]]) => {
      const value = project?.[name] || (name === 'notes' ? idea?.body : '') || '';
      return `<label>${label} ${['notes','resume'].includes(name)
        ? `<textarea name="${name}" maxlength="${max}" rows="3">${esc(value)}</textarea>`
        : `<input name="${name}" maxlength="${max}" value="${esc(value)}">`}</label>`;
    };
    modal(project ? 'Editar projeto' : idea ? 'Transformar ideia em projeto' : 'Novo projeto', `
      <label>Nome <input name="title" required maxlength="120" value="${esc(title)}"></label>
      ${field(['goal', fields.goal])}
      <div class="life-form-columns"><label>Ícone <select name="icon">${options(Object.entries(icons), project?.icon || 'folder')}</select></label><label>Cor <select name="color">${options(Object.entries(colors), project?.color || 'accent')}</select></label></div>
      <details class="project-form-details" ${project ? 'open' : ''}><summary>Detalhes avançados</summary>
      <div class="life-form-columns"><label>Status <select name="status">${options(Object.entries(statuses), project?.status || (idea ? 'idea' : 'active'))}</select></label>
      <label>Prioridade <select name="priority">${options(Object.entries(priorities), project?.priority || 'medium')}</select></label></div>
      ${Object.entries(fields).filter(([name]) => name !== 'goal').map(field).join('')}</details>`, form => {
      const values = Object.fromEntries([...form].map(([name, value]) => [name, value.trim()]));
      if (!values.title) return false;
      const now = new Date().toISOString();
      const projectId = project?.id || crypto.randomUUID();
      if (!update(data => {
        if (project) Object.assign(data.projects.find(p => p.id === projectId), values, { updatedAt: now });
        else data.projects.push({ id: projectId, ...values, nextTaskId: '', createdAt: now, updatedAt: now, history: [] });
        if (idea) Object.assign(data.ideas.find(i => i.id === idea.id), { projectId, archived: true });
      })) return false;
      view = 'portfolio'; filter = 'all'; selectedId = projectId;
      return true;
    }, project ? 'Salvar projeto' : 'Criar projeto');
  }

  function logAdvance(project) {
    modal('Registrar avanço', `<label>O que avançou? <textarea name="note" required maxlength="800" rows="4"></textarea></label>
      <label>Etapa atual <input name="stage" maxlength="160" value="${esc(project.stage)}"></label>
      <label>Onde parei <textarea name="resume" maxlength="800" rows="3">${esc(project.resume)}</textarea></label>
      <label>Próximo marco <input name="milestone" maxlength="300" value="${esc(project.milestone)}"></label>
      <label>Impedimento <input name="blocker" maxlength="500" value="${esc(project.blocker)}"></label>`, form => {
      const note = form.get('note').trim();
      if (!note) return false;
      return update(data => {
        const current = data.projects.find(p => p.id === project.id);
        const date = new Date().toISOString();
        for (const name of ['stage','resume','milestone','blocker']) current[name] = form.get(name).trim();
        current.updatedAt = date;
        current.history.unshift({ id: crypto.randomUUID(), date, note });
      });
    }, 'Registrar avanço');
  }

  function saveIdea(form, idea) {
    const body = form.get('body').trim();
    if (!body) return false;
    const values = { body, title: (form.get('title') || '').trim(), tags: (form.get('tags') || '').trim() };
    return update(data => {
      if (idea) Object.assign(data.ideas.find(i => i.id === idea.id), values);
      else data.ideas.unshift({ id: crypto.randomUUID(), ...values, projectId: '', archived: false, createdAt: new Date().toISOString() });
    });
  }

  function editIdea(idea) {
    modal(idea ? 'Editar ideia' : 'Capturar ideia', `<label>Ideia <textarea name="body" required maxlength="2500" rows="5" placeholder="O que passou pela sua cabeça?">${esc(idea?.body)}</textarea></label>
      <details class="project-form-details" ${idea ? 'open' : ''}><summary>Mais detalhes</summary><label>Título (opcional) <input name="title" maxlength="120" value="${esc(idea?.title)}"></label>
      <label>Etiquetas (opcional) <input name="tags" maxlength="160" value="${esc(idea?.tags)}"></label></details>`, form => saveIdea(form, idea), 'Guardar ideia');
  }

  function linkIdea(idea) {
    const { projects } = read();
    modal('Vincular ideia a projeto', `<label>Projeto <select name="projectId">${options(projects.map(p => [p.id,p.title]), idea.projectId, 'Sem vínculo')}</select></label>`, form => update(data => {
      data.ideas.find(i => i.id === idea.id).projectId = form.get('projectId');
    }));
  }

  function setNextTask(project, taskId) {
    return update(data => {
      const current = data.projects.find(p => p.id === project.id);
      current.nextTaskId = taskId;
      current.updatedAt = new Date().toISOString();
    });
  }

  function chooseNextTask(project) {
    const open = taskList(project.id).filter(item => !item.done);
    modal('Escolher próxima ação', `<label>Tarefa vinculada <select name="id">${options(open.map(item => [item.id,item.title]), project.nextTaskId, 'Nenhuma')}</select></label>`, form => setNextTask(project, form.get('id')));
  }

  function renderProject(project, data) {
    const next = nextTask(project);
    const tasks = taskList(project.id);
    const ideas = data.ideas.filter(i => i.projectId === project.id);
    return `<article class="life-card life-project-selected">
      <div class="life-section-heading"><h3>${esc(project.title)}</h3><span class="life-tag">${statuses[project.status]}</span></div>
      <p>${[project.objectives,project.goal].filter(Boolean).map(esc).join(' · ') || 'Objetivo ainda não definido.'}</p>
      <p class="life-project-meta">Prioridade: ${priorities[project.priority]}</p>
      <dl class="life-project-notes"><div><dt>Etapa atual</dt><dd>${paragraph(project.stage) || 'Ainda não registrada'}</dd></div>
      <div><dt>Onde parei</dt><dd>${paragraph(project.resume) || 'Registre o contexto para retomar depois.'}</dd></div>
      <div><dt>Próximo marco</dt><dd>${paragraph(project.milestone) || 'Ainda não definido'}</dd></div>
      <div><dt>Próxima ação</dt><dd>${next ? esc(next.title) : 'Nenhuma tarefa aberta definida'}</dd></div>
      ${project.blocker ? `<div class="life-warning"><dt>Impedimento</dt><dd>${paragraph(project.blocker)}</dd></div>` : ''}</dl>
      <div class="life-actions"><button class="life-primary" data-project-action="advance">Registrar avanço</button><button data-project-action="edit">Editar ficha</button><button data-project-action="focus" aria-pressed="${data.focus.includes(project.id)}">${data.focus.includes(project.id) ? 'Tirar do foco' : 'Fixar em Hoje'}</button></div>
      ${project.notes ? `<details><summary>Frentes de trabalho e referências</summary><p>${paragraph(project.notes)}</p></details>` : ''}
      <details><summary>Ver histórico (${project.history.length})</summary>${project.history.length ? `<ul class="life-history">${project.history.map(h => `<li><time datetime="${esc(h.date)}">${dateLabel(h.date)}</time><p>${paragraph(h.note)}</p></li>`).join('')}</ul>` : '<p class="life-empty">Nenhum avanço registrado.</p>'}</details>
      <h4>Tarefas vinculadas</h4>
      <div class="life-actions"><button data-project-action="new-task">+ Nova tarefa</button><button data-project-action="next-task">Escolher próxima ação</button></div>
      <ul class="life-history">${tasks.map(task => `<li><label class="life-priority"><input type="checkbox" data-project-task="${esc(task.id)}" ${task.done ? 'checked' : ''}> <span>${esc(task.title)}${task.id === next?.id ? ' <small>Próxima ação</small>' : ''}</span></label>${task.date ? `<button data-task-calendar="${esc(task.id)}">Ver no calendário</button>` : ''}</li>`).join('') || '<li class="life-empty">Sem tarefas. Vincule uma tarefa existente ao editá-la na aba Tarefas.</li>'}</ul>
      ${ideas.length ? `<details><summary>Ideias vinculadas (${ideas.length})</summary><ul class="life-history">${ideas.map(i => `<li>${esc(ideaTitle(i))}</li>`).join('')}</ul></details>` : ''}
    </article>`;
  }

  function render() {
    let data;
    try { data = read(); } catch { root.innerHTML = '<p role="alert">Não foi possível abrir o portfólio local. Restaure um backup válido em Hoje.</p>'; return; }
    const groups = { active: data.projects.filter(live), pending: data.projects.filter(p=>p.status==='pending'), paused: data.projects.filter(p=>['paused','idea'].includes(p.status)) };
    const shown = filter === 'all' ? [...groups.active, ...groups.pending, ...groups.paused, ...data.projects.filter(p=>p.status==='completed')] : groups[filter];
    const project = shown.find(p=>p.id===selectedId);
    selectedId = project?.id || '';
    const ideas = data.ideas.filter(i => i.archived === archived);
    root.innerHTML = `<header class="life-hero"><h2 tabindex="-1">${view==='portfolio' ? 'Portfólio de projetos' : 'Caixa de ideias'}</h2>${view==='portfolio' ? '<button class="life-primary" data-project-action="new">+ Novo projeto</button>' : ''}</header>
      <div class="life-actions life-tab-links" role="group" aria-label="Área de projetos">${switchButton('portfolio','Portfólio',view==='portfolio')}${switchButton('ideas','Caixa de ideias',view==='ideas')}</div>
      ${view==='portfolio' ? `<div class="life-actions life-tab-links" role="group" aria-label="Filtrar projetos">${switchButton('filter-all','Todos',filter==='all')}${switchButton('filter-active',`${groups.active.length} Em andamento`,filter==='active')}${switchButton('filter-pending',`${groups.pending.length} Pendentes`,filter==='pending')}${switchButton('filter-paused',`${groups.paused.length} Pausados ou em idealização`,filter==='paused')}</div>
       ${project ? `<div id="project-sheet" tabindex="-1"><button type="button" data-project-action="back">‹ Voltar ao portfólio</button>${renderProject(project, data)}</div>` : `<div class="project-portfolio-cards" aria-label="Projetos do portfólio">${shown.map(p=>`<button type="button" class="life-project-row" data-select-project="${esc(p.id)}" data-project-color="${Object.hasOwn(colors,p.color)?p.color:'accent'}"><span class="project-mark">${window.vectorIcon(p.icon)}</span><span class="project-card-copy"><strong>${esc(p.title)}</strong><span class="life-tag" data-project-status="${p.status}">${statuses[p.status]}</span>${data.focus.includes(p.id)?'<small class="project-focus">Em foco</small>':''}<small class="project-milestone">${p.milestone ? `Próximo marco: ${esc(p.milestone)}` : 'Sem próximo marco'}</small></span></button>`).join('')}<button type="button" class="life-project-row project-create" data-project-action="new">${window.vectorIcon('plus')}<strong>Novo projeto</strong><small>Comece algo novo</small></button></div>`}`
      : `<div class="life-grid"><section class="life-card"><h3>Capturar uma ideia</h3><form id="idea-capture" class="life-form-stack"><textarea aria-label="Ideia" name="body" required maxlength="2500" rows="4" placeholder="O que passou pela sua cabeça?"></textarea><div class="life-section-heading"><small>Sem prazo ou tarefa automática</small><button class="life-primary">Guardar ideia</button></div></form></section>
      <section class="life-stack"><div class="life-section-heading"><h3>${archived?'Ideias arquivadas':'Ideias guardadas'}</h3><button data-project-action="toggle-ideas">${archived?'Ver guardadas':'Arquivadas'}</button></div>
      ${ideas.map(i=>`<article class="life-card life-idea-card" data-idea="${esc(i.id)}"><h3>${esc(ideaTitle(i))}</h3><p>${paragraph(i.body)}</p>${i.tags ? `<p class="life-project-meta">${esc(i.tags)}</p>` : ''}
      ${i.projectId ? `<p class="life-project-meta">Projeto: ${esc(data.projects.find(p=>p.id===i.projectId)?.title || 'não disponível neste dispositivo')}</p>` : ''}
      <div class="life-actions"><button data-idea-action="edit">Abrir ideia</button><button data-idea-action="link">Vincular a projeto</button>${!i.projectId && !i.archived ? '<button data-idea-action="convert">Transformar em projeto</button>' : ''}<button data-idea-action="archive">${i.archived?'Recuperar':'Arquivar'}</button></div></article>`).join('') || '<p class="life-empty">Nenhuma ideia nesta lista.</p>'}</section></div>`}`;
    root.querySelector('#idea-capture')?.addEventListener('submit', event => { event.preventDefault(); if (saveIdea(new FormData(event.target))) { archived = false; render(); root.querySelector('[name="body"]')?.focus(); } });
  }

  root.addEventListener('click', event => {
    const button = event.target.closest('button');
    if (!button) return;
    const action = button.dataset.projectAction;
    if (action === 'back') { const id = selectedId; selectedId = ''; render(); root.querySelector(`[data-select-project="${CSS.escape(id)}"]`)?.focus(); return; }
    if (button.dataset.selectProject) { selectedId = button.dataset.selectProject; render(); root.querySelector('#project-sheet')?.focus(); return; }
    if (action === 'portfolio' || action === 'ideas') { view = action; render(); root.querySelector(`[data-project-action="${action}"]`)?.focus(); return; }
    if (action?.startsWith('filter-')) { filter = action.slice(7); render(); root.querySelector(`[data-project-action="${action}"]`)?.focus(); return; }
    if (action === 'toggle-ideas') { archived = !archived; render(); root.querySelector('[data-project-action="toggle-ideas"]')?.focus(); return; }
    if (button.dataset.taskCalendar) {
      const task = bridge.getItems().find(i=>i.id===button.dataset.taskCalendar);
      if (task?.date) bridge.openCalendarDay(task.date,task.id);
      return;
    }
    const data = read();
    const project = data.projects.find(p=>p.id===selectedId);
    if (action === 'new') editProject();
    if (project) {
      if (action === 'edit') editProject(project);
      if (action === 'advance') logAdvance(project);
      if (action === 'next-task') chooseNextTask(project);
      if (action === 'new-task') window.lifeTaskEditor?.(null, project.id);
      if (action === 'focus' && update(state => {
        if (state.focus.includes(project.id)) state.focus = state.focus.filter(i=>i!==project.id);
        else if (state.focus.length < 3) state.focus.push(project.id);
        else throw Error('Escolha no máximo três projetos em foco.');
      })) refresh();
    }
    const idea = data.ideas.find(i=>i.id===button.closest('[data-idea]')?.dataset.idea);
    if (!idea) return;
    if (button.dataset.ideaAction === 'edit') editIdea(idea);
    if (button.dataset.ideaAction === 'link') linkIdea(idea);
    if (button.dataset.ideaAction === 'convert') editProject(null, idea);
    if (button.dataset.ideaAction === 'archive' && update(state => { state.ideas.find(i=>i.id===idea.id).archived = !idea.archived; })) render();
  });

  root.addEventListener('change', event => {
    const id = event.target.dataset.projectTask;
    if (id) {
      const item = bridge.getItems().find(i=>i.id===id);
      if (item) bridge.saveItems(bridge.getItems().map(i => i.id===id ? {...i, done:event.target.checked} : i));
    }
  });

  function renderIfVisible() { if (!root.hidden) render(); }
  function safeData() { try { return read(); } catch { return { projects: [], focus: [] }; } }
  window.lifeProjects = { key, validate, merge, render, renderIfVisible, open, editIdea, setNextTask, nextTask, create: () => editProject(),
    ideas: () => safeData().ideas || [],
    openIdea(id) { const idea = safeData().ideas?.find(entry=>entry.id===id); if (!idea) return; archived = idea.archived; open('', 'ideas'); root.querySelector(`[data-idea="${CSS.escape(id)}"] [data-idea-action="edit"]`)?.focus(); },
    list: () => safeData().projects,
    focus: () => { const data = safeData(); return data.focus.map(id=>data.projects.find(p=>p.id===id)).filter(Boolean); } };
})();