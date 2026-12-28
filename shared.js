// 画面(app.js)と Service Worker(sw.js)の両方で使う処理
const DB_NAME = 'fusen';

function openDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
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
  } finally {
    db.close();
  }
}

const getNote = id => dbRun('readonly', s => s.get(id));
const getNotes = () => dbRun('readonly', s => s.getAll());
const putNote = note => dbRun('readwrite', s => s.put(note));

function noteLabel(note) {
  const line = note.body.split('\n').find(l => l.trim()) || '空のメモ';
  return Array.from(line.trim()).slice(0, 12).join('');
}

// base は末尾が / の絶対URL。# 方式なので scope は全メモで共通になり、id だけが違う
function buildManifest(note, base) {
  const icon = (src, size, purpose) => ({ src, sizes: `${size}x${size}`, type: 'image/png', purpose });
  return {
    id: `${base}n/${note.id}`,
    start_url: `${base}#n/${note.id}`,
    scope: base,
    name: noteLabel(note),
    short_name: noteLabel(note),
    lang: 'ja',
    display: 'standalone',
    background_color: note.color,
    theme_color: note.color,
    icons: [
      icon(note.icons.any192, 192, 'any'),
      icon(note.icons.any512, 512, 'any'),
      icon(note.icons.mask192, 192, 'maskable'),
      icon(note.icons.mask512, 512, 'maskable'),
    ],
  };
}
