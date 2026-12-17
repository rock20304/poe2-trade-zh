// 背景頁不能出聲，放在這個看不見的頁面播「叮」。聲音用程式合成，不用音檔。
let ctx = null;

function ding(volume) {
  if (!ctx) ctx = new AudioContext();
  const t = ctx.currentTime + 0.02;
  const vol = Math.max(0, Math.min(1, volume));

  // 壓縮器把聲音推到接近最大，聽起來比較大聲
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -18;
  comp.knee.value = 0;
  comp.ratio.value = 12;
  comp.attack.value = 0.001;
  comp.release.value = 0.2;
  const master = ctx.createGain();
  master.gain.value = vol;
  comp.connect(master).connect(ctx.destination);

  const boost = ctx.createGain();
  boost.gain.value = 4;
  boost.connect(comp);

  // 像鈴鐺的高音：主音 2100Hz，加幾個泛音
  const partials = [
    [2100, 1.0, 1.6],
    [2100 * 2.0, 0.45, 0.9],
    [2100 * 2.76, 0.3, 0.6],
    [2100 * 5.4, 0.12, 0.3],
  ];
  for (const [f, amp, decay] of partials) {
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.value = f;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(amp, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t + decay);
    o.connect(g).connect(boost);
    o.start(t);
    o.stop(t + decay + 0.05);
  }
  setTimeout(() => {
    try { boost.disconnect(); comp.disconnect(); master.disconnect(); } catch (_) {}
  }, 2200);
}

chrome.runtime.onMessage.addListener((msg) => {
  if (msg && msg.target === 'offscreen' && msg.type === 'ding') {
    const n = Math.max(1, Math.min(5, msg.times || 1));
    for (let i = 0; i < n; i++) setTimeout(() => ding(msg.volume), i * 450);
  }
});
