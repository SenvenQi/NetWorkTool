# 1.1.0

- 新增协议插件注册接口，内置原始、LF/CRLF、32 位大端长度解析。
- 新增 JSON、二进制、十进制显示与对应复制。
- 解析异常提示、1 MiB 帧限制、1000 帧显示限制，重连隔离半包状态。
- 保持现有设备配置数据库与 TCP / UDP / HTTP / 串口 / HID / SSH / SFTP 行为。
- 新增解析单元测试及真实 Electron 操作回归。

发布验证：Windows 安装包须由 Verify 工作流构建并通过 packaged smoke；物理串口/HID 仍需实机验证。
