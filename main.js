const {
  app,
  BrowserWindow,
  ipcMain,
  dialog,
  shell,
  clipboard,
  Menu,
  Tray,
  Notification,
  nativeImage
} = require('electron');
const path = require('node:path');
const os = require('node:os');
const fs = require('node:fs');
const QRCode = require('qrcode');
const { autoUpdater } = require('electron-updater');

const { SettingsStore } = require('./server/settings');
const { ShareStore } = require('./server/share-store');
const { LanServer } = require('./server/lan-server');
const { createLogger } = require('./server/logger');

if (!app.requestSingleInstanceLock()) {
  app.quit();
  return;
}

app.setAppUserModelId('com.lanshare.desktop');

// Electron 45 在部分启动方式下 isPackaged 判断不可靠，用 app.asar 路径作为准绳
const isDevMode = !app.getAppPath().includes('app.asar');
const logger = createLogger(app.getPath('userData'), isDevMode);

let mainWindow = null;
let tray = null;
let trayHintShown = false;
let settingsStore = null;
let shareStore = null;
let lanServer = null;
const progressMap = new Map();
let pushTimer = null;

// 获取所有可用网卡地址（过滤回环与链路本地地址）
function getLanAddresses() {
  const list = [];
  const interfaces = os.networkInterfaces();
  for (const [name, infos] of Object.entries(interfaces)) {
    for (const info of infos || []) {
      if (info.internal) continue;
      const family = info.family === 4 || info.family === 'IPv4' ? 'IPv4' : 'IPv6';
      const isLinkLocal = family === 'IPv6' && /^fe80:/i.test(info.address);
      if (isLinkLocal) continue;
      list.push({ name, address: info.address, family });
    }
  }
  const rank = (item) => {
    if (item.family !== 'IPv4') return 5;
    if (item.address.startsWith('192.168.')) return 0;
    if (item.address.startsWith('10.')) return 1;
    if (/^172\.(1[6-9]|2\d|3[01])\./.test(item.address)) return 2;
    return 3;
  };
  return list.sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
}

function resolveActiveAddress() {
  const settings = settingsStore.get();
  const addresses = getLanAddresses();
  let active = addresses.find((item) => item.address === settings.adapterAddress);
  if (!active) {
    active = addresses.find((item) => item.family === settings.ipVersion) || addresses[0] || null;
  }
  return { addresses, active };
}

function buildShareUrl(address, port) {
  if (!address) return '';
  const host = address.family === 'IPv6' ? `[${address.address}]` : address.address;
  return `http://${host}:${port}`;
}

function buildState() {
  const settings = settingsStore.get();
  const { addresses, active } = resolveActiveAddress();
  const port = lanServer && lanServer.running ? lanServer.port : settings.port;
  const url = buildShareUrl(active, port);
  const accessUrl = url && settings.accessCode
    ? `${url}/?code=${encodeURIComponent(settings.accessCode)}`
    : url;
  return {
    sharing: Boolean(lanServer && lanServer.running),
    port,
    url,
    accessUrl,
    addresses,
    activeAddress: active ? active.address : '',
    settings,
    shares: shareStore.listPublic('share'),
    inbox: shareStore.listPublic('inbox'),
    progress: Array.from(progressMap.values()),
    stats: lanServer ? lanServer.stats : { downloaded: 0, uploaded: 0, textReceived: 0 },
    hostname: os.hostname()
  };
}

function updateTrayMenu() {
  if (!tray) return;
  const sharing = Boolean(lanServer && lanServer.running);
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: '显示主窗口', click: showMainWindow },
      {
        label: '复制共享链接',
        click: () => {
          const { accessUrl } = buildState();
          if (accessUrl) {
            clipboard.writeText(accessUrl);
            tray.displayBalloon({ title: '局域网快传', content: '共享链接已复制到剪贴板' });
          }
        }
      },
      { type: 'separator' },
      {
        label: sharing ? '停止共享' : '开始共享',
        click: async () => {
          try {
            if (sharing) await stopServer();
            else await startServer();
          } catch {
            // 状态栏会体现失败
          }
          updateTrayMenu();
        }
      },
      { type: 'separator' },
      {
        label: '退出',
        click: () => {
          app.isQuitting = true;
          app.quit();
        }
      }
    ])
  );
}

function showMainWindow() {
  if (!mainWindow) {
    createWindow();
    return;
  }
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

function pushState() {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('state:changed', buildState());
  }
  updateTrayMenu();
}

// 上传进度更新频繁，做一次节流再推给界面
function schedulePush() {
  if (pushTimer) return;
  pushTimer = setTimeout(() => {
    pushTimer = null;
    pushState();
  }, 250);
}

// 共享内容变化时，同时刷新桌面端与网页端
function refreshShares() {
  pushState();
  if (lanServer && lanServer.running) lanServer.broadcastState();
}

async function startServer() {
  if (lanServer.running) return;
  const basePort = settingsStore.get().port;
  for (let offset = 0; offset < 20; offset += 1) {
    try {
      await lanServer.start(basePort + offset);
      if (offset > 0) {
        settingsStore.update({ port: basePort + offset });
        logger.warn(`端口 ${basePort} 被占用，已改用 ${basePort + offset}`);
      }
      logger.info(`共享服务已启动：0.0.0.0:${lanServer.port}`);
      pushState();
      return;
    } catch (err) {
      if (err.code !== 'EADDRINUSE') {
        logger.error(`共享服务启动失败：${err.message}`);
        throw err;
      }
    }
  }
  logger.error(`端口 ${basePort}-${basePort + 19} 均被占用，无法启动共享`);
  throw new Error('端口被占用，请更换端口后重试');
}

async function stopServer() {
  await lanServer.stop();
  progressMap.clear();
  logger.info('共享服务已停止');
  pushState();
}

// 仅打包后启用：从 GitHub Releases 检查并下载新版本
function setupAutoUpdate() {
  if (isDevMode) return;
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.logger = {
    info: (message) => logger.info(`[updater] ${message}`),
    warn: (message) => logger.warn(`[updater] ${message}`),
    error: (message) => logger.error(`[updater] ${message}`),
    debug: () => {}
  };

  autoUpdater.on('update-downloaded', (info) => {
    logger.info(`新版本 ${info.version} 已下载完成`);
    const choice = dialog.showMessageBoxSync(mainWindow, {
      type: 'info',
      buttons: ['立即重启', '稍后'],
      defaultId: 0,
      cancelId: 1,
      title: '发现新版本',
      message: `新版本 ${info.version} 已下载完成`,
      detail: '重启应用即可完成更新，共享会中断几秒。'
    });
    if (choice === 0) {
      app.isQuitting = true;
      autoUpdater.quitAndInstall();
    }
  });

  autoUpdater.on('error', (error) => {
    logger.warn(`自动更新异常：${error.message}`);
  });

  autoUpdater.checkForUpdates().catch((error) => {
    logger.warn(`检查更新失败：${error.message}`);
  });
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1080,
    height: 740,
    minWidth: 880,
    minHeight: 580,
    frame: false,
    show: false,
    backgroundColor: '#0d1017',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  });

  mainWindow.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  mainWindow.once('ready-to-show', () => mainWindow.show());

  const emitMaximize = () => {
    if (!mainWindow.isDestroyed()) {
      mainWindow.webContents.send('window:maximized', mainWindow.isMaximized());
    }
  };
  mainWindow.on('maximize', emitMaximize);
  mainWindow.on('unmaximize', emitMaximize);

  // 关闭按钮按设置最小化到托盘，共享不中断
  mainWindow.on('close', (event) => {
    if (!app.isQuitting && settingsStore.get().minimizeToClose) {
      event.preventDefault();
      mainWindow.hide();
      if (!trayHintShown && tray) {
        trayHintShown = true;
        tray.displayBalloon({
          title: '局域网快传',
          content: '已最小化到托盘，局域网共享仍在运行'
        });
      }
    }
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

function registerIpc() {
  ipcMain.handle('app:bootstrap', () => buildState());

  ipcMain.handle('share:start', async () => {
    await startServer();
    return buildState();
  });

  ipcMain.handle('share:stop', async () => {
    await stopServer();
    return buildState();
  });

  ipcMain.handle('share:addFiles', async () => {
    const result = await dialog.showOpenDialog(mainWindow, {
      title: '选择要共享的文件',
      properties: ['openFile', 'multiSelections']
    });
    if (result.canceled || !result.filePaths.length) return buildState();
    shareStore.addPaths(result.filePaths, 'local', 'share');
    refreshShares();
    return buildState();
  });

  ipcMain.handle('share:addFolder', async () => {
    const result = await dialog.showOpenDialog(mainWindow, {
      title: '选择要共享的文件夹',
      properties: ['openDirectory', 'multiSelections']
    });
    if (result.canceled || !result.filePaths.length) return buildState();
    shareStore.addPaths(result.filePaths, 'local', 'share');
    refreshShares();
    return buildState();
  });

  ipcMain.handle('share:addPaths', (_event, filePaths) => {
    if (Array.isArray(filePaths) && filePaths.length) {
      const valid = filePaths.filter((item) => typeof item === 'string' && fs.existsSync(item));
      if (valid.length) {
        shareStore.addPaths(valid, 'local', 'share');
        refreshShares();
      }
    }
    return buildState();
  });

  ipcMain.handle('share:addText', (_event, text) => {
    shareStore.addText(text, 'local', 'share');
    refreshShares();
    return buildState();
  });

  // 剪贴板图片直接进入共享列表
  ipcMain.handle('share:addImage', (_event, payload) => {
    if (!payload || !payload.data) return buildState();
    const ext = payload.mime === 'image/jpeg' ? 'jpg' : 'png';
    const dir = path.join(app.getPath('temp'), 'LanShare粘贴');
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, `粘贴图片-${Date.now()}.${ext}`);
    fs.writeFileSync(file, Buffer.from(payload.data));
    shareStore.addPaths([file], 'local', 'share');
    refreshShares();
    return buildState();
  });

  ipcMain.handle('share:remove', (_event, id) => {
    shareStore.remove(id);
    refreshShares();
    return buildState();
  });

  ipcMain.handle('share:clear', () => {
    shareStore.clear('share');
    refreshShares();
    return buildState();
  });

  ipcMain.handle('share:openLocation', (_event, id) => {
    const item = shareStore.find(id);
    if (!item || item.kind === 'text') return false;
    shell.showItemInFolder(item.path);
    return true;
  });

  ipcMain.handle('inbox:promote', (_event, id) => {
    shareStore.promote(id);
    refreshShares();
    return buildState();
  });

  ipcMain.handle('inbox:remove', (_event, id) => {
    shareStore.remove(id);
    refreshShares();
    return buildState();
  });

  ipcMain.handle('inbox:clear', () => {
    shareStore.clear('inbox');
    refreshShares();
    return buildState();
  });

  ipcMain.handle('qr:make', async (_event, text) => {
    if (!text) return '';
    return QRCode.toDataURL(String(text), {
      margin: 1,
      width: 480,
      errorCorrectionLevel: 'M',
      color: { dark: '#0d1017', light: '#ffffff' }
    });
  });

  ipcMain.handle('clipboard:copy', (_event, text) => {
    clipboard.writeText(String(text || ''));
    return true;
  });

  ipcMain.handle('settings:update', async (_event, patch) => {
    const before = settingsStore.get();
    const sanitized = { ...(patch || {}) };
    if (Object.prototype.hasOwnProperty.call(sanitized, 'accessCode')) {
      const code = String(sanitized.accessCode || '').trim().slice(0, 32);
      sanitized.accessCode = /^[A-Za-z0-9]*$/.test(code) ? code : before.accessCode;
    }
    if (Object.prototype.hasOwnProperty.call(sanitized, 'maxUploadMB')) {
      const value = Number(sanitized.maxUploadMB);
      sanitized.maxUploadMB = Number.isFinite(value) && value >= 0 ? Math.min(value, 102400) : before.maxUploadMB;
    }
    const next = settingsStore.update(sanitized);

    if (lanServer.running && (before.port !== next.port || before.adapterAddress !== next.adapterAddress)) {
      await lanServer.stop();
      try {
        await startServer();
      } catch {
        // 端口占用等错误由状态栏提示
      }
    }
    if (lanServer.running) lanServer.broadcastState();
    pushState();
    return buildState();
  });

  ipcMain.handle('settings:pickReceiveDir', async () => {
    const result = await dialog.showOpenDialog(mainWindow, {
      title: '选择文件接收目录',
      properties: ['openDirectory', 'createDirectory']
    });
    if (result.canceled || !result.filePaths.length) return buildState();
    settingsStore.update({ receiveDir: result.filePaths[0] });
    pushState();
    return buildState();
  });

  ipcMain.handle('system:openUrl', (_event, url) => {
    if (typeof url === 'string' && /^https?:\/\//i.test(url)) shell.openExternal(url);
    return true;
  });

  ipcMain.handle('system:openReceiveDir', () => {
    const dir = settingsStore.get().receiveDir;
    if (dir && fs.existsSync(dir)) shell.openPath(dir);
    return true;
  });

  ipcMain.handle('win:control', (_event, action) => {
    if (!mainWindow) return false;
    if (action === 'minimize') mainWindow.minimize();
    if (action === 'maximize') {
      if (mainWindow.isMaximized()) mainWindow.unmaximize();
      else mainWindow.maximize();
    }
    if (action === 'close') mainWindow.close();
    return mainWindow.isMaximized();
  });
}

app.on('second-instance', () => {
  showMainWindow();
});

app.whenReady().then(async () => {
  Menu.setApplicationMenu(null);

  const userDataDir = app.getPath('userData');
  settingsStore = new SettingsStore(userDataDir);
  const settings = settingsStore.get();
  if (!settings.receiveDir) {
    settingsStore.update({ receiveDir: path.join(app.getPath('downloads'), 'LanShare接收') });
  }

  shareStore = new ShareStore(userDataDir);
  lanServer = new LanServer({
    store: shareStore,
    settings: settingsStore,
    webDir: path.join(__dirname, 'web')
  });

  lanServer.on('changed', (event) => {
    pushState();
    if (event.type === 'upload') {
      logger.info(`收到文件：${event.item.name}（来自 ${event.item.source}）`);
      if (Notification.isSupported()) {
        new Notification({
          title: '收到新文件',
          body: `${event.item.name}\n来自 ${event.item.source}`
        }).show();
      }
    }
    if (event.type === 'text') {
      logger.info(`收到文字消息（来自 ${event.item.source}）`);
    }
  });
  lanServer.on('request-error', (error) => {
    logger.error(`请求处理异常：${error.message}`);
  });
  lanServer.on('progress', (item) => {
    if (item.done) {
      progressMap.delete(item.id);
      setTimeout(() => schedulePush(), 400);
      return;
    }
    progressMap.set(item.id, item);
    schedulePush();
  });

  registerIpc();
  createWindow();

  // 托盘图标复用安装包图标，缺失时降级为空图标
  try {
    const iconPath = path.join(__dirname, 'build', 'icon.ico');
    const image = nativeImage.createFromPath(iconPath);
    tray = new Tray(image.isEmpty() ? nativeImage.createEmpty() : image);
    tray.setToolTip('局域网快传');
    tray.on('double-click', showMainWindow);
    updateTrayMenu();
  } catch (error) {
    tray = null;
    logger.warn(`托盘创建失败：${error.message}`);
  }

  if (settingsStore.get().autoStart) {
    try {
      await startServer();
    } catch {
      // 失败原因已写入日志，界面显示未共享状态，可手动重试
    }
  }

  setupAutoUpdate();
});

app.on('window-all-closed', () => {
  app.quit();
});

app.on('before-quit', async () => {
  app.isQuitting = true;
  if (lanServer) await lanServer.stop();
});
