(() => {
  'use strict';
  const glyphs = {
    compass:'<circle cx="12" cy="12" r="10"/><path d="m16 8-2.5 5.5L8 16l2.5-5.5Z"/>',
    target:'<circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="2"/>',
    check:'<path d="m5 12 4 4L19 6"/>', folder:'<path d="M20 20H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h4l2 2h10a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2Z"/>',
    code:'<path d="m8 6-6 6 6 6m8-12 6 6-6 6m-2-15-4 18"/>', book:'<path d="M12 7v14M3 4c4-1 7 0 9 3 2-3 5-4 9-3v14c-4-1-7 0-9 3-2-3-5-4-9-3Z"/>',
    spark:'<path d="m12 2 2.5 7.5L22 12l-7.5 2.5L12 22l-2.5-7.5L2 12l7.5-2.5Z"/>', plus:'<path d="M12 5v14M5 12h14"/>',
    search:'<circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/>'
  };
  window.vectorIcon = name => `<svg class="vector-icon" viewBox="0 0 24 24" aria-hidden="true">${Object.hasOwn(glyphs,name)?glyphs[name]:glyphs.folder}</svg>`;

  const key = 'vectoros_appearance';
  const defaults = { theme: 'carbon', accent: 'purple', motion: 'system' };
  const themes = ['carbon', 'horizon', 'paper'];
  const accents = ['lime', 'green', 'turquoise', 'blue', 'purple', 'pink', 'orange', 'neutral'];
  const motions = ['system', 'reduce'];
  const root = document.documentElement;

  function read() {
    try {
      const saved = JSON.parse(localStorage.getItem(key));
      if (saved && typeof saved === 'object') {
        return {
          theme: themes.includes(saved.theme) ? saved.theme : defaults.theme,
          accent: accents.includes(saved.accent) ? saved.accent : defaults.accent,
          motion: motions.includes(saved.motion) ? saved.motion : defaults.motion,
        };
      }
    } catch { /* The default remains available if storage is blocked or invalid. */ }
    return { ...defaults };
  }

  function apply(preference) {
    root.dataset.theme = preference.theme;
    root.dataset.accent = preference.accent;
    root.dataset.motion = preference.motion;
    document.querySelector('meta[name="theme-color"]').content = getComputedStyle(root).getPropertyValue('--bg-main').trim();
  }

  let saved = read();
  apply(saved);

  document.addEventListener('DOMContentLoaded', () => {
    const trigger = document.getElementById('open-appearance');
    const dialog = document.getElementById('appearance-dialog');
    const form = dialog.querySelector('form');
    const status = document.getElementById('appearance-status');
    const samples = {theme:{carbon:['#101013','#252532'],horizon:['#121d33','#2d4167'],paper:['#f5f2eb','#dcd8e9']},accent:{lime:['#b3db57'],green:['#47bd85'],turquoise:['#46c5c6'],blue:['#6da4ef'],purple:['#ab8cf8'],pink:['#e68bb8'],orange:['#e8a052'],neutral:['#acb1ba']}};
    for (const [name, palette] of Object.entries(samples)) {
      const field = form.elements.namedItem(name), label = field.closest('label');
      field.hidden=true; field.removeAttribute('autofocus');
      const group=document.createElement('div'); group.className='appearance-choice'; group.dataset.choice=name; group.setAttribute('role','group'); group.setAttribute('aria-label',label.firstChild.textContent.trim());
      label.after(group);
      for (const option of field.options) {
        const button=document.createElement('button'); button.type='button'; button.value=option.value; button.setAttribute('aria-label',option.textContent); button.title=option.textContent;
        const swatch=document.createElement('i'); swatch.style.setProperty('--sample',palette[option.value][0]); swatch.style.setProperty('--sample-secondary',palette[option.value][1] || palette[option.value][0]); button.append(swatch);
        if(name==='theme') button.append(option.textContent);
        button.onclick=()=>{field.value=button.value;field.dispatchEvent(new Event('change',{bubbles:true}));}; group.append(button);
      }
    }
    function markChoices() { form.querySelectorAll('.appearance-choice button').forEach(button=>button.setAttribute('aria-pressed',String(form.elements.namedItem(button.parentElement.dataset.choice).value===button.value))); }

    function updateControls(preference) {
      for (const [name, value] of Object.entries(preference)) form.elements.namedItem(name).value = value;
      markChoices();
      apply(preference);
    }

    function draft() { return Object.fromEntries(new FormData(form)); }

    trigger.addEventListener('click', () => {
      status.textContent = '';
      updateControls(saved);
      dialog.showModal();
    });
    form.addEventListener('change', () => {markChoices();apply(draft());});
    document.getElementById('appearance-reset').addEventListener('click', () => updateControls(defaults));
    document.getElementById('appearance-cancel').addEventListener('click', () => dialog.close());
    dialog.addEventListener('close', () => {
      apply(saved);
      (trigger.getClientRects().length ? trigger : document.getElementById('nav-more')).focus();
    });
    form.addEventListener('submit', event => {
      event.preventDefault();
      const next = draft();
      try {
        localStorage.setItem(key, JSON.stringify(next));
      } catch {
        status.textContent = 'Não foi possível salvar neste navegador. A prévia continua disponível.';
        return;
      }
      saved = next;
      dialog.close();
    });
  });
})();