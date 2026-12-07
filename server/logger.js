const fs = require('node:fs');
const path = require('node:path');

/**
 * 按天滚动的简易日志，写入 userData/logs/YYYY-MM-DD.log
 * 开发环境下同时输出到控制台，方便排查
 */
function createLogger(userDataDir, echoConsole = false) {
  const logDir = path.join(userDataDir, 'logs');

  const write = (level, message) => {
    const time = new Date();
    const iso = time.toISOString();
    const day = iso.slice(0, 10);
    const line = `[${iso}] [${level}] ${message}\n`;
    try {
      fs.mkdirSync(logDir, { recursive: true });
      fs.appendFileSync(path.join(logDir, `${day}.log`), line, 'utf8');
    } catch {
      // 日志写入失败时不影响主流程
    }
    if (echoConsole) {
      const method = level === 'ERROR' ? 'error' : level === 'WARN' ? 'warn' : 'log';
      console[method](line.trim());
    }
  };

  return {
    info: (message) => write('INFO', message),
    warn: (message) => write('WARN', message),
    error: (message) => write('ERROR', message),
    dir: logDir
  };
}

module.exports = { createLogger };
