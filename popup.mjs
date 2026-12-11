const $ = (id) => document.getElementById(id);
const pct = (a, b) => (b ? `${a} / ${b}（${Math.round((a / b) * 100)}%）` : '—');
const DEFAULT_ALERT = { win: true, tg: true, sound: true, volume: 100, times: 1, auto: false, cooldown: 30, maxHour: 10, tgToken: '', tgChat: '' };

function fmtTime(t) {
  if (!t) return '還沒抓到';
  const d = new Date(t);
  return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

let cfg = Object.assign({}, DEFAULT_ALERT);

function render() {
  chrome.storage.local.get(['enabled', 'tw', 'twError', 'lastPage', 'alert', 'liveTabs', 'recent', 'tgError'], (s) => {
    $('on').checked = s.enabled !== false;
    const tw = $('tw');
    tw.textContent = s.twError && !s.tw ? '抓不到（' + s.twError + '）' : fmtTime(s.tw && s.tw.time);
    tw.className = s.tw ? 'ok' : 'warn';
    const p = s.lastPage || {};
    $('stats').textContent = pct(p.statsDone || 0, p.statsTotal || 0);
    $('mods').textContent = p.modsTotal ? pct(p.modsDone || 0, p.modsTotal) : '還沒搜尋';
    const missed = (p.missed || []).slice(-10);
    $('missed').textContent = missed.length ? '還沒翻到的詞綴：\n' + missed.join('\n') : '目前沒有';

    cfg = Object.assign({}, DEFAULT_ALERT, s.alert || {});
    for (const k of ['win', 'tg', 'sound', 'auto']) $(k).checked = !!cfg[k];
    $('volume').value = cfg.volume;
    $('volTxt').textContent = cfg.volume + '%';
    $('times').value = String(cfg.times);
    for (const k of ['cooldown', 'maxHour', 'tgToken', 'tgChat']) $(k).value = cfg[k];
    if (!cfg.tgToken) $('tgbox').open = true;

    const tabs = Object.values(s.liveTabs || {});
    const n = tabs.reduce((a, t) => a + (t.open || 0), 0);
    $('live').textContent = n ? `${n} 個` : '沒有（在網站按「開啟即時搜尋」）';
    $('live').className = n ? 'ok' : 'warn';

    if (s.tgError) $('tgMsg').textContent = '上次 Telegram 發送失敗：' + s.tgError;
  });
  chrome.commands.getAll((cmds) => {
    const c = cmds.find((x) => x.name === 'travel-latest');
    $('key').textContent = (c && c.shortcut) || '還沒設定';
    const c2 = cmds.find((x) => x.name === 'show-recent');
    $('key2').textContent = (c2 && c2.shortcut) || '還沒設定';
  });
}

function save() {
  chrome.storage.local.set({ alert: cfg });
}

$('on').addEventListener('change', (e) => chrome.storage.local.set({ enabled: e.target.checked }));
$('volume').addEventListener('input', (e) => { $('volTxt').textContent = e.target.value + '%'; });
$('volume').addEventListener('change', (e) => { cfg.volume = Number(e.target.value); save(); });
$('times').addEventListener('change', (e) => { cfg.times = Number(e.target.value); save(); });
$('dingTest').addEventListener('click', () => {
  cfg.volume = Number($('volume').value);
  cfg.times = Number($('times').value);
  chrome.storage.local.set({ alert: cfg }, () => chrome.runtime.sendMessage({ type: 'dingTest' }));
});
for (const k of ['win', 'tg', 'sound']) $(k).addEventListener('change', (e) => { cfg[k] = e.target.checked; save(); });
$('auto').addEventListener('change', (e) => {
  if (e.target.checked && !confirm('全自動會在查到新物品時直接幫你傳送到賣家藏身處。\n官方規定不能用程式代替玩家操作，有被停權的風險。\n\n確定要打開嗎？')) {
    e.target.checked = false;
    return;
  }
  cfg.auto = e.target.checked;
  save();
});
for (const k of ['cooldown', 'maxHour']) {
  $(k).addEventListener('change', (e) => { cfg[k] = Math.max(Number(e.target.min), Number(e.target.value) || DEFAULT_ALERT[k]); save(); render(); });
}
for (const k of ['tgToken', 'tgChat']) $(k).addEventListener('change', (e) => { cfg[k] = e.target.value.trim(); save(); });

$('tgFind').addEventListener('click', () => {
  cfg.tgToken = $('tgToken').value.trim();
  save();
  $('tgMsg').textContent = '查詢中…';
  chrome.runtime.sendMessage({ type: 'tgFindChat', token: cfg.tgToken }, (r) => {
    if (r && r.ok) {
      cfg.tgChat = r.chat;
      $('tgChat').value = r.chat;
      save();
      $('tgMsg').textContent = `找到了：${r.name}。按「傳測試訊息」試試看。`;
    } else {
      $('tgMsg').textContent = (r && r.error) || '查不到';
    }
  });
});
$('tgTest').addEventListener('click', () => {
  cfg.tgToken = $('tgToken').value.trim();
  cfg.tgChat = $('tgChat').value.trim();
  save();
  $('tgMsg').textContent = '傳送中…';
  chrome.storage.local.set({ tgError: null });
  chrome.runtime.sendMessage({ type: 'tgTest' }, (r) => {
    $('tgMsg').textContent = r && r.ok ? '已傳出，看手機有沒有收到。' : '傳不出去：' + ((r && r.error) || '不明原因');
  });
});

$('refresh').addEventListener('click', () => {
  $('refresh').textContent = '抓取中…';
  chrome.runtime.sendMessage({ type: 'refresh' }, (r) => {
    $('refresh').textContent = r && r.ok ? '已更新，請重新整理網頁' : '抓不到，請稍後再試';
    render();
  });
});
render();
poe2zhRecent($('recent'), { max: 8, onDone: (ok) => { if (ok) setTimeout(() => window.close(), 400); } });

// ---------- 自動更新 ----------
$('ver').textContent = 'v' + chrome.runtime.getManifest().version;
function showUpd(info) {
  if (!info || !info.available) { $('updBox').hidden = true; return; }
  $('updBox').hidden = false;
  $('updText').textContent = `有新版 ${info.latest}` + (info.notes ? `：${info.notes}` : '');
  $('updBtn').textContent = `更新到 ${info.latest}`;
}
chrome.runtime.sendMessage({ type: 'checkUpdate', force: true }, showUpd);
$('chkUpd').addEventListener('click', (e) => {
  e.preventDefault();
  $('chkUpd').textContent = '檢查中…';
  chrome.runtime.sendMessage({ type: 'checkUpdate', force: true }, (info) => {
    showUpd(info);
    $('chkUpd').textContent = info && info.error ? '查不到，稍後再試'
      : info && info.available ? '有新版' : '已經是最新版';
  });
});
$('updBtn').addEventListener('click', () => {
  $('updBtn').disabled = true;
  $('updBtn').textContent = '更新中，請稍候…';
  $('updText').textContent = '更新中，大約 10～20 秒。如果跳出「另存新檔」視窗，請按「取消」。';
  chrome.runtime.sendMessage({ type: 'doUpdate' }, (r) => {
    if (r && r.ok) {
      $('updText').textContent = `已更新到 ${r.version}。外掛會自己重新載入，交易網頁請重新整理一次。`;
      $('updBtn').hidden = true;
    } else {
      $('updText').textContent = '更新失敗：' + ((r && r.error) || '不明原因');
      $('dlSet').hidden = !(r && r.askWhere);
      $('updBtn').disabled = false;
      $('updBtn').textContent = '再試一次';
    }
  });
});
$('dlSet').addEventListener('click', () => chrome.tabs.create({ url: 'chrome://settings/downloads' }));
