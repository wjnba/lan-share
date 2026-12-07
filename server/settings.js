const fs = require('node:fs');
const path = require('node:path');

// 默认配置
const DEFAULT_SETTINGS = {
  port: 5421,
  receiveDir: '',
  ipVersion: 'IPv4',
  adapterAddress: '',
  allowUpload: true,
  allowText: true,
  autoStart: true,
  minimizeToClose: true,
  accessCode: '',
  maxUploadMB: 2048
};

class SettingsStore {
  constructor(userDataDir) {
    this.file = path.join(userDataDir, 'settings.json');
    this.data = { ...DEFAULT_SETTINGS };
    this.load();
  }

  load() {
    try {
      const raw = fs.readFileSync(this.file, 'utf8');
      this.data = { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
    } catch {
      // 首次启动或文件损坏时使用默认值
    }
  }

  get() {
    return { ...this.data };
  }

  update(patch) {
    this.data = { ...this.data, ...patch };
    this.save();
    return this.get();
  }

  save() {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    fs.writeFileSync(this.file, JSON.stringify(this.data, null, 2), 'utf8');
  }
}

module.exports = { SettingsStore, DEFAULT_SETTINGS };
