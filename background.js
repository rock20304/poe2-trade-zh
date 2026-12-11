// 背景：抓台服交易網站的中文資料表，和內建對照表合成一份字典給網頁用。
const TW = 'https://pathofexile.tw/api/trade2/data/';
const MAX_AGE = 12 * 3600 * 1000; // 12 小時重抓一次
const BUNDLED = ['ee_lines', 'ee_items', 'props', 'ui'];

let bundledCache = null;
async function loadBundled() {
  if (bundledCache) return bundledCache;
  const out = {};
  for (const name of BUNDLED) {
    const r = await fetch(chrome.runtime.getURL(`data/${name}.json`));
    out[name] = await r.json();
  }
  return (bundledCache = out);
}

// 把台服資料轉成「用編號查中文」的小表，只存需要的欄位
function compactTW(stats, stat, filters, items) {
  const s = { stats: {}, statLabels: {}, static: {}, staticLabels: {}, fTitle: {}, fText: {}, fOpt: {}, fTip: {}, itemLabels: {} };
  for (const g of stats.result) {
    s.statLabels[g.id] = g.label;
    for (const e of g.entries) {
      s.stats[e.id] = e.text;
      if (e.option && e.option.options) {
        for (const o of e.option.options) s.stats[`${e.id}|opt|${o.id}`] = o.text;
      }
    }
  }
  for (const g of stat.result) {
    if (g.label) s.staticLabels[g.id] = g.label;
    for (const e of g.entries) s.static[`${g.id}|${e.id}`] = e.text;
  }
  for (const g of filters.result) {
    if (g.title) s.fTitle[g.id] = g.title;
    for (const f of g.filters) {
      if (f.text) s.fText[`${g.id}|${f.id}`] = f.text;
      if (f.tip) s.fTip[`${g.id}|${f.id}`] = f.tip;
      for (const o of (f.option && f.option.options) || []) s.fOpt[`${g.id}|${f.id}|${o.id}`] = o.text;
    }
  }
  for (const g of items.result) if (g.label) s.itemLabels[g.id] = g.label;
  return s;
}

async function fetchTW() {
  const names = ['stats', 'static', 'filters', 'items'];
  const res = await Promise.all(names.map(async (k) => {
    const r = await fetch(TW + k, { credentials: 'omit' });
    if (!r.ok) throw new Error(`台服 ${k} 回應 ${r.status}`);
    return r.json();
  }));
  const tw = compactTW(...res);
  const rec = { time: Date.now(), data: tw };
  await chrome.storage.local.set({ tw: rec, twError: null });
  return rec;
}

async function getTW(force) {
  const { tw } = await chrome.storage.local.get('tw');
  if (!force && tw && Date.now() - tw.time < MAX_AGE) return tw;
  try {
    return await fetchTW();
  } catch (e) {
    await chrome.storage.local.set({ twError: String(e && e.message || e) });
    return tw || null; // 抓不到就用舊的
  }
}

async function buildDict(force) {
  const { enabled } = await chrome.storage.local.get('enabled');
  if (enabled === false) return null;
  const [b, tw] = await Promise.all([loadBundled(), getTW(force)]);
  return {
    tw: tw ? tw.data : null,
    twTime: tw ? tw.time : 0,
    lines: b.ee_lines,
    items: b.ee_items,
    props: b.props,
    ui: b.ui,
  };
}

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (msg && msg.type === 'getDict') {
    buildDict(false).then(reply, (e) => reply({ error: String(e) }));
    return true;
  }
  if (msg && msg.type === 'refresh') {
    getTW(true).then((tw) => reply({ ok: !!tw, time: tw && tw.time }), (e) => reply({ ok: false, error: String(e) }));
    return true;
  }
  if (msg && msg.type === 'live' && sender.tab) {
    onLive(sender.tab, msg).catch((e) => console.warn('通知失敗', e));
    return false;
  }
  if (msg && msg.type === 'liveStatus' && sender.tab) {
    setLiveTab(sender.tab.id, msg.open);
    return false;
  }
  if (msg && msg.type === 'tgTest') {
    tgSend('PoE2 交易通知測試：收到這則就代表手機通知設定好了。').then(reply, (e) => reply({ ok: false, error: String(e.message || e) }));
    return true;
  }
  if (msg && msg.type === 'tgFindChat') {
    tgFindChat(msg.token).then(reply, (e) => reply({ ok: false, error: String(e.message || e) }));
    return true;
  }
  if (msg && msg.type === 'travelLatest') {
    travelLatest().then(reply);
    return true;
  }
  if (msg && msg.type === 'dingTest') {
    alertCfg().then((c) => playDing(c, true)).then(() => reply({ ok: true }), (e) => reply({ ok: false, error: String(e.message || e) }));
    return true;
  }
  if (msg && msg.type === 'travelOne') {
    travelOne(msg.id).then(reply);
    return true;
  }
  return false;
});

// ====================== 即時搜尋通知 ======================
const DEFAULT_ALERT = { win: true, tg: true, sound: true, volume: 100, times: 1, auto: false, cooldown: 30, maxHour: 10, tgToken: '', tgChat: '' };
async function alertCfg() {
  const { alert } = await chrome.storage.local.get('alert');
  return Object.assign({}, DEFAULT_ALERT, alert || {});
}

async function setLiveTab(tabId, open) {
  const { liveTabs = {} } = await chrome.storage.local.get('liveTabs');
  if (open > 0) liveTabs[tabId] = { open, time: Date.now() };
  else delete liveTabs[tabId];
  await chrome.storage.local.set({ liveTabs });
}
chrome.tabs.onRemoved.addListener((tabId) => setLiveTab(tabId, 0));

async function currencyZh(c) {
  const { tw } = await chrome.storage.local.get('tw');
  const st = (tw && tw.data && tw.data.static) || {};
  for (const k of Object.keys(st)) if (k.endsWith(`|${c}`)) return st[k];
  return c;
}

async function priceText(p) {
  if (!p || p.amount == null) return '沒標價';
  return `${p.amount} ${await currencyZh(p.currency)}`;
}

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const itemTitle = (l) => {
  const a = l.zhName || l.name;
  const b = l.zhType || l.type;
  return [a, b].filter(Boolean).join(' ');
};

async function tgSend(text) {
  const c = await alertCfg();
  if (!c.tgToken || !c.tgChat) return { ok: false, error: '還沒設定 Telegram' };
  const r = await fetch(`https://api.telegram.org/bot${c.tgToken}/sendMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chat_id: c.tgChat, text, parse_mode: 'HTML', disable_web_page_preview: true }),
  });
  const j = await r.json().catch(() => ({}));
  return j.ok ? { ok: true } : { ok: false, error: j.description || `HTTP ${r.status}` };
}

// 使用者先對機器人說一句話，再按「抓 chat id」
async function tgFindChat(token) {
  const r = await fetch(`https://api.telegram.org/bot${token}/getUpdates`);
  const j = await r.json();
  if (!j.ok) return { ok: false, error: j.description || '機器人金鑰不對' };
  const ms = (j.result || []).map((u) => u.message || u.edited_message).filter(Boolean);
  if (!ms.length) return { ok: false, error: '還沒收到你傳的訊息，請先在 Telegram 對機器人傳一句話再按一次' };
  const chat = ms[ms.length - 1].chat;
  return { ok: true, chat: String(chat.id), name: [chat.first_name, chat.last_name].filter(Boolean).join(' ') || chat.username || '' };
}

async function remember(alerts) {
  const { recent = [] } = await chrome.storage.local.get('recent');
  const merged = alerts.concat(recent).slice(0, 30);
  await chrome.storage.local.set({ recent: merged });
}

async function onLive(tab, msg) {
  const c = await alertCfg();
  const { seen = [] } = await chrome.storage.local.get('seen');
  const seenSet = new Set(seen);
  const fresh = (msg.listings || []).filter((l) => l.id && !seenSet.has(l.id));
  if (!fresh.length) return;
  await chrome.storage.local.set({ seen: fresh.map((l) => l.id).concat(seen).slice(0, 500) });

  const now = Date.now();
  const alerts = [];
  for (const l of fresh) {
    const price = await priceText(l.price);
    const a = { id: l.id, tabId: tab.id, page: msg.page, time: now, title: itemTitle(l), price, account: l.account, mods: l.mods };
    alerts.push(a);
    if (c.win) {
      chrome.notifications.create(`poe2zh|${tab.id}|${l.id}`, {
        type: 'basic',
        iconUrl: 'icon128.png',
        title: `${a.title}　${price}`,
        message: (l.mods || []).slice(0, 4).join('\n') || ' ',
        contextMessage: `賣家 ${l.account || '?'}　按一下這則通知就前往藏身處`,
        buttons: [{ title: '前往藏身處' }],
        priority: 2,
        silent: !!c.sound, // 用外掛自己的「叮」，Windows 的提示音就不要再響
      });
    }
    if (c.tg && c.tgToken && c.tgChat) {
      const text = `🔔 <b>${esc(a.title)}</b>\n💰 ${esc(price)}　賣家 ${esc(l.account || '?')}\n` +
        (l.mods || []).slice(0, 6).map((m) => '・' + esc(m)).join('\n') +
        (msg.page ? `\n<a href="${esc(msg.page)}">開啟搜尋</a>` : '');
      tgSend(text).then((r) => { if (!r.ok) chrome.storage.local.set({ tgError: r.error }); });
    }
  }
  playDing(c).catch((e) => console.warn('播放音效失敗', e));
  await remember(alerts);
  if (c.auto) await autoTravel(alerts[0], c);
}

// 「叮」：背景頁不能出聲，交給看不見的 offscreen 頁面播
async function playDing(c, force) {
  if (!c.sound && !force) return;
  const has = await chrome.runtime.getContexts({ contextTypes: ['OFFSCREEN_DOCUMENT'] });
  if (!has.length) {
    await chrome.offscreen.createDocument({ url: 'offscreen.html', reasons: ['AUDIO_PLAYBACK'], justification: '新物品通知的提示音' });
  }
  await chrome.runtime.sendMessage({ target: 'offscreen', type: 'ding', volume: (c.volume ?? 100) / 100, times: c.times || 1 });
}

// 全自動：有間隔和每小時上限，避免一直傳送
async function autoTravel(a, c) {
  const { autoLog = [] } = await chrome.storage.local.get('autoLog');
  const now = Date.now();
  const hour = autoLog.filter((t) => now - t < 3600e3);
  if (hour.length && now - hour[0] < c.cooldown * 1000) return;
  if (hour.length >= c.maxHour) return;
  const r = await travel(a, true);
  if (r.ok) await chrome.storage.local.set({ autoLog: [now].concat(hour) });
}

async function travel(a, newest, quiet) {
  let r;
  try {
    r = (await chrome.tabs.sendMessage(a.tabId, { type: 'travel', id: a.id, newest })) || { ok: false };
  } catch (e) {
    r = { ok: false, why: '那個交易分頁已經關掉了' };
  }
  if (r.ok) await markWent(a.id);
  else if (!quiet) notifyFail(r.why);
  return r;
}

async function markWent(id) {
  const { recent = [] } = await chrome.storage.local.get('recent');
  const a = recent.find((x) => x.id === id);
  if (a) { a.went = true; await chrome.storage.local.set({ recent }); }
}

// 從「最近的通知」清單點的：失敗原因直接顯示在清單上，不另外跳通知
async function travelOne(id) {
  const { recent = [] } = await chrome.storage.local.get('recent');
  const a = recent.find((x) => x.id === id);
  if (!a) return { ok: false, why: '找不到這筆通知' };
  return travel(a, recent[0].id === id && Date.now() - a.time < 30e3, true);
}

// 遊戲中按快捷鍵叫出「最近的通知」視窗；已經開著就拉到最前面
let recentWin = null;
async function showRecent() {
  if (recentWin != null) {
    try { await chrome.windows.update(recentWin, { focused: true, drawAttention: true }); return; } catch (_) { recentWin = null; }
  }
  const w = await chrome.windows.create({ url: 'recent.html', type: 'popup', width: 440, height: 600, focused: true });
  recentWin = w.id;
}
chrome.windows.onRemoved.addListener((id) => { if (id === recentWin) recentWin = null; });

function notifyFail(why) {
  chrome.notifications.create({ type: 'basic', iconUrl: 'icon128.png', title: '沒辦法前往藏身處', message: why || '不明原因', priority: 1 });
}

async function travelLatest() {
  const { recent = [] } = await chrome.storage.local.get('recent');
  const a = recent[0];
  if (!a || Date.now() - a.time > 3 * 60e3) { notifyFail('最近 3 分鐘沒有新物品'); return { ok: false }; }
  return travel(a, Date.now() - a.time < 30e3);
}

async function travelFromNotif(nid) {
  const [, tabId, id] = nid.split('|');
  const { recent = [] } = await chrome.storage.local.get('recent');
  const a = recent.find((x) => x.id === id) || { id, tabId: Number(tabId), time: 0 };
  chrome.notifications.clear(nid);
  return travel(a, recent[0] && recent[0].id === id && Date.now() - a.time < 30e3);
}

chrome.notifications.onClicked.addListener((nid) => { if (nid.startsWith('poe2zh|')) travelFromNotif(nid); });
chrome.notifications.onButtonClicked.addListener((nid) => { if (nid.startsWith('poe2zh|')) travelFromNotif(nid); });
chrome.commands.onCommand.addListener((cmd) => {
  if (cmd === 'travel-latest') travelLatest();
  if (cmd === 'show-recent') showRecent();
});

// 一安裝就先抓，第一次開網頁才不會來不及
chrome.runtime.onInstalled.addListener(() => { getTW(true); });
