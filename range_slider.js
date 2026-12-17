// 핸들 두 개짜리 회차 범위 조절기. 보기_통계.html, 퀴즈.html 이 같이 쓴다.
// makeRangeSlider(요소, [68, 69, ...], {lo, hi, onChange(lo, hi)})
// - 두 핸들은 같은 회차에 겹칠 수 있고, 겹친 핸들은 끄는 방향에 따라 다시 나뉜다.
// - 핸들을 눌러 ← → 키로도 움직인다.
// - onChange 는 핸들을 놓았을 때(키·전체 버튼은 바로) 한 번만 불린다. 끄는 동안은 글자만 바뀐다.
(function () {
  const css = `
  .rs { display:inline-flex; align-items:center; gap:12px; vertical-align:middle; }
  .rs-track { position:relative; margin:0 14px; width:var(--rs-w, 260px); height:36px; cursor:pointer; touch-action:none; user-select:none; }
  .rs-rail { position:absolute; left:0; right:0; top:18px; height:1px; background:var(--box-line); }
  .rs-fill { position:absolute; top:17px; height:3px; background:var(--text); }
  .rs-tick { position:absolute; top:14px; width:1px; height:9px; background:var(--box-line); }
  /* 핸들 = 까맣게 칠한 답안지(OMR) 칸. 안에 회차를 적는다 */
  .rs-h { position:absolute; top:2px; width:24px; height:32px; margin-left:-12px; display:flex; align-items:center; justify-content:center; border-radius:12px; background:var(--text); color:var(--card); box-shadow:0 0 0 2px var(--bg); font:700 14px/1 var(--num); letter-spacing:0; }
  .rs-h:focus { z-index:1; outline:none; }
  .rs-h:focus-visible { outline:2px solid var(--accent); outline-offset:2px; }
  .rs-label { min-width:92px; font-variant-numeric:tabular-nums; }
  .rs-all { font-family:var(--sans); font-size:13px; color:var(--accent); text-decoration:underline; text-underline-offset:3px; cursor:pointer; }`;
  const st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);

  window.makeRangeSlider = function (el, values, opt = {}) {
    let lo = values.indexOf(opt.lo ?? values[0]), hi = values.indexOf(opt.hi ?? values[values.length - 1]);
    if (lo < 0) lo = 0; if (hi < 0) hi = values.length - 1;
    const n = values.length, pct = i => n > 1 ? (i / (n - 1)) * 100 : 50;
    el.classList.add('rs');
    el.innerHTML = `<span class="rs-track"><span class="rs-rail"></span><span class="rs-fill"></span>
      ${values.map((_, i) => `<span class="rs-tick" style="left:${pct(i)}%"></span>`).join('')}
      <span class="rs-h" tabindex="0" data-h="lo" title="시작 회차"></span><span class="rs-h" tabindex="0" data-h="hi" title="끝 회차"></span></span>
      <span class="rs-label"></span><span class="rs-all">전체</span>`;
    const track = el.querySelector('.rs-track'), fill = el.querySelector('.rs-fill');
    const hLo = el.querySelector('[data-h=lo]'), hHi = el.querySelector('[data-h=hi]'), label = el.querySelector('.rs-label');
    function draw(fire) {
      hLo.style.left = pct(lo) + '%'; hHi.style.left = pct(hi) + '%';
      hLo.textContent = values[lo]; hHi.textContent = values[hi];
      fill.style.left = pct(lo) + '%'; fill.style.width = (pct(hi) - pct(lo)) + '%';
      label.textContent = lo === hi ? `${values[lo]}회만` : `${values[lo]}회 ~ ${values[hi]}회`;
      if (fire && opt.onChange) opt.onChange(values[lo], values[hi]);
    }
    const idxAt = x => { const r = track.getBoundingClientRect(); return Math.round(Math.min(1, Math.max(0, (x - r.left) / r.width)) * (n - 1)); };
    let last = [lo, hi];
    function commit() {
      if (last[0] === lo && last[1] === hi) return;
      last = [lo, hi];
      if (opt.onChange) opt.onChange(values[lo], values[hi]);
    }
    function set(which, i, now) {
      if (which === 'lo') lo = Math.min(i, hi); else hi = Math.max(i, lo);
      draw(false);
      if (now) commit();
    }
    let drag = null; // 'lo' | 'hi' | 'tie'(겹친 상태라 방향을 보고 정함)
    track.addEventListener('pointerdown', e => {
      const i = idxAt(e.clientX);
      if (lo === hi) drag = i < lo ? 'lo' : i > hi ? 'hi' : 'tie';
      else drag = Math.abs(i - lo) <= Math.abs(i - hi) ? (i > hi ? 'hi' : 'lo') : 'hi';
      if (drag !== 'tie') set(drag, i);
      try { track.setPointerCapture(e.pointerId); } catch (err) {}
      (drag === 'hi' ? hHi : hLo).focus();
      e.preventDefault();
    });
    track.addEventListener('pointermove', e => {
      if (!drag) return;
      const i = idxAt(e.clientX);
      if (drag === 'tie') { if (i === lo) return; drag = i < lo ? 'lo' : 'hi'; }
      set(drag, i);
    });
    const end = () => { if (drag) commit(); drag = null; };
    track.addEventListener('pointerup', end); track.addEventListener('pointercancel', end);
    [hLo, hHi].forEach(h => h.addEventListener('keydown', e => {
      const d = e.key === 'ArrowLeft' || e.key === 'ArrowDown' ? -1 : e.key === 'ArrowRight' || e.key === 'ArrowUp' ? 1 : 0;
      if (!d) return;
      e.preventDefault();
      const w = h.dataset.h;
      if (lo === hi) { // 겹쳐 있으면 누른 방향의 핸들이 움직인다
        if (d < 0 && lo > 0) { lo--; draw(false); commit(); hLo.focus(); }
        else if (d > 0 && hi < n - 1) { hi++; draw(false); commit(); hHi.focus(); }
        return;
      }
      set(w, (w === 'lo' ? lo : hi) + d, true);
    }));
    el.querySelector('.rs-all').addEventListener('click', () => { lo = 0; hi = n - 1; draw(false); commit(); });
    draw(false);
    return { get: () => [values[lo], values[hi]] };
  };
})();
