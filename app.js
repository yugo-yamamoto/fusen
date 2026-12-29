const $ = id => document.getElementById(id);
const BASE = new URL('./', location.href.split('#')[0]).href;
const COLORS = [['#ffe066', '黄'], ['#a5d8ff', '青'], ['#b2f2bb', '緑'], ['#ffc9c9', '赤'], ['#e5dbff', '紫'], ['#ffffff', '白']];
const SIZES = [14, 16, 18, 22, 26, 32, 40];   // 本文の文字の大きさ(px)
const DEFAULT_SIZE = 18;
const SIZE_KEY = 'fusen-size';   // 最後に選んだ大きさ。新しいメモに使う
const LOG_KEY = 'fusen-log';
const ICON_SIZE = 2;   // アイコンに出す文字数(縦横とも)
const ID = /^[\w-]{1,64}$/;

let note = null;      // 表示中のメモ
let dirty = false;    // 未保存の変更があるか
let saveTimer = 0;
let manifestUrl = '';

// ---- ログ。人に渡すことがあるので、メモの内容は書かない ----
function log(message) {
  const line = `${new Date().toLocaleString('ja-JP')} ${message}`;
  const lines = ((localStorage.getItem(LOG_KEY) || '') + line + '\n').split('\n').slice(-300);
  localStorage.setItem(LOG_KEY, lines.join('\n'));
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
addEventListener('unhandledrejection', e => log(`エラー: ${(e.reason && e.reason.message) || e.reason}`));

// ---- 保存(IndexedDB) ----
function openDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open('fusen', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('notes', { keyPath: 'id' });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
async function dbRun(mode, fn) {
  const db = await openDb();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction('notes', mode);
      const req = fn(tx.objectStore('notes'));
      tx.oncomplete = () => resolve(req.result);
      tx.onerror = tx.onabort = () => reject(tx.error);
    });
  } finally { db.close(); }
}
const getNote = id => dbRun('readonly', s => s.get(id));
const getNotes = () => dbRun('readonly', s => s.getAll());
const putNote = n => dbRun('readwrite', s => s.put(n));
const removeNote = id => dbRun('readwrite', s => s.delete(id));

function changed() {
  dirty = true;
  $('saved').textContent = '';
  clearTimeout(saveTimer);
  saveTimer = setTimeout(flush, 300);
}
async function flush() {
  clearTimeout(saveTimer);
  if (!dirty || !note) return;
  dirty = false;
  note.updatedAt = Date.now();
  try {
    await putNote(note);
    $('saved').textContent = '保存しました';
  } catch (e) {
    dirty = true;
    $('saved').textContent = '保存できませんでした';
    log(`保存失敗: ${e.message}`);
  }
}

// ---- アイコン ----
// 文字と名前は、どちらも本文の先頭から作る
const iconTextOf = n => iconRows(n.body).map(r => r.join('')).join('\n');
const labelOf = n => Array.from((n.body.split('\n').find(l => l.trim()) || '付箋').trim()).slice(0, 12).join('');
const signature = n => JSON.stringify([iconTextOf(n), labelOf(n), n.color]);

function iconRows(text) {
  const rows = [];
  for (const line of text.split('\n')) {
    const chars = Array.from(line.trim());
    for (let i = 0; i < chars.length; i += ICON_SIZE) rows.push(chars.slice(i, i + ICON_SIZE));
  }
  return rows.slice(0, ICON_SIZE);
}
// maskable は円形に切り抜かれても文字が欠けないよう、文字の範囲を狭くする
function drawIcon(n, size, maskable) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const g = canvas.getContext('2d');
  g.fillStyle = n.color;
  g.fillRect(0, 0, size, size);
  const rows = iconRows(n.body);
  const cols = Math.max(1, ...rows.map(r => r.length));
  const cell = size * (maskable ? 0.56 : 0.84) / Math.max(cols, rows.length);
  g.fillStyle = '#222';
  g.font = `bold ${cell * 0.94}px "Noto Sans JP", "Noto Sans CJK JP", "Yu Gothic", "Meiryo", sans-serif`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const left = (size - cell * cols) / 2;
  const top = (size - cell * rows.length) / 2;
  rows.forEach((row, y) => row.forEach((ch, x) =>
    g.fillText(ch, left + cell * (x + 0.5), top + cell * (y + 0.5))));
  return canvas.toDataURL('image/png');
}

// Chrome の「ホーム画面に追加」は、この manifest の start_url・名前・アイコンを使う。
// display を browser にするのは、アプリ扱いにせず必ずショートカットにするため。
// アプリ扱いだと scope が全メモで共通になり、2件目以降を追加できない。
function linkManifest(n, hash) {
  const icon = (size, purpose) => ({
    src: drawIcon(n, size, purpose === 'maskable'), sizes: `${size}x${size}`, type: 'image/png', purpose,
  });
  const manifest = {
    id: `${BASE}${hash.replace('#', '')}`,
    start_url: BASE + hash,
    scope: BASE,
    name: labelOf(n),
    short_name: labelOf(n),
    display: 'browser',
    icons: [icon(192, 'any'), icon(512, 'any'), icon(192, 'maskable'), icon(512, 'maskable')],
  };
  const old = manifestUrl;
  manifestUrl = URL.createObjectURL(new Blob([JSON.stringify(manifest)], { type: 'application/manifest+json' }));
  let link = document.querySelector('link[rel=manifest]');
  if (!link) {
    link = document.createElement('link');
    link.rel = 'manifest';
    link.href = manifestUrl;
    document.head.append(link);
  } else {
    link.href = manifestUrl;
  }
  if (old) setTimeout(() => URL.revokeObjectURL(old), 10000);
  document.title = labelOf(n);
}

// ---- 画面 ----
const sizeOf = n => SIZES.includes(n.size) ? n.size : DEFAULT_SIZE;
const go = hash => { location.hash = hash; };
function show(view) {
  for (const v of document.querySelectorAll('main')) v.hidden = v.id !== view;
}

let routing = Promise.resolve();
function route() {
  routing = routing.then(render).catch(e => log(`エラー: ${e.message}`));
  return routing;
}
async function render() {
  await flush();
  closeStage();
  note = null;
  if (location.hash === '#trash') return showTrash();
  const m = location.hash.match(/^#n\/([\w-]+)\/?$/);
  if (!m) return showList();
  const n = await getNote(m[1]);
  if (!n || n.deletedAt) return showGone(n);
  note = n;
  log(`表示: メモ ${n.id.slice(0, 8)}`);
  showNote();
}

async function showList() {
  linkManifest({ body: '付箋', color: COLORS[0][0] }, '');
  const notes = (await getNotes()).filter(n => !n.deletedAt).sort((a, b) => b.updatedAt - a.updatedAt);
  const draw = () => {
    const q = $('search').value.trim().toLowerCase();
    const hits = notes.filter(n => n.body.toLowerCase().includes(q));
    $('cards').replaceChildren(...hits.map(n => {
      const card = document.createElement('button');
      card.className = 'card';
      card.style.background = n.color;
      const text = document.createElement('span');
      text.className = 'text';
      text.textContent = n.body || '空のメモ';
      card.append(text);
      card.onclick = () => go(`#n/${n.id}`);
      return card;
    }));
    $('empty').hidden = hits.length > 0;
    $('empty').textContent = q ? '見つかりませんでした。' : 'メモはまだありません。';
  };
  $('search').oninput = draw;
  draw();
  show('listView');
}

// この画面のまま Chrome の「ホーム画面に追加」を使うので、入力のたびに
// manifest を今の内容に合わせておく
function showNote() {
  let linked = '';
  const refresh = () => {
    $('body').style.background = note.color;
    for (const b of $('colors').children) b.setAttribute('aria-pressed', b.dataset.color === note.color);
    const size = sizeOf(note);
    $('body').style.fontSize = `${size}px`;
    $('size').textContent = size;
    $('smaller').disabled = size === SIZES[0];
    $('larger').disabled = size === SIZES.at(-1);
    $('maximize').disabled = !note.body.trim();
    const now = signature(note);
    if (linked === now) return;
    linked = now;
    linkManifest(note, `#n/${note.id}`);
  };
  const edited = () => { changed(); refresh(); };
  $('body').value = note.body;
  $('saved').textContent = '';
  $('body').oninput = () => { note.body = $('body').value; edited(); };
  const resize = step => {
    note.size = SIZES[SIZES.indexOf(sizeOf(note)) + step] ?? sizeOf(note);
    localStorage.setItem(SIZE_KEY, note.size);
    edited();
  };
  $('smaller').onclick = () => resize(-1);
  $('larger').onclick = () => resize(1);
  $('colors').replaceChildren(...COLORS.map(([color, name]) => {
    const b = document.createElement('button');
    b.className = 'color';
    b.style.background = color;
    b.dataset.color = color;
    b.setAttribute('aria-label', name);
    b.onclick = () => { note.color = color; edited(); };
    return b;
  }));
  refresh();
  show('noteView');
  if (!note.body) $('body').focus();
}

async function showTrash() {
  const notes = (await getNotes()).filter(n => n.deletedAt).sort((a, b) => b.deletedAt - a.deletedAt);
  $('trashItems').replaceChildren(...notes.map(n => {
    const box = document.createElement('div');
    box.className = 'notice';
    box.style.margin = '10px 0';
    const text = document.createElement('div');
    text.textContent = labelOf(n);
    const row = document.createElement('div');
    row.className = 'row';
    const back = document.createElement('button');
    back.textContent = '元に戻す';
    back.onclick = async () => { await restore(n); route(); };
    const del = document.createElement('button');
    del.textContent = '完全に削除';
    del.onclick = async () => {
      if (!confirm('このメモを完全に削除します。元に戻せません。')) return;
      await removeNote(n.id);
      log(`完全に削除: ${n.id.slice(0, 8)}`);
      route();
    };
    row.append(back, del);
    box.append(text, row);
    return box;
  }));
  $('trashEmpty').hidden = notes.length > 0;
  show('trashView');
}

function showGone(n) {
  log(n ? '削除済みのメモを開いた' : 'メモが見つからない');
  $('goneText').textContent = n
    ? 'このメモは削除済みです。'
    : 'このメモは端末内に見つかりません。完全に削除されたか、Chromeのサイトデータが消去された可能性があります。';
  $('restore').hidden = !n;
  $('restore').onclick = async () => { await restore(n); route(); };
  show('goneView');
}

// ---- 最大化(人に見せるための表示) ----
let wakeLock = null;
let controlsTimer = 0;

// 画面に収まる最大の文字の大きさを探す。長くて収まらないときは最小の大きさでスクロールさせる
function fitStage() {
  if ($('stage').hidden) return;
  const stage = $('stage');
  let low = 20;
  let high = 400;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    $('stageText').style.fontSize = `${mid}px`;
    if (stage.scrollHeight <= stage.clientHeight && stage.scrollWidth <= stage.clientWidth) low = mid;
    else high = mid - 1;
  }
  $('stageText').style.fontSize = `${low}px`;
}
function showControls() {
  $('stage').classList.add('controls');
  clearTimeout(controlsTimer);
  controlsTimer = setTimeout(() => $('stage').classList.remove('controls'), 3000);
}
async function openStage() {
  flush();
  $('stageText').textContent = note.body.trim();
  $('stage').style.background = note.color;
  $('stage').hidden = false;
  fitStage();
  showControls();
  try {
    await $('stage').requestFullscreen({ navigationUI: 'hide' });
    // 端末の自動回転がオフでも横向きにする。全画面でないと使えない
    await screen.orientation.lock('landscape');
    log(`最大化: ${screen.orientation.type}`);
  } catch (e) { log(`全画面または横向きにできない: ${e.message}`); }
  try {
    const lock = await navigator.wakeLock.request('screen');
    if ($('stage').hidden) lock.release(); else wakeLock = lock;
  } catch (e) { log(`画面の消灯を防げない: ${e.message}`); }
}
function closeStage() {
  if ($('stage').hidden) return;
  $('stage').hidden = true;
  if (document.fullscreenElement) document.exitFullscreen();   // 向きの固定も解除される
  if (wakeLock) wakeLock.release();
  wakeLock = null;
}
$('maximize').onclick = openStage;
$('stage').onclick = showControls;
$('stageClose').onclick = e => { e.stopPropagation(); closeStage(); };
// 端末の「戻る」で全画面が終わったとき
document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement) closeStage(); });
addEventListener('resize', fitStage);

// ---- 操作 ----
async function restore(n) {
  delete n.deletedAt;
  n.updatedAt = Date.now();
  await putNote(n);
  log(`元に戻した: ${n.id.slice(0, 8)}`);
}
for (const b of document.querySelectorAll('.toList')) b.onclick = () => go('');
$('openTrash').onclick = () => go('#trash');
$('add').onclick = async () => {
  const now = Date.now();
  const n = { id: crypto.randomUUID(), body: '', color: COLORS[0][0], size: Number(localStorage.getItem(SIZE_KEY)) || DEFAULT_SIZE, createdAt: now, updatedAt: now };
  await putNote(n);
  if (navigator.storage?.persist) {
    navigator.storage.persist().then(ok => log(`永続保存: ${ok ? '許可' : '未許可'}`));
  }
  go(`#n/${n.id}`);
};
$('delete').onclick = async () => {
  note.deletedAt = Date.now();
  dirty = true;
  await flush();
  log(`ごみ箱へ: ${note.id.slice(0, 8)}`);
  go('');
};

$('export').onclick = async () => {
  const notes = (await getNotes()).map(({ icons, iconText, label, pinned, ...n }) => n);
  const blob = new Blob([JSON.stringify({ app: 'fusen', version: 1, notes }, null, 1)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  const d = new Date();
  a.download = `fusen-${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  log(`書き出し: ${notes.length}件`);
};
$('import').onclick = () => $('importFile').click();
$('importFile').onchange = async () => {
  const file = $('importFile').files[0];
  $('importFile').value = '';
  if (!file) return;
  let data = null;
  try { data = JSON.parse(await file.text()); } catch (e) { log(`読み込み失敗: ${e.message}`); }
  if (data?.app !== 'fusen' || !Array.isArray(data.notes)) {
    alert('付箋から書き出したファイルではないようです。');
    return;
  }
  let count = 0;
  for (const n of data.notes) {
    if (!n || !ID.test(n.id) || typeof n.body !== 'string' || !Number.isFinite(n.updatedAt)) continue;
    const mine = await getNote(n.id);
    if (mine && mine.updatedAt >= n.updatedAt) continue;   // 端末側が新しければ残す
    const clean = { id: n.id, body: n.body, updatedAt: n.updatedAt, createdAt: Number(n.createdAt) || n.updatedAt,
      color: /^#[0-9a-f]{6}$/i.test(n.color) ? n.color : COLORS[0][0] };
    if (SIZES.includes(n.size)) clean.size = n.size;
    if (Number.isFinite(n.deletedAt)) clean.deletedAt = n.deletedAt;
    await putNote(clean);
    count++;
  }
  log(`読み込み: ${count}件`);
  alert(`${count}件を読み込みました。`);
  route();
};

// ---- 起動 ----
addEventListener('hashchange', route);
document.addEventListener('visibilitychange', async () => {
  if (document.visibilityState === 'hidden') { flush(); return; }
  // 別のタブで編集されていたら、古い内容で上書きしないよう読み直す
  if (!note || dirty) return;
  const latest = await getNote(note.id);
  if (note && !dirty && latest?.updatedAt !== note.updatedAt) route();
});

async function startServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  const hadController = Boolean(navigator.serviceWorker.controller);
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (hadController) $('update').hidden = false;
  });
  await navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' });
}
$('updateNow').onclick = async () => { await flush(); location.reload(); };

showLog();
log(`--- 起動 ${matchMedia('(display-mode: standalone)').matches ? 'アプリ' : 'ブラウザ'} ${navigator.userAgent}`);
route();
startServiceWorker().catch(e => log(`Service Worker失敗: ${e.message}`));
