/* 渲染层：状态管理 + 列表渲染 + 交互 */
(() => {
const api = window.api;

const ICONS = {
  qr: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><rect x="3" y="3" width="6" height="6" rx="1"/><rect x="15" y="3" width="6" height="6" rx="1"/><rect x="3" y="15" width="6" height="6" rx="1"/><path d="M15 15h2v2h-2zm4 0h2v2h-2zm0 4h2v2h-2zm-4 2h2v2h-2z"/></svg>',
  link: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7"/><path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7L12 19"/></svg>',
  folder: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M3 7a2 2 0 0 1 2-2h4l2 2.5h8a2 2 0 0 1 2 2V18a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/></svg>',
  more: '<svg viewBox="0 0 24 24" fill="currentColor"><circle cx="5" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="19" cy="12" r="1.6"/></svg>',
  eye: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z"/><circle cx="12" cy="12" r="2.8"/></svg>',
  share: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M12 16V4M7.5 8.5 12 4l4.5 4.5"/><path d="M4 15v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3"/></svg>',
  trash: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M4 7h16M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12"/><path d="M10 11v6M14 11v6"/></svg>',
  copy: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M15 5.5A2.5 2.5 0 0 0 12.5 3H6a3 3 0 0 0-3 3v6.5A2.5 2.5 0 0 0 5.5 15"/></svg>'
};

const els = {
  statusPill: document.getElementById('statusPill'),
  toggleShareBtn: document.getElementById('toggleShareBtn'),
  shareUrl: document.getElementById('shareUrl'),
  copyUrlBtn: document.getElementById('copyUrlBtn'),
  showQrBtn: document.getElementById('showQrBtn'),
  addrListBtn: document.getElementById('addrListBtn'),
  addrPop: document.getElementById('addrPop'),
  ipVersion: document.getElementById('ipVersion'),
  adapterSelect: document.getElementById('adapterSelect'),
  scopeTabs: document.getElementById('scopeTabs'),
  shareCount: document.getElementById('shareCount'),
  inboxCount: document.getElementById('inboxCount'),
  fileList: document.getElementById('fileList'),
  emptyState: document.getElementById('emptyState'),
  searchInput: document.getElementById('searchInput'),
  sortSelect: document.getElementById('sortSelect'),
  progressStrip: document.getElementById('progressStrip'),
  footDot: document.getElementById('footDot'),
  footStatus: document.getElementById('footStatus'),
  receiveInfo: document.getElementById('receiveInfo'),
  openReceiveBtn: document.getElementById('openReceiveBtn'),
  qrPopup: document.getElementById('qrPopup'),
  qrImage: document.getElementById('qrImage'),
  contextMenu: document.getElementById('contextMenu'),
  dropOverlay: document.getElementById('dropOverlay'),
  toastWrap: document.getElementById('toastWrap'),
  textModal: document.getElementById('textModal'),
  textInput: document.getElementById('textInput'),
  textSubmitBtn: document.getElementById('textSubmitBtn'),
  settingsModal: document.getElementById('settingsModal'),
  portInput: document.getElementById('portInput'),
  accessCodeInput: document.getElementById('accessCodeInput'),
  genCodeBtn: document.getElementById('genCodeBtn'),
  maxUploadInput: document.getElementById('maxUploadInput'),
  receiveDirText: document.getElementById('receiveDirText'),
  pickDirBtn: document.getElementById('pickDirBtn'),
  allowUploadInput: document.getElementById('allowUploadInput'),
  allowTextInput: document.getElementById('allowTextInput'),
  autoStartInput: document.getElementById('autoStartInput'),
  minimizeToCloseInput: document.getElementById('minimizeToCloseInput')
};

let state = null;
let keyword = '';
let sortBy = 'time';
let scope = 'share';
let selectedId = null;

/* ---------- 工具函数 ---------- */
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
  const now = new Date();
  const sameYear = date.getFullYear() === now.getFullYear();
  const head = sameYear ? '' : `${date.getFullYear()}-`;
  return `${head}${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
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
  }, 1800);
}

function withCode(baseUrl) {
  if (!baseUrl) return '';
  const code = state?.settings?.accessCode;
  return code ? `${baseUrl}/?code=${encodeURIComponent(code)}` : baseUrl;
}

// 单个条目的分享链接：先解决访问码，再带条目锚点
function itemLink(id) {
  if (!state || !state.url) return '';
  const code = state.settings.accessCode;
  const query = code ? `?code=${encodeURIComponent(code)}` : '';
  return `${state.url}/${query}${id ? `#item=${id}` : ''}`;
}

/* ---------- 列表渲染 ---------- */
function currentItems() {
  if (!state) return [];
  return scope === 'share' ? state.shares : state.inbox;
}

function visibleItems() {
  let list = currentItems().slice();
  if (keyword) {
    const key = keyword.toLowerCase();
    list = list.filter((item) => item.name.toLowerCase().includes(key));
  }
  const collator = new Intl.Collator('zh-CN', { numeric: true });
  if (sortBy === 'name') list.sort((a, b) => collator.compare(a.name, b.name));
  if (sortBy === 'size') list.sort((a, b) => b.size - a.size);
  if (sortBy === 'time') list.sort((a, b) => (b.createdAt || b.mtime) - (a.createdAt || a.mtime));
  if (sortBy === 'source') list.sort((a, b) => String(a.source).localeCompare(String(b.source)));
  return list;
}

function createRow(item) {
  const isInbox = item.scope === 'inbox';
  const row = document.createElement('div');
  row.className = 'file-row';
  row.dataset.id = item.id;
  if (item.id === selectedId) row.classList.add('selected');
  if (item.exists === false) row.classList.add('invalid');

  const badge = document.createElement('div');
  if (item.kind === 'dir') {
    badge.className = 'file-badge dir';
    badge.innerHTML = ICONS.folder;
  } else {
    badge.className = 'file-badge';
    if (item.kind === 'text') badge.classList.add('txt');
    badge.textContent = item.kind === 'text' ? 'TXT' : item.ext || 'FILE';
  }

  const main = document.createElement('div');
  main.className = 'file-main';

  const name = document.createElement('div');
  name.className = 'file-name';
  name.textContent = item.name;
  name.title = item.name;

  const meta = document.createElement('div');
  meta.className = 'file-meta';
  const sizeSpan = document.createElement('span');
  sizeSpan.textContent = item.kind === 'dir'
    ? '文件夹'
    : item.kind === 'text'
      ? `${formatSize(item.size)} 文本`
      : formatSize(item.size);
  const sep = document.createElement('span');
  sep.className = 'sep';
  const timeSpan = document.createElement('span');
  timeSpan.textContent = formatTime(item.mtime || item.createdAt);
  meta.append(sizeSpan, sep, timeSpan);

  if (item.source && item.source !== 'local') {
    const sep2 = document.createElement('span');
    sep2.className = 'sep';
    const remote = document.createElement('span');
    remote.className = 'remote';
    remote.textContent = `来自 ${item.source}`;
    meta.append(sep2, remote);
  }

  if (item.exists === false) {
    const warn = document.createElement('span');
    warn.className = 'badge-warn';
    warn.textContent = '文件已失效';
    meta.append(warn);
  }

  main.append(name, meta);

  const actions = document.createElement('div');
  actions.className = 'file-actions';

  const viewBtn = (icon, title, onClick) => {
    const btn = document.createElement('button');
    btn.className = 'icon-btn';
    btn.title = title;
    btn.innerHTML = icon;
    btn.addEventListener('click', (event) => {
      event.stopPropagation();
      onClick(event);
    });
    return btn;
  };

  if (item.kind === 'text') {
    actions.appendChild(viewBtn(ICONS.eye, '查看内容', () => openTextItem(item)));
  }

  if (isInbox) {
    actions.appendChild(viewBtn(ICONS.share, '转为共享', async () => {
      await api.promote(item.id);
      toast('已加入共享列表', 'success');
    }));
    if (item.kind !== 'text') {
      actions.appendChild(viewBtn(ICONS.folder, '打开所在位置', () => api.openLocation(item.id)));
    }
    actions.appendChild(viewBtn(ICONS.trash, '删除记录', async () => {
      await api.inboxRemove(item.id);
      toast('记录已删除');
    }));
  } else {
    if (item.exists !== false) {
      actions.appendChild(viewBtn(ICONS.qr, '二维码', (event) => showQr(itemLink(item.id), event.currentTarget)));
      actions.appendChild(viewBtn(ICONS.link, '复制链接', () => {
        api.copy(itemLink(item.id));
        toast('链接已复制', 'success');
      }));
      if (item.kind !== 'text') {
        actions.appendChild(viewBtn(ICONS.folder, '打开所在位置', () => api.openLocation(item.id)));
      }
    }
    actions.appendChild(viewBtn(ICONS.more, '更多', (event) => {
      const rect = event.currentTarget.getBoundingClientRect();
      openContextMenu(item, rect.right, rect.bottom + 4);
    }));
  }

  row.append(badge, main, actions);

  row.addEventListener('click', () => {
    selectedId = item.id;
    renderList();
  });
  row.addEventListener('dblclick', () => {
    if (item.kind === 'text') openTextItem(item);
    else if (item.exists !== false) api.openLocation(item.id);
  });
  row.addEventListener('contextmenu', (event) => {
    event.preventDefault();
    selectedId = item.id;
    renderList();
    openContextMenu(item, event.clientX, event.clientY);
  });

  return row;
}

function renderList() {
  const list = visibleItems();
  els.fileList.innerHTML = '';
  const fragment = document.createDocumentFragment();
  list.forEach((item) => fragment.appendChild(createRow(item)));
  els.fileList.appendChild(fragment);

  const isEmpty = list.length === 0;
  els.emptyState.hidden = !isEmpty;
  if (isEmpty) {
    const title = els.emptyState.querySelector('p');
    const desc = els.emptyState.querySelector('span');
    if (keyword) {
      title.textContent = '没有匹配的内容';
      desc.textContent = `未找到包含“${keyword}”的条目`;
    } else if (scope === 'inbox') {
      title.textContent = '还没有收到内容';
      desc.textContent = '局域网内其他人通过网页发送的文件和文字会出现在这里';
    } else {
      title.textContent = '还没有共享内容';
      desc.textContent = '点击右上角添加文件，或直接把文件拖到窗口中';
    }
  }
}

function renderProgress() {
  const list = state?.progress || [];
  els.progressStrip.hidden = list.length === 0;
  if (!list.length) {
    els.progressStrip.innerHTML = '';
    return;
  }
  els.progressStrip.innerHTML = '';
  list.forEach((item) => {
    const row = document.createElement('div');
    row.className = 'progress-item';
    const name = document.createElement('span');
    name.className = 'p-name';
    name.textContent = `${item.source} 正在上传 ${item.name}`;
    const bar = document.createElement('div');
    bar.className = 'p-bar';
    const fill = document.createElement('i');
    const percent = item.total > 0 ? Math.min(100, Math.round((item.received / item.total) * 100)) : 0;
    fill.style.width = `${percent}%`;
    bar.appendChild(fill);
    const text = document.createElement('span');
    text.textContent = item.total > 0 ? `${percent}%` : formatSize(item.received);
    row.append(name, bar, text);
    els.progressStrip.appendChild(row);
  });
}

/* ---------- 界面状态同步 ---------- */
function renderChrome() {
  if (!state) return;
  const { sharing, url, settings, addresses } = state;

  els.statusPill.classList.toggle('on', sharing);
  els.statusPill.querySelector('span').textContent = sharing ? '正在共享' : '未共享';

  els.toggleShareBtn.textContent = sharing ? '停止共享' : '开始共享';
  els.toggleShareBtn.classList.toggle('danger', sharing);

  els.shareUrl.textContent = url || '暂无可用的局域网地址';
  els.shareUrl.style.opacity = url ? '1' : '0.5';

  els.footDot.classList.toggle('on', sharing);
  els.footStatus.textContent = sharing
    ? `服务运行中 · 端口 ${state.port} · 下载 ${state.stats.downloaded} 次 · 接收 ${state.stats.uploaded} 个文件`
    : '服务未启动';

  els.receiveInfo.textContent = `接收目录：${settings.receiveDir || '--'}`;
  els.receiveInfo.title = settings.receiveDir || '';

  els.shareCount.textContent = String(state.shares.length);
  els.inboxCount.textContent = String(state.inbox.length);
  els.scopeTabs.querySelectorAll('button').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.scope === scope);
  });

  const shareOnly = els.scopeTabs.parentElement.parentElement.querySelectorAll('.share-only');
  shareOnly.forEach((btn) => {
    btn.style.display = scope === 'share' ? '' : 'none';
  });

  els.ipVersion.querySelectorAll('button').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.ip === settings.ipVersion);
  });

  const options = addresses.filter((item) => item.family === settings.ipVersion);
  els.adapterSelect.innerHTML = '';
  if (options.length === 0) {
    const opt = document.createElement('option');
    opt.textContent = `无可用 ${settings.ipVersion} 地址`;
    opt.value = '';
    els.adapterSelect.appendChild(opt);
  } else {
    options.forEach((item) => {
      const opt = document.createElement('option');
      opt.value = item.address;
      opt.textContent = `${item.name} · ${item.address}`;
      if (item.address === state.activeAddress) opt.selected = true;
      els.adapterSelect.appendChild(opt);
    });
  }
}

function syncSettingsForm() {
  if (!state) return;
  els.portInput.value = state.settings.port;
  els.accessCodeInput.value = state.settings.accessCode || '';
  els.maxUploadInput.value = state.settings.maxUploadMB ?? 2048;
  els.receiveDirText.textContent = state.settings.receiveDir || '--';
  els.receiveDirText.title = state.settings.receiveDir || '';
  els.allowUploadInput.checked = Boolean(state.settings.allowUpload);
  els.allowTextInput.checked = Boolean(state.settings.allowText);
  els.autoStartInput.checked = Boolean(state.settings.autoStart);
  els.minimizeToCloseInput.checked = Boolean(state.settings.minimizeToClose);
}

function applyState(next) {
  const prevInbox = state ? state.inbox.length : 0;
  state = next;
  renderChrome();
  renderList();
  renderProgress();
  syncSettingsForm();

  if (prevInbox && next.inbox.length > prevInbox) {
    const latest = next.inbox[0];
    if (latest) {
      toast(`收到来自 ${latest.source} 的${latest.kind === 'text' ? '文字消息' : '文件'}`, 'success');
    }
  }
}

/* ---------- 二维码 ---------- */
let qrTimer = null;

async function showQr(text, anchor) {
  if (!text) {
    toast('请先启动共享', 'error');
    return;
  }
  const dataUrl = await api.makeQr(text);
  if (!dataUrl) return;
  els.qrImage.src = dataUrl;
  els.qrPopup.hidden = false;

  if (anchor && anchor.getBoundingClientRect) {
    const rect = anchor.getBoundingClientRect();
    const popRect = els.qrPopup.getBoundingClientRect();
    let left = rect.right - popRect.width;
    let top = rect.bottom + 8;
    if (left < 12) left = 12;
    if (left + popRect.width > window.innerWidth - 12) left = window.innerWidth - popRect.width - 12;
    if (top + popRect.height > window.innerHeight - 12) top = rect.top - popRect.height - 8;
    els.qrPopup.style.left = `${left}px`;
    els.qrPopup.style.top = `${Math.max(12, top)}px`;
  } else {
    els.qrPopup.style.left = `${(window.innerWidth - 204) / 2}px`;
    els.qrPopup.style.top = `${(window.innerHeight - 236) / 2}px`;
  }

  clearTimeout(qrTimer);
  qrTimer = setTimeout(hideQr, 4200);
}

function hideQr() {
  els.qrPopup.hidden = true;
  clearTimeout(qrTimer);
}

/* ---------- 全部地址弹层 ---------- */
function openAddrPop() {
  if (!state) return;
  els.addrPop.innerHTML = '';
  const title = document.createElement('div');
  title.className = 'pop-title';
  title.textContent = '本机可用的局域网地址（手机需与电脑同一网段）';
  els.addrPop.appendChild(title);

  const list = state.addresses.filter((item) => item.family === state.settings.ipVersion);
  if (!list.length) {
    const empty = document.createElement('div');
    empty.className = 'addr-row';
    empty.textContent = `暂无可用 ${state.settings.ipVersion} 地址`;
    els.addrPop.appendChild(empty);
  }

  list.forEach((item) => {
    const row = document.createElement('div');
    row.className = 'addr-row';

    const info = document.createElement('div');
    info.className = 'a-info';
    const nic = document.createElement('span');
    nic.className = 'a-nic';
    nic.textContent = item.name;
    const ip = document.createElement('span');
    ip.className = 'a-ip';
    const hostPart = item.family === 'IPv6' ? `[${item.address}]` : item.address;
    ip.textContent = `http://${hostPart}:${state.port}`;
    info.append(nic, ip);

    const actions = document.createElement('div');
    actions.className = 'a-actions';
    const url = ip.textContent;
    actions.appendChild((() => {
      const btn = document.createElement('button');
      btn.className = 'icon-btn';
      btn.title = '复制链接';
      btn.innerHTML = ICONS.copy;
      btn.addEventListener('click', () => {
        api.copy(withCode(url));
        toast('链接已复制', 'success');
      });
      return btn;
    })());
    actions.appendChild((() => {
      const btn = document.createElement('button');
      btn.className = 'icon-btn';
      btn.title = '二维码';
      btn.innerHTML = ICONS.qr;
      btn.addEventListener('click', () => showQr(withCode(url), btn));
      return btn;
    })());

    row.append(info, actions);
    els.addrPop.appendChild(row);
  });

  els.addrPop.hidden = false;
  const rect = els.addrListBtn.getBoundingClientRect();
  const popRect = els.addrPop.getBoundingClientRect();
  let left = Math.min(rect.right - popRect.width, window.innerWidth - popRect.width - 12);
  let top = rect.bottom + 8;
  if (top + popRect.height > window.innerHeight - 12) top = rect.top - popRect.height - 8;
  els.addrPop.style.left = `${Math.max(12, left)}px`;
  els.addrPop.style.top = `${Math.max(12, top)}px`;
}

function hideAddrPop() {
  els.addrPop.hidden = true;
}

/* ---------- 右键菜单 ---------- */
function openContextMenu(item, x, y) {
  els.contextMenu.innerHTML = '';
  const entries = [];

  if (item.kind === 'text') {
    entries.push({ label: '查看内容', icon: ICONS.eye, onClick: () => openTextItem(item) });
  } else if (item.exists !== false) {
    entries.push({ label: '打开所在位置', icon: ICONS.folder, onClick: () => api.openLocation(item.id) });
  }

  if (item.scope === 'inbox') {
    entries.push({
      label: '转为共享',
      icon: ICONS.share,
      onClick: async () => {
        await api.promote(item.id);
        toast('已加入共享列表', 'success');
      }
    });
    entries.push({
      label: '删除记录',
      icon: ICONS.trash,
      danger: true,
      onClick: async () => {
        await api.inboxRemove(item.id);
        toast('记录已删除');
      }
    });
  } else {
    if (item.exists !== false) {
      entries.push({
        label: '复制分享链接',
        icon: ICONS.link,
        onClick: () => {
          api.copy(itemLink(item.id));
          toast('链接已复制', 'success');
        }
      });
      entries.push({
        label: '显示二维码',
        icon: ICONS.qr,
        onClick: () => showQr(itemLink(item.id), els.shareUrl)
      });
    }
    entries.push({
      label: '取消分享',
      icon: ICONS.trash,
      danger: true,
      onClick: async () => {
        await api.remove(item.id);
        toast('已取消分享');
      }
    });
  }

  entries.forEach((entry) => {
    const btn = document.createElement('button');
    if (entry.danger) btn.classList.add('danger');
    btn.innerHTML = entry.icon || '';
    btn.appendChild(document.createTextNode(entry.label));
    btn.addEventListener('click', () => {
      hideContextMenu();
      entry.onClick();
    });
    els.contextMenu.appendChild(btn);
  });

  els.contextMenu.hidden = false;
  const rect = els.contextMenu.getBoundingClientRect();
  const left = Math.min(x, window.innerWidth - rect.width - 8);
  const top = Math.min(y, window.innerHeight - rect.height - 8);
  els.contextMenu.style.left = `${Math.max(8, left)}px`;
  els.contextMenu.style.top = `${Math.max(8, top)}px`;
}

function hideContextMenu() {
  els.contextMenu.hidden = true;
}

/* ---------- 文字内容 ---------- */
function openTextItem(item) {
  els.textModal.hidden = false;
  document.querySelector('#textModal h3').textContent = '文本内容';
  els.textInput.value = item.text || '';
  els.textInput.readOnly = true;
  els.textSubmitBtn.textContent = '复制内容';
  els.textSubmitBtn.dataset.mode = 'copy';
  els.textSubmitBtn.dataset.text = item.text || '';
}

function openTextCompose(prefill = '') {
  els.textModal.hidden = false;
  document.querySelector('#textModal h3').textContent = '发送文字';
  els.textInput.value = prefill;
  els.textInput.readOnly = false;
  els.textSubmitBtn.textContent = '发送';
  els.textSubmitBtn.dataset.mode = 'send';
  els.textInput.focus();
}

/* ---------- 拖拽与粘贴 ---------- */
let dragDepth = 0;

document.addEventListener('dragenter', (event) => {
  event.preventDefault();
  dragDepth += 1;
  els.dropOverlay.classList.add('show');
});

document.addEventListener('dragover', (event) => {
  event.preventDefault();
});

document.addEventListener('dragleave', (event) => {
  event.preventDefault();
  dragDepth = Math.max(0, dragDepth - 1);
  if (dragDepth === 0) els.dropOverlay.classList.remove('show');
});

document.addEventListener('drop', async (event) => {
  event.preventDefault();
  dragDepth = 0;
  els.dropOverlay.classList.remove('show');
  const files = Array.from(event.dataTransfer?.files || []);
  const paths = files.map((file) => api.getFilePath(file)).filter(Boolean);
  if (!paths.length) return;
  await api.addPaths(paths);
  toast(`已添加 ${paths.length} 项`);
});

// Ctrl+V：图片直接共享，纯文本预填到发送文字弹窗
document.addEventListener('paste', async (event) => {
  const target = event.target;
  const editable = target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable);
  if (editable) return;

  const items = Array.from(event.clipboardData?.items || []);
  const imageItem = items.find((item) => item.type.startsWith('image/'));
  if (imageItem) {
    event.preventDefault();
    const file = imageItem.getAsFile();
    if (!file) return;
    const buffer = await file.arrayBuffer();
    await api.addImage({ mime: imageItem.type, data: buffer });
    toast('图片已加入共享', 'success');
    return;
  }

  const text = event.clipboardData?.getData('text');
  if (text && text.trim()) {
    event.preventDefault();
    openTextCompose(text);
  }
});

/* ---------- 事件绑定 ---------- */
function bindEvents() {
  els.toggleShareBtn.addEventListener('click', async () => {
    try {
      const next = state.sharing ? await api.stopShare() : await api.startShare();
      applyState(next);
      toast(next.sharing ? '共享已开启' : '共享已停止', 'success');
    } catch (error) {
      toast(error?.message || '操作失败', 'error');
    }
  });

  els.copyUrlBtn.addEventListener('click', () => {
    if (!state.url) {
      toast('暂无可用地址', 'error');
      return;
    }
    api.copy(withCode(state.url));
    toast('共享地址已复制', 'success');
  });

  els.showQrBtn.addEventListener('click', (event) => {
    event.stopPropagation();
    showQr(withCode(state.url), els.showQrBtn);
  });

  els.addrListBtn.addEventListener('click', (event) => {
    event.stopPropagation();
    if (!els.addrPop.hidden) {
      hideAddrPop();
      return;
    }
    openAddrPop();
  });

  els.scopeTabs.querySelectorAll('button').forEach((btn) => {
    btn.addEventListener('click', () => {
      scope = btn.dataset.scope;
      keyword = '';
      els.searchInput.value = '';
      selectedId = null;
      renderChrome();
      renderList();
    });
  });

  els.ipVersion.querySelectorAll('button').forEach((btn) => {
    btn.addEventListener('click', async () => {
      if (btn.dataset.ip === state.settings.ipVersion) return;
      await api.updateSettings({ ipVersion: btn.dataset.ip, adapterAddress: '' });
    });
  });

  els.adapterSelect.addEventListener('change', async () => {
    const address = els.adapterSelect.value;
    if (!address) return;
    await api.updateSettings({ adapterAddress: address });
  });

  document.getElementById('addFilesBtn').addEventListener('click', () => api.addFiles());
  document.getElementById('addFolderBtn').addEventListener('click', () => api.addFolder());
  document.getElementById('addTextBtn').addEventListener('click', () => openTextCompose());

  document.getElementById('clearBtn').addEventListener('click', async () => {
    const count = currentItems().length;
    if (!count) return;
    const tip = scope === 'share'
      ? '确定清空共享列表吗？文件本身不会被删除。'
      : '确定清空接收记录吗？已接收的文件不会被删除。';
    if (!window.confirm(tip)) return;
    await (scope === 'share' ? api.clear() : api.inboxClear());
    toast('列表已清空');
  });

  document.getElementById('settingsBtn').addEventListener('click', () => {
    syncSettingsForm();
    els.settingsModal.hidden = false;
  });

  document.querySelectorAll('[data-close]').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.getElementById(btn.dataset.close).hidden = true;
    });
  });

  els.textSubmitBtn.addEventListener('click', async () => {
    if (els.textSubmitBtn.dataset.mode === 'copy') {
      api.copy(els.textSubmitBtn.dataset.text || '');
      toast('内容已复制', 'success');
      els.textModal.hidden = true;
      return;
    }
    const text = els.textInput.value.trim();
    if (!text) {
      toast('请输入内容', 'error');
      return;
    }
    await api.addText(text);
    els.textModal.hidden = true;
    toast('文字已添加到共享列表', 'success');
  });

  els.portInput.addEventListener('change', async () => {
    const port = Number(els.portInput.value);
    if (!Number.isInteger(port) || port < 1024 || port > 65535) {
      toast('端口需在 1024 - 65535 之间', 'error');
      els.portInput.value = state.settings.port;
      return;
    }
    await api.updateSettings({ port });
    toast('端口已更新', 'success');
  });

  els.accessCodeInput.addEventListener('change', async () => {
    const code = els.accessCodeInput.value.trim();
    if (code && !/^[A-Za-z0-9]{4,32}$/.test(code)) {
      toast('访问码需 4-32 位字母或数字', 'error');
      els.accessCodeInput.value = state.settings.accessCode || '';
      return;
    }
    await api.updateSettings({ accessCode: code });
    toast(code ? '访问码已开启，分享链接会自带访问码' : '访问码已关闭', 'success');
  });

  els.genCodeBtn.addEventListener('click', async () => {
    const chars = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
    let code = '';
    for (let index = 0; index < 6; index += 1) {
      code += chars[Math.floor(Math.random() * chars.length)];
    }
    els.accessCodeInput.value = code;
    await api.updateSettings({ accessCode: code });
    toast(`访问码已生成：${code}`, 'success');
  });

  els.maxUploadInput.addEventListener('change', async () => {
    const value = Number(els.maxUploadInput.value);
    if (!Number.isFinite(value) || value < 0) {
      toast('请输入有效的上限数值', 'error');
      els.maxUploadInput.value = state.settings.maxUploadMB;
      return;
    }
    await api.updateSettings({ maxUploadMB: value });
    toast(value === 0 ? '已取消上传大小限制' : `单文件上限已设为 ${value} MB`, 'success');
  });

  els.pickDirBtn.addEventListener('click', () => api.pickReceiveDir());
  els.openReceiveBtn.addEventListener('click', () => api.openReceiveDir());

  els.allowUploadInput.addEventListener('change', () => api.updateSettings({ allowUpload: els.allowUploadInput.checked }));
  els.allowTextInput.addEventListener('change', () => api.updateSettings({ allowText: els.allowTextInput.checked }));
  els.autoStartInput.addEventListener('change', () => api.updateSettings({ autoStart: els.autoStartInput.checked }));
  els.minimizeToCloseInput.addEventListener('change', () => api.updateSettings({ minimizeToClose: els.minimizeToCloseInput.checked }));

  els.searchInput.addEventListener('input', () => {
    keyword = els.searchInput.value.trim();
    renderList();
  });

  els.sortSelect.addEventListener('change', () => {
    sortBy = els.sortSelect.value;
    renderList();
  });

  document.querySelectorAll('[data-win]').forEach((btn) => {
    btn.addEventListener('click', () => api.winControl(btn.dataset.win));
  });

  document.querySelector('.titlebar').addEventListener('dblclick', (event) => {
    if (event.target.closest('button, select, .status-pill')) return;
    api.winControl('maximize');
  });

  document.addEventListener('click', (event) => {
    if (!els.qrPopup.hidden && !els.qrPopup.contains(event.target)) hideQr();
    if (!els.contextMenu.hidden && !els.contextMenu.contains(event.target)) hideContextMenu();
    if (!els.addrPop.hidden && !els.addrPop.contains(event.target) && !els.addrListBtn.contains(event.target)) hideAddrPop();
  });

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      hideQr();
      hideContextMenu();
      hideAddrPop();
      els.textModal.hidden = true;
      els.settingsModal.hidden = true;
    }
    if (event.ctrlKey && event.key.toLowerCase() === 'f') {
      event.preventDefault();
      els.searchInput.focus();
    }
  });

  window.addEventListener('resize', () => {
    hideQr();
    hideContextMenu();
    hideAddrPop();
  });

  api.onState((next) => applyState(next));
  api.onMaximized(() => {});
}

async function init() {
  bindEvents();
  applyState(await api.bootstrap());
}

init();
})();
