const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');

const { ShareStore } = require('../server/share-store');
const { SettingsStore } = require('../server/settings');
const { LanServer } = require('../server/lan-server');

const ROOT = path.join(__dirname, '..');
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'lanshare-test-'));
const userData = path.join(temp, 'userdata');
const receiveDir = path.join(temp, 'receive');
const sampleDir = path.join(temp, 'samples');

fs.mkdirSync(path.join(sampleDir, 'sub'), { recursive: true });
fs.writeFileSync(path.join(sampleDir, 'hello.txt'), 'hello lanshare 中文内容');
fs.writeFileSync(path.join(sampleDir, 'sub', 'inner.log'), 'inner log content');
fs.writeFileSync(path.join(sampleDir, 'binary.bin'), Buffer.alloc(4096, 7));

const settings = new SettingsStore(userData);
settings.update({ receiveDir, port: 0, maxUploadMB: 1 });
const store = new ShareStore(userData);
const fileItem = store.addPaths([path.join(sampleDir, 'hello.txt')], 'local', 'share')[0];
const dirItem = store.addPaths([sampleDir], 'local', 'share')[0];
const binItem = store.addPaths([path.join(sampleDir, 'binary.bin')], 'local', 'share')[0];

const server = new LanServer({ store, settings, webDir: path.join(ROOT, 'web') });
let base = '';

before(async () => {
  await server.start(0);
  base = `http://127.0.0.1:${server.port}`;
});

after(async () => {
  await server.stop();
  fs.rmSync(temp, { recursive: true, force: true });
});

test('GET /api/state 返回共享列表', async () => {
  const res = await fetch(`${base}/api/state`);
  const data = await res.json();
  assert.equal(res.status, 200);
  assert.equal(data.ok, true);
  assert.equal(data.items.length, 3);
  assert.equal(data.permissions.upload, true);
});

test('文本文件下载内容正确', async () => {
  const res = await fetch(`${base}/api/download?id=${fileItem.id}`);
  const text = await res.text();
  assert.equal(res.status, 200);
  assert.match(text, /hello lanshare/);
  assert.equal(res.headers.get('accept-ranges'), 'bytes');
});

test('Range 请求返回 206 分片', async () => {
  const res = await fetch(`${base}/api/download?id=${binItem.id}`, {
    headers: { Range: 'bytes=0-99' }
  });
  const chunk = Buffer.from(await res.arrayBuffer());
  assert.equal(res.status, 206);
  assert.equal(chunk.length, 100);
  assert.equal(res.headers.get('content-range'), 'bytes 0-99/4096');
});

test('文件夹浏览与子文件下载', async () => {
  const res = await fetch(`${base}/api/browse?id=${dirItem.id}`);
  const data = await res.json();
  assert.equal(data.ok, true);
  const names = data.entries.map((entry) => entry.name);
  assert.ok(names.includes('hello.txt'));
  assert.ok(names.includes('sub'));

  const inner = await fetch(`${base}/api/download?id=${dirItem.id}&sub=sub/inner.log`);
  assert.match(await inner.text(), /inner log content/);
});

test('文件夹打包为 zip', async () => {
  const res = await fetch(`${base}/api/download?id=${dirItem.id}&zip=1`);
  const buffer = Buffer.from(await res.arrayBuffer());
  assert.equal(res.status, 200);
  assert.equal(buffer.subarray(0, 2).toString(), 'PK');
  assert.ok(buffer.length > 200);
});

test('路径穿越被拦截', async () => {
  const res = await fetch(`${base}/api/download?id=${dirItem.id}&sub=../../../settings.json`);
  assert.ok([400, 404].includes(res.status));

  const staticRes = await fetch(`${base}/api/state/../../package.json`);
  assert.ok([400, 404].includes(staticRes.status));
});

test('上传文件进入收件箱而非共享列表', async () => {
  const res = await fetch(`${base}/api/upload?name=${encodeURIComponent('同事发的.txt')}`, {
    method: 'POST',
    body: Buffer.from('from web')
  });
  const data = await res.json();
  assert.equal(data.ok, true);
  assert.ok(fs.existsSync(path.join(receiveDir, '同事发的.txt')));

  const state = await (await fetch(`${base}/api/state`)).json();
  assert.equal(state.items.some((item) => item.name === '同事发的.txt'), false);
  assert.ok(store.list('inbox').some((item) => item.name === '同事发的.txt'));
});

test('超过单文件上限返回 413', async () => {
  const res = await fetch(`${base}/api/upload?name=big.bin`, {
    method: 'POST',
    body: Buffer.alloc(2 * 1024 * 1024, 1)
  });
  assert.equal(res.status, 413);
});

test('Windows 保留名自动改名', async () => {
  const res = await fetch(`${base}/api/upload?name=CON.txt`, {
    method: 'POST',
    body: Buffer.from('reserved')
  });
  const data = await res.json();
  assert.equal(data.ok, true);
  assert.equal(data.name, '_CON.txt');
});

test('文字消息进入收件箱并可转为共享', async () => {
  const res = await fetch(`${base}/api/text`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text: '测试文字消息' })
  });
  assert.equal((await res.json()).ok, true);

  const inboxItem = store.list('inbox').find((item) => item.kind === 'text');
  assert.ok(inboxItem);
  store.promote(inboxItem.id);
  const state = await (await fetch(`${base}/api/state`)).json();
  assert.ok(state.items.some((item) => item.id === inboxItem.id));
});

test('SSE 推送初始状态与变更', async () => {
  const controller = new AbortController();
  const sse = await fetch(`${base}/api/events`, { signal: controller.signal });
  const reader = sse.body.getReader();
  const decoder = new TextDecoder();
  const readChunk = async (timeout = 2000) => {
    const timer = new Promise((resolve) => setTimeout(() => resolve(''), timeout));
    const read = reader.read().then(({ value }) => (value ? decoder.decode(value) : ''));
    return Promise.race([read, timer]);
  };

  let buffer = await readChunk();
  assert.match(buffer, /event: state/);

  await fetch(`${base}/api/text`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text: '触发推送' })
  });
  buffer += await readChunk();
  assert.match(buffer, /event: state/);
  controller.abort();
});

test('访问码：未授权 401，正确码写 Cookie 后可访问', async () => {
  settings.update({ accessCode: 'Ab12' });

  const denied = await fetch(`${base}/api/state`);
  assert.equal(denied.status, 401);

  const loginPage = await fetch(`${base}/`);
  assert.match(await loginPage.text(), /需要访问码/);

  const wrong = await fetch(`${base}/?code=Wrong`, { redirect: 'manual' });
  assert.equal(wrong.status, 302);
  assert.match(wrong.headers.get('location'), /\/login/);

  const ok = await fetch(`${base}/?code=Ab12`, { redirect: 'manual' });
  const cookie = (ok.headers.get('set-cookie') || '').split(';')[0];
  assert.equal(ok.status, 302);
  assert.match(cookie, /^ls_auth=/);

  const authorized = await fetch(`${base}/api/state`, { headers: { Cookie: cookie } });
  assert.equal(authorized.status, 200);

  const badLogin = await fetch(`${base}/api/auth`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code: 'bad' })
  });
  assert.equal(badLogin.status, 403);

  const goodLogin = await fetch(`${base}/api/auth`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code: 'Ab12' })
  });
  assert.equal(goodLogin.status, 200);
  assert.match(goodLogin.headers.get('set-cookie'), /ls_auth=/);
});

test('关闭上传开关后返回 403', async () => {
  const cookie = (await fetch(`${base}/api/auth`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code: 'Ab12' })
  })).headers.get('set-cookie').split(';')[0];

  settings.update({ allowUpload: false });
  const res = await fetch(`${base}/api/upload?name=x.txt`, {
    method: 'POST',
    headers: { Cookie: cookie },
    body: Buffer.from('x')
  });
  assert.equal(res.status, 403);
  settings.update({ allowUpload: true });
});
