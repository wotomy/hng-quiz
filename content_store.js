// 시험 내용(보기 글, 그림)을 어디서 읽을지 정한다. gist_sync.js 다음에 불러온다.
// - PC 폴더에서 열면: choices_index.js 와 images/, questions/ 를 그대로 쓴다.
// - 인터넷에 올린 페이지에서는: 시험 내용이 공개 저장소에 없으므로, 토큰으로 내 비공개 Gist 에서 받아 이 기기(IndexedDB)에 보관한다.
// - '데이터베이스 업데이트' 버튼(퀴즈·보기 통계 공통): PC 폴더에서는 바뀐 묶음을 Gist 에 올리고, 폰에서는 새 판을 바로 받는다.
//   버튼을 안 눌러도 인터넷 페이지는 열 때 목록만 확인해서, 바뀐 묶음이 있을 때만 받아 바로 보여 준다(autoUpdate).
//   PC 에서 연 인터넷 페이지에서는 hng-db 폴더를 처음 한 번 고르면, 그 뒤로는 누르기만 해도 바뀐 묶음을 올린다.
//   (폴더 연결이 안 되는 브라우저에서는 파일을 고른다. 고르지 않고 닫으면 새 판을 받기만 한다)
// Gist 에 올릴 묶음 파일은 build_bundle.py 가 bundle/ 폴더에 만든다.
(function () {
  const NAME = /^hng-content-(data|images|q\d+)\.json$/;
  const DESC = '한능검 퀴즈 시험 내용 (hng-quiz-content)';
  const local = !!window.CHOICES_INDEX;
  const esc = s => String(s).replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
  let images = {}, listing = null;
  const rounds = {};

  // ---------- 이 기기에 보관 ----------
  let dbp = null;
  const db = () => dbp = dbp || new Promise((res, rej) => {
    const r = indexedDB.open('hng-content', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('files');
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
  async function cacheGet(name) {
    try { const d = await db(); return await new Promise(res => { const q = d.transaction('files').objectStore('files').get(name); q.onsuccess = () => res(q.result || null); q.onerror = () => res(null); }); }
    catch (e) { return null; }
  }
  async function cachePut(name, v) {
    try { const d = await db(); await new Promise((res, rej) => { const t = d.transaction('files', 'readwrite'); t.objectStore('files').put(v, name); t.oncomplete = res; t.onerror = t.onabort = () => rej(t.error); }); }
    catch (e) { console.warn('보관하지 못함', name, e); } // 저장 공간이 없으면 매번 새로 받는다
  }

  // ---------- Gist ----------
  // 묶음 파일마다 Gist 를 따로 쓴다. 목록 응답에는 내용 없이 raw_url 만 있고, raw_url 은 내용이 바뀌면 달라진다.
  function list(fresh) {
    if (!listing || fresh) {
      listing = GistSync.listGists().then(gs => {
        const out = {};
        gs.forEach(g => Object.values(g.files || {}).forEach(f => { if (NAME.test(f.filename) && !out[f.filename]) out[f.filename] = { id: g.id, raw: f.raw_url }; }));
        return out;
      });
      listing.catch(() => { listing = null; });
    }
    return listing;
  }
  async function download(name, raw) {
    if (new URL(raw).hostname !== 'gist.githubusercontent.com') throw new Error('Gist 주소가 이상해요');
    let r;
    try { r = await fetch(raw); } catch (e) { throw new Error('인터넷 연결을 확인해 주세요'); }
    if (!r.ok) throw new Error(`시험 내용을 받지 못했어요 (${r.status})`);
    const text = await r.text(), value = JSON.parse(text);
    await cachePut(name, { raw, text });
    return value;
  }
  // 보관한 것이 있으면 바로 쓴다. 문항 그림은 새 판을 뒤에서 받아 다음에 열 때 쓰고, 보기·태그(MAIN)는 autoUpdate 가 맡는다
  const MAIN = ['hng-content-data.json', 'hng-content-images.json'];
  async function get(name) {
    const c = await cacheGet(name);
    if (c) {
      if (!MAIN.includes(name)) list().then(l => { if (l[name] && l[name].raw !== c.raw) return download(name, l[name].raw); }).catch(() => {});
      return JSON.parse(c.text);
    }
    const l = await list();
    if (!l[name]) { const e = new Error('Gist 에 시험 내용이 아직 없어요'); e.missing = true; throw e; }
    return download(name, l[name].raw);
  }

  async function blobSha(text) {
    const body = new TextEncoder().encode(text), head = new TextEncoder().encode(`blob ${body.length}\0`);
    const all = new Uint8Array(head.length + body.length); all.set(head); all.set(body, head.length);
    return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-1', all)), b => b.toString(16).padStart(2, '0')).join('');
  }
  async function send(name, text, have) {
    const body = { files: { [name]: { content: text } } };
    const g = await (have ? GistSync.request('PATCH', '/gists/' + have.id, body)
      : GistSync.request('POST', '/gists', { description: DESC, public: false, ...body }));
    // 인터넷 페이지에서는 방금 올린 것을 다시 받지 않고 이 기기에 바로 보관한다
    const f = !local && g && g.files && g.files[name];
    if (f && await cacheGet(name)) await cachePut(name, { raw: f.raw_url, text });
  }
  async function upload(files, progress) {
    files = [...files].filter(f => NAME.test(f.name));
    if (!files.length) throw new Error('bundle 폴더의 hng-content-….json 파일을 골라 주세요');
    const l = await list(true);
    let sent = 0;
    for (let i = 0; i < files.length; i++) {
      const name = files[i].name, text = await files[i].text(), have = l[name];
      JSON.parse(text);
      progress(`올리는 중 ${i + 1}/${files.length}`);
      if (have && crypto.subtle && have.raw.includes(await blobSha(text))) continue; // 이미 같은 내용
      await send(name, text, have);
      sent++;
    }
    listing = null;
    return { sent, same: files.length - sent };
  }
  function pickAndUpload(progress) {
    return new Promise((res, rej) => {
      const inp = document.createElement('input');
      inp.type = 'file'; inp.multiple = true; inp.accept = '.json,application/json';
      inp.onchange = () => upload(inp.files, progress).then(res, rej);
      inp.oncancel = () => res(null); // 고르지 않고 닫음
      inp.click();
    });
  }

  // ---------- 데이터베이스 업데이트 ----------
  function loadScript(src) {
    return new Promise((res, rej) => {
      const s = document.createElement('script');
      s.src = src + '?t=' + Date.now(); // 방금 새로 만든 파일을 읽도록
      s.onload = () => { s.remove(); res(); };
      s.onerror = () => { s.remove(); rej(new Error('bundle 폴더를 읽지 못했어요. build_bundle.py 를 실행해 주세요')); };
      document.head.appendChild(s);
    });
  }
  // 묶음을 읽는 두 가지 길: 폴더에서 연 페이지는 script 로, 인터넷 페이지는 연결해 둔 폴더로
  const fromScript = {
    async manifest() { await loadScript('bundle/manifest.js'); return window.HNG_MANIFEST; },
    async text(name) {
      await loadScript('bundle/' + name + '.js');
      const b = window.HNG_BUNDLE; window.HNG_BUNDLE = null;
      if (!b || b.name !== name) throw new Error('묶음 파일이 이상해요: ' + name);
      return b.text;
    },
  };
  const FOLDER = '@folder'; // 연결한 폴더를 이 기기에 보관하는 이름
  async function fromFolder(dir) {
    const bundle = await dir.getDirectoryHandle('bundle').catch(() => dir); // hng-db 를 골라도, bundle 을 골라도 된다
    const read = async n => (await (await bundle.getFileHandle(n)).getFile()).text();
    return {
      async manifest() {
        const t = await read('manifest.js').catch(() => { const e = new Error('이 폴더에는 올릴 파일이 없어요. 다시 눌러 hng-db 폴더를 골라 주세요'); e.noFolder = true; throw e; });
        return JSON.parse(t.slice(t.indexOf('{'), t.lastIndexOf('}') + 1));
      },
      text: read,
    };
  }
  // 연결한 폴더를 돌려준다. 처음이면 고르게 한다. 고르지 않고 닫으면 null
  async function linkedFolder(saved) {
    if (saved) {
      const o = { mode: 'read' };
      if (await saved.queryPermission(o) !== 'granted' && await saved.requestPermission(o) !== 'granted') throw new Error('폴더 읽기를 허용해 주세요');
      return saved;
    }
    try { return await window.showDirectoryPicker({ id: 'hng-db', mode: 'read', startIn: 'documents' }); }
    catch (e) { if (e.name === 'AbortError') return null; throw e; }
  }
  // Gist 와 다른 묶음만 올린다
  async function pushBundle(src, progress) {
    const manifest = await src.manifest(), l = await list(true);
    const todo = Object.entries(manifest).filter(([n, sha]) => NAME.test(n) && !(l[n] && l[n].raw.includes(sha))).map(x => x[0]);
    for (let i = 0; i < todo.length; i++) {
      progress(`올리는 중 ${i + 1}/${todo.length}`);
      const text = await src.text(todo[i]);
      JSON.parse(text);
      await send(todo[i], text, l[todo[i]]);
    }
    listing = null;
    return todo.length;
  }
  // 인터넷 페이지: 이 기기에 보관한 것 중 Gist 에서 바뀐 묶음만 받는다
  async function pullNew(progress) {
    const l = await list(true), todo = [];
    for (const n of Object.keys(l)) { const c = await cacheGet(n); if (c && c.raw !== l[n].raw) todo.push(n); }
    for (let i = 0; i < todo.length; i++) { progress(`받는 중 ${i + 1}/${todo.length}`); await download(todo[i], l[todo[i]].raw); }
    return todo.length;
  }
  // 페이지를 열 때(그리고 오래 두었다가 돌아왔을 때) 목록만 확인하고, 바뀐 보기·태그가 있을 때만 받는다
  const AUTO = 'hng-auto-reload', GAP = 5 * 60000;
  let tell = () => {}, touched = false, checkedAt = 0;
  async function autoUpdate() {
    if (Date.now() - checkedAt < GAP) return;
    checkedAt = Date.now();
    try {
      const l = await list(true);
      let got = 0;
      for (const n of MAIN) {
        const c = await cacheGet(n);
        if (!l[n] || (c && c.raw === l[n].raw)) continue;
        await download(n, l[n].raw);
        const saved = await cacheGet(n);
        if (saved && saved.raw === l[n].raw) got++; // 보관하지 못했으면 새로고침해도 소용없다
      }
      if (!got) return;
      // 아직 아무것도 누르지 않았으면 바로 새 내용으로 바꾼다. 보는 중이면 화면을 건드리지 않고 알리기만 한다
      const last = Number(sessionStorage.getItem(AUTO)) || 0;
      if (!touched && Date.now() - last > 60000) {
        sessionStorage.setItem(AUTO, String(Date.now()));
        sessionStorage.setItem(DONE, '✓ 새 내용을 받았어요');
        location.reload();
      } else tell('✓ 새 내용을 받았어요. 새로고침하면 보여요');
    } catch (e) { checkedAt = 0; console.warn('새 내용을 확인하지 못함', e); } // 인터넷이 없으면 보관한 것으로 그냥 쓴다
  }
  function watchUpdates() {
    ['pointerdown', 'keydown', 'wheel', 'touchmove'].forEach(t => addEventListener(t, () => { touched = true; }, { capture: true, passive: true }));
    document.addEventListener('visibilitychange', () => { if (!document.hidden) autoUpdate(); });
    autoUpdate();
  }
  const pc = !/Android|iPhone|iPad|Mobile/i.test(navigator.userAgent) && !(navigator.maxTouchPoints > 1 && /Mac/.test(navigator.userAgent)); // 아이패드는 Mac 이라고 한다
  const LABEL = '⟳ 데이터베이스 업데이트', DONE = 'hng-db-updated';
  function mountUpdate(slot) {
    slot.innerHTML = `<button type="button" class="db-update" title="${local ? '이 폴더의 문제·보기·태그 중 바뀐 것을 내 Gist 에 올려요. 폰은 다음에 열 때 저절로 받아요.' : pc ? '처음 한 번 hng-db 폴더를 고르면, 다음부터는 누르기만 해도 바뀐 내용을 내 Gist 에 올려요.' : '내 Gist 에 올라온 새 문제·보기·태그를 지금 받아요.'}">${LABEL}</button><span class="db-msg" role="status"></span>`;
    const b = slot.firstChild, m = slot.lastChild;
    tell = (t, bad) => { m.textContent = t; m.className = 'db-msg' + (bad ? ' bad' : ''); };
    let after = '';
    try { after = sessionStorage.getItem(DONE) || ''; sessionStorage.removeItem(DONE); } catch (e) {}
    if (after) tell(after);
    const canLink = !local && pc && !!window.showDirectoryPicker;
    let folder = null;
    if (canLink) cacheGet(FOLDER).then(d => { folder = d; });
    b.addEventListener('click', async () => {
      if (!GistSync.linked) { tell('퀴즈 페이지의 "기기 연동"에서 먼저 연동해 주세요', true); return; }
      const progress = t => { b.textContent = t; };
      b.disabled = true; tell('');
      try {
        let up = 0, down = 0;
        if (local) { progress('확인하는 중'); up = await pushBundle(fromScript, progress); }
        else {
          if (canLink) {
            progress(folder ? '확인하는 중' : 'hng-db 폴더를 골라 주세요');
            const dir = await linkedFolder(folder);
            if (dir) {
              progress('확인하는 중');
              const src = await fromFolder(dir);
              await src.manifest(); // 맞는 폴더인지 본 다음에 기억한다
              if (!folder) { folder = dir; await cachePut(FOLDER, dir); }
              up = await pushBundle(src, progress);
            }
          } else if (pc) { progress('파일을 골라 주세요'); const r = await pickAndUpload(progress); up = r ? r.sent : 0; }
          if (!up) { progress('확인하는 중'); down = await pullNew(progress); }
        }
        const msg = up ? '✓ 올렸어요. 폰은 다음에 열 때 저절로 받아요' : down ? '✓ 새 내용을 받았어요' : '✓ 이미 최신이에요';
        const busy = !!document.getElementById('qform'); // 문제를 푸는 중이면 화면을 바꾸지 않는다
        if (!local && (up || down) && !busy) { try { sessionStorage.setItem(DONE, msg); } catch (e) {} location.reload(); return; }
        tell(msg + (!local && (up || down) ? ' (이 화면에는 다음에 열 때 보여요)' : ''));
      } catch (e) {
        if (e.noFolder) folder = null; // 폴더를 옮겼거나 잘못 골랐으면 다음에 다시 고르게 한다
        tell('업데이트하지 못했어요: ' + e.message, true);
      }
      b.disabled = false; b.textContent = LABEL;
    });
  }
  const slot = document.getElementById('dbUpdate');
  if (slot) mountUpdate(slot);

  // ---------- 처음 화면 ----------
  const TOKEN_HELP = `<a href="https://github.com/settings/tokens/new?scopes=gist&description=hng-quiz" target="_blank" rel="noopener">GitHub 에서 토큰 만들기</a> (gist 만 체크된 채로 열려요). 만든 토큰을 여기 붙여 넣으세요. 토큰은 이 브라우저에만 저장돼요.`;
  function gate(msg, mode) {
    const box = document.getElementById('hngGate') || document.body.appendChild(Object.assign(document.createElement('div'), { id: 'hngGate' }));
    box.style.cssText = 'position:fixed;inset:0;z-index:20;background:var(--bg);color:var(--text);overflow:auto;padding:32px 16px;font-size:16px;line-height:1.7';
    box.innerHTML = `<div class="card" style="max-width:560px;margin:0 auto"><h2 style="font-size:20px">한능검 심화 퀴즈</h2><p id="gateMsg">${esc(msg)}</p>` + (
      mode === 'token' ? `<form id="gateForm"><input id="gateToken" type="password" autocomplete="off" placeholder="GitHub 토큰 (ghp_...)" style="width:100%;margin-bottom:14px"><button class="primary">연결</button></form><p style="font-size:14px;color:var(--muted)">${TOKEN_HELP}</p>`
      : mode === 'retry' ? `<button id="gateRetry" class="primary">다시 시도</button> <button id="gateUpload" class="primary">시험 내용 올리기</button> <button id="gateReset">토큰 다시 넣기</button><p style="font-size:14px;color:var(--muted)">시험 내용 올리기는 PC 에서 한 번만 하면 돼요. hng-db 폴더의 bundle 폴더에 있는 파일을 모두 고르세요.</p>` : '') + '</div>';
    return box;
  }
  const say = t => { const m = document.getElementById('gateMsg'); if (m) m.textContent = t; };

  let watching = false;
  async function open(app) {
    if (!GistSync.linked) {
      const box = gate('처음 한 번 GitHub 토큰을 넣으면 문제와 풀이 기록을 내 비공개 Gist 에서 불러와요.', 'token');
      box.querySelector('#gateForm').addEventListener('submit', async e => {
        e.preventDefault();
        say('연결하는 중…');
        try { await GistSync.connect(box.querySelector('#gateToken').value); } catch (err) { say(err.message); return; }
        open(app);
      });
      return;
    }
    try {
      if (!(await cacheGet('hng-content-data.json'))) gate('시험 내용을 받는 중이에요…');
      window.CHOICES_INDEX = await get('hng-content-data.json');
      images = await get('hng-content-images.json').catch(e => { if (e.missing) return {}; throw e; });
    } catch (e) {
      const box = gate(e.message, 'retry');
      box.querySelector('#gateRetry').addEventListener('click', () => { listing = null; open(app); });
      box.querySelector('#gateReset').addEventListener('click', () => { GistSync.disconnect(); open(app); });
      box.querySelector('#gateUpload').addEventListener('click', () => pickAndUpload(say).then(r => r && open(app), err => say(err.message)));
      return;
    }
    const g = document.getElementById('hngGate');
    if (g) g.remove();
    if (!watching) { watching = true; watchUpdates(); }
    app();
  }

  window.HngContent = {
    start(app) { local ? app() : open(app); },
    // 보기 그림 주소
    src(path) { return local ? path : images[path] || ''; },
    // 문항 그림 주소. 인터넷 페이지에서는 그 회차 묶음을 처음 열 때 받는다
    async question(round, number) {
      const no = String(number).padStart(2, '0');
      if (local) return `questions/${round}_${no}.webp`;
      rounds[round] = rounds[round] || get(`hng-content-q${round}.json`);
      rounds[round].catch(() => { delete rounds[round]; });
      const b = (await rounds[round])[no];
      if (!b) throw new Error('이 문항 그림이 없어요');
      return 'data:image/webp;base64,' + b;
    },
    pickAndUpload,
  };
})();
