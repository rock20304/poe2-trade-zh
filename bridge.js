// 橋接：向背景拿字典，交給網頁裡的 inject.js；即時搜尋的新物品轉給背景發通知；幫背景按「前往藏身處」。
(() => {
  const TAG = '__poe2zh';
  let dict; // undefined = 還沒拿到；null = 關閉或失敗

  function send() {
    if (dict === undefined) return;
    window.postMessage({ [TAG]: 'dict', dict }, location.origin);
  }

  chrome.runtime.sendMessage({ type: 'getDict' }, (d) => {
    if (chrome.runtime.lastError || !d || d.error) {
      dict = null;
    } else {
      dict = d;
    }
    send();
  });

  window.addEventListener('message', (e) => {
    if (e.source !== window || !e.data || !e.data[TAG]) return;
    const kind = e.data[TAG];
    if (kind === 'hello') send();
    if (kind === 'report') {
      chrome.storage.local.get('lastPage', ({ lastPage }) => {
        const p = Object.assign({}, lastPage && lastPage.url === location.pathname ? lastPage : {}, e.data.report, {
          url: location.pathname,
          time: Date.now(),
        });
        chrome.storage.local.set({ lastPage: p });
      });
    }
    if (kind === 'live') {
      chrome.runtime.sendMessage({ type: 'live', listings: e.data.listings, page: e.data.page, title: document.title });
    }
    if (kind === 'liveStatus') {
      chrome.runtime.sendMessage({ type: 'liveStatus', open: e.data.open, page: location.href });
    }
  });

  // ---------- 前往藏身處 ----------
  const TRAVEL_RE = /前往藏身處|Travel to Hideout|Visit Hideout/i;
  const CONFIRM_RE = /仍要傳送|Teleport anyway/i;

  const isTravelBtn = (b) => TRAVEL_RE.test(b.textContent || '') || TRAVEL_RE.test(b.getAttribute('title') || '');
  const visible = (el) => !!(el.offsetWidth || el.offsetHeight || el.getClientRects().length);

  function findTravel(id) {
    let row = null;
    try { row = document.querySelector(`[data-id="${CSS.escape(id)}"]`); } catch (_) { row = null; }
    if (!row) {
      // 找不到那一列時，找畫面上「含有這個編號」的元素往上找
      row = [...document.querySelectorAll('[data-id],[id]')].find((el) => (el.dataset && el.dataset.id === id) || el.id === id) || null;
    }
    if (row) {
      const btn = [...row.querySelectorAll('button, a, [role="button"]')].find(isTravelBtn);
      if (btn) return { btn, exact: true };
    }
    return { btn: null, exact: false };
  }

  // 即時搜尋的新物品會插在結果最上面：對不到編號時，剛到的那件用最上面的按鈕
  function firstTravel() {
    return [...document.querySelectorAll('button, a, [role="button"]')].find((b) => visible(b) && isTravelBtn(b)) || null;
  }

  function clickConfirmSoon() {
    // 網站可能跳出「仍要傳送？」確認，有的話一起按
    let n = 0;
    const t = setInterval(() => {
      const c = [...document.querySelectorAll('button, a, [role="button"]')].find((b) => visible(b) && CONFIRM_RE.test(b.textContent || ''));
      if (c) { c.click(); clearInterval(t); }
      if (++n > 10) clearInterval(t);
    }, 150);
  }

  chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
    if (!msg || msg.type !== 'travel') return false;
    let { btn } = findTravel(msg.id);
    if (!btn && msg.newest) btn = firstTravel();
    if (!btn) { reply({ ok: false, why: '畫面上找不到這件物品的「前往藏身處」按鈕（可能已經賣掉或被捲到下面）' }); return false; }
    if (btn.disabled) { reply({ ok: false, why: '按鈕目前不能按（網站還沒開放或冷卻中）' }); return false; }
    btn.click();
    clickConfirmSoon();
    reply({ ok: true });
    return false;
  });
})();
