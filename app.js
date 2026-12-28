const $ = id => document.getElementById(id);
const BASE = new URL('./', location.href.split('#')[0]).href;
const COLORS = ['#ffe066', '#a5d8ff', '#b2f2bb', '#ffc9c9'];
const LOG_KEY = 'fusen-log';
const MODE_KEY = 'fusen-manifest-mode';

let note = null;
let installEvent = null;
let saveTimer = 0;

// ---- ログ(再読み込みやアイコンからの起動をまたいで残す) ----
function log(message) {
  const line = `${new Date().toLocaleTimeString('ja-JP')} ${message}`;
  const text = ((localStorage.getItem(LOG_KEY) || '') + line + '\n').split('\n').slice(-300).join('\n');
  localStorage.setItem(LOG_KEY, text);
  showLog();
}
function showLog() {
  $('log').textContent = localStorage.getItem(LOG_KEY) || '';
  $('log').scrollTop = $('log').scrollHeight;
}
$('copy').onclick = async () => {
  try {
    await navigator.clipboard.writeText($('log').textContent);
    $('copy').textContent = 'コピーしました';
    setTimeout(() => { $('copy').textContent = 'ログをコピー'; }, 1500);
  } catch (e) { log(`コピー失敗: ${e.message}`); }
};
$('clear').onclick = () => { localStorage.removeItem(LOG_KEY); showLog(); };
addEventListener('error', e => log(`エラー: ${e.message}`));
addEventListener('unhandledrejection', e => log(`エラー: ${e.reason && e.reason.message || e.reason}`));

// ---- アイコン ----
// maskable は円形に切り抜かれても文字が欠けないよう、文字の範囲を狭くする
function drawIcon(n, size, maskable) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const g = canvas.getContext('2d');
  g.fillStyle = n.color;
  g.fillRect(0, 0, size, size);
  const cell = size * (maskable ? 0.56 : 0.84) / 3;
  const rows = [];
  for (const line of n.body.split('\n')) {
    const chars = Array.from(line.trim());
    for (let i = 0; i < chars.length; i += 3) rows.push(chars.slice(i, i + 3));
  }
  const shown = rows.slice(0, 3);
  g.fillStyle = '#222';
  g.font = `bold ${cell * 0.94}px "Noto Sans JP", "Noto Sans CJK JP", "Yu Gothic", "Meiryo", sans-serif`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const left = (size - cell * 3) / 2;
  const top = (size - cell * shown.length) / 2;
  shown.forEach((row, y) => row.forEach((ch, x) =>
    g.fillText(ch, left + cell * (x + 0.5), top + cell * (y + 0.5))));
  return canvas.toDataURL('image/png');
}
function updateIcons(n) {
  n.icons = {
    any192: drawIcon(n, 192, false), any512: drawIcon(n, 512, false),
    mask192: drawIcon(n, 192, true), mask512: drawIcon(n, 512, true),
  };
}

// ---- メモ ----
async function createNote(body, color) {
  const n = { id: crypto.randomUUID(), body, color, createdAt: Date.now(), updatedAt: Date.now() };
  updateIcons(n);
  await putNote(n);
  return n;
}
async function save() {
  clearTimeout(saveTimer);
  saveTimer = 0;
  note.body = $('body').value;
  note.updatedAt = Date.now();
  updateIcons(note);
  $('icon').src = note.icons.mask192;
  await putNote(note);
  $('saved').textContent = '保存しました';
}

// メモを切り替えるたびに読み込み直し、manifest と追加可否の判定をやり直させる
async function go(hash) {
  if (saveTimer) await save();
  history.pushState(null, '', BASE + hash);
  location.reload();
}
addEventListener('popstate', () => location.reload());

async function showList() {
  let notes = await getNotes();
  if (!notes.length) {
    await createNote('牛乳\nたまご\n食パン', COLORS[0]);
    await createNote('歯医者\n15時\n保険証', COLORS[1]);
    notes = await getNotes();
    log('検証用のメモを2件作成');
  }
  notes.sort((a, b) => a.createdAt - b.createdAt);
  for (const n of notes) {
    const card = document.createElement('button');
    card.className = 'card';
    card.style.background = n.color;
    card.textContent = n.body || '空のメモ';
    card.onclick = () => go(`#n/${n.id}`);
    $('cards').append(card);
  }
  $('add').onclick = async () => {
    const n = await createNote('', COLORS[notes.length % COLORS.length]);
    go(`#n/${n.id}`);
  };
  $('list').hidden = false;
}

async function showNote(id) {
  note = await getNote(id);
  if (!note) {
    log(`メモが見つかりません: ${id}`);
    await showList();
    return;
  }
  document.title = noteLabel(note);
  $('body').value = note.body;
  $('body').style.background = note.color;
  $('icon').src = note.icons.mask192;
  $('body').oninput = () => {
    $('saved').textContent = '';
    clearTimeout(saveTimer);
    saveTimer = setTimeout(save, 400);
  };
  $('note').hidden = false;
  log(`メモを表示: ${id.slice(0, 8)}「${noteLabel(note)}」`);
  await linkManifest();
}

// ---- 設定ファイルとインストール ----
async function linkManifest() {
  const mode = localStorage.getItem(MODE_KEY) || 'sw';
  $('mode').value = mode;
  let href = `${BASE}m/${note.id}.webmanifest`;
  if (mode === 'blob') {
    const json = JSON.stringify(buildManifest(note, BASE));
    href = URL.createObjectURL(new Blob([json], { type: 'application/manifest+json' }));
  }
  const link = document.createElement('link');
  link.rel = 'manifest';
  link.href = href;
  document.head.append(link);
  log(`manifestを設定: ${mode}`);
  setTimeout(() => {
    if (installEvent) return;
    $('status').textContent = 'Chromeから追加の許可が来ていません。追加済みか、Chromeが追加できないと判断した可能性があります。Chromeのメニューの「ホーム画面に追加」も試してください。';
    log('5秒待っても beforeinstallprompt なし');
  }, 5000);
}

addEventListener('beforeinstallprompt', e => {
  e.preventDefault();
  installEvent = e;
  $('install').disabled = false;
  $('status').textContent = 'ホームに貼れます。';
  log('beforeinstallprompt 発生(追加できる状態)');
});
addEventListener('appinstalled', () => {
  $('status').textContent = '追加しました。ホーム画面を確認してください。';
  log('appinstalled 発生');
});
$('install').onclick = async () => {
  const e = installEvent;
  $('install').disabled = true;
  e.prompt();
  const { outcome } = await e.userChoice;
  log(`追加の確認結果: ${outcome}`);
};
$('reload').onclick = async () => { await save(); location.reload(); };
$('mode').onchange = () => { localStorage.setItem(MODE_KEY, $('mode').value); location.reload(); };
$('back').onclick = () => go('');
addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden' && saveTimer) save();
});

async function startServiceWorker() {
  if (!('serviceWorker' in navigator)) { log('Service Workerを使えません(HTTPSが必要)'); return; }
  navigator.serviceWorker.addEventListener('message', e => log(e.data));
  await navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' });
  if (!navigator.serviceWorker.controller) {
    await Promise.race([
      new Promise(r => navigator.serviceWorker.addEventListener('controllerchange', r, { once: true })),
      new Promise(r => setTimeout(r, 5000)),
    ]);
  }
  log(`Service Worker: ${navigator.serviceWorker.controller ? '有効' : '未制御'}`);
}

async function main() {
  const standalone = matchMedia('(display-mode: standalone)').matches;
  log(`--- 起動: ${standalone ? 'アイコンから(standalone)' : 'ブラウザ'} ${location.hash || '(一覧)'}`);
  log(navigator.userAgent);
  await startServiceWorker();
  if (navigator.storage && navigator.storage.persist) {
    log(`永続保存: ${await navigator.storage.persist() ? '許可' : '未許可'}`);
  }
  const m = location.hash.match(/^#n\/([\w-]+)\/?$/);
  if (m) await showNote(m[1]); else await showList();
}
main();
