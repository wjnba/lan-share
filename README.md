# LanShare 局域网快传

A cross-device file sharing tool for your local network. Start sharing on your PC, then open the link (or scan the QR code) on your phone, tablet, or another computer — download shared files, upload files back, or send text, without any cloud service or account.

局域网内的文件互传工具：在电脑上点一下「开始共享」，手机扫码就能浏览、下载电脑上的文件，也能把手机里的文件发回电脑。全程只走局域网，不经过任何服务器。

![license](https://img.shields.io/badge/license-MIT-blue)
![platform](https://img.shields.io/badge/platform-Windows-0078d4)
![electron](https://img.shields.io/badge/Electron-45-47848f)

## 功能特性

**桌面端**

- 一键开始/停止共享，自动探测端口（默认 5421，被占用时自动顺延）
- 展示局域网地址，一键复制链接、生成二维码，手机扫码直接访问
- 支持多网卡：IPv4 / IPv6 切换，所有可用地址可逐一复制链接或生成二维码
- 共享文件、共享文件夹、发送文字，支持把文件直接拖进窗口
- 文件夹可逐级浏览，网页端支持**整包 zip 流式下载**（不落盘、中文名正常）
- 搜索、按时间/名称/大小/来源排序，右键菜单快捷操作
- 开启访问码后，别人必须输入访问码才能访问，二维码里自动带上访问码
- 他人上传/发送的内容进入「接收记录」，不会自动对外共享，可一键转为共享
- 对方上传时实时显示进度；收到文件弹出系统通知
- 关闭窗口最小化到托盘，共享不中断
- 支持 Ctrl+V 粘贴截图直接分享
- 内置自动更新（安装版），新版本自动下载并提示重启

**网页端（无需安装，自适应手机）**

- 浏览共享列表、下载文件、进入文件夹、打包下载
- 上传文件到电脑，带实时进度
- 发送文字消息到电脑
- SSE 实时同步，桌面端增删内容后立即刷新

## 截图

桌面端 · 共享文件

![桌面端共享列表](assets/desktop-share.png)

桌面端 · 接收记录

![桌面端接收记录](assets/desktop-inbox.png)

手机 / 浏览器访问

![网页端](assets/web.jpg)

## 下载安装

前往 [Releases](https://github.com/wjnba/lan-share/releases) 下载：

| 文件 | 说明 |
| --- | --- |
| `LanShare-Setup-x.y.z.exe` | 安装版，支持自动更新，安装后创建桌面快捷方式 |
| `LanShare-Portable-x.y.z.exe` | 免安装版，双击即用，可放 U 盘携带 |

首次运行时 Windows 会弹出防火墙授权，**请勾选「专用网络」并允许**，否则同一局域网内的其他设备无法访问。

安装包未做代码签名，SmartScreen 可能提示「未知发布者」，选择「仍要运行」即可。

## 快速上手

1. 打开应用，默认已开始共享（可在设置里关闭自动共享）
2. 点击「+」添加文件或文件夹，也可以直接把文件拖进窗口
3. 手机连上和电脑相同的 Wi-Fi，扫描窗口里的二维码，或手动输入显示的地址
4. 对方打开网页后即可下载；在网页下方可以上传文件或发送文字
5. 收到的内容在桌面端「接收记录」里查看，确认无误后可「转为共享」

## 开发

环境要求：Node.js 18+，Windows 10/11。

```bash
# 安装依赖
npm install

# 开发运行
npm start

# 运行服务端测试（13 个用例）
npm test

# 本地打包（输出到 release/）
npm run dist
```

### 发布新版本

仓库已配置 GitHub Actions，推 tag 会自动构建并上传到 Releases：

```bash
git tag v1.0.1
git push origin v1.0.1
```

工作流会依次执行 `npm ci` → `npm test` → `electron-builder --publish always`，产物包含安装包、免安装版和用于自动更新的 `latest.yml`。

## 项目结构

```
.
├── main.js                  # 主进程：窗口、托盘、IPC、自动更新
├── preload.js               # 暴露给渲染层的安全 API
├── server/
│   ├── lan-server.js        # 局域网 HTTP 服务：下载/上传/浏览/zip/SSE/访问码
│   ├── share-store.js       # 共享条目仓库（shared / inbox 两个作用域）
│   ├── settings.js          # 设置持久化
│   └── logger.js            # 按天滚动日志
├── renderer/                # 桌面端界面（原生 HTML/CSS/JS）
├── web/                     # 访客网页端
├── test/server.test.js      # 服务端集成测试（node:test）
├── build/icon.ico           # 应用图标
└── assets/                  # README 截图
```

## 配置项

配置文件位于 `%APPDATA%\lan-share\settings.json`（安装版），界面「设置」中修改即可：

| 字段 | 默认值 | 说明 |
| --- | --- | --- |
| `port` | `5421` | 服务端口，被占用时自动顺延 |
| `receiveDir` | `下载/LanShare接收` | 他人上传文件的保存目录 |
| `ipVersion` | `IPv4` | 地址展示协议 |
| `adapterAddress` | 空 | 指定网卡地址，空表示自动选择 |
| `allowUpload` | `true` | 是否允许他人上传文件 |
| `allowText` | `true` | 是否允许他人发送文字 |
| `autoStart` | `true` | 启动时自动开启共享 |
| `minimizeToClose` | `true` | 关闭窗口时最小化到托盘 |
| `accessCode` | 空 | 访问码，空表示不启用；建议 4-32 位字母数字 |
| `maxUploadMB` | `2048` | 单文件上传上限（MB），`0` 表示不限制 |

日志位于同目录下的 `logs/YYYY-MM-DD.log`，包含启动、端口、上传、异常等信息，排查问题时优先看这里。

## 技术实现

- 桌面端基于 Electron，界面是零框架的原生 HTML/CSS/JS，主进程通过 `preload` + `contextIsolation` 暴露最小 API
- 共享服务使用 Node 原生 `http`，无 Express 等框架依赖
- 下载支持 `Range` 分片（断点续传、视频拖动进度条）
- 文件夹打包使用 `archiver` 流式输出，边压边传，不产生临时文件
- 网页端用 `EventSource`（SSE）接收状态推送，断线自动重连
- 上传采用流式写盘，边收边写，支持进度回调与大小上限
- 路径处理统一走 `resolveInside`，阻止 `../` 路径穿越

## 安全说明

- 所有流量只在你所在的局域网内，不经过外网，也不会上传任何数据到第三方
- 服务使用明文 HTTP，**适合家庭、办公室等可信网络**，不建议在公共 Wi-Fi 下开启
- 访问码可防止同网段的人随意访问，但它不是加密：请勿用它保护敏感资料
- 他人上传只在「接收记录」中可见，需手动「转为共享」才会对其他人开放
- 上传限制：单文件大小上限、每 IP 10 秒 30 次请求、Windows 保留文件名自动改写

## 常见问题

**手机打不开页面？**
确认手机和电脑在同一 Wi-Fi、防火墙允许「专用网络」；电脑有多个网卡时，用「全部地址」逐个试，或手动切换到实际联网的那块网卡。

**IPv6 地址无法访问？**
需要路由器支持并下发 IPv6 地址，多数家庭网络直接用 IPv4 即可。

**端口被占用？**
应用会自动从 5421 向后顺延，也可以在设置里手动指定，范围 1024-65535。

**免安装版有自动更新吗？**
没有，自动更新只支持安装版；免安装版请手动下载新版本替换。

**接收的文件去哪里了？**
默认在系统下载目录下的 `LanShare接收`，可在设置里修改；界面底部也有一键打开入口。

## 协议

[MIT](LICENSE)
