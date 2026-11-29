(() => {
  const preference = 'calendar_item_queue_enabled';
  const available = window.isSecureContext && !!window.indexedDB &&
    (location.protocol === 'https:' || ['127.0.0.1', 'localhost'].includes(location.hostname));
  const headers = {'X-Calendar-Local': '1', 'Content-Type': 'application/json'};
  const selective = location.protocol === 'https:';
  let known;
  let database;
  let sending = false;
  let saving;
  const staged = [];
  let status = '';
  let blocked;
  let restored = false;

  let syncState = 'pending';
  function report(value, state = 'pending') {
    status = value;
    syncState = state;
    window.dispatchEvent(new Event('vector-sync-status'));
    const output = document.getElementById('item-queue-status');
    if (output) output.textContent = value;
    const options = document.getElementById('item-queue-conflict');
    if (options) options.hidden = !blocked;
    const useDatabase = document.getElementById('item-queue-use-db');
    if (useDatabase) useDatabase.disabled = blocked?.conflict.error !== 'revision_conflict';
  }

  function openDatabase() {
    if (!database) {
      database = new Promise((resolve, reject) => {
        const request = indexedDB.open('calendario-alteracoes', 2);
        request.onupgradeneeded = event => {
          const db = request.result;
          if (!event.oldVersion) {
            db.createObjectStore('pending', {keyPath: 'sequence', autoIncrement: true});
            db.createObjectStore('revisions');
          }
          if (event.oldVersion < 2) db.createObjectStore('offlineItems', {keyPath: 'id'});
        };
        request.onblocked = () => report('Feche outras abas do calendário para atualizar o armazenamento offline.');
        request.onsuccess = () => {
          const db = request.result;
          db.onversionchange = () => { db.close(); database = undefined; };
          resolve(db);
        };
        request.onerror = () => { database = undefined; reject(request.error); };
      });
    }
    return database;
  }

  async function transaction(names, callback) {
    const db = await openDatabase();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(names, 'readwrite');
      let result;
      tx.oncomplete = () => resolve(result);
      tx.onabort = () => reject(tx.error);
      callback(tx, value => { result = value; });
    });
  }

  function nextOperation() {
    return transaction(['pending', 'revisions'], (tx, result) => {
      const pending = tx.objectStore('pending');
      const cursor = pending.openCursor();
      cursor.onsuccess = () => {
        if (!cursor.result) return;
        const entry = cursor.result.value;
        if (entry.baseRevision !== undefined || entry.conflict) {
          result(entry);
          return;
        }
        const revision = tx.objectStore('revisions').get(entry.itemId);
        revision.onsuccess = () => {
          entry.baseRevision = revision.result ?? 0;
          pending.put(entry);
          result(entry);
        };
      };
    });
  }

  function settle(entry, result, conflict) {
    return transaction(['pending', 'revisions', 'offlineItems'], tx => {
      const pending = tx.objectStore('pending');
      const request = pending.get(entry.sequence);
      request.onsuccess = () => {
        if (!request.result) return;
        if (conflict) {
          pending.put({...entry, conflict: result});
        } else {
          tx.objectStore('revisions').put(result.revision, entry.itemId);
          if (selective) {
            const storage = tx.objectStore('offlineItems');
            if (cacheWindow()(entry.item)) storage.put(entry.item);
            else storage.delete(entry.itemId);
          }
          pending.delete(entry.sequence);
        }
      };
    });
  }

  const enabled = () => available && localStorage.getItem(preference) === '1';
  const cursorKey = 'calendar_item_pull_cursor';
  const windowKey = 'calendar_item_cache_day';

  function cacheWindow() {
    const date = new Date();
    const dateKey = offset => {
      const day = new Date(date.getFullYear(), date.getMonth(), date.getDate() + offset);
      return [day.getFullYear(), String(day.getMonth() + 1).padStart(2, '0'), String(day.getDate()).padStart(2, '0')].join('-');
    };
    const recent = dateKey(-7);
    const upcoming = dateKey(30);
    return item => item && !item.archived && (
      (item.kind === 'task' && !item.done) || (item.date && item.date >= recent && item.date <= upcoming)
    );
  }

  async function restoreOfflineItems() {
    if (!selective || restored) return;
    const entries = await transaction(['offlineItems'], (tx, result) => {
      const request = tx.objectStore('offlineItems').getAll();
      request.onsuccess = () => result(request.result);
    });
    const local = window.plannerBridge.getItems();
    if (!local.length && !staged.length && !await nextOperation() && entries.length) {
      window.plannerBridge.applyChanges(entries.filter(cacheWindow()).map(item => ({itemId: item.id, item})));
      reflect(window.plannerBridge.getItems());
    }
    restored = true;
  }

  async function pull() {
    if (selective) {
      const today = new Date().toDateString();
      if (localStorage.getItem(windowKey) !== today) {
        localStorage.removeItem(cursorKey);
        localStorage.setItem(windowKey, today);
      }
    }
    const cursor = Number(localStorage.getItem(cursorKey)) || 0;
    const response = await fetch(`/api/local-items?after=${cursor}`, {headers, signal: AbortSignal.timeout(5000)});
    if (!response.ok) throw Error('Consulta indisponível');
    const page = await response.json();
    const local = new Map(window.plannerBridge.getItems().map(item => [item.id, item]));
    const revisions = await transaction(['revisions'], (tx, result) => {
      const values = new Map();
      result(values);
      const itemIds = new Set(page.changes.map(change => change.itemId));
      if (selective) for (const id of local.keys()) itemIds.add(id);
      for (const itemId of itemIds) {
        const request = tx.objectStore('revisions').get(itemId);
        request.onsuccess = () => values.set(itemId, request.result);
      }
    });
    if (staged.length || await nextOperation()) return;
    const latest = new Map(page.changes.map(change => [change.itemId, change]));
    const applied = [];
    const keepOffline = cacheWindow();
    for (const change of latest.values()) {
      const revision = revisions.get(change.itemId);
      if (revision > change.revision || (revision === change.revision &&
        (!selective || local.has(change.itemId) || !keepOffline(change.item)))) continue;
      if (revision === undefined && local.has(change.itemId)) {
        staged.push({itemId: change.itemId, item: local.get(change.itemId), operationId: crypto.randomUUID()});
        continue;
      }
      applied.push(selective && !keepOffline(change.item) ? {...change, item: null} : change);
    }
    const appliedIds = new Set(applied.map(change => change.itemId));
    const expired = selective ? [...local.values()].filter(item =>
      !keepOffline(item) && revisions.get(item.id) !== undefined && !appliedIds.has(item.id)
    ) : [];
    if (staged.length || await nextOperation()) return;
    const changes = applied.concat(expired.map(item => ({itemId: item.id, item: null})));
    if (changes.length) {
      window.plannerBridge.applyChanges(changes);
      reflect(window.plannerBridge.getItems());
      await transaction(['revisions', 'offlineItems'], tx => {
        for (const change of applied) tx.objectStore('revisions').put(change.revision, change.itemId);
        if (selective) {
          const store = tx.objectStore('offlineItems');
          for (const change of changes) {
            if (change.item) store.put(change.item);
            else store.delete(change.itemId);
          }
        }
      });
    }
    if (staged.length) await persist();
    localStorage.setItem(cursorKey, String(page.cursor));
  }

  async function resolveConflict(useDatabase) {
    if (!blocked || sending) return;
    const entry = blocked;
    if (useDatabase && entry.conflict.error !== 'revision_conflict') return;
    const current = entry.conflict.current;
    if (useDatabase && !confirm('Usar a versão do banco e descartar as edições locais pendentes deste item?')) return;
    sending = true;
    try {
      while (staged.length) await persist();
      if (useDatabase) {
        window.plannerBridge.applyChanges([{itemId: entry.itemId, item: current?.item ?? null}]);
        reflect(window.plannerBridge.getItems());
      }
      await transaction(['pending', 'revisions', 'offlineItems'], tx => {
        const pending = tx.objectStore('pending');
        tx.objectStore('revisions').put(current?.revision ?? 0, entry.itemId);
        if (!useDatabase) {
          const {sequence, itemId, item} = entry;
          pending.put({sequence, itemId, item, operationId: crypto.randomUUID()});
          return;
        }
        if (selective) {
          const storage = tx.objectStore('offlineItems');
          if (cacheWindow()(current?.item)) storage.put(current.item);
          else storage.delete(entry.itemId);
        }
        const request = pending.openCursor();
        request.onsuccess = () => {
          const cursor = request.result;
          if (!cursor) return;
          if (cursor.value.itemId === entry.itemId) cursor.delete();
          cursor.continue();
        };
      });
      blocked = undefined;
      report('Conflito resolvido.');
    } catch {
      report('Não foi possível finalizar a resolução. A fila continua guardada.');
    } finally {
      sending = false;
    }
    void flush();
  }

  function persist() {
    if (!saving && staged.length) {
      const batch = staged.slice();
      saving = transaction(['pending'], tx => {
        const pending = tx.objectStore('pending');
        for (const entry of batch) pending.add(entry);
      }).then(() => { staged.splice(0, batch.length); }).finally(() => { saving = undefined; });
    }
    return saving;
  }

  async function flush() {
    if ((!enabled() && !staged.length) || sending) return;
    sending = true;
    try {
      try {
        while (staged.length) await persist();
      } catch {
        report('A fila não pôde ser gravada. Seus dados continuam no calendário deste navegador.');
        return;
      }
      while (enabled()) {
        await restoreOfflineItems();
        const entry = await nextOperation();
        if (!entry && staged.length) break;
        if (!entry) {
          await pull();
          report('Registro local atualizado.', 'synced');
          break;
        }
        if (entry.conflict) { blocked = entry; report('Conflito detectado. A alteração continua guardada neste navegador.'); break; }
        const {operationId, itemId, item, baseRevision} = entry;
        const response = await fetch('/api/local-items', {
          method: 'POST', headers, body: JSON.stringify({operationId, itemId, item, baseRevision}),
          signal: AbortSignal.timeout(5000)
        });
        if (response.status === 409) {
          const conflict = await response.json();
          await settle(entry, conflict, true);
          blocked = {...entry, conflict};
          report('Conflito detectado. A alteração continua guardada neste navegador.');
          break;
        }
        if (!response.ok) throw Error('Envio indisponível');
        await settle(entry, await response.json(), false);
      }
    } catch {
      report('Envio pendente. O calendário tentará novamente.');
    } finally {
      sending = false;
    }
  }

  function reflect(items) {
    known = new Map(items.map(item => [item.id, JSON.stringify(item)]));
  }

  function capture(items) {
    const current = new Map(items.map(item => [item.id, JSON.stringify(item)]));
    if (!known || !enabled()) { known = current; return; }
    const entries = [];
    for (const [id, body] of current) {
      if (known.get(id) !== body) entries.push({itemId: id, item: JSON.parse(body)});
    }
    for (const id of known.keys()) {
      if (!current.has(id)) entries.push({itemId: id, item: null});
    }
    known = current;
    if (!entries.length) return;
    report('Alterações aguardando envio.');
    staged.push(...entries.map(entry => ({...entry, operationId: crypto.randomUUID()})));
    void persist()?.catch(() => report('A fila não pôde ser gravada. Seus dados continuam no calendário deste navegador.'));
    void flush();
  }

  window.calendarItemQueue = {
    available, selective, enabled, capture, getStatus: () => status, getSyncState: () => syncState, hasConflict: () => !!blocked, resolveConflict,
    async getCompleteHistory() {
      const items = new Map();
      let cursor = 0;
      let page;
      do {
        const response = await fetch(`/api/local-items?after=${cursor}`, {headers, signal: AbortSignal.timeout(10000)});
        if (!response.ok) throw Error('Histórico indisponível');
        page = await response.json();
        for (const {itemId, item} of page.changes) {
          if (item) items.set(itemId, item);
          else items.delete(itemId);
        }
        cursor = page.cursor;
      } while (page.hasMore);
      return [...items.values()];
    },
    canUseDatabase: () => blocked?.conflict.error === 'revision_conflict',
    importExisting() {
      if (!enabled() || !confirm('Enviar os itens deste navegador para o banco local? Itens em conflito serão revisados separadamente.')) return;
      const items = window.plannerBridge.getItems();
      if (!items.length) { report('Nenhum item para importar.'); return; }
      staged.push(...items.map(item => ({itemId: item.id, item: structuredClone(item), operationId: crypto.randomUUID()})));
      report('Itens existentes aguardando envio.');
      void persist()?.catch(() => report('A fila não pôde ser gravada. Seus dados continuam no calendário deste navegador.'));
      void flush();
    },
    setEnabled(value) {
      if (value) {
        localStorage.setItem(preference, '1');
        report('Verificando o calendário local.');
        void flush();
      } else {
        localStorage.removeItem(preference);
        report('Envio desativado. A fila guardada foi preservada.');
      }
    },
    start(items) {
      known = new Map(items.map(item => [item.id, JSON.stringify(item)]));
      if (available) {
        window.addEventListener('online', flush);
        setInterval(flush, 5000);
        void flush();
      }
    }
  };
})();
