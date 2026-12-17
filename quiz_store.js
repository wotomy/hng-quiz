// 퀴즈 기록(틀린·맞힌 문제, 틀린 횟수, 푼 횟수, 마지막으로 푼 시각)을 내 컴퓨터의 파일에 저장한다.
// 크롬·엣지의 파일 연결 기능(File System Access API)을 쓴다.
// - 처음 한 번 "기록 파일 연결"로 파일(예: quiz_record.json)을 고르면, 그 뒤로는 풀 때마다 그 파일에 저장된다.
// - 브라우저를 다시 켜면 보안 때문에 "허용"을 한 번 눌러야 한다(파일 위치는 기억한다).
// - 페이지 안에서는 계속 localStorage 를 작업용 사본으로 쓰고, 파일과 사본 중 더 최근에 바뀐 쪽을 따른다.
// - 기기 연동(gist_sync.js)을 켜면 Gist 가 기준이 되고, 파일은 쓰기만 하는 백업이 된다.
(function () {
  const KEYS = ['hng-quiz-wrong2', 'hng-quiz-right', 'hng-quiz-misses', 'hng-quiz-seen', 'hng-quiz-last'];
  const CHANGED = 'hng-quiz-changedAt', FROM_SYNCED = 'hng-sync-from-file';
  const linked = () => !!(window.GistSync && GistSync.hasDoc);
  const DB = 'hng-quiz-file', OS = 'handles';
  let handle = null, state = 'none', lastError = '';
  const listeners = [];

  function idb() {
    return new Promise((res, rej) => {
      const r = indexedDB.open(DB, 1);
      r.onupgradeneeded = () => r.result.createObjectStore(OS);
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
  }
  async function idbGet() {
    try {
      const db = await idb();
      return await new Promise(res => { const q = db.transaction(OS).objectStore(OS).get('file'); q.onsuccess = () => res(q.result || null); q.onerror = () => res(null); });
    } catch (e) { return null; }
  }
  async function idbPut(v) {
    const db = await idb();
    await new Promise((res, rej) => {
      const tx = db.transaction(OS, 'readwrite');
      v ? tx.objectStore(OS).put(v, 'file') : tx.objectStore(OS).delete('file');
      tx.oncomplete = res; tx.onerror = () => rej(tx.error);
    });
  }

  const get = k => { try { return JSON.parse(localStorage.getItem(k)) || {}; } catch (e) { return {}; } };
  const snapshot = () => Object.fromEntries(KEYS.map(k => [k, get(k)]));
  const localAt = () => Number(localStorage.getItem(CHANGED)) || 0;

  function setState(s, err) {
    state = s; lastError = err || '';
    listeners.forEach(f => { try { f(state); } catch (e) {} });
  }

  async function readFile() {
    const f = await handle.getFile();
    const txt = (await f.text()).trim();
    if (!txt) return null;
    const d = JSON.parse(txt);
    return d && d.records ? d : null;
  }
  async function writeFile() {
    const at = Math.max(Date.now(), localAt());
    const w = await handle.createWritable();
    await w.write(JSON.stringify({ 설명: '한능검 보기 퀴즈 기록. 퀴즈.html 이 저장한다.', version: 1, savedAt: at, synced: linked() || !!localStorage.getItem(FROM_SYNCED), records: snapshot() }, null, 1));
    await w.close();
    localStorage.setItem(CHANGED, String(at));
  }
  // 파일과 사본 중 최근 것을 따른다. 파일이 더 최근이면 사본을 덮고 'loaded', 아니면 파일에 쓰고 'saved'.
  async function sync() {
    const d = await readFile();
    if (linked()) {
      if (d && !d.synced) await GistSync.importRecords(d.records); // 연동 전에 쓰던 파일이면 합친 뒤 백업으로 쓴다
      await writeFile();
      return 'saved';
    }
    if (d && (d.savedAt || 0) >= localAt()) {
      KEYS.forEach(k => localStorage.setItem(k, JSON.stringify(d.records[k] || {})));
      localStorage.setItem(CHANGED, String(d.savedAt || 0));
      if (d.synced) localStorage.setItem(FROM_SYNCED, '1');
      if (window.GistSync) GistSync.migrate(); // 파일에 예전 태그 이름으로 적힌 기록을 새 이름으로
      return 'loaded';
    }
    await writeFile();
    return 'saved';
  }

  let timer = null, writing = Promise.resolve();
  // 다른 기기 기록을 받아 화면 기록이 바뀌면 백업 파일에도 쓴다
  if (window.GistSync) GistSync.onChange(dataChanged => { if (dataChanged && state === 'connected') writing = writing.then(writeFile).catch(e => setState('error', e.message)); });
  const QS = window.QuizStore = {
    get state() { return state; },     // unsupported | none | need-permission | connected | error
    get fileName() { return handle ? handle.name : ''; },
    get error() { return lastError; },
    onChange(f) { listeners.push(f); },

    // 페이지를 열 때 부른다. 연결된 파일이 있고 허용돼 있으면 파일 내용을 읽어 온다.
    async init() {
      if (!window.showSaveFilePicker || !window.indexedDB) { setState('unsupported'); return; }
      handle = await idbGet();
      if (!handle) { setState('none'); return; }
      try {
        const p = await handle.queryPermission({ mode: 'readwrite' });
        if (p !== 'granted') { setState('need-permission'); return; }
        await sync();
        setState('connected');
      } catch (e) { setState('error', e.message); }
    },

    // 버튼을 눌렀을 때 부른다(브라우저가 클릭 안에서만 허락한다).
    async connect(pickNew) {
      try {
        if (handle && !pickNew) {
          const p = await handle.requestPermission({ mode: 'readwrite' });
          if (p !== 'granted') { setState('need-permission'); return; }
        } else {
          handle = await window.showSaveFilePicker({
            suggestedName: 'quiz_record.json', startIn: 'documents',
            types: [{ description: '퀴즈 기록', accept: { 'application/json': ['.json'] } }],
          });
          await idbPut(handle);
        }
        await sync();
        setState('connected');
      } catch (e) {
        if (e.name === 'AbortError') return; // 고르다 취소
        setState('error', e.message);
      }
    },

    async disconnect() {
      handle = null;
      await idbPut(null);
      setState('none');
    },

    // 기록이 바뀔 때마다 부른다. 연결돼 있으면 잠시 뒤 파일에 쓴다.
    changed() {
      localStorage.setItem(CHANGED, String(Date.now()));
      if (window.GistSync) GistSync.changed();
      if (state !== 'connected') return;
      clearTimeout(timer);
      timer = setTimeout(() => {
        writing = writing.then(writeFile).catch(e => setState('error', e.message));
      }, 300);
    },

    // 통계 페이지의 "기록 새로고침": 파일에서 다시 읽는다.
    async reload() {
      if (state !== 'connected') return;
      try { await sync(); } catch (e) { setState('error', e.message); }
    },

    // 시험용
    _use(h) { handle = h; setState('connected'); },
    _sync: () => sync(),
  };
})();
