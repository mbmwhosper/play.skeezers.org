const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { spawn } = require('node:child_process');

(async () => {
  const server = http.createServer((req, res) => {
    const script = req.url === '/js/save-transfer.js';
    res.setHeader('Content-Type', script ? 'application/javascript' : 'text/html');
    res.end(fs.readFileSync(path.join(__dirname, script ? 'js/save-transfer.js' : 'save-transfer.html')));
  });
  await new Promise(resolve => server.listen(0, '0.0.0.0', resolve));
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'save-transfer-test-'));
  const chrome = spawn(process.env.CHROMIUM || 'chromium', ['--no-sandbox', '--headless', '--disable-dev-shm-usage', '--remote-debugging-port=0', `--user-data-dir=${profile}`], { stdio: 'ignore' });
  try {
    const portFile = path.join(profile, 'DevToolsActivePort');
    for (let i = 0; !fs.existsSync(portFile) && i < 100; i++) await new Promise(r => setTimeout(r, 50));
    const port = fs.readFileSync(portFile, 'utf8').split('\n')[0];
    const tabs = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
    const socket = new WebSocket(tabs.find(tab => tab.type === 'page').webSocketDebuggerUrl);
    await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
    let id = 0;
    function call(method, params) {
      const requestId = ++id;
      return new Promise((resolve, reject) => {
        const receive = event => {
          const message = JSON.parse(event.data);
          if (message.id !== requestId) return;
          socket.removeEventListener('message', receive);
          if (message.error || message.result.exceptionDetails) reject(new Error(JSON.stringify(message.error || message.result.exceptionDetails)));
          else resolve(message.result);
        };
        socket.addEventListener('message', receive);
        socket.send(JSON.stringify({ id: requestId, method, params }));
      });
    }
    const evaluate = async expression => (await call('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })).result.value;
    async function visit(host) {
      const url = `http://${host}:${server.address().port}/save-transfer.html`;
      await call('Page.navigate', { url });
      for (let i = 0; i < 100; i++) {
        try { if (await evaluate(`location.href === ${JSON.stringify(url)} && typeof exportSaves === 'function'`)) return; } catch {}
        await new Promise(r => setTimeout(r, 50));
      }
      throw new Error(`Could not load ${url}: ${await evaluate('JSON.stringify([location.href, typeof exportSaves, document.body.innerText.slice(0,150)])')}`);
    }
    await visit('127.0.0.1');
    const backup = await evaluate(`(async () => {
      localStorage.setItem('skeezersArcade.favorites', '["2048"]');
      localStorage.setItem('highscore', '500');
      await unityTransaction('readwrite', store => store.add({ timestamp: new Date('2026-01-01'), mode: 33188, contents: Uint8Array.of(4, 7, 255) }, '/idbfs/player-save'));
      let downloaded;
      HTMLAnchorElement.prototype.click = function () { downloaded = fetch(this.href).then(response => response.text()); };
      await exportSaves();
      return await downloaded;
    })()`);
    assert.equal(JSON.parse(backup).local.length, 2);
    assert.equal(JSON.parse(backup).unity.length, 1);
    await visit('127.0.0.2');
    const result = await evaluate(`(async () => {
      const isolated = localStorage.getItem('highscore') === null;
      localStorage.setItem('highscore', '900');
      const files = new DataTransfer();
      files.items.add(new File([${JSON.stringify(backup)}], 'backup.json'));
      document.querySelector('#file').files = files.files;
      const imported = await importSaves();
      const repeated = await importSaves();
      const unity = await unityTransaction('readonly', (store, done) => {
        const request = store.get('/idbfs/player-save');
        request.onsuccess = () => done(Array.from(request.result.contents));
      });
      return { isolated, imported, repeated, unity, score: localStorage.getItem('highscore'), favorites: localStorage.getItem('skeezersArcade.favorites') };
    })()`);
    assert.deepEqual(result, { isolated: true, imported: 'Imported 1 browser entries and 1 Unity entries. Skipped 1 existing entries.', repeated: 'Imported 0 browser entries and 0 Unity entries. Skipped 3 existing entries.', unity: [4, 7, 255], score: '900', favorites: '["2048"]' });
    const restored = await evaluate(`(async () => {
      const old = { timestamp: new Date(), mode: 33279, contents: Uint8Array.of(7) };
      await unityTransaction('readwrite', store => store.put(old, '/idbfs/PlayerPrefs'));
      const backup = { format: 'skeezers-save-transfer-1', local: [['highscore', '0']], unity: [['/idbfs/PlayerPrefs', '2026-01-02T00:00:00Z', 33279, [42]]] };
      const files = new DataTransfer();
      files.items.add(new File([JSON.stringify(backup)], 'restore.json'));
      document.querySelector('#file').files = files.files;
      const read = key => unityTransaction('readonly', (store, done) => {
        const request = store.get(key);
        request.onsuccess = () => done(Array.from(request.result.contents));
      });
      window.confirm = () => false;
      const cancelled = await replacePlayerPrefs();
      const before = await read('/idbfs/PlayerPrefs');
      window.confirm = () => true;
      const message = await replacePlayerPrefs();
      const after = await read('/idbfs/PlayerPrefs');
      return { cancelled, before, message, after, other: await read('/idbfs/player-save'), score: localStorage.getItem('highscore') };
    })()`);
    assert.deepEqual(restored, { cancelled: 'Restore cancelled.', before: [7], message: 'Unity PlayerPrefs restored. Reopen the game to check your progress.', after: [42], other: [4, 7, 255], score: '900' });
    socket.close();
    console.log('Chromium cross-origin save transfer and no-overwrite: PASS');
  } finally {
    server.close();
    if (chrome.exitCode === null) { chrome.kill(); await new Promise(resolve => chrome.once('exit', resolve)); }
    fs.rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
})().catch(error => { console.error(error); process.exit(1); });
