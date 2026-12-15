# 网络测试工具

Electron + React 桌面工具，支持 TCP 客户端、UDP、HTTP 监听、串口、HID、SSH 终端与 SFTP 文件传输，保存设备配置和常用命令。

## 安装和使用协议插件

从 **1.2.0** 起，TCP、UDP、串口和 HID 收发面板可以导入 JSON 协议插件。下载示例包并解压，在工作台右上角点 **协议插件 → 导入 JSON**，选择 `examples/plugins/demo-four.json`，然后在连接的 **协议解析** 中选择 **每四字节**。每收齐 4 字节就会显示一条记录。[Windows 安装包与示例包](https://github.com/SenvenQi/NetWorkTool/releases/latest)

[中文指南：编写、导入、验证和移除插件](docs/protocol-plugins.md) · [下载离线指南及示例 ZIP](https://github.com/SenvenQi/NetWorkTool/releases/latest/download/protocol-plugin-kit.zip) · [定长 JSON 原文件](https://raw.githubusercontent.com/SenvenQi/NetWorkTool/v1.2.0/examples/plugins/demo-four.json) · [分隔符 JSON 原文件](https://raw.githubusercontent.com/SenvenQi/NetWorkTool/v1.2.0/examples/plugins/demo-crlf.json)

## 开发与运行

使用 Node.js 22.12+（推荐 Node.js 24 LTS）和 npm。首次安装会为 Electron 编译/下载原生依赖；从源码编译时需要平台 C/C++ 工具链，Linux 的 HID 模块还可能需要 libudev/libusb 开发包。

```sh
npm ci
npm --prefix frontend/tool ci
npm run dev
```

生产模式运行：

```sh
npm run build
npm start
```

`npm run pack` 在 Windows 上生成可选择安装目录的 x64 NSIS 安装包，不自动发布。开发模式仅在显式设置 `NODE_ENV=development` 且应用未打包时访问本机 Vite；生产模式加载本地文件。

## 界面与操作

浅色工作区集中管理连接，SSH 保留深色终端。左侧支持按名称、地址或协议搜索，以及筛选已连接设备；空白工作区提供七种协议的快捷入口。删除连接前需要确认。

收发面板支持 HEX / UTF-8 输入、Enter 发送、HEX、文本、JSON、二进制和十进制显示、对应内容复制及自动滚动开关；常用命令在右侧面板管理。SFTP 统一提供路径导航、文件操作和传输进度。窗口最小尺寸为 800×600，自动化同时验证 800×600 与 1280×800 布局。

## 输入格式

- TCP：`host:port`，IPv6 使用 `[::1]:8080`。
- HTTP / UDP 地址：本地监听端口（1–65535）。UDP 可配置目标地址和端口，默认保持原有广播目标 `255.255.255.255:1500`。
- 串口：选择端口和波特率；HID：选择设备路径。
- 发送数据为完整十六进制字节，允许空白，例如 `00 ff 12`。常用命令支持十六进制或 UTF-8 文本；空内容、奇数位或非法字符会报错。
- HTTP 监听仅接收请求，不提供主动发送；请求体和 multipart 文件总量限制为 1 MiB，上传临时文件在处理后清理。

## SSH 与 SFTP

在“新建连接”的协议下拉框中选择 **SSH 终端** 或 **SFTP 文件传输**。填写 `host:port`（IPv6 为 `[::1]:2222`），省略端口时使用 22。地址分别保存为 `ssh://host:port` 和 `sftp://host:port`，因此同一台服务器可同时配置两种连接。

点击“连接”后，先通过可信渠道核对服务器的 SHA-256 公钥指纹，再输入用户名及密码，或选择/粘贴私钥；加密私钥可填写口令。每次连接都会核对该指纹，实际握手时指纹不匹配会拒绝认证。勾选“记住密码”后，认证成功时会使用系统安全存储加密密码。下次点击“连接”时，若服务器指纹与保存时一致，应用会直接使用已保存的账号和密码登录，重启应用后也有效。需要更换账号、输入新密码或使用私钥时，点击“登录选项”。取消勾选“记住密码”并用密码成功登录即可清除旧密码。私钥和私钥口令仅用于本次连接。

选中设备后，可用连接列表底部的编辑按钮修改名称、地址和协议参数。编辑前须先断开连接。

- **SSH**：提供交互式终端，支持 UTF-8、ANSI 颜色、键盘输入及窗口尺寸同步。切换设备后可恢复当前连接最近的终端输出；断开后可重新连接。主进程缓存每条连接最近约 512 KiB 输出，终端保留最多 5000 行。
- **SFTP**：双击目录进入，可编辑路径、返回上级、刷新、新建目录、重命名、删除、上传和下载单个文件。删除前确认，目录仅允许删除空目录；上传和重命名遇到已有目标会报错，不覆盖文件。
- **文件传输**：显示进度并支持取消。下载先写同目录临时文件，成功后替换用户在保存对话框中选择的目标；失败或取消时清理本地临时文件。上传先写远端 `.networktool-*.part`，完成后重命名；若网络已经断开、无法清理远端临时文件，会在错误提示中给出路径。

`npm run test:remote-ui` 使用本地真实 SSH/SFTP 测试服务器和临时文件，验证指纹确认、错误密码重试、私钥文件选择、终端交互、文件操作、传输取消、配置不保存凭据和窗口布局。协议回归还覆盖加密私钥、指纹不匹配、连接取消、上传取消与传输中断。测试文件选择器仅在测试入口替换，生产版使用系统文件对话框。

## 数据与安全

配置继续保存在 Electron `userData/desktopApp.db`；数据库名称、表结构及既有命令格式保持兼容。驱动改为 better-sqlite3，启动和所有仓储操作等待数据库初始化。建议升级前备份该文件。

渲染进程关闭 Node 集成、开启上下文隔离和 Web 安全；IPC 限定主窗口主框架及明确的设备操作列表。窗口禁止导航和新窗口。生产页面启用 CSP；仅开发服务器允许 React 热更新所需的内联脚本。

连接退出时清理，异步失败返回界面提示。历史接收消息最多保留 1000 条，避免持续接收导致内存无限增长。

## 验证

```sh
npm run lint
npm test
npm --prefix frontend/tool test
npm run build
npm run test:database
npm run test:electron
npm run test:ui
npm run test:remote-ui
# 在打包后验证实际安装目录：
npm run test:packaged
npm audit
npm --prefix frontend/tool audit
```

Electron 集成测试使用临时用户目录，验证旧 SQLite 数据兼容、页面与 preload 加载、IPC 拒绝、设备增删、TCP 回环及 UTF-8 命令。Linux 无显示环境可运行 `npm run test:electron -- --no-sandbox --ozone-platform=headless`；`--no-sandbox` 仅用于隔离测试环境，不是应用默认配置。

TCP、UDP、HTTP 使用真实本机 socket 做回环回归，覆盖断线重连、连接拒绝、端口冲突、分段 UTF-8、超限请求、multipart 解析和上传清理。串口使用 SerialPortMock，HID 使用测试专用模拟驱动，覆盖字节收发、拔出、写入失败和重连；真实硬件、驱动兼容性和 HID 报告长度仍需连接物理设备验证。

`npm run test:ui` 在独立临时用户目录启动实际 Electron 窗口，通过界面完成五种协议的添加、连接和收发，以及无效输入修正、命令保存、刷新、复制、删除和布局检查。测试同时检查 800×600、1280×800 窗口，截图保存到 `test-results/ui/`。Linux 自动使用无显示模式；模拟驱动只在测试入口加载，不进入应用或安装包。

设备和命令弹窗在保存成功后关闭，失败时保留输入；未连接设备禁用发送，HTTP 显示监听状态。默认窗口的命令面板以浮层展开，长消息自动换行，关闭的面板不参与键盘导航。Windows 安装包应在 Windows runner 上构建验证。

设备和数据库请求按提交顺序处理，重复连接不会重建正在连接的设备；刷新界面时读取主进程的实时连接状态。单次 HTTP 请求中断或 UDP 发送失败只报告操作错误，不会把仍在监听的设备标为断线。

GitHub Actions 的 Windows 检查还会上传 `network-tool-ui-screenshots` 截图，并生成 x64 NSIS 安装包，并启动打包程序验证页面、IPC 和数据库。通过后可在对应运行的 Artifacts 中下载 `network-tool-windows-x64`（保留 14 天）。

## 协议解析与显示

1.1.0 提供三种内置解析方式：原始数据、按行（LF / CRLF）以及 4 字节大端长度前缀（长度不含头部）。按行和长度前缀支持跨接收块的半包及粘包；连接断开后不会把下一次连接的数据拼入旧报文。每个连接可独立选择解析方式，选择在当前窗口会话中保留。

显示支持 HEX、UTF-8 文本、JSON 格式化、二进制和十进制；复制使用当前显示格式（HEX 保持原有数组复制行为）。无效 JSON 保留原文并提示。解析错误不修改原始记录，可随时切回“原始数据”。单帧上限为 1 MiB，显示最多 1000 帧。

切换设备或解析器时会从保留历史的起点解析。如果起点缺少帧头，可以清空并从完整报文重新接收。原始模式显示的是传输接收块，不保证应用层报文边界。HTTP、SSH、SFTP 继续使用专用界面。

1.2.0 支持在桌面导入定长和自定义分隔符两种 JSON 规则。需要根据报文内容编程解码时，可在源码中实现 `ProtocolPlugin` 并随应用编译。两种写法分别见[插件指南](docs/protocol-plugins.md)。

发布 `v<package.json 版本号>` 标签后，Verify 会重新验证 Windows 安装包，通过后将安装包和 blockmap 上传至 GitHub Release。分支和 PR 构建只生成测试工件，不发布版本。
