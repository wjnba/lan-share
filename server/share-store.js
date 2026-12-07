const fs = require('node:fs');
const path = require('node:path');

const KIND_FILE = 'file';
const KIND_DIR = 'dir';
const KIND_TEXT = 'text';
const SCOPE_SHARE = 'share';
const SCOPE_INBOX = 'inbox';

let seq = 0;
function createId() {
  seq += 1;
  return `${Date.now().toString(36)}${seq.toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

function extOf(name) {
  const ext = path.extname(name).replace('.', '').slice(0, 6);
  return ext ? ext.toUpperCase() : '';
}

/**
 * 共享条目仓库：负责条目的增删查与持久化
 * scope=share 的内容对局域网可见，scope=inbox 表示他人发来的内容（仅本机可见）
 */
class ShareStore {
  constructor(userDataDir) {
    this.file = path.join(userDataDir, 'shares.json');
    this.items = [];
    this.load();
  }

  load() {
    try {
      const raw = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      const list = Array.isArray(raw) ? raw : [];
      this.items = list
        .map((item) => ({ ...item, scope: item.scope || SCOPE_SHARE }))
        .filter((item) => {
          if (item.kind === KIND_TEXT) return true;
          return item.path && fs.existsSync(item.path);
        });
    } catch {
      this.items = [];
    }
  }

  save() {
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      fs.writeFileSync(this.file, JSON.stringify(this.items, null, 2), 'utf8');
    } catch {
      // 持久化失败不影响主流程
    }
  }

  list(scope) {
    return scope ? this.items.filter((item) => item.scope === scope) : this.items;
  }

  // 输出给界面的字段，隐藏真实磁盘路径，并标记文件是否仍然存在
  serialize(item) {
    const exists = item.kind === KIND_TEXT ? true : Boolean(item.path && fs.existsSync(item.path));
    return {
      id: item.id,
      kind: item.kind,
      name: item.name,
      size: item.size,
      mtime: item.mtime,
      source: item.source,
      ext: item.ext,
      createdAt: item.createdAt,
      scope: item.scope,
      exists,
      text: item.kind === KIND_TEXT ? item.text : undefined
    };
  }

  listPublic(scope = SCOPE_SHARE) {
    return this.list(scope).map((item) => this.serialize(item));
  }

  find(id) {
    return this.items.find((item) => item.id === id) || null;
  }

  addPaths(filePaths, source = 'local', scope = SCOPE_SHARE) {
    const added = [];
    const seen = new Set(this.items.map((item) => item.path));
    for (const filePath of filePaths) {
      let stat;
      try {
        stat = fs.statSync(filePath);
      } catch {
        continue;
      }
      if (scope === SCOPE_SHARE && seen.has(filePath)) continue;
      if (scope === SCOPE_SHARE) seen.add(filePath);
      const isDir = stat.isDirectory();
      const item = {
        id: createId(),
        kind: isDir ? KIND_DIR : KIND_FILE,
        name: path.basename(filePath),
        path: filePath,
        size: isDir ? 0 : stat.size,
        mtime: stat.mtimeMs,
        source,
        scope,
        ext: isDir ? 'DIR' : extOf(filePath),
        createdAt: Date.now()
      };
      this.items.unshift(item);
      added.push(item);
    }
    this.save();
    return added;
  }

  addText(text, source = 'local', scope = SCOPE_SHARE) {
    const content = String(text || '').slice(0, 20000);
    if (!content.trim()) return null;
    const item = {
      id: createId(),
      kind: KIND_TEXT,
      name: content.trim().split('\n')[0].slice(0, 40) || '文本消息',
      text: content,
      size: Buffer.byteLength(content, 'utf8'),
      mtime: Date.now(),
      source,
      scope,
      ext: 'TXT',
      createdAt: Date.now()
    };
    this.items.unshift(item);
    this.save();
    return item;
  }

  // 把接收到的内容转为正式共享
  promote(id) {
    const item = this.find(id);
    if (!item || item.scope === SCOPE_SHARE) return null;
    item.scope = SCOPE_SHARE;
    this.save();
    return item;
  }

  remove(id) {
    const index = this.items.findIndex((item) => item.id === id);
    if (index === -1) return false;
    this.items.splice(index, 1);
    this.save();
    return true;
  }

  clear(scope) {
    this.items = scope ? this.items.filter((item) => item.scope !== scope) : [];
    this.save();
  }
}

module.exports = { ShareStore, KIND_FILE, KIND_DIR, KIND_TEXT, SCOPE_SHARE, SCOPE_INBOX };
