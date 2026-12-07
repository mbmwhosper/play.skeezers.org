'use strict';

const status = document.querySelector('#status');
const exportButton = document.querySelector('#export');
const importButton = document.querySelector('#import');
const replaceButton = document.querySelector('#replace');
const STORE = 'FILE_DATA';
const DB = '/idbfs';

function openUnity() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB, 21);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE)) {
        request.result.createObjectStore(STORE).createIndex('timestamp', 'timestamp');
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error('Close open games and retry.'));
  });
}

async function unityTransaction(mode, operation) {
  const db = await openUnity();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, mode);
    let result;
    tx.oncomplete = () => { db.close(); resolve(result); };
    tx.onabort = () => { db.close(); reject(tx.error || new Error('Save transaction failed.')); };
    try {
      operation(tx.objectStore(STORE), value => { result = value; });
    } catch (error) {
      tx.abort();
      reject(error);
    }
  });
}

async function exportSaves() {
  const local = Object.keys(localStorage).map(key => [key, localStorage.getItem(key)]);
  const unity = await unityTransaction('readonly', (store, done) => {
    const entries = [];
    const request = store.openCursor();
    request.onsuccess = () => {
      const cursor = request.result;
      if (!cursor) return done(entries);
      const { timestamp, mode, contents } = cursor.value;
      if (typeof cursor.key !== 'string' || !(timestamp instanceof Date) || !Number.isFinite(timestamp.getTime()) || !Number.isInteger(mode) || (contents != null && !(contents instanceof Uint8Array))) {
        done(null);
        return;
      }
      entries.push([cursor.key, timestamp.toISOString(), mode, contents == null ? null : Array.from(contents)]);
      cursor.continue();
    };
  });
  if (!unity) throw new Error('An unsupported Unity entry was found. No backup was written.');
  const data = new Blob([JSON.stringify({ format: 'skeezers-save-transfer-1', local, unity })], { type: 'application/json' });
  const url = URL.createObjectURL(data);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'skeezers-saves.json';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
  return `Backup downloaded: ${local.length} browser entries and ${unity.length} Unity entries.`;
}

function validate(backup) {
  if (!backup || backup.format !== 'skeezers-save-transfer-1' || !Array.isArray(backup.local) || !Array.isArray(backup.unity) ||
      !backup.local.every(row => Array.isArray(row) && row.length === 2 && row.every(value => typeof value === 'string')) ||
      !backup.unity.every(row => Array.isArray(row) && row.length === 4 && typeof row[0] === 'string' && row[0].startsWith('/idbfs/') &&
        typeof row[1] === 'string' && Number.isFinite(Date.parse(row[1])) && Number.isInteger(row[2]) &&
        (row[3] === null || (Array.isArray(row[3]) && row[3].every(byte => Number.isInteger(byte) && byte >= 0 && byte <= 255))))) {
    throw new Error('Invalid Skeezers backup. Nothing was imported.');
  }
}

async function importSaves() {
  const file = document.querySelector('#file').files[0];
  if (!file) throw new Error('Choose your Skeezers backup first.');
  const backup = JSON.parse(await file.text());
  validate(backup);
  const unity = await unityTransaction('readwrite', (store, done) => {
    let added = 0;
    let i = 0;
    function next() {
      if (i === backup.unity.length) return done(added);
      const [key, date, mode, bytes] = backup.unity[i++];
      const request = store.getKey(key);
      request.onsuccess = () => {
        if (request.result !== undefined) return next();
        const value = { timestamp: new Date(date), mode };
        if (bytes !== null) value.contents = Uint8Array.from(bytes);
        const insert = store.add(value, key);
        insert.onsuccess = () => { added++; next(); };
      };
    }
    next();
  });
  let local = 0;
  try {
    for (const [key, value] of backup.local) {
      if (localStorage.getItem(key) !== null) continue;
      localStorage.setItem(key, value);
      local++;
    }
  } catch (error) {
    throw new Error(`Partial import: ${local} browser entries and ${unity} Unity entries restored; ${error.message}`);
  }
  return `Imported ${local} browser entries and ${unity} Unity entries. Skipped ${backup.local.length + backup.unity.length - local - unity} existing entries.`;
}

async function replacePlayerPrefs() {
  const file = document.querySelector('#file').files[0];
  if (!file) throw new Error('Choose your Skeezers backup first.');
  const backup = JSON.parse(await file.text());
  validate(backup);
  const entries = backup.unity.filter(row => row[0] === '/idbfs/PlayerPrefs');
  if (entries.length !== 1 || !entries[0][3]?.length) throw new Error('The backup needs exactly one Unity PlayerPrefs file.');
  if (!window.confirm('Replace the current Unity PlayerPrefs file? Close any open games and keep a recent backup before continuing.')) return 'Restore cancelled.';
  const [key, date, mode, bytes] = entries[0];
  await unityTransaction('readwrite', store => store.put({ timestamp: new Date(date), mode, contents: Uint8Array.from(bytes) }, key));
  return 'Unity PlayerPrefs restored. Reopen the game to check your progress.';
}

async function run(operation) {
  exportButton.disabled = importButton.disabled = replaceButton.disabled = true;
  status.textContent = 'Working…';
  try { status.textContent = await operation(); }
  catch (error) { status.textContent = error.message || 'Save transfer failed.'; }
  finally { exportButton.disabled = importButton.disabled = replaceButton.disabled = false; }
}

exportButton.addEventListener('click', () => run(exportSaves));
importButton.addEventListener('click', () => run(importSaves));
replaceButton.addEventListener('click', () => run(replacePlayerPrefs));
