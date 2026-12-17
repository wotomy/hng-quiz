// 밝은/어두운 화면. <head> 에서 불러와야 처음 열 때 번쩍이지 않는다.
// 고른 적이 없으면 기기 설정을 따르고, 버튼(data-theme-toggle)을 누르면 이 브라우저에 기억한다.
(function () {
  const KEY = 'hng-theme', root = document.documentElement, sys = matchMedia('(prefers-color-scheme: dark)');
  const saved = () => { try { return localStorage.getItem(KEY); } catch (e) { return null; } };
  function apply() {
    const s = saved(), dark = s ? s === 'dark' : sys.matches;
    root.dataset.theme = dark ? 'dark' : 'light';
    document.querySelectorAll('[data-theme-toggle]').forEach(b => { b.textContent = dark ? '☀ 밝게' : '☾ 어둡게'; b.title = dark ? '밝은 화면으로 바꾸기' : '어두운 화면으로 바꾸기'; });
  }
  // 시험지 느낌의 명조 글꼴. 못 불러오면(인터넷 없음) 기기에 있는 명조를 쓴다
  const font = document.createElement('link');
  font.rel = 'stylesheet'; font.href = 'https://fonts.googleapis.com/css2?family=Nanum+Myeongjo:wght@400;700;800&display=swap';
  font.referrerPolicy = 'no-referrer';
  document.head.appendChild(font);
  apply();
  sys.addEventListener('change', apply);
  window.addEventListener('storage', e => { if (e.key === KEY) apply(); });
  document.addEventListener('DOMContentLoaded', () => {
    apply();
    document.querySelectorAll('[data-theme-toggle]').forEach(b => b.addEventListener('click', () => {
      try { localStorage.setItem(KEY, root.dataset.theme === 'dark' ? 'light' : 'dark'); } catch (e) {}
      apply();
    }));
  });
})();
