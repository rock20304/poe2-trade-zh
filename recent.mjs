// 遊戲中按快捷鍵叫出的「最近的通知」視窗
const list = poe2zhRecent(document.getElementById('list'), {
  max: 15,
  mods: 3,
  // 前往成功就關掉視窗，畫面回到遊戲
  onDone: (ok) => { if (ok) setTimeout(() => window.close(), 400); },
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') window.close();
  if (/^[1-9]$/.test(e.key)) list.pick(Number(e.key) - 1);
});
