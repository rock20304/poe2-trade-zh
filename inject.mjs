// 在交易網頁裡執行：攔截網站讀的資料表和搜尋結果，把英文換成台服官方中文。
// 送回伺服器的查詢只用編號（或保留英文的 type/name），所以搜尋結果不受影響。
(() => {
  'use strict';
  const TAG = '__poe2zh';
  const DATA_RE = /\/api\/trade2\/data\/(stats|static|filters|items)(?:[?#]|$)/;
  const FETCH_RE = /\/api\/trade2\/fetch\//;

  let D = null; // 字典
  let resolveReady;
  const ready = new Promise((r) => (resolveReady = r));
  setTimeout(() => resolveReady(null), 10000); // 等太久就放棄，網站照常顯示英文

  const report = { statsDone: 0, statsTotal: 0, staticDone: 0, staticTotal: 0, filtersDone: 0, itemsDone: 0, itemsTotal: 0, results: 0, modsDone: 0, modsTotal: 0, missed: [] };
  let reportTimer = 0;
  function sendReport() {
    clearTimeout(reportTimer);
    reportTimer = setTimeout(() => window.postMessage({ [TAG]: 'report', report: Object.assign({}, report, { missed: report.missed.slice(-30) }) }, location.origin), 500);
  }

  window.addEventListener('message', (e) => {
    if (e.source !== window || !e.data || e.data[TAG] !== 'dict') return;
    if (D) return;
    D = e.data.dict ? prepare(e.data.dict) : null;
    resolveReady(D);
    if (D) {
      startDom();
      // 網站如果沒有重新讀詞綴表（用自己的快取），我們自己讀一次，搜尋結果才能用編號對中文
      setTimeout(() => { if (D && !D.enById) loadEnStats(); }, 4000);
    }
  });
  window.postMessage({ [TAG]: 'hello' }, location.origin);

  // ---------- 字典整理 ----------
  const stripMarkup = (s) => String(s).replace(/\[([^\]|]+)\|([^\]]+)\]/g, '$2').replace(/\[([^\]]+)\]/g, '$1');
  const NUM = '[+-]?\\d+(?:\\.\\d+)?';
  const keyOf = (s) => s.replace(/[+-]?(?:\d+(?:\.\d+)?|#)/g, '#').replace(/\s+/g, ' ').trim().toLowerCase();
  const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const LOCAL_EN = /\s*\((?:Local|Global)\)\s*$/i;
  const LOCAL_ZH = /\s*\((?:部分|區域|全域|局部)\)\s*$/;

  function prepare(d) {
    const tw = d.tw || {};
    const P = {
      tw,
      items: Object.assign(Object.create(null), d.items || {}),
      props: Object.assign(Object.create(null), d.props || {}),
      ui: Object.assign(Object.create(null), d.ui || {}),
      tpl: new Map(), // key -> [{re, zh}]
    };
    // 先用內建（EE2）整句，之後讀到官方資料表會插到前面優先用
    for (const [en, zh] of d.lines || []) addTpl(P, en, zh, false);
    return P;
  }

  function addTpl(P, en, zh, front) {
    if (!en || !zh) return;
    en = stripMarkup(en).trim();
    zh = String(zh).trim();
    const variants = [[en, zh]];
    if (LOCAL_EN.test(en)) variants.push([en.replace(LOCAL_EN, ''), zh.replace(LOCAL_ZH, '')]);
    for (const [e, z] of variants) {
      if (!e.includes('#') && !/\d/.test(e)) {
        const k = e.replace(/\s+/g, ' ').toLowerCase();
        const list = P.tpl.get(k) || [];
        const item = { re: null, zh: z.replace(LOCAL_ZH, '') };
        front ? list.unshift(item) : list.push(item);
        P.tpl.set(k, list);
        continue;
      }
      const parts = e.split('#').map((p) => escRe(p).replace(/\s+/g, '\\s+'));
      const re = new RegExp('^' + parts.join('(' + NUM + ')') + '$', 'i');
      const k = keyOf(e);
      const list = P.tpl.get(k) || [];
      const item = { re, zh: z.replace(LOCAL_ZH, '') };
      front ? list.unshift(item) : list.push(item);
      P.tpl.set(k, list);
    }
  }

  function fillZh(zh, vals) {
    let i = 0;
    return zh.replace(/([+-]?)#/g, (m, sign) => {
      const v = vals[i++];
      if (v === undefined) return m;
      if (/^[+-]/.test(v)) return v;
      return sign + v;
    });
  }

  // 一行詞綴（含數字）翻成中文；翻不到回傳 null
  function lookup(clean) {
    const list = D.tpl.get(keyOf(clean)) || D.tpl.get(clean.toLowerCase());
    if (list) {
      for (const t of list) {
        if (!t.re) return t.zh;
        const m = t.re.exec(clean);
        if (m) return fillZh(t.zh, m.slice(1));
      }
    }
    return null;
  }

  // 官方資料表只有「增加／更多」的寫法，物品上數值為負時會顯示「減少／更少」
  const SWAPS = [
    [/\breduced\b/i, 'increased', '增加', '減少'],
    [/\bincreased\b/i, 'reduced', '減少', '增加'],
    [/\bless\b/i, 'more', '更多', '更少'],
    [/\bmore\b/i, 'less', '更少', '更多'],
  ];

  // 符文、靈魂核心的詞綴前面有「裝在哪裡」的類別字，台服寫法照官方結果抄
  const PREFIX = {
    'Martial Weapon': '軍用武器', 'Wand or Staff': '法杖或長杖', 'Armour': '護甲', 'Helmet': '頭部',
    'Boots': '鞋子', 'Ring': '戒指', 'Amulet': '項鍊', 'Belt': '腰帶', 'Bonded': '命定',
  };
  const prefixZh = (p) => PREFIX[p] || D.props[p] || null; // 沒列到的用物品種類名稱

  function transLine(line) {
    const clean = stripMarkup(line).replace(/\s+/g, ' ').trim();
    const z = lookup(clean);
    if (z != null) return z;
    const pm = /^([A-Za-z][A-Za-z ']{1,30}):\s*(.*)$/.exec(clean);
    const pz = pm && prefixZh(pm[1]);
    if (pz) {
      if (!pm[2]) return pz + ':';
      const rest = transLine(pm[2]);
      if (rest != null) return `${pz}: ${rest}`;
    }
    for (const [re, to, zhFrom, zhTo] of SWAPS) {
      if (!re.test(clean)) continue;
      const z2 = lookup(clean.replace(re, to));
      if (z2 != null && z2.includes(zhFrom)) return z2.replace(zhFrom, zhTo);
    }
    return null;
  }

  // 有詞綴編號時直接用編號找台服的那一句，最準
  const idRe = new Map();
  function byId(id, s) {
    const en = D.enById && D.enById[id];
    const zh = D.tw.stats && D.tw.stats[id];
    if (!en || !zh || en.includes('\n')) return null;
    let re = idRe.get(id);
    if (re === undefined) {
      const e = stripMarkup(en).replace(LOCAL_EN, '').trim();
      re = e.includes('#')
        ? new RegExp('^' + e.split('#').map((p) => escRe(p).replace(/\s+/g, '\\s+')).join('(' + NUM + ')') + '$', 'i')
        : null;
      idRe.set(id, re);
    }
    if (!re) return null;
    const m = re.exec(stripMarkup(s).replace(/\s+/g, ' ').trim());
    return m ? fillZh(zh.replace(LOCAL_ZH, ''), m.slice(1)) : null;
  }

  // PoE2 的詞綴是物件 {description, hash: 'stat.explicit.stat_123', ...}；舊格式是字串
  function transMod(mod) {
    if (mod && typeof mod === 'object' && typeof mod.description === 'string') {
      const id = typeof mod.hash === 'string' ? mod.hash.replace(/^stat\./, '') : '';
      const z = (id && byId(id, mod.description)) || null;
      if (z != null) {
        report.modsTotal++;
        report.modsDone++;
        mod.description = z;
      } else {
        mod.description = transMod(mod.description);
      }
      return mod;
    }
    if (typeof mod !== 'string') return mod;
    const s = mod;
    report.modsTotal++;
    let z = transLine(s);
    if (z == null && s.includes('\n')) {
      const parts = s.split('\n').map((p) => transLine(p));
      if (parts.every((p) => p != null)) z = parts.join('\n');
    }
    if (z == null) {
      const c = stripMarkup(s);
      if (report.missed.length < 200 && !report.missed.includes(c)) report.missed.push(c);
      return s;
    }
    report.modsDone++;
    return z;
  }

  const itemZh = (s) => (s && D.items[s]) || null;

  // ---------- 各資料表的翻譯 ----------
  function tStats(j) {
    const tw = D.tw;
    const zhById = tw.stats || {};
    // 先找出英文→中文（同一句在不同分類編號不同，台服少的用同句英文補）
    const byText = new Map();
    D.enById = {};
    for (const g of j.result || []) for (const e of g.entries || []) {
      D.enById[e.id] = e.text;
      const z = zhById[e.id];
      if (z && !byText.has(e.text)) byText.set(e.text, z);
    }
    for (const g of j.result || []) {
      if (tw.statLabels && tw.statLabels[g.id]) g.label = tw.statLabels[g.id];
      for (const e of g.entries || []) {
        report.statsTotal++;
        const z = zhById[e.id] || byText.get(e.text);
        if (z) {
          addTpl(D, e.text, z, true); // 官方翻譯優先
          e.text = z;
          report.statsDone++;
        }
        if (e.option && e.option.options) {
          for (const o of e.option.options) {
            const oz = zhById[`${e.id}|opt|${o.id}`];
            if (oz) o.text = oz;
          }
        }
      }
    }
  }

  function tStatic(j) {
    const tw = D.tw;
    for (const g of j.result || []) {
      if (g.label && tw.staticLabels && tw.staticLabels[g.id]) g.label = tw.staticLabels[g.id];
      for (const e of g.entries || []) {
        report.staticTotal++;
        const z = (tw.static && tw.static[`${g.id}|${e.id}`]) || itemZh(e.text);
        if (z) { e.text = z; report.staticDone++; }
      }
    }
  }

  function tFilters(j) {
    const tw = D.tw;
    for (const g of j.result || []) {
      if (g.title && tw.fTitle && tw.fTitle[g.id]) g.title = tw.fTitle[g.id];
      for (const f of g.filters || []) {
        const k = `${g.id}|${f.id}`;
        if (f.text && tw.fText && tw.fText[k]) {
          if (tw.fText[k] !== f.text && !D.props[f.text]) D.props[f.text] = tw.fText[k];
          f.text = tw.fText[k];
          report.filtersDone++;
        }
        if (f.tip && tw.fTip && tw.fTip[k] && tw.fTip[k] !== f.tip) f.tip = tw.fTip[k];
        for (const o of (f.option && f.option.options) || []) {
          const z = tw.fOpt && tw.fOpt[`${k}|${o.id}`];
          if (z) {
            // 物品種類（Body Armour → 胸甲）也會出現在搜尋結果的物品卡上
            if (f.id === 'category' && o.text && z !== o.text && !D.props[o.text]) D.props[o.text] = z;
            o.text = z;
          }
        }
      }
    }
  }

  function tItems(j) {
    const tw = D.tw;
    for (const g of j.result || []) {
      if (g.label && tw.itemLabels && tw.itemLabels[g.id]) g.label = tw.itemLabels[g.id];
      for (const e of g.entries || []) {
        report.itemsTotal++;
        // 只改顯示用的 text；送出查詢用的 type / name 保留英文
        const zt = itemZh(e.type);
        const zn = e.name ? itemZh(e.name) : null;
        if (e.name) {
          if (zn || zt) { e.text = `${zn || e.name} ${zt || e.type}`; report.itemsDone++; }
        } else if (zt) {
          e.text = zt; report.itemsDone++;
        }
      }
    }
  }

  function tProp(p) {
    if (!p || typeof p.name !== 'string') return;
    const clean = stripMarkup(p.name);
    const z = D.props[clean];
    if (z) p.name = z;
    else if (clean !== p.name) p.name = clean;
  }

  function tItem(it) {
    if (!it || typeof it !== 'object') return;
    for (const k of Object.keys(it)) {
      if (/Mods$/.test(k) && Array.isArray(it[k])) it[k] = it[k].map(transMod);
    }
    // 名稱 name / typeLine 不改：網站用它們組「複製密語」，要維持英文給賣家看。
    // 畫面上的名稱由下面的畫面翻譯（uiZh 查物品表）換成中文。
    for (const k of ['properties', 'requirements', 'additionalProperties', 'nextLevelRequirements', 'grantedSkills']) {
      if (Array.isArray(it[k])) it[k].forEach(tProp);
    }
    for (const s of it.socketedItems || []) tItem(s);
  }

  function tFetch(j) {
    for (const r of j.result || []) {
      if (r && r.item) { tItem(r.item); report.results++; }
    }
  }

  const HANDLERS = { stats: tStats, static: tStatic, filters: tFilters, items: tItems, fetch: tFetch };

  // 給測試和回報問題用：在主控台打 __poe2zh.line('+85 to maximum Life') 看翻成什麼
  window.__poe2zh = {
    ready: () => !!D,
    line: (s) => (D ? transLine(s) : null),
    transform: (kind, j) => transform(kind, j),
    report: () => JSON.parse(JSON.stringify(report)),
    // 測試用：把這些編號當成即時搜尋送來的新物品
    markLive: (ids) => ids.forEach((id) => liveIds.add(id)),
  };

  function kindOf(url) {
    if (!url) return null;
    const m = DATA_RE.exec(url);
    if (m) return m[1];
    if (FETCH_RE.test(url)) return 'fetch';
    return null;
  }

  function transform(kind, j) {
    try {
      if (D && j && typeof j === 'object') HANDLERS[kind](j);
    } catch (err) {
      console.warn('[PoE2 交易中文] 翻譯失敗', kind, err);
    }
    sendReport();
    return j;
  }

  // ---------- 攔截 fetch ----------
  const oFetch = window.fetch;
  window.fetch = async function (input, init) {
    const url = typeof input === 'string' ? input : input && input.url;
    const kind = kindOf(String(url || ''));
    const res = await oFetch.apply(this, arguments);
    if (!kind || !res.ok) return res;
    try {
      await ready;
      if (kind === 'fetch' && D && !D.enById) await loadEnStats();
      const j = await res.clone().json();
      if (D) transform(kind, j);
      if (kind === 'fetch') reportLive(String(url || ''), j);
      if (!D) return res;
      const out = new Response(JSON.stringify(j), { status: res.status, statusText: res.statusText, headers: res.headers });
      try { Object.defineProperty(out, 'url', { value: res.url }); } catch (_) { /* 不重要 */ }
      return out;
    } catch (err) {
      return res;
    }
  };

  // ---------- 即時搜尋：盯住網站自己的即時搜尋連線，新上架的物品回報給背景發通知 ----------
  const LIVE_RE = /\/api\/trade2\/live\//;
  const liveIds = new Set();
  let liveOpen = 0;
  let lastLiveMsg = 0;

  function addLiveId(id) {
    if (typeof id !== 'string') return;
    liveIds.add(id);
    if (liveIds.size > 2000) {
      const first = liveIds.values().next().value;
      if (first !== undefined) liveIds.delete(first);
    }
  }

  function collectIds(m) {
    if (!m || typeof m !== 'object') return;
    for (const id of Array.isArray(m.new) ? m.new : []) addLiveId(id);
    // 有些版本把編號包在 JWT 裡：{"result": "xxx.yyy.zzz"}
    if (typeof m.result === 'string' && m.result.split('.').length === 3) {
      try {
        const p = JSON.parse(atob(m.result.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
        collectIds(p);
        for (const v of Object.values(p)) if (Array.isArray(v)) v.forEach(addLiveId);
      } catch (_) { /* 看不懂就靠時間判斷 */ }
    }
  }

  function liveStatus() {
    window.postMessage({ [TAG]: 'liveStatus', open: liveOpen }, location.origin);
  }

  const OWS = window.WebSocket;
  window.WebSocket = new Proxy(OWS, {
    construct(T, args) {
      const ws = Reflect.construct(T, args);
      if (LIVE_RE.test(String(args[0] || ''))) {
        liveOpen++;
        liveStatus();
        ws.addEventListener('message', (ev) => {
          lastLiveMsg = Date.now();
          try { collectIds(JSON.parse(ev.data)); } catch (_) { /* 不是 JSON */ }
        });
        ws.addEventListener('close', () => { liveOpen = Math.max(0, liveOpen - 1); liveStatus(); });
      }
      return ws;
    },
  });

  function modText(m) {
    return typeof m === 'string' ? stripMarkup(m) : m && typeof m.description === 'string' ? stripMarkup(m.description) : '';
  }

  function reportLive(url, j) {
    const m = /\/api\/trade2\/fetch\/([^?#]+)/.exec(url);
    if (!m || !j || !Array.isArray(j.result)) return;
    const ids = decodeURIComponent(m[1]).split(',');
    const byId = ids.some((id) => liveIds.has(id));
    const byTime = liveOpen > 0 && Date.now() - lastLiveMsg < 5000;
    if (!byId && !byTime) return;
    const q = /[?&]query=([^&#]+)/.exec(url);
    const listings = j.result.filter((r) => r && r.item && r.listing).map((r) => {
      const it = r.item, L = r.listing;
      const mods = [];
      for (const k of ['implicitMods', 'explicitMods', 'craftedMods', 'fracturedMods', 'desecratedMods', 'runeMods']) {
        for (const x of it[k] || []) { const t = modText(x); if (t) mods.push(t); }
      }
      return {
        id: r.id,
        name: it.name || '',
        type: it.typeLine || '',
        zhName: (D && it.name && D.items[it.name]) || '',
        zhType: (D && it.typeLine && D.items[it.typeLine]) || '',
        price: L.price || null,
        account: (L.account && (L.account.lastCharacterName || L.account.name)) || '',
        method: L.method || '',
        mods: mods.slice(0, 8),
        query: q ? q[1] : '',
      };
    });
    if (listings.length) window.postMessage({ [TAG]: 'live', listings, page: location.href }, location.origin);
  }

  let enStatsP = null;
  function loadEnStats() {
    if (!enStatsP) {
      enStatsP = oFetch.call(window, '/api/trade2/data/stats', { credentials: 'same-origin' })
        .then((r) => (r.ok ? r.json() : null))
        .then((j) => { if (j && D && !D.enById) tStats(j); })
        .catch(() => {});
    }
    return enStatsP;
  }

  // ---------- 攔截 XMLHttpRequest（網站若用 axios / jQuery） ----------
  const XP = XMLHttpRequest.prototype;
  const oOpen = XP.open;
  const oSend = XP.send;
  const descText = Object.getOwnPropertyDescriptor(XP, 'responseText');
  const descResp = Object.getOwnPropertyDescriptor(XP, 'response');
  XP.open = function (method, url) {
    this[TAG] = kindOf(String(url || ''));
    this[TAG + 'url'] = String(url || '');
    return oOpen.apply(this, arguments);
  };
  XP.send = function () {
    const kind = this[TAG];
    if (kind) {
      const xhr = this;
      let done = false, text, obj;
      const compute = () => {
        if (done || xhr.readyState !== 4 || (!D && kind !== 'fetch') || xhr.status < 200 || xhr.status >= 300) return false;
        done = true;
        try {
          const rt = xhr.responseType;
          if (rt === 'json') obj = descResp.get.call(xhr);
          else if (rt === '' || rt === 'text') obj = JSON.parse(descText.get.call(xhr));
          else return (done = false);
          if (D) transform(kind, obj);
          if (kind === 'fetch') reportLive(xhr[TAG + 'url'], obj);
          text = JSON.stringify(obj);
        } catch (_) {
          obj = undefined; text = undefined;
        }
        return true;
      };
      Object.defineProperty(xhr, 'responseText', {
        configurable: true,
        get() { compute(); return text !== undefined ? text : descText.get.call(xhr); },
      });
      Object.defineProperty(xhr, 'response', {
        configurable: true,
        get() {
          compute();
          if (obj === undefined) return descResp.get.call(xhr);
          return xhr.responseType === 'json' ? obj : text;
        },
      });
    }
    return oSend.apply(this, arguments);
  };

  // ---------- 畫面上固定的字（按鈕、標題） ----------
  const SKIP = new Set(['SCRIPT', 'STYLE', 'TEXTAREA', 'INPUT', 'CODE']);
  function uiZh(s) {
    if (!s) return null;
    const t = s.trim();
    if (!t || t.length > 60) return null;
    const z = D.ui[t] || D.props[t] || D.items[t] || null;
    return z && z !== t ? z : null;
  }
  function replaceText(n) {
    const cur = n.nodeValue;
    if (!cur) return;
    const z = uiZh(cur);
    if (!z) return;
    const next = cur.replace(cur.trim(), () => z);
    if (next !== cur) n.nodeValue = next;
  }
  function walk(root) {
    if (!root) return;
    if (root.nodeType === 3) {
      const p = root.parentNode;
      if (!p || SKIP.has(p.nodeName)) return;
      replaceText(root);
      return;
    }
    if (root.nodeType !== 1) return;
    fixAttrs(root);
    const tw = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
    let n;
    while ((n = tw.nextNode())) {
      if (n.nodeType === 1) { fixAttrs(n); continue; }
      const p = n.parentNode;
      if (!p || SKIP.has(p.nodeName)) continue;
      replaceText(n);
    }
  }
  function fixAttrs(el) {
    if (!el || !el.getAttribute) return;
    for (const a of ['placeholder', 'title']) {
      const v = el.getAttribute(a);
      if (v) {
        const z = uiZh(v);
        if (z && z !== v) el.setAttribute(a, z);
      }
    }
  }
  function startDom() {
    const go = () => {
      walk(document.body);
      const mo = new MutationObserver((ms) => {
        for (const m of ms) {
          if (m.type === 'characterData') walk(m.target);
          else if (m.type === 'attributes') fixAttrs(m.target);
          else m.addedNodes.forEach(walk);
        }
        mo.takeRecords(); // 丟掉自己改出來的變動，避免陷入無窮迴圈
      });
      mo.observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['placeholder', 'title'] });
    };
    if (document.body) go();
    else document.addEventListener('DOMContentLoaded', go, { once: true });
  }
})();
