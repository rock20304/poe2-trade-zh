// 「最近的通知」清單：小視窗和遊戲中叫出的視窗共用。點一筆就前往那件的賣家藏身處。
function poe2zhAgo(t) {
  const s = Math.max(0, Math.round((Date.now() - t) / 1000));
  if (s < 60) return `${s} 秒前`;
  if (s < 3600) return `${Math.floor(s / 60)} 分鐘前`;
  const d = new Date(t);
  return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

// box：放清單的元素；opts.max：最多幾筆；opts.mods：每筆顯示幾條詞綴；opts.onDone(ok)：前往之後要做什麼
function poe2zhRecent(box, opts) {
  const o = Object.assign({ max: 8, mods: 0, onDone: null }, opts || {});
  let items = [];

  function draw() {
    chrome.storage.local.get('recent', ({ recent = [] }) => {
      items = recent.slice(0, o.max);
      box.textContent = '';
      if (!items.length) {
        box.innerHTML = '<div class="rc-empty">還沒有。開啟即時搜尋後，有新物品就會出現在這裡。</div>';
        return;
      }
      items.forEach((a, i) => {
        const el = document.createElement('div');
        el.className = 'rc-item' + (a.went ? ' rc-went' : '');
        el.title = '點一下前往賣家藏身處';
        const head = document.createElement('div');
        head.className = 'rc-head';
        head.innerHTML = '<span class="rc-no"></span><span class="rc-title"></span><span class="rc-price"></span>';
        head.querySelector('.rc-no').textContent = i < 9 ? String(i + 1) : '';
        head.querySelector('.rc-title').textContent = a.title || '(沒有名稱)';
        head.querySelector('.rc-price').textContent = a.price || '';
        const sub = document.createElement('div');
        sub.className = 'rc-sub';
        sub.textContent = `${poe2zhAgo(a.time)}　賣家 ${a.account || '?'}${a.went ? '　✓ 去過了' : ''}`;
        el.append(head, sub);
        if (o.mods && a.mods && a.mods.length) {
          const m = document.createElement('div');
          m.className = 'rc-mods';
          m.textContent = a.mods.slice(0, o.mods).join('\n');
          el.append(m);
        }
        const msg = document.createElement('div');
        msg.className = 'rc-msg';
        el.append(msg);
        el.addEventListener('click', () => go(i, el, msg));
        box.append(el);
      });
    });
  }

  function go(i, el, msg) {
    const a = items[i];
    if (!a || el.classList.contains('rc-busy')) return;
    el.classList.add('rc-busy');
    msg.textContent = '前往中…';
    chrome.runtime.sendMessage({ type: 'travelOne', id: a.id }, (r) => {
      el.classList.remove('rc-busy');
      if (r && r.ok) {
        msg.textContent = '已按下「前往藏身處」';
        if (o.onDone) o.onDone(true);
      } else {
        msg.textContent = '沒辦法前往：' + ((r && r.why) || '不明原因');
        msg.classList.add('rc-fail');
        if (o.onDone) o.onDone(false);
      }
    });
  }

  chrome.storage.onChanged.addListener((ch) => { if (ch.recent) draw(); });
  // 「幾秒前」要跟著走
  setInterval(() => { if (!document.querySelector('.rc-busy')) draw(); }, 15000);
  draw();

  return {
    // 數字鍵 1～9 直接前往第幾筆
    pick(n) {
      const el = box.querySelectorAll('.rc-item')[n];
      if (el) el.click();
    },
  };
}
