// 퀴즈 기록을 내 비공개 GitHub Gist 하나에 모아 기기끼리 맞춘다. quiz_store.js 보다 먼저 불러온다.
// - 기기(브라우저)마다 Gist 안에 자기 파일 하나(device-xxxx.json)만 쓴다. 그래서 동시에 풀어도 서로 덮어쓰지 않는다.
// - 화면에 쓰는 기록(localStorage 의 hng-quiz-*)은 모든 기기 파일을 합친 결과다.
//     틀린 횟수·푼 횟수: 기기별 횟수를 더한다 / 마지막 풂: 가장 최근 / 맞힘·틀림 상태: 가장 나중에 푼 쪽
// - 연동 전부터 있던 기록은 base 에 넣고 기기끼리 '큰 값'으로 합친다(같은 기록을 두 번 가져와도 두 배가 되지 않음).
// - 태그 종류를 바꾼 문제는 CHOICES_INDEX.renamed(예전 이름 → 새 이름)로 기록을 잇는다. 기기 파일은 고치지 않고 합칠 때만 새 이름으로 읽어서, 몇 번을 해도 두 배가 되지 않는다.
// - 토큰은 이 브라우저의 localStorage 에만 두고 api.github.com 으로만 보낸다. Gist 에는 쓰지 않는다.
(function () {
  const API = 'https://api.github.com';
  const VIEW = { w: 'hng-quiz-wrong2', r: 'hng-quiz-right', m: 'hng-quiz-misses', s: 'hng-quiz-seen', l: 'hng-quiz-last' };
  const TOKEN = 'hng-sync-token', GIST = 'hng-sync-gist', OWN = 'hng-sync-own', SHADOW = 'hng-sync-shadow', DIRTY = 'hng-sync-dirty';
  const FROM_SYNCED = 'hng-sync-from-file'; // 연동된 기록 파일을 읽어 온 브라우저 표시(두 배로 세지 않으려고)
  const DESC = '한능검 퀴즈 기록 (hng-quiz-sync)', META = 'hng-quiz-sync.json';
  const MIN_GAP = 8000; // GitHub 쓰기 제한(시간당 약 500번)을 넘지 않게 저장 사이에 두는 간격
  const EXAM = 'hng-exam-view', LOCAL_EXAM = 'hng-exam-local';

  const read = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) || d; } catch (e) { return d; } };
  const write = (k, v) => localStorage.setItem(k, JSON.stringify(v));
  const getView = () => Object.fromEntries(Object.entries(VIEW).map(([a, k]) => [a, read(k, {})]));
  const own = () => read(OWN, null);
  const markDirty = () => localStorage.setItem(DIRTY, Math.random().toString(36).slice(2)); // 저장 중에 또 바뀌었는지 알려고 매번 다른 값

  // ---------- 합치기 ----------
  const later = (a, b) => !a ? b : !b ? a : b[1] > a[1] || (b[1] === a[1] && b[0] > a[0]) ? b : a;
  const maxInto = (o, p) => { Object.entries(p || {}).forEach(([k, v]) => { o[k] = Math.max(o[k] || 0, v); }); return o; };
  const addInto = (o, p) => { Object.entries(p || {}).forEach(([k, v]) => { o[k] = (o[k] || 0) + v; }); return o; };
  const laterInto = (o, p) => { Object.entries(p || {}).forEach(([k, v]) => { o[k] = later(o[k], v); }); return o; };
  const positive = o => Object.fromEntries(Object.entries(o).filter(([, v]) => v[0] > 0).map(([k, v]) => [k, v[0]]));

  const renamed = () => (window.CHOICES_INDEX && window.CHOICES_INDEX.renamed) || {};
  // 예전 이름으로 적힌 것을 새 이름에 join 으로 모은 새 객체
  function canon(o, join) {
    const R = renamed(), out = {};
    Object.entries(o || {}).forEach(([k, v]) => { const n = R[k] || k; out[n] = n in out ? join(out[n], v) : v; });
    return out;
  }
  const plus = (a, b) => a + b;
  const canonDoc = d => ({ ...d, base: { m: canon(d.base.m, plus), s: canon(d.base.s, plus) }, m: canon(d.m, plus), s: canon(d.s, plus),
    l: canon(d.l, Math.max), w: canon(d.w, later), r: canon(d.r, later) });
  // 화면 기록의 예전 이름을 새 이름으로 바꾼다. 맞힘·틀림은 나중에 푼 쪽을 남긴다
  function canonView(v) {
    const R = renamed(), old = Object.keys(R).filter(k => ['w', 'r', 'm', 's', 'l'].some(f => v[f] && k in v[f]));
    if (!old.length) return null;
    const out = { m: canon(v.m, plus), s: canon(v.s, plus), l: canon(v.l, Math.max), w: { ...v.w }, r: { ...v.r } };
    old.forEach(k => {
      const n = R[k], newer = (v.l[k] || 0) > (v.l[n] || 0) || !(n in v.w || n in v.r);
      ['w', 'r'].forEach(f => { if (newer) { delete out[f][n]; if (k in out[f]) out[f][n] = out[f][k]; } delete out[f][k]; });
    });
    return out;
  }
  function migrate() {
    if (own()) record(); // 아직 안 적은 것부터 예전 이름 그대로 적는다
    const v = canonView(getView());
    if (v) Object.entries(VIEW).forEach(([a, k]) => write(k, v[a]));
    if (v && own()) write(SHADOW, v); // 이름만 바뀐 것이 새로 푼 것으로 세지지 않게
  }

  // 기출은 회차-번호별로 시도·오답 수를 합산하고 최근 판정과 이어풀기는 시간순으로 고른다.
  function mergeExam(docs) {
    const result = { records: {}, session: null };
    for (const { exam } of docs) {
      if (!exam) continue;
      if (exam.session && exam.session.time > (result.session?.time || 0)) result.session = exam.session;
      for (const [id, row] of Object.entries(exam.records)) {
        if (!/^\d+-\d+$/.test(id)) continue;
        const r = result.records[id] ||= { seen: 0, misses: 0, time: 0 };
        r.seen += row.seen;
        r.misses += row.misses;
        if (row.time > r.time) Object.assign(r, { time: row.time, wrong: row.wrong, unsure: row.unsure });
      }
    }
    return result;
  }
  function merge(docs) {
    docs = docs.map(canonDoc);
    const epoch = Math.max(0, ...docs.map(d => d.epoch || 0)); // '오답 기록 지우기'를 한 마지막 시각. 그 전 횟수는 버린다
    const live = docs.filter(d => (d.epoch || 0) === epoch);
    const m = {}, s = {}, l = {}, w = {}, r = {};
    live.forEach(d => maxInto(m, d.base.m)); live.forEach(d => addInto(m, d.m));
    docs.forEach(d => maxInto(s, d.base.s)); docs.forEach(d => addInto(s, d.s));
    docs.forEach(d => { maxInto(l, d.l); laterInto(w, d.w); laterInto(r, d.r); });
    return { epoch, view: { w: positive(w), r: positive(r), m, s, l }, exam: mergeExam(docs) };
  }

  function newDoc() {
    const id = Array.from(crypto.getRandomValues(new Uint8Array(5)), b => b.toString(16).padStart(2, '0')).join('');
    return { version: 1, device: id, epoch: 0, base: { m: {}, s: {} }, m: {}, s: {}, l: {}, w: {}, r: {} };
  }
  // 연동 전 기록을 base 로 넣는다
  function addBase(d, v) {
    maxInto(d.base.m, v.m); maxInto(d.base.s, v.s); maxInto(d.l, v.l);
    const stamp = o => Object.fromEntries(Object.entries(o || {}).map(([k, n]) => [k, [n, (v.l && v.l[k]) || 1]]));
    laterInto(d.w, stamp(v.w)); laterInto(d.r, stamp(v.r));
  }
  function ensureOwn() {
    if (own()) return;
    const d = newDoc(), v = getView();
    d.exam = read(LOCAL_EXAM, null);
    if (!localStorage.getItem(FROM_SYNCED)) addBase(d, v);
    write(OWN, d); write(SHADOW, v); markDirty();
  }

  // 화면 기록이 바뀐 만큼을 이 기기 파일에 적는다
  function record() {
    const d = own();
    if (!d) return false;
    const v = getView(), old = read(SHADOW, { w: {}, r: {}, m: {}, s: {}, l: {} }), now = Date.now();
    if (JSON.stringify(v) === JSON.stringify(old)) return false;
    if (Object.keys(old.m).length && !Object.keys(v.m).length) { d.epoch = now; d.base.m = {}; d.m = {}; }
    ['m', 's'].forEach(f => Object.entries(v[f]).forEach(([k, n]) => {
      const diff = n - (old[f][k] || 0);
      if (diff > 0) d[f][k] = (d[f][k] || 0) + diff;
    }));
    ['w', 'r'].forEach(f => new Set([...Object.keys(old[f]), ...Object.keys(v[f])]).forEach(k => {
      if ((v[f][k] || 0) !== (old[f][k] || 0)) d[f][k] = [v[f][k] || 0, now];
    }));
    Object.entries(v.l).forEach(([k, t]) => {
      if (t === old.l[k]) return;
      d.l[k] = t; // 방금 푼 문제: 맞힘·틀림 상태를 둘 다 이 시각으로 남긴다
      d.w[k] = [v.w[k] || 0, now]; d.r[k] = [v.r[k] || 0, now];
    });
    write(OWN, d); write(SHADOW, v); markDirty();
    return true;
  }

  // 다른 기기 파일들과 합쳐 화면 기록을 새로 만든다. 바뀐 게 있으면 true
  function apply(others) {
    record(); // 받는 사이에 푼 것부터 적는다
    const d = own(), { epoch, view, exam } = merge([d, ...others]);
    const examChanged = JSON.stringify(exam) !== localStorage.getItem(EXAM);
    if (examChanged) write(EXAM, exam);
    if ((d.epoch || 0) < epoch) { d.epoch = epoch; d.base.m = {}; d.m = {}; write(OWN, d); markDirty(); }
    const sorted = o => JSON.stringify(Object.entries(o).sort((a, b) => a[0] < b[0] ? -1 : 1));
    const cur = getView(), changed = Object.keys(VIEW).some(a => sorted(cur[a]) !== sorted(view[a]));
    if (changed) { Object.entries(VIEW).forEach(([a, k]) => write(k, view[a])); write(SHADOW, view); }
    return changed || examChanged;
  }

  // ---------- GitHub ----------
  class SyncError extends Error { constructor(kind, msg) { super(msg); this.kind = kind; } }
  async function api(method, path, body, token) {
    let res;
    try {
      res = await fetch(API + path, {
        method, cache: 'no-store',
        headers: { Authorization: 'Bearer ' + (token || localStorage.getItem(TOKEN)), Accept: 'application/vnd.github+json' },
        body: body ? JSON.stringify(body) : undefined,
      });
    } catch (e) { throw new SyncError('offline', '인터넷 연결을 확인해 주세요'); }
    if (res.status === 401) throw new SyncError('token', '토큰이 틀렸거나 기한이 지났어요');
    if (res.status === 404) throw new SyncError('missing', 'Gist 를 찾지 못했어요 (지워졌거나 토큰에 gist 권한이 없어요)');
    if (res.status === 403 || res.status === 429) throw new SyncError('busy', 'GitHub 이 잠시 막았어요. 조금 뒤 다시 저장해요');
    if (!res.ok) throw new SyncError('busy', `GitHub 오류 ${res.status}`);
    return { data: await res.json(), headers: res.headers };
  }
  async function othersIn(gist) {
    const me = `device-${own().device}.json`, out = [];
    for (const f of Object.values(gist.files)) {
      if (!/^device-[0-9a-f]+\.json$/.test(f.filename) || f.filename === me) continue;
      let txt = f.content;
      if (f.truncated) { // 1MB 가 넘으면 본문을 따로 받아야 한다
        const r = await fetch(f.raw_url, { cache: 'no-store' }).catch(() => null);
        if (!r || !r.ok) throw new SyncError('offline', '다른 기기 기록을 다 받지 못했어요');
        txt = await r.text();
      }
      let d;
      try { d = JSON.parse(txt); } catch (e) { throw new SyncError('busy', `${f.filename} 을 읽지 못했어요`); }
      if (d && d.base) out.push(d);
    }
    return out;
  }
  async function listGists(token) {
    const all = [];
    for (let page = 1; page <= 10; page++) {
      const { data } = await api('GET', `/gists?per_page=100&page=${page}`, null, token);
      all.push(...data);
      if (data.length < 100) break;
    }
    return all;
  }
  async function findOrCreate(token) {
    const hit = (await listGists(token)).find(g => g.files && g.files[META]);
    if (hit) return hit.id;
    const { data } = await api('POST', '/gists', { description: DESC, public: false,
      files: { [META]: { content: JSON.stringify({ 설명: '한능검 퀴즈가 기기별 기록을 모아 두는 곳. 지우면 연동이 끊겨요.', version: 1 }, null, 1) } } }, token);
    return data.id;
  }

  // ---------- 상태와 저장 시점 ----------
  let started = false;
  let state = 'off', error = '', timer = null, lastPush = 0, running = null, again = false;
  const listeners = [];
  const emit = dataChanged => listeners.forEach(f => { try { f(dataChanged); } catch (e) { console.error(e); } });
  function setState(s, err, dataChanged) {
    const moved = s !== state || (err || '') !== error;
    state = s; error = err || '';
    if (moved || dataChanged) emit(!!dataChanged);
  }
  const on = () => !!(localStorage.getItem(TOKEN) && localStorage.getItem(GIST));
  const lock = fn => navigator.locks ? navigator.locks.request('hng-sync', fn) : fn();

  async function once() {
    record();
    const id = localStorage.getItem(GIST), dirty = localStorage.getItem(DIRTY);
    let gist;
    if (dirty) { // 쓰기 응답에 다른 기기의 최신 파일도 들어 있어 따로 읽지 않아도 된다
      const d = own();
      lastPush = Date.now();
      gist = (await api('PATCH', `/gists/${id}`, { files: { [`device-${d.device}.json`]: { content: JSON.stringify(d) } } })).data;
      if (localStorage.getItem(DIRTY) === dirty) localStorage.removeItem(DIRTY);
    } else gist = (await api('GET', `/gists/${id}`)).data;
    return apply(await othersIn(gist));
  }
  function sync() {
    if (!on()) return Promise.resolve();
    if (running) { again = true; return running; }
    clearTimeout(timer); timer = null;
    running = (async () => {
      try { const changed = await lock(once); setState('ok', '', changed); }
      catch (e) {
        setState(e.kind === 'token' || e.kind === 'missing' ? 'stopped' : 'waiting', e.message);
        if (state === 'waiting') schedule(30000);
      }
    })().finally(() => {
      running = null;
      if (again || (state === 'ok' && localStorage.getItem(DIRTY))) { again = false; schedule(); }
    });
    return running;
  }
  function schedule(delay) {
    if (!on() || timer || state === 'stopped') return;
    timer = setTimeout(() => { timer = null; sync(); }, delay || Math.max(1500, lastPush + MIN_GAP - Date.now()));
  }

  window.GistSync = {
    get state() { return state; },   // off | ok | waiting(나중에 다시) | stopped(토큰을 다시 넣어야 함)
    get error() { return error; },
    get linked() { return on(); },
    get hasDoc() { return !!own(); },
    get pending() { return !!localStorage.getItem(DIRTY); },
    onChange(f) { listeners.push(f); },
    sync,
    exam() { return read(EXAM, { records: {}, session: null }); },
    saveExam(session, grades = []) {
      const d = own(), view = this.exam();
      const mine = d ? d.exam : read(LOCAL_EXAM, null);
      const exam = mine || { records: {} };
      session.time = Math.max(Date.now(), (view.session?.time || 0) + 1);
      for (const target of [exam, view]) {
        target.session = session;
        for (const { id, wrong, unsure, flagOnly } of grades) {
          const row = target.records[id] ||= { seen: 0, misses: 0 };
          if (!flagOnly) {
            row.seen++;
            if (wrong) row.misses++;
          }
          Object.assign(row, { time: session.time, wrong, unsure });
        }
      }
      if (d) {
        d.exam = exam;
        write(OWN, d);
        markDirty();
        schedule();
      } else write(LOCAL_EXAM, exam);
      write(EXAM, view);
    },
    init() {
      if (!on()) return Promise.resolve();
      if (started) return sync();
      started = true;
      document.addEventListener('visibilitychange', () => { if (state !== 'stopped') sync(); }); // 떠날 때 남은 것 저장, 돌아올 때 새로 읽기
      window.addEventListener('online', () => sync());
      state = 'waiting'; error = '연결하는 중';
      return sync();
    },
    async connect(token) {
      token = token.trim();
      if (!token) throw new Error('토큰을 넣어 주세요');
      const { headers } = await api('GET', '/gists?per_page=1', null, token);
      const scopes = headers.get('X-OAuth-Scopes');
      if (scopes !== null) {
        const list = scopes.split(',').map(s => s.trim()).filter(Boolean);
        if (!list.includes('gist')) throw new Error('이 토큰에는 gist 권한이 없어요');
        if (list.length > 1) throw new Error('gist 말고 다른 권한도 있는 토큰이에요. 안전하게 gist 만 켠 토큰을 새로 만들어 주세요');
      }
      const id = await findOrCreate(token);
      const first = !on();
      localStorage.setItem(TOKEN, token); localStorage.setItem(GIST, id);
      ensureOwn(); markDirty();
      state = 'waiting';
      if (first) await this.init(); else await sync();
    },
    // 토큰만 지운다. 이 기기 파일 정보는 남겨 두어 다시 연결해도 횟수가 두 배가 되지 않는다
    disconnect() {
      clearTimeout(timer); timer = null;
      localStorage.removeItem(TOKEN); localStorage.removeItem(GIST);
      setState('off');
    },
    migrate, // 시험 내용을 읽은 뒤 페이지가 부른다
    changed() { if (record()) schedule(); },
    importRecords(records) {
      ensureOwn(); record();
      const d = own();
      const v = Object.fromEntries(Object.entries(VIEW).map(([a, k]) => [a, (records && records[k]) || {}]));
      addBase(d, v); write(OWN, d); markDirty();
      return sync();
    },
    // content_store.js 가 시험 내용을 읽고 올릴 때 쓴다
    listGists: () => listGists(),
    request: (method, path, body) => api(method, path, body).then(r => r.data),
    _merge: merge,
  };
})();
