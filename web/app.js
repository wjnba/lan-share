/* 网页端：文件浏览 / 下载 / 上传 / 发送文字（SSE 实时同步） */
const ICONS = {
  download: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M12 4v11M7.5 10.5 12 15l4.5-4.5"/><path d="M5 18h14"/></svg>',
  folder: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M3 7a2 2 0 0 1 2-2h4l2 2.5h8a2 2 0 0 1 2 2V18a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/></svg>',
  zip: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M6 3h9l4 4v14a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1Z"/><path d="M10 3v6M12 9v2M10 11v2M12 13v2M10 15v2"/><rect x="9" y="17" width="4" height="4" rx="1"/></svg>',
  view: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z"/><circle cx="12" cy="12" r="2.8"/></svg>'
};

const els = {
  hostName: document.getElementById('hostName'),
  fileCount: document.getElementById('fileCount'),
  fileList: document.getElementById('fileList'),
  emptyTip: document.getElementById('emptyTip'),
  searchInput: document.getElementById('searchInput'),
  breadcrumb: document.getElementById('breadcrumb'),
  uploadPanel: document.getElementById('uploadPanel'),
  textPanel: document.getElementById('textPanel'),
  dropArea: document.getElementById('dropArea'),
  dropTip: document.getElementById('dropTip'),
  fileInput: document.getElementById('fileInput'),
  uploadList: document.getElementById('uploadList'),
  textInput: document.getElementById('textInput'),
  sendTextBtn: document.getElementById('sendTextBtn'),
  statInfo: document.getElementById('statInfo'),
  toastWrap: document.getElementById('toastWrap'),
  onlineBadge: document.getElementById('onlineBadge')
};

let items = [];
let keyword = '';
let browse = null; // { id, name, sub, trail: [{sub,name}] }
let uploading = false;
let maxUploadMB = 0;
let hostName = '';

function formatSize(bytes) {
  if (!bytes) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const index = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const value = bytes / 1024 ** index;
  return `${value >= 100 || index === 0 ? Math.round(value) : value.toFixed(1)} ${units[index]}`;
}

function formatTime(ms) {
  if (!ms) return '--';
  const date = new Date(ms);
  const pad = (num) => String(num).padStart(2, '0');
  return `${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function toast(message, type = '') {
  const node = document.createElement('div');
  node.className = `toast ${type}`;
  node.textContent = message;
  els.toastWrap.appendChild(node);
  setTimeout(() => {
    node.style.transition = 'opacity .2s';
    node.style.opacity = '0';
    setTimeout(() => node.remove(), 200);
  }, 2000);
}

function downloadUrl(itemId, sub, zip) {
  const params = new URLSearchParams({ id: itemId });
  if (sub) params.set('sub', sub);
  if (zip) params.set('zip', '1');
  return `/api/download?${params.toString()}`;
}

/* ---------- 渲染 ---------- */
function makeAction(icon, label, onClick) {
  const btn = document.createElement('button');
  btn.className = 'btn';
  btn.innerHTML = `${icon}<span>${label}</span>`;
  if (onClick) btn.addEventListener('click', onClick);
  return btn;
}

function createRow(config) {
  const row = document.createElement('div');
  row.className = 'file-row';
  if (config.item && config.item.id) row.dataset.itemId = config.item.id;

  const badge = document.createElement('div');
  badge.className = 'badge';
  if (config.isDir) {
    badge.classList.add('dir');
    badge.innerHTML = ICONS.folder;
  } else if (config.kind === 'text') {
    badge.classList.add('text');
    badge.textContent = 'TXT';
  } else {
    const ext = (config.name.split('.').pop() || '').toUpperCase();
    badge.textContent = ext.length <= 5 ? ext : 'FILE';
  }

  const main = document.createElement('div');
  main.className = 'file-main';
  const name = document.createElement('div');
  name.className = 'file-name';
  name.textContent = config.name;
  name.title = config.name;
  const meta = document.createElement('div');
  meta.className = 'file-meta';
  const metaText = config.isDir
    ? '文件夹'
    : config.kind === 'text'
      ? `${formatSize(config.size)} · 文本消息`
      : formatSize(config.size);
  meta.textContent = `${metaText} · ${formatTime(config.mtime)}`;
  main.append(name, meta);

  const actions = document.createElement('div');
  actions.className = 'file-actions';

  if (config.isDir) {
    actions.appendChild(makeAction(ICONS.folder, '打开', () => openDir(config)));
    const zipBtn = document.createElement('a');
    zipBtn.className = 'btn';
    zipBtn.href = downloadUrl(config.item.id, config.sub, true);
    zipBtn.innerHTML = `${ICONS.zip}<span>打包</span>`;
    actions.appendChild(zipBtn);
  } else if (config.kind === 'text') {
    actions.appendChild(makeAction(ICONS.view, '查看', () => showText(config.text, config.name)));
  } else {
    const link = document.createElement('a');
    link.className = 'btn';
    link.href = downloadUrl(config.item.id, config.sub, false);
    link.innerHTML = `${ICONS.download}<span>下载</span>`;
    actions.appendChild(link);
  }

  row.append(badge, main, actions);
  return row;
}

function renderList() {
  els.fileList.innerHTML = '';
  let list = items;

  if (!browse) {
    if (keyword) {
      const key = keyword.toLowerCase();
      list = items.filter((item) => item.name.toLowerCase().includes(key));
    }
    list = list.slice().sort((a, b) => (b.createdAt || b.mtime) - (a.createdAt || a.mtime));
  }

  const fragment = document.createDocumentFragment();
  list.forEach((item) => {
    if (browse) {
      fragment.appendChild(createRow({
        name: item.name,
        isDir: item.isDir,
        kind: 'file',
        size: item.size,
        mtime: item.mtime,
        item: { id: browse.id },
        sub: item.sub,
        text: undefined
      }));
    } else {
      fragment.appendChild(createRow({
        name: item.name,
        isDir: item.kind === 'dir',
        kind: item.kind,
        size: item.size,
        mtime: item.mtime,
        item,
        sub: '',
        text: item.text
      }));
    }
  });
  els.fileList.appendChild(fragment);

  const isEmpty = list.length === 0;
  els.emptyTip.hidden = !isEmpty;
  if (isEmpty) {
    els.emptyTip.textContent = keyword && !browse
      ? `没有找到包含“${keyword}”的文件`
      : browse
        ? '这个文件夹是空的'
        : '对方还没有共享任何文件';
  }

  els.fileCount.textContent = String(browse ? list.length : items.length);
  renderBreadcrumb();
}

function renderBreadcrumb() {
  if (!browse) {
    els.breadcrumb.hidden = true;
    els.breadcrumb.innerHTML = '';
    return;
  }
  els.breadcrumb.hidden = false;
  els.breadcrumb.innerHTML = '';

  const makeBtn = (label, onClick) => {
    const btn = document.createElement('button');
    btn.textContent = label;
    btn.addEventListener('click', onClick);
    return btn;
  };

  els.breadcrumb.appendChild(makeBtn(browse.name, () => exitFolder()));
  browse.trail.forEach((node, index) => {
    const sep = document.createElement('span');
    sep.className = 'sep';
    sep.textContent = '/';
    els.breadcrumb.appendChild(sep);
    if (index === browse.trail.length - 1) {
      const current = document.createElement('span');
      current.textContent = node.name;
      els.breadcrumb.appendChild(current);
    } else {
      els.breadcrumb.appendChild(makeBtn(node.name, () => {
        browse.trail = browse.trail.slice(0, index + 1);
        browse.sub = node.sub;
        loadFolder();
      }));
    }
  });
}

function openDir(config) {
  const sub = config.sub || '';
  if (!browse) {
    browse = {
      id: config.item.id,
      name: config.name,
      sub,
      trail: [{ name: config.name, sub }]
    };
  } else {
    browse.sub = sub;
    browse.trail.push({ name: config.name, sub });
  }
  loadFolder();
}

function exitFolder() {
  browse = null;
  renderList();
}

async function loadFolder() {
  const params = new URLSearchParams({ id: browse.id });
  if (browse.sub) params.set('sub', browse.sub);
  const res = await fetch(`/api/browse?${params.toString()}`);
  if (res.status === 401) {
    location.replace('/login');
    return;
  }
  const data = await res.json();
  if (!data.ok) {
    toast(data.message || '打开文件夹失败', 'error');
    return;
  }
  els.fileList.innerHTML = '';
  const fragment = document.createDocumentFragment();
  data.entries.forEach((entry) => {
    fragment.appendChild(createRow({
      name: entry.name,
      isDir: entry.isDir,
      kind: 'file',
      size: entry.size,
      mtime: entry.mtime,
      item: { id: browse.id },
      sub: entry.sub,
      text: undefined
    }));
  });
  els.fileList.appendChild(fragment);
  els.emptyTip.hidden = data.entries.length > 0;
  if (!data.entries.length) els.emptyTip.textContent = '这个文件夹是空的';
  els.fileCount.textContent = String(data.entries.length);
  renderBreadcrumb();
}

/* ---------- 文本查看 ---------- */
function showText(text, title) {
  let overlay = document.querySelector('.text-view');
  if (!overlay) {
    overlay = document.createElement('div');
    overlay.className = 'text-view';
    overlay.innerHTML = `
      <div class="text-card">
        <h3></h3>
        <pre></pre>
        <div class="actions">
          <button class="btn" data-act="copy">复制</button>
          <button class="btn primary" data-act="close">关闭</button>
        </div>
      </div>`;
    overlay.addEventListener('click', (event) => {
      if (event.target === overlay || event.target.dataset.act === 'close') overlay.hidden = true;
      if (event.target.dataset.act === 'copy') {
        navigator.clipboard.writeText(overlay.querySelector('pre').textContent).then(
          () => toast('已复制', 'success'),
          () => toast('复制失败，请手动选择', 'error')
        );
      }
    });
    document.body.appendChild(overlay);
  }
  overlay.querySelector('h3').textContent = title || '文本内容';
  overlay.querySelector('pre').textContent = text || '';
  overlay.hidden = false;
}

/* ---------- 上传 ---------- */
function uploadFile(file) {
  return new Promise((resolve) => {
    const row = document.createElement('div');
    row.className = 'upload-item';
    const line = document.createElement('div');
    line.className = 'line';
    const label = document.createElement('span');
    label.textContent = `${file.name} · ${formatSize(file.size)}`;
    const percent = document.createElement('span');
    percent.textContent = '0%';
    line.append(label, percent);
    const bar = document.createElement('div');
    bar.className = 'bar';
    const fill = document.createElement('i');
    bar.appendChild(fill);
    row.append(line, bar);
    els.uploadList.prepend(row);

    const xhr = new XMLHttpRequest();
    xhr.open('POST', `/api/upload?name=${encodeURIComponent(file.name)}`);
    xhr.upload.onprogress = (event) => {
      if (!event.lengthComputable) return;
      const value = Math.round((event.loaded / event.total) * 100);
      fill.style.width = `${value}%`;
      percent.textContent = `${value}%`;
    };
    xhr.onload = () => {
      let data = {};
      try {
        data = JSON.parse(xhr.responseText);
      } catch {
        data = {};
      }
      if (xhr.status === 200 && data.ok) {
        row.classList.add('done');
        percent.textContent = '已发送';
        fill.style.width = '100%';
        toast(`已发送：${file.name}`, 'success');
      } else if (xhr.status === 401) {
        location.replace('/login');
      } else {
        row.classList.add('error');
        percent.textContent = data.message || '发送失败';
        toast(data.message || `${file.name} 发送失败`, 'error');
      }
      resolve();
    };
    xhr.onerror = () => {
      row.classList.add('error');
      percent.textContent = '网络错误';
      resolve();
    };
    xhr.send(file);
  });
}

// 上传队列：多选或上传中再次选择时排队执行，避免文件被静默丢弃
const uploadQueue = [];

async function enqueueFiles(fileList) {
  const files = Array.from(fileList || []);
  if (!files.length) return;
  if (maxUploadMB > 0) {
    const oversize = files.find((file) => file.size > maxUploadMB * 1024 * 1024);
    if (oversize) {
      toast(`${oversize.name} 超过单文件上限 ${maxUploadMB} MB`, 'error');
      return;
    }
  }

  uploadQueue.push(...files);
  if (uploading) {
    toast(`已加入队列，前面还有 ${uploadQueue.length} 个文件`, '');
    return;
  }

  uploading = true;
  try {
    while (uploadQueue.length) {
      await uploadFile(uploadQueue.shift());
    }
  } finally {
    uploading = false;
  }
}

/* ---------- 数据加载 ---------- */
function applyPayload(data) {
  hostName = data.host || hostName;
  els.hostName.textContent = hostName || '未知设备';
  document.title = `${hostName || '局域网'} · 文件共享`;
  els.onlineBadge.style.opacity = '1';

  els.uploadPanel.hidden = !data.permissions.upload;
  els.textPanel.hidden = !data.permissions.text;
  maxUploadMB = Number(data.maxUploadMB) || 0;
  if (els.dropTip) {
    els.dropTip.textContent = maxUploadMB > 0
      ? `点击选择文件，或拖拽到此处（单个 ≤ ${maxUploadMB} MB）`
      : '点击选择文件，或拖拽到此处';
  }
  els.statInfo.textContent = `已提供 ${data.items.length} 项共享 · 已接收 ${data.stats.uploaded} 个文件`;

  items = data.items || [];
  if (!browse) renderList();
  applyHashHighlight();
}

async function loadState() {
  try {
    const res = await fetch('/api/state', { cache: 'no-store' });
    if (res.status === 401) {
      location.replace('/login');
      return;
    }
    applyPayload(await res.json());
  } catch {
    els.onlineBadge.style.opacity = '0.45';
    els.hostName.textContent = '连接已断开';
  }
}

// SSE 实时推送，断线后自动重连
let eventSource = null;

function connectEvents() {
  if (eventSource) eventSource.close();
  eventSource = new EventSource('/api/events');
  eventSource.addEventListener('state', (event) => {
    try {
      applyPayload(JSON.parse(event.data));
    } catch {
      // 忽略异常数据
    }
  });
  eventSource.onerror = () => {
    eventSource.close();
    eventSource = null;
    setTimeout(() => {
      loadState();
      connectEvents();
    }, 4000);
  };
}

// 通过 #item= 定位到桌面上复制的分享链接
function applyHashHighlight() {
  const match = location.hash.match(/item=([\w-]+)/);
  if (!match || browse) return;
  const target = els.fileList.querySelector(`[data-item-id="${match[1]}"]`);
  if (target) {
    target.classList.add('highlight');
    target.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }
}

/* ---------- 事件绑定 ---------- */
els.searchInput.addEventListener('input', () => {
  keyword = els.searchInput.value.trim();
  if (browse) exitFolder();
  renderList();
});

// drop-area 本身是 label，点击会原生打开文件选择；这里只清空旧值，
// 既避免手动 click 导致弹出两次选择框，也保证重复选择同一文件仍能触发 change
els.dropArea.addEventListener('click', () => {
  els.fileInput.value = '';
});

els.fileInput.addEventListener('change', () => {
  const files = Array.from(els.fileInput.files || []);
  els.fileInput.value = '';
  enqueueFiles(files);
});

['dragenter', 'dragover'].forEach((name) => {
  els.dropArea.addEventListener(name, (event) => {
    event.preventDefault();
    els.dropArea.classList.add('dragover');
  });
});

['dragleave', 'drop'].forEach((name) => {
  els.dropArea.addEventListener(name, (event) => {
    event.preventDefault();
    els.dropArea.classList.remove('dragover');
  });
});

els.dropArea.addEventListener('drop', (event) => {
  enqueueFiles(event.dataTransfer?.files);
});

document.addEventListener('dragover', (event) => event.preventDefault());
document.addEventListener('drop', (event) => {
  if (els.dropArea.contains(event.target)) return;
  event.preventDefault();
  if (!els.uploadPanel.hidden) enqueueFiles(event.dataTransfer?.files);
});

els.sendTextBtn.addEventListener('click', async () => {
  const text = els.textInput.value.trim();
  if (!text) {
    toast('请输入要发送的文字', 'error');
    return;
  }
  els.sendTextBtn.disabled = true;
  try {
    const res = await fetch('/api/text', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text })
    });
    if (res.status === 401) {
      location.replace('/login');
      return;
    }
    const data = await res.json();
    if (data.ok) {
      els.textInput.value = '';
      toast('文字已发送', 'success');
    } else {
      toast(data.message || '发送失败', 'error');
    }
  } catch {
    toast('网络异常，发送失败', 'error');
  } finally {
    els.sendTextBtn.disabled = false;
  }
});

window.addEventListener('hashchange', applyHashHighlight);

loadState().then(connectEvents);
