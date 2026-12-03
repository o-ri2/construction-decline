/**
 * 전시 서버(/__version)로 열었을 때만 동작합니다.
 * html · js · css 가 저장되면 화면을 바로 새로고침합니다.
 * file:// 로 직접 열면 동작하지 않습니다.
 */
(function () {
  if (location.protocol === 'file:') return;

  let current = null;
  let stopped = false;

  async function poll() {
    if (stopped) return;
    try {
      const res = await fetch('/__version', { cache: 'no-store' });
      if (!res.ok) {
        stopped = true;
        return;
      }
      const next = (await res.text()).trim();
      if (current == null) current = next;
      else if (current !== next) {
        location.reload();
        return;
      }
    } catch (_) {
      /* 서버가 잠시 끊겨도 다시 확인 */
    }
    setTimeout(poll, 700);
  }

  async function start() {
    try {
      const res = await fetch('/__version', { cache: 'no-store' });
      if (!res.ok) return;
      current = (await res.text()).trim();
    } catch (_) {
      return;
    }

    poll();

    if (typeof EventSource !== 'function') return;
    const es = new EventSource('/__reload');
    es.onmessage = (e) => {
      if (String(e.data).indexOf('reload') !== -1) location.reload();
    };
  }

  start();
})();
