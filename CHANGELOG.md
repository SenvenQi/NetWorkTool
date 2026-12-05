# 1.2.0

- 可在工作台的「协议插件」中导入、查看和移除本地 JSON 插件。支持按固定字节数或十六进制分隔符拆帧，已导入的插件在下次启动时仍可使用。
- 下载本页附件 `protocol-plugin-kit.zip`，解压后按中文指南编写插件。包内附有定长四字节和 CRLF 分隔符两个可直接导入的文件。
- [在线阅读插件编写与导入指南](https://github.com/SenvenQi/NetWorkTool/blob/v1.2.0/docs/protocol-plugins.md)

# 1.1.0

- 新增协议插件注册接口，内置原始、LF/CRLF、32 位大端长度解析。
- 新增 JSON、二进制、十进制显示与对应复制。
- 解析异常提示、1 MiB 帧限制、1000 帧显示限制，重连隔离半包状态。
- 保持现有设备配置数据库与 TCP / UDP / HTTP / 串口 / HID / SSH / SFTP 行为。
- 新增解析单元测试及真实 Electron 操作回归。

发布验证：Windows 安装包须由 Verify 工作流构建并通过 packaged smoke；物理串口/HID 仍需实机验证。
