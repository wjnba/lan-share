const http = require('node:http');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const archiver = require('archiver');
const { EventEmitter } = require('node:events');
const { SCOPE_INBOX } = require('./share-store');

// archiver 7 是工厂函数，8+ 改为导出 ZipArchive 类，这里做兼容
const createZipArchive = typeof archiver === 'function'
  ? (options) => archiver('zip', options)
  : (options) => new archiver.ZipArchive(options);

const MIME = {
  html: 'text/html; charset=utf-8',
  css: 'text/css; charset=utf-8',
  js: 'text/javascript; charset=utf-8',
  json: 'application/json; charset=utf-8',
  svg: 'image/svg+xml',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  bmp: 'image/bmp',
  ico: 'image/x-icon',
  txt: 'text/plain; charset=utf-8',
  log: 'text/plain; charset=utf-8',
  md: 'text/plain; charset=utf-8',
  pdf: 'application/pdf',
  mp4: 'video/mp4',
  webm: 'video/webm',
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  zip: 'application/zip',
  rar: 'application/vnd.rar',
  '7z': 'application/x-7z-compressed',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ppt: 'application/vnd.ms-powerpoint',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation'
};

const INLINE_SAFE = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'svg', 'pdf', 'mp4', 'webm', 'mp3', 'wav', 'txt', 'log', 'md']);

// Windows 下的设备保留名，直接写入会失败
const RESERVED_NAME = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i;

function mimeOf(filePath) {
  const ext = path.extname(filePath).slice(1).toLowerCase();
  return MIME[ext] || 'application/octet-stream';
}

function normalizeIp(raw) {
  if (!raw) return 'unknown';
  const ip = raw.startsWith('::ffff:') ? raw.slice(7) : raw;
  return ip === '::1' ? '127.0.0.1' : ip;
}

function resolveInside(root, rel) {
  const safeRoot = path.resolve(root);
  const target = path.resolve(safeRoot, rel || '.');
  if (target !== safeRoot && !target.startsWith(safeRoot + path.sep)) return null;
  return target;
}

function sanitizeName(name) {
  let base = path.basename(String(name || '').replace(/\\/g, '/'));
  base = base.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').slice(0, 180);
  if (!base || base === '.' || base === '..') base = '未命名文件';
  if (RESERVED_NAME.test(base)) base = `_${base}`;
  return base;
}

function hashCode(code) {
  return crypto.createHash('sha256').update(String(code)).digest('hex').slice(0, 32);
}

function parseCookies(req) {
  const raw = req.headers.cookie || '';
  const result = {};
  raw.split(';').forEach((pair) => {
    const index = pair.indexOf('=');
    if (index === -1) return;
    result[pair.slice(0, index).trim()] = decodeURIComponent(pair.slice(index + 1).trim());
  });
  return result;
}

async function uniquePath(dir, fileName) {
  const ext = path.extname(fileName);
  const stem = path.basename(fileName, ext);
  let candidate = path.join(dir, fileName);
  let index = 1;
  while (true) {
    try {
      await fsp.access(candidate);
      candidate = path.join(dir, `${stem} (${index})${ext}`);
      index += 1;
    } catch {
      return candidate;
    }
  }
}

/**
 * 局域网共享 HTTP 服务
 */
class LanServer extends EventEmitter {
  constructor({ store, settings, webDir }) {
    super();
    this.store = store;
    this.settings = settings;
    this.webDir = webDir;
    this.server = null;
    this.port = 0;
    this.stats = { downloaded: 0, uploaded: 0, textReceived: 0 };
    this.clients = new Set();
    this.uploadWindow = new Map();
    this.heartbeat = null;
  }

  get running() {
    return Boolean(this.server && this.server.listening);
  }

  start(port) {
    return new Promise((resolve, reject) => {
      if (this.running) {
        resolve({ port: this.port });
        return;
      }
      const server = http.createServer((req, res) => {
        this.handle(req, res).catch((error) => {
          this.emit('request-error', error);
          if (!res.headersSent) res.writeHead(500, { 'Content-Type': MIME.json });
          res.end(JSON.stringify({ ok: false, message: '服务器内部错误' }));
        });
      });
      server.on('error', (err) => {
        this.server = null;
        reject(err);
      });
      server.listen(port, '0.0.0.0', () => {
        this.server = server;
        this.port = server.address().port;
        // 保持 SSE 连接活跃
        this.heartbeat = setInterval(() => this.broadcastRaw(': ping\n\n'), 20000);
        this.emit('started', this.port);
        resolve({ port: this.port });
      });
    });
  }

  stop() {
    return new Promise((resolve) => {
      if (this.heartbeat) clearInterval(this.heartbeat);
      this.heartbeat = null;
      for (const res of this.clients) {
        try {
          res.end();
        } catch {
          // ignore
        }
      }
      this.clients.clear();

      if (!this.server) {
        resolve();
        return;
      }
      const server = this.server;
      this.server = null;
      this.port = 0;
      server.close(() => resolve());
      setTimeout(() => {
        try {
          server.closeAllConnections?.();
        } catch {
          // ignore
        }
        resolve();
      }, 300);
    });
  }

  async handle(req, res) {
    const url = new URL(req.url, 'http://localhost');
    const pathname = decodeURIComponent(url.pathname);
    const clientIp = normalizeIp(req.socket.remoteAddress);
    const settings = this.settings.get();

    const passed = await this.guardAuth(req, res, url, pathname, settings);
    if (!passed) return;

    if (pathname.startsWith('/api/')) {
      await this.handleApi(req, res, url, pathname, clientIp, settings);
      return;
    }
    await this.serveStatic(res, pathname);
  }

  /* ---------- 访问码校验 ---------- */
  authCookie(code) {
    return `ls_auth=${hashCode(code)}; Path=/; Max-Age=86400; HttpOnly; SameSite=Lax`;
  }

  async guardAuth(req, res, url, pathname, settings) {
    const code = settings.accessCode || '';
    if (!code) return true;

    // 二维码 / 复制链接里带 code，校验通过后写入 Cookie 并跳转到干净地址
    const queryCode = url.searchParams.get('code');
    if (queryCode && req.method === 'GET') {
      if (queryCode === code) {
        const clean = new URL(url.toString());
        clean.searchParams.delete('code');
        const location = clean.pathname + (clean.search || '');
        res.writeHead(302, { 'Set-Cookie': this.authCookie(code), Location: location });
        res.end();
        return false;
      }
      res.writeHead(302, { Location: '/login?error=1' });
      res.end();
      return false;
    }

    if (parseCookies(req).ls_auth === hashCode(code)) return true;

    if (pathname === '/api/auth' && req.method === 'POST') {
      await this.handleAuthSubmit(req, res, code);
      return false;
    }

    if (pathname.startsWith('/api/')) {
      this.sendJson(res, { ok: false, needAuth: true, message: '需要访问码' }, 401);
      return false;
    }

    await this.serveFile(res, path.join(this.webDir, 'login.html'));
    return false;
  }

  async handleAuthSubmit(req, res, code) {
    const body = await this.readBody(req, 4 * 1024);
    let input = '';
    try {
      input = JSON.parse(body).code || '';
    } catch {
      input = '';
    }
    if (String(input).trim() === code) {
      res.writeHead(200, { 'Content-Type': MIME.json, 'Set-Cookie': this.authCookie(code) });
      res.end(JSON.stringify({ ok: true }));
      return;
    }
    this.sendJson(res, { ok: false, message: '访问码不正确' }, 403);
  }

  /* ---------- 状态与实时推送 ---------- */
  buildPublicPayload() {
    const settings = this.settings.get();
    return {
      ok: true,
      host: os.hostname(),
      items: this.store.listPublic('share'),
      permissions: {
        upload: Boolean(settings.allowUpload),
        text: Boolean(settings.allowText),
        needCode: Boolean(settings.accessCode)
      },
      stats: this.stats,
      maxUploadMB: Number(settings.maxUploadMB) || 0
    };
  }

  broadcastRaw(chunk) {
    for (const res of this.clients) {
      try {
        res.write(chunk);
      } catch {
        this.clients.delete(res);
      }
    }
  }

  broadcast(event, data) {
    this.broadcastRaw(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  }

  broadcastState() {
    this.broadcast('state', this.buildPublicPayload());
  }

  /* ---------- 路由 ---------- */
  async handleApi(req, res, url, pathname, clientIp, settings) {
    if (pathname === '/api/state' && req.method === 'GET') {
      this.sendJson(res, this.buildPublicPayload());
      return;
    }

    // SSE 实时推送
    if (pathname === '/api/events' && req.method === 'GET') {
      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no'
      });
      res.write(': connected\n\n');
      res.write(`event: state\ndata: ${JSON.stringify(this.buildPublicPayload())}\n\n`);
      this.clients.add(res);
      req.on('close', () => this.clients.delete(res));
      return;
    }

    if (pathname === '/api/browse' && req.method === 'GET') {
      await this.handleBrowse(req, res, url);
      return;
    }

    if (pathname === '/api/download' && (req.method === 'GET' || req.method === 'HEAD')) {
      await this.handleDownload(req, res, url);
      return;
    }

    if (pathname === '/api/upload' && req.method === 'POST') {
      await this.handleUpload(req, res, url, clientIp, settings);
      return;
    }

    if (pathname === '/api/text' && req.method === 'POST') {
      if (!settings.allowText) {
        this.sendJson(res, { ok: false, message: '对方已关闭文字接收' }, 403);
        return;
      }
      const body = await this.readBody(req, 64 * 1024);
      let text = '';
      try {
        text = JSON.parse(body).text || '';
      } catch {
        text = body;
      }
      const item = this.store.addText(text, clientIp, SCOPE_INBOX);
      if (!item) {
        this.sendJson(res, { ok: false, message: '内容为空' }, 400);
        return;
      }
      this.stats.textReceived += 1;
      this.emit('changed', { type: 'text', item });
      this.broadcastState();
      this.sendJson(res, { ok: true, id: item.id });
      return;
    }

    this.sendJson(res, { ok: false, message: '接口不存在' }, 404);
  }

  async handleBrowse(req, res, url) {
    const item = this.store.find(url.searchParams.get('id'));
    if (!item || item.kind !== 'dir') {
      this.sendJson(res, { ok: false, message: '文件夹不存在' }, 404);
      return;
    }
    const dirPath = resolveInside(item.path, url.searchParams.get('sub') || '');
    if (!dirPath) {
      this.sendJson(res, { ok: false, message: '非法路径' }, 400);
      return;
    }
    try {
      const dirents = await fsp.readdir(dirPath, { withFileTypes: true });
      const entries = [];
      for (const dirent of dirents) {
        const full = path.join(dirPath, dirent.name);
        let stat;
        try {
          stat = await fsp.stat(full);
        } catch {
          continue;
        }
        entries.push({
          name: dirent.name,
          isDir: stat.isDirectory(),
          size: stat.isDirectory() ? 0 : stat.size,
          mtime: stat.mtimeMs,
          sub: path.relative(item.path, full).split(path.sep).join('/')
        });
      }
      entries.sort((a, b) => {
        if (a.isDir !== b.isDir) return a.isDir ? -1 : 1;
        return a.name.localeCompare(b.name, 'zh-CN');
      });
      this.sendJson(res, { ok: true, root: item.name, entries });
    } catch {
      this.sendJson(res, { ok: false, message: '无法读取文件夹' }, 500);
    }
  }

  /* ---------- 下载（支持 Range 与文件夹打包） ---------- */
  async handleDownload(req, res, url) {
    const item = this.store.find(url.searchParams.get('id'));
    if (!item || item.kind === 'text') {
      this.sendJson(res, { ok: false, message: '文件不存在' }, 404);
      return;
    }
    const target = item.kind === 'dir'
      ? resolveInside(item.path, url.searchParams.get('sub') || '')
      : item.path;
    if (!target) {
      this.sendJson(res, { ok: false, message: '非法路径' }, 400);
      return;
    }
    let stat;
    try {
      stat = await fsp.stat(target);
    } catch {
      this.sendJson(res, { ok: false, message: '文件已被移动或删除' }, 404);
      return;
    }

    if (stat.isDirectory()) {
      if (url.searchParams.get('zip') === '1') {
        this.streamZip(res, target, item.name);
        return;
      }
      this.sendJson(res, { ok: false, message: '请先进入文件夹' }, 400);
      return;
    }

    const ext = path.extname(target).slice(1).toLowerCase();
    const inline = url.searchParams.get('inline') === '1' && INLINE_SAFE.has(ext);
    const encoded = encodeURIComponent(path.basename(target));
    const total = stat.size;

    // 解析 Range，实现断点续传与音视频拖动
    let start = 0;
    let end = total - 1;
    let status = 200;
    const rangeHeader = req.headers.range;
    if (rangeHeader) {
      const match = /^bytes=(\d*)-(\d*)$/.exec(rangeHeader.trim());
      if (match) {
        if (match[1] === '' && match[2] !== '') {
          const suffix = Number(match[2]);
          start = Math.max(0, total - suffix);
        } else if (match[1] !== '') {
          start = Number(match[1]);
          if (match[2] !== '') end = Math.min(Number(match[2]), total - 1);
        }
        if (start > end || start >= total) {
          res.writeHead(416, { 'Content-Range': `bytes */${total}`, 'Accept-Ranges': 'bytes' });
          res.end();
          return;
        }
        status = 206;
      }
    }

    const headers = {
      'Content-Type': mimeOf(target),
      'Content-Length': end - start + 1,
      'Accept-Ranges': 'bytes',
      'Content-Disposition': `${inline ? 'inline' : 'attachment'}; filename="file"; filename*=UTF-8''${encoded}`,
      'Cache-Control': 'no-cache'
    };
    if (status === 206) headers['Content-Range'] = `bytes ${start}-${end}/${total}`;

    res.writeHead(status, headers);
    if (req.method === 'HEAD') {
      res.end();
      return;
    }

    this.stats.downloaded += 1;
    const stream = fs.createReadStream(target, { start, end });
    stream.on('error', () => res.destroy());
    res.on('close', () => stream.destroy());
    stream.pipe(res);
  }

  // 文件夹打包为 zip 流式输出，不落盘
  streamZip(res, dirPath, name) {
    const archive = createZipArchive({ zlib: { level: 6 } });
    res.writeHead(200, {
      'Content-Type': 'application/zip',
      'Content-Disposition': `attachment; filename="download.zip"; filename*=UTF-8''${encodeURIComponent(name)}.zip`,
      'Cache-Control': 'no-cache'
    });
    this.stats.downloaded += 1;
    archive.on('warning', () => {});
    archive.on('error', () => {
      if (!res.writableEnded) res.destroy();
    });
    res.on('close', () => {
      if (!res.writableEnded) archive.abort();
    });
    archive.pipe(res);
    archive.directory(dirPath, false);
    archive.finalize();
  }

  /* ---------- 上传（限速、限额、保留名、进度） ---------- */
  async handleUpload(req, res, url, clientIp, settings) {
    if (!settings.allowUpload) {
      this.sendJson(res, { ok: false, message: '对方已关闭文件接收' }, 403);
      req.resume();
      return;
    }

    // 每个 IP 10 秒内最多 120 次上传请求（手机多选几十张照片时会连续请求）
    const now = Date.now();
    const win = this.uploadWindow.get(clientIp);
    if (!win || now > win.resetAt) {
      this.uploadWindow.set(clientIp, { count: 1, resetAt: now + 10000 });
    } else {
      win.count += 1;
      if (win.count > 120) {
        this.sendJson(res, { ok: false, message: '操作过于频繁，请稍后再试' }, 429);
        req.resume();
        return;
      }
    }

    const fileName = sanitizeName(url.searchParams.get('name'));
    const limitMB = Number(settings.maxUploadMB) || 0;
    const limitBytes = limitMB > 0 ? limitMB * 1024 * 1024 : 0;
    const total = Number(req.headers['content-length'] || 0);
    if (limitBytes && total > limitBytes) {
      this.sendJson(res, { ok: false, message: `超过单文件上限 ${limitMB} MB` }, 413);
      req.resume();
      return;
    }

    const receiveDir = settings.receiveDir || path.join(os.homedir(), 'Downloads');
    try {
      await fsp.mkdir(receiveDir, { recursive: true });
    } catch {
      this.sendJson(res, { ok: false, message: '接收目录不可写' }, 500);
      req.resume();
      return;
    }

    const savePath = await uniquePath(receiveDir, fileName);
    const tempPath = `${savePath}.part`;
    const uploadId = crypto.randomUUID();
    let received = 0;
    let lastEmit = 0;
    let aborted = false;

    const emitProgress = (done) => {
      this.emit('progress', {
        id: uploadId,
        name: fileName,
        received,
        total: total || 0,
        source: clientIp,
        done
      });
    };
    emitProgress(false);

    try {
      await new Promise((resolve, reject) => {
        const writeStream = fs.createWriteStream(tempPath);
        req.on('data', (chunk) => {
          received += chunk.length;
          if (limitBytes && received > limitBytes) {
            aborted = true;
            reject(new Error('size limit'));
            req.destroy();
            return;
          }
          const stamp = Date.now();
          if (stamp - lastEmit > 250) {
            lastEmit = stamp;
            emitProgress(false);
          }
        });
        req.on('error', reject);
        writeStream.on('error', reject);
        writeStream.on('finish', resolve);
        req.pipe(writeStream);
      });
      await fsp.rename(tempPath, savePath);
    } catch {
      await fsp.rm(tempPath, { force: true }).catch(() => {});
      emitProgress(true);
      if (!res.writableEnded && !aborted) {
        this.sendJson(res, { ok: false, message: '文件写入失败' }, 500);
      }
      return;
    }

    const item = this.store.addPaths([savePath], clientIp, SCOPE_INBOX)[0];
    this.stats.uploaded += 1;
    emitProgress(true);
    if (item) this.emit('changed', { type: 'upload', item });
    this.broadcastState();
    this.sendJson(res, { ok: true, name: path.basename(savePath), size: received });
  }

  readBody(req, limit) {
    return new Promise((resolve, reject) => {
      let size = 0;
      const chunks = [];
      req.on('data', (chunk) => {
        size += chunk.length;
        if (size > limit) {
          reject(new Error('body too large'));
          req.destroy();
          return;
        }
        chunks.push(chunk);
      });
      req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
      req.on('error', reject);
    });
  }

  async serveFile(res, target) {
    try {
      const content = await fsp.readFile(target);
      res.writeHead(200, { 'Content-Type': mimeOf(target), 'Cache-Control': 'no-cache' });
      res.end(content);
    } catch {
      res.writeHead(404, { 'Content-Type': MIME.html });
      res.end('<h1>404 Not Found</h1>');
    }
  }

  async serveStatic(res, pathname) {
    const relative = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
    const target = resolveInside(this.webDir, relative);
    if (!target) {
      this.sendJson(res, { ok: false, message: '非法路径' }, 400);
      return;
    }
    await this.serveFile(res, target);
  }

  sendJson(res, data, status = 200) {
    if (res.writableEnded) return;
    res.writeHead(status, { 'Content-Type': MIME.json, 'Cache-Control': 'no-cache' });
    res.end(JSON.stringify(data));
  }
}

module.exports = { LanServer };
