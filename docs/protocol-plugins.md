# NetWorkTool 协议插件指南

NetWorkTool 1.2.0 可以从本地导入 JSON 文件，按设备的报文边界整理接收记录。插件负责分帧，“显示格式”决定一帧按 HEX、文本、JSON、二进制还是十进制查看。TCP、UDP、串口、HID 的收发面板提供这两个选项。HTTP 监听、SSH 终端和 SFTP 有各自的工作区。

桌面文件导入从 **1.2.0** 开始提供。使用 1.1.0 的用户可以先升级，再按下面的步骤操作。[下载 1.2.0](https://github.com/SenvenQi/NetWorkTool/releases/tag/v1.2.0) · [下载离线指南和两个 JSON 示例（ZIP）](https://github.com/SenvenQi/NetWorkTool/releases/download/v1.2.0/protocol-plugin-kit.zip)

## 第一次导入并验证

1. 解压示例包，找到 `examples/plugins/demo-four.json`。也可以从 GitHub 下载[定长示例原文件](https://raw.githubusercontent.com/SenvenQi/NetWorkTool/v1.2.0/examples/plugins/demo-four.json)，将内容保存为 UTF-8 的 `.json` 文件。
2. 打开工作台右上角的 **协议插件**，点 **导入 JSON**，选择该文件。看到列表中出现 **每四字节** 后关闭弹窗。导入时选择解压后的单个 JSON 文件。
3. 选择一个可以返回数据的 TCP、UDP、串口或 HID 连接。在收发面板将 **协议解析** 设为 **每四字节**，将 **显示格式** 设为 **HEX**。点 **清空** 清除之前的接收记录，使下一帧从已知边界开始。
4. 让对端先返回 `01 02`，再返回 `03 04 A0 A1 A2 A3`。只有前两个字节到达时，面板显示待完成 2 字节。后六个字节到达后，面板应有两条完整记录，分别为 `0x01 0x02 0x03 0x04` 和 `0xa0 0xa1 0xa2 0xa3`，待完成 0 字节。

![导入成功后，插件列表显示“每四字节”和标识 demo-four](images/plugin-import.png)

手头没有设备时，可以用本机 TCP 回显验证第 3、4 步。安装了 Node.js 的电脑可在终端运行下方命令。看到 `127.0.0.1:8765` 后，在工具里新建 TCP 客户端连接这个地址，选择 HEX 发送编码，把上面的两串字节分两次发送。测试完成后在终端按 `Ctrl+C` 停止回显服务。

```sh
node -e "require('node:net').createServer(socket => socket.pipe(socket)).listen(8765, '127.0.0.1', () => console.log('127.0.0.1:8765'))"
```

## 编写自己的 JSON 插件

一个文件描述一个协议。复制下面的示例，按设备手册修改 `id`、`name`、`framing`，保存为 UTF-8 JSON。JSON 的键和字符串使用英文双引号，末项后不加逗号。也可以在应用的 **协议插件 → 编写示例** 中复制模板。

**定长报文。** 如果设备每次采样固定产生 4 个字节，即使一次收到多条采样，仍按每 4 字节生成一帧。这里的 `bytes` 是字节数，包含帧内的全部字段。[定长示例文件](../examples/plugins/demo-four.json)

```json
{
  "schemaVersion": 1,
  "id": "demo-four",
  "name": "每四字节",
  "framing": {
    "type": "fixed",
    "bytes": 4
  }
}
```

**分隔符报文。** 如果设备在每条文本后发送回车和换行，把 `hex` 写成 `0D 0A`。分隔符可以跨两次接收，显示的帧中会去掉它。将显示格式设为 **文本**，先返回 `41 0D`，再返回 `0A 42 0D 0A`，会得到 `A`、`B` 两条记录。两个相邻分隔符之间会产生一条空帧。[分隔符示例文件](../examples/plugins/demo-crlf.json) · [原始 JSON 下载](https://raw.githubusercontent.com/SenvenQi/NetWorkTool/v1.2.0/examples/plugins/demo-crlf.json)

```json
{
  "schemaVersion": 1,
  "id": "demo-crlf",
  "name": "CRLF 文本帧",
  "framing": {
    "type": "delimiter",
    "hex": "0D 0A"
  }
}
```

| 字段 | 写法与限制 |
| --- | --- |
| `schemaVersion` | 数字 `1`，表示 JSON 插件格式版本。 |
| `id` | 唯一标识，以小写英文字母开头，其余使用小写英文字母、数字或 `-`，最长 64 个字符。`raw`、`line`、`length32` 已由内置插件占用。 |
| `name` | 显示在协议列表里的名称，去除首尾空白后长度为 1 至 64，不含控制字符。 |
| `framing` | 只填写一种规则。`fixed` 需要整数 `bytes`，范围 1 至 1048576。`delimiter` 需要 `hex`，包含 1 至 16 个十六进制字节，可连写或在字节间加空白，例如 `0D0A` 或 `0D 0A`。 |

每个插件文件最大 16 KiB，同一用户最多导入 32 个。导入时会检查字段名，拼错的字段和未定义的字段会报错。分隔符帧的有效载荷上限为 1 MiB。设备使用 4 字节大端长度前缀时，可直接选择内置的 **4 字节大端长度**，其长度值指后续有效载荷字节数。

## 更新、移除和排查

- **更新或移除。** 打开 **协议插件**，找到相应插件，点 **移除 → 确认移除**。正在使用它的连接会切回 **原始数据**，磁盘上的 JSON 文件会保留。修改文件后重新导入，再为连接选择一次。相同 `id` 再次导入时会提示重复。
- **重启后继续使用。** 成功导入的定义保存在本机当前应用用户配置下。关闭并重新打开应用后，可直接在 **协议解析** 中重新选择。每个连接的当前选择保留在本次窗口会话中。
- **只有待完成字节，没有记录。** 切到 **原始数据 + HEX** 检查对端实际返回的字节。定长帧必须收齐 `bytes` 个字节，分隔符必须逐字节匹配。例如，只有 `0A` 的设备应使用 `"hex": "0A"`。界面展示的是接收数据，单独发送一条命令不会生成接收记录。
- **切换协议后帧边界对不上。** 切换设备或解析方式时，解码器需要从当前保留的历史起点重新解析。如果这段历史从某个帧的中间开始，显示的帧边界可能与设备不一致。清空接收记录，再让对端从一条完整报文开始发送。重新连接也会隔离前一次连接的半帧。
- **显示“无效 JSON”。** 先检查帧边界，再选择 **文本** 核对这一帧是否恰好包含一份完整 JSON。切回 HEX 可以核对头部、分隔符和换行。选择其他显示格式不会改变原始字节。

## 开发者扩展 TypeScript 解码器

当规则需要读取内容才能决定如何处理一帧，例如只保留以 `T=` 开头的温度记录，可以在源码中实现 `ProtocolPlugin`。每次 `create()` 应返回独立的解码状态。`push(bytes)` 可一次返回零帧、一帧或多帧，`pending()` 报告等待补齐的原始字节数。编译出的插件随应用分发。[查看解码器与注册表源码](https://github.com/SenvenQi/NetWorkTool/blob/v1.2.0/frontend/tool/src/protocols/index.ts)

本分支新增可选的 `takeErrors()`，用于返回并清除可恢复的分帧错误。包装已有解码器时可以透传它；针对 1.2.0 源码开发请省略示例中的 `takeErrors` 行。

下面的完整注册代码可以放在 `frontend/tool/src/protocols/index.ts` 中，位于内置 `line` 注册之后。它复用行解码器处理跨块的 LF / CRLF，只向显示层交付温度值的原始字节。

```ts
protocolRegistry.register({
  id: "temperature-line",
  name: "温度记录",
  create() {
    const lines = protocolRegistry.get("line").create();
    return {
      push(bytes) {
        return lines.push(bytes)
          .filter(line => line[0] === 0x54 && line[1] === 0x3d)
          .map(line => line.slice(2));
      },
      pending: () => lines.pending(),
      takeErrors: () => lines.takeErrors?.() ?? [],
    };
  },
});
```

首次开发先在仓库根目录运行 `npm ci` 和 `npm --prefix frontend/tool ci`。运行 `npm run dev`，选 **温度记录 + 文本**。让对端先返回 `54 3D 32`，再返回 `33 0D 0A 45 52 52 0A`，应只看到一条 `23`。把这个用例加入 `frontend/tool/src/protocols/` 下的测试，同时覆盖跨块、同块多帧、断线重连和未完成帧的长度限制。用以下命令检查实现并构建发行版。如果需要 Windows x64 安装包，最后在 Windows 上运行 `npm run pack`。

```sh
npm --prefix frontend/tool test
npm run build
```
