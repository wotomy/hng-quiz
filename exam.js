// 기출문제 풀이. 세션에는 문항 번호와 응답만 남기고 원문은 기존 자료에서 읽는다.
function startExam({ app, data, shuffle, esc, reviewChoices, quitButton, markAnswer, markNumber }) {
  const $ = id => document.getElementById(id);
  const key = q => q.round + '-' + q.number;
  const questions = new Map(data.questions.map(q => [key(q), q]));
  const items = new Map(data.items.map(it => [it.key, it]));
  const era = q => items.get(q.keys[q.answer - 1])?.era || '미분류';
  const rounds = [...new Set(data.questions.map(q => q.round))].sort((a,b) => a-b);
  const marks = '－①②③④⑤';
  let lo = rounds[0], hi = rounds.at(-1), session;
  const options = list => list.map(x => `<option>${esc(x)}</option>`).join('');
  function home() {
    session = null;
    app.innerHTML = `<div class="card sheet">
      <div class="cols">
        <div>
          <section class="item"><h2 class="sec"><span class="num">1.</span> 출제 범위</h2>
            <div class="row"><span class="label">회차</span><span id="roundRange"></span></div>
            <label class="row"><span class="label">시대</span><select id="era">${options(['전체', ...data.eras, '미분류'])}</select>
              <span class="muted">정답 보기 기준</span></label>
            <div class="row"><span class="label">배점</span>${[1,2,3].map(p => `<label><input type="checkbox" name="pt" checked value="${p}"> ${p}점</label>`).join('')}</div>
          </section>
          <section class="item"><h2 class="sec"><span class="num">2.</span> 풀이 방법</h2>
            <label class="row"><span class="label">출제 이력</span><select id="history">${options(['전체','안 푼 문제','틀린 문제','헷갈린 문제'])}</select></label>
            <label class="row"><span class="label">순서</span><select id="order">${options(['무작위','회차·번호순'])}</select></label>
            <label class="row"><span class="label">문제 수</span><input type="number" id="count" min="1" value="10" style="width:90px" placeholder="전체"> 비우면 전체</label>
          </section>
        </div>
        <div>
          <section class="item"><h2 class="sec"><span class="num">3.</span> 실전 모의시험</h2>
            <div class="row">한 회차를 순서대로 풀고 마지막에 채점합니다.</div>
            <div class="row"><select aria-label="실전 회차" id="round">${rounds.slice().reverse().map(r => `<option value="${r}">${r}회</option>`).join('')}</select>
            <button id="test">실전 시작</button></div>
          </section>
          <section class="item"><h2 class="sec"><span class="num">4.</span> 기출 풀이 기록</h2>
            <div id="summary"></div>
            <div class="row muted">${GistSync.linked ? '보기 퀴즈와 같은 Gist에 따로 저장됩니다.' : '이 브라우저에 저장됩니다. <a href="퀴즈.html">보기 퀴즈에서 기기 연동</a>'}</div>
          </section>
        </div>
      </div>
      <div class="start-row"><span id="pool" aria-live="polite"></span><button class="primary" id="practice">연습 시작</button></div>
    </div>`;
    makeRangeSlider($('roundRange'), rounds, { lo, hi, onChange(a,b) { lo=a; hi=b; update(); } });
    app.querySelector('.sheet').oninput = update;
    $('practice').onclick = () => begin(pool());
    $('test').onclick = () => begin([...questions.values()].filter(q => q.round === +$('round').value).map(key), true);
    refresh();
    window.scrollTo(0,0);
  }

  function pool() {
    const { records } = GistSync.exam();
    const points = [...app.querySelectorAll('[name=pt]:checked')].map(el => +el.value);
    const list = data.questions.filter(q => {
      const r = records[key(q)];
      return q.round >= lo && q.round <= hi && points.includes(q.points)
        && (!$('era').selectedIndex || era(q) === $('era').value)
        && [true, !r, r?.wrong, r?.unsure][$('history').selectedIndex];
    }).map(key);
    return list;
  }
  function update() {
    const n = pool().length, count = $('count');
    $('practice').disabled = !n || !count.validity.valid;
    $('pool').textContent = !count.validity.valid ? '문제 수는 1 이상의 정수로 입력하세요.' :
      n ? `총 ${n}문항 중 ${Math.min(n, +count.value || n)}문항 · 바로 채점` : '출제할 문제가 없습니다.';
  }
  function refresh() {
    if (!$('summary')) return;
    const { records, session: last } = GistSync.exam();
    const rows = Object.values(records);
    const resume = last && last.ids.length && last.ids.every(id => questions.has(id));
    $('summary').innerHTML = `<div class="row">푼 문제 ${rows.length} / ${questions.size} · 오답 ${rows.filter(r=>r.wrong).length} · 헷갈림 ${rows.filter(r=>r.unsure).length}</div>
      ${resume ? `<div class="row"><button id="resume">${last.done ? '최근 결과 보기' : '이어 풀기'} · ${last.test ? '실전' : '연습'} ${Object.keys(last.answers).length}/${last.ids.length}</button></div>` : ''}`;
    if (resume) $('resume').onclick = () => { session = last; last.done ? results() : show(); };
    update();
  }
  function begin(ids, test = false, retry = false) {
    const last = GistSync.exam().session;
    if (last && !last.done && !confirm('진행 중인 풀이를 새 문제로 바꿀까요? 이미 채점한 기록은 남습니다.')) return;
    if (!test && !retry) {
      if (!$('order').selectedIndex) shuffle(ids);
      ids = ids.slice(0, +$('count').value || ids.length);
    }
    session = { ids, test, i:0, answers:{}, flags:{}, done:false };
    GistSync.saveExam(session);
    show();
  }
  function grade(id) {
    return { id, wrong: session.answers[id] !== questions.get(id).answer, unsure: !!session.flags[id] };
  }
  function current() {
    if (session.time === GistSync.exam().session?.time) return true;
    alert('다른 창이나 기기에서 풀이가 변경됐습니다. 최근 기록을 확인해 주세요.');
    home();
    return false;
  }
  function show() {
    const { ids, i, answers, flags, test } = session;
    const id = ids[i], q = questions.get(id);
    app.innerHTML = `<div class="exam" id="qform">
      <div id="paper" class="muted" tabindex="0" role="region" aria-label="문제지">문항을 불러오는 중…</div>
      <aside class="answer-sheet" aria-label="답안지">
      <div class="meter"><i style="width:${100*(i+1)/ids.length}%"></i></div>
      <div class="progress"><div class="ask"><span class="num qno">${q.number}.</span>
        <span class="pt">${q.round}회 [${q.points}점]</span></div>
        <span class="page-no"><span>${i+1}</span><span>${ids.length}</span></span></div>
      <div class="omr">${[1,2,3,4,5].map(n=>`<button disabled data-n="${n}">${n}</button>`).join('')}</div>
      <div class="verdict" aria-live="polite"></div>
      <div class="actions">
        ${test ? '<button id="prev">이전</button>' : '<button id="skip" disabled>모르겠어요</button>'}
        ${quitButton}
        <button id="forward" class="primary">${i+1 < ids.length ? '다음' : test ? '제출' : '결과 보기'}</button>
      </div>
      <div class="exam-tools"><label><input type="checkbox" id="flag" ${flags[id]?'checked':''}> 헷갈림</label>
        <button class="small" id="pause">저장 후 나가기</button>
        <button class="small" id="expand" aria-controls="extra" aria-expanded="false" ${test?'':'hidden'}>${test?'문항 이동':'보기 확인'}</button>
      </div>
      <div id="extra">
        ${test ? `<div id="numbers">${ids.map((k,j)=>`<button data-i="${j}" class="small ${i===j?'primary':k in answers?'done':''}">${j+1}${flags[k]?'★':''}</button>`).join('')}</div>` : '<div id="feedback" aria-live="polite"></div>'}
      </div>
      </aside>
    </div>`;
    const box = $('paper');
    let ready = false;
    function paint() {
      const locked = !test && id in answers;
      for (const b of app.querySelectorAll('[data-n]')) {
        b.disabled = locked || !ready;
        b.setAttribute('aria-pressed', answers[id] === +b.dataset.n);
        b.classList.toggle('correct', locked && +b.dataset.n === q.answer);
        b.onclick = () => answer(+b.dataset.n);
      }
      if (test) {
        $('prev').disabled = !i;
        const b = app.querySelector('[data-i="'+i+'"]');
        b.textContent = (i+1) + (flags[id]?'★':'') + (id in answers?' ✓':'');
      } else {
        $('skip').disabled = !ready || locked;
        $('forward').disabled = !locked;
        if (locked && !$('feedback').children.length) {
          const ok = answers[id] === q.answer;
          markNumber(ok);
          markAnswer(app.querySelector('.verdict'), ok, marks[q.answer]);
          $('feedback').innerHTML = feedback(q, answers[id], false);
          $('expand').hidden = false;
        }
      }
    }
    function answer(n) {
      if (!current() || (!test && id in answers)) return;
      answers[id] = n;
      GistSync.saveExam(session, test ? [] : [grade(id)]);
      paint();
    }
    function finish(completed) {
      session.ids = completed;
      session.done = true;
      GistSync.saveExam(session, test ? completed.map(grade) : []);
      results();
    }
    function go(j) {
      if (!current()) return;
      if (j === ids.length) {
        const blank = ids.length - Object.keys(answers).length;
        if (test && !confirm(`미응답 ${blank}문항은 오답 처리됩니다. 제출할까요?`)) return;
        finish(ids);
      } else {
        session.i = j;
        GistSync.saveExam(session);
        show();
      }
    }
    $('pause').onclick = home;
    $('quit').onclick = () => {
      if (!current()) return;
      finish(ids.filter(k => k in answers));
    };
    function centerNumber() {
      const number = $('numbers')?.querySelector('.primary');
      if (!number) return;
      const panel = $('extra');
      panel.scrollTop += number.getBoundingClientRect().top - panel.getBoundingClientRect().top
        - (panel.clientHeight - number.offsetHeight) / 2;
    }
    $('expand').onclick = () => {
      const open = $('extra').classList.toggle('open');
      $('expand').setAttribute('aria-expanded', open);
      if (open) centerNumber();
    };
    $('flag').onchange = e => {
      if (!current()) return;
      flags[id] = e.target.checked;
      GistSync.saveExam(session, !test && id in answers ? [{...grade(id), flagOnly:true}] : []);
      paint();
    };
    if (test) {
      $('prev').onclick = () => go(i-1);
      app.querySelectorAll('[data-i]').forEach(b => b.onclick = () => go(+b.dataset.i));
      centerNumber();
    } else $('skip').onclick = () => answer(0);
    $('forward').onclick = () => go(i+1);
    paint();
    async function load() {
      try {
        const img = new Image();
        img.alt = q.question;
        img.src = await HngContent.question(q.round, q.number);
        await img.decode();
        if (!box.isConnected) return;
        box.replaceChildren(img);
        ready = true;
        paint();
      } catch {
        box.innerHTML = '문항을 불러오지 못했습니다. <button>다시 시도</button>';
        box.querySelector('button').onclick = load;
      }
    }
    load();
    window.scrollTo(0,0);
  }

  function feedback(q, answer, heading = true) {
    const ok = answer === q.answer;
    return `${heading ? `<h2 class="${ok?'ok-text':'no-text'}">${ok?'정답':'오답'} · 내 답 ${marks[answer||0]} · 정답 ${marks[q.answer]}</h2>` : ''}
      ${q.choices.map((c,j) => {
        const it = items.get(q.keys[j]);
        const tags = q.tags?.[j]?.join(', ');
        return `<div class="exam-choice ${j+1===q.answer?'right':''}">${marks[j+1]}
          ${q.choice_type==='image' ? `<img alt="${esc(it?.text||'')}" src="${esc(HngContent.src(c))}">` : esc(c)}
          <div class="muted">${tags ? esc(tags)+' ' : ''}${it ? `<a target="_blank" href="보기_통계.html#${encodeURIComponent(it.key)}">출제 ${it.count}회 · 정답 비율 ${Math.round(it.answer_rate*100)}%</a>` : ''}</div></div>`;
      }).join('')}`;
  }
  function results() {
    const { ids, answers } = session;
    if (!ids.length) {
      app.innerHTML = '<div class="card"><h2>결과</h2><div class="score">0 / 0</div><div class="actions"><button id="home">처음으로</button></div></div>';
      $('home').onclick = home;
      window.scrollTo(0,0);
      return;
    }
    const wrong = ids.filter(id => grade(id).wrong);
    const unsure = ids.filter(id => grade(id).unsure);
    const points = list => list.reduce((sum,id) => sum + questions.get(id).points, 0);
    const total = points(ids);
    function rates(group) {
      const counts = new Map();
      ids.forEach(id => {
        const name = group(questions.get(id));
        const row = counts.get(name) || [0,0];
        if (!grade(id).wrong) row[0]++;
        row[1]++;
        counts.set(name,row);
      });
      return [...counts].map(([name,[a,b]])=>`<span>${esc(name)} ${Math.round(a*100/b)}% (${a}/${b})</span>`).join('');
    }
    const choices = reviewChoices(wrong.map(id=>questions.get(id)));
    app.innerHTML = `<div class="card">
      <h2>채점 결과 · ${ids.length}문항 중 ${ids.length-wrong.length}문항 정답</h2>
      <div class="score">${total-points(wrong)} / ${total}</div> 점
      <div class="row">배점별 정답률 ${rates(q=>q.points+'점')}</div>
      <div class="row">시대별 정답률 (정답 보기 기준) ${rates(era)}</div>
      <div class="actions"><button id="home">처음으로</button>
        ${choices.length ? '<button id="review">오답 보기 퀴즈</button>' : ''}
        ${unsure.length ? `<button id="unsure">헷갈림 ${unsure.length}개 다시</button>` : ''}
        ${wrong.length ? `<button class="primary" id="retry">오답 ${wrong.length}개 다시</button>` : ''}
      </div>
      <p class="muted">문항을 누르면 보기별 태그와 통계가 열립니다.</p>
      ${ids.map(id=>{
        const q = questions.get(id);
        return `<details class="wrong"><summary><a href="문제.html#${id}" target="_blank">${q.round}회 ${q.number}번</a>
          <span class="badge ${grade(id).wrong?'no':'ok'}">${grade(id).wrong?'오답':'정답'}</span>
          ${marks[answers[id]||0]} → ${marks[q.answer]} ${grade(id).unsure?'★':''} [${q.points}점]</summary></details>`;
      }).join('')}</div>`;
    app.querySelectorAll('details').forEach((el,i)=>el.ontoggle = () => {
      if (el.open && el.children.length===1) el.insertAdjacentHTML('beforeend',feedback(questions.get(ids[i]),answers[ids[i]]));
    });
    $('home').onclick = home;
    if ($('retry')) $('retry').onclick = () => begin(wrong,false,true);
    if ($('unsure')) $('unsure').onclick = () => begin(unsure,false,true);
    if ($('review')) $('review').onclick = () => {
      sessionStorage.setItem('exam-review', JSON.stringify(wrong));
      location.href = '퀴즈.html?review';
    };
    window.scrollTo(0,0);
  }
  document.addEventListener('keydown', e => {
    if (!$('paper') || e.repeat || e.altKey || e.ctrlKey || e.metaKey) return;
    if (/^[1-5]$/.test(e.key)) app.querySelector('[data-n="'+e.key+'"]').click();
    if (e.key==='ArrowRight' || (e.key==='Enter' && !e.target.closest('button'))) $('forward').click();
    if (e.key==='ArrowLeft') $('prev')?.click();
  });
  GistSync.onChange(refresh);
  window.addEventListener('storage',refresh);
  window.addEventListener('pageshow',refresh);
  home();
}
