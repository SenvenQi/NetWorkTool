const { _electron } = require('playwright-core');
const assert = require('node:assert/strict');
const net = require('node:net');
const dgram = require('node:dgram');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { once } = require('node:events');

(async () => {
    const output = path.resolve('test-results/ui');
    await fs.mkdir(output, {recursive: true});
    const profile = await fs.mkdtemp(path.join(os.tmpdir(), 'networktool-ui-'));
    const sockets = new Set();
    const tcp = net.createServer(socket => {
        sockets.add(socket); socket.on('close', () => sockets.delete(socket));
        socket.on('data', data => socket.write(data));
    }).listen(0, '127.0.0.1');
    await once(tcp, 'listening');
    const udp = dgram.createSocket('udp4');
    udp.bind(0, '127.0.0.1'); await once(udp, 'listening');
    udp.on('message', (data, peer) => udp.send(data, peer.port, peer.address));
    let app;
    try {
        const args = [path.join(__dirname, 'ui-fixture.cjs')];
        if (process.platform === 'linux') args.unshift('--no-sandbox', '--ozone-platform=headless', '--disable-gpu');
        app = await _electron.launch({executablePath: require('electron'), args,
            env: {...process.env, NETWORKTOOL_TEST_USER_DATA: profile}, timeout: 30000});
        const page = await app.firstWindow();
        page.setDefaultTimeout(10000);
        const errors = [];
        page.on('pageerror', error => errors.push(error.message));
        const cdp = await page.context().newCDPSession(page);
        async function viewport(width, height) {
            await cdp.send('Emulation.setDeviceMetricsOverride', {width, height, deviceScaleFactor: 1, mobile: false});
        }
        async function noOverflow() {
            const dimensions = await page.evaluate(() => ({width: innerWidth, height: innerHeight,
                scrollWidth: document.documentElement.scrollWidth, scrollHeight: document.documentElement.scrollHeight}));
            assert.ok(dimensions.scrollWidth <= dimensions.width && dimensions.scrollHeight <= dimensions.height, JSON.stringify(dimensions));
            const send = page.getByRole('button', {name: '发送', exact: true});
            if (await send.count() === 1) {
                const rect = await send.boundingBox();
                assert.ok(rect.x >= 0 && rect.y >= 0 && rect.x + rect.width <= dimensions.width && rect.y + rect.height <= dimensions.height);
            }
        }
        async function addDevice(name, channel, address, options = {}) {
            await page.getByRole('button', {name: '添加设备', exact: true}).click();
            const dialog = page.getByRole('dialog');
            await dialog.getByLabel('名称', {exact: true}).fill(name);
            await dialog.getByLabel('协议', {exact: true}).selectOption(String(channel));
            if (channel === 1 || channel === 3) await dialog.getByLabel('地址', {exact: true}).selectOption(address);
            else await dialog.getByLabel('地址', {exact: true}).fill(address);
            if (channel === 4) {
                await dialog.getByLabel('目标地址', {exact: true}).fill('127.0.0.1');
                await dialog.getByLabel('目标端口', {exact: true}).fill(String(options.port));
            }
            await dialog.getByRole('button', {name: '确定', exact: true}).click();
            await dialog.waitFor({state: 'hidden'});
            await page.getByRole('list', {name: '设备列表'}).getByText(name, {exact: true}).waitFor();
            assert.equal(await page.getByRole('button', {name: '发送', exact: true}).isEnabled().catch(() => false), false);
            await page.getByRole('button', {name: '连接', exact: true}).click();
            await page.getByRole('button', {name: '断开连接', exact: true}).waitFor();
        }
        async function sendAndReceive(hex, expected) {
            await page.getByRole('button', {name: '清空', exact: true}).click();
            await page.getByLabel('16进制字符串', {exact: true}).fill(hex);
            await page.getByRole('button', {name: '发送', exact: true}).click();
            await page.getByText(expected, {exact: true}).waitFor();
        }
        async function unusedPort(protocol) {
            const reservation = protocol === 'udp' ? dgram.createSocket('udp4') : net.createServer();
            if (protocol === 'udp') reservation.bind(0, '127.0.0.1'); else reservation.listen(0, '127.0.0.1');
            await once(reservation, 'listening');
            const port = reservation.address().port;
            const closed = once(reservation, 'close'); reservation.close(); await closed;
            return port;
        }
        const managerButton = page.getByRole('button', {name: '协议插件', exact: true});
        const pluginDialog = page.getByRole('dialog', {name: '协议插件', exact: true});
        const exampleFile = path.join(__dirname, '../examples/plugins/demo-four.json');
        const example = JSON.parse(await fs.readFile(exampleFile, 'utf8'));
        const pluginSelect = page.getByLabel('协议解析', {exact: true});
        async function importManifest(file) {
            const chooser = page.waitForEvent('filechooser');
            await pluginDialog.getByRole('button', {name: '导入 JSON', exact: true}).click();
            await (await chooser).setFiles(file);
        }
        await viewport(800, 600);
        await page.getByText('添加或选择设备，开始通信测试', {exact: true}).waitFor();
        await noOverflow();
        await page.screenshot({path: path.join(output, 'welcome-800x600.png')});
        // Follow the public guide using its downloadable file and the actual import button.
        await managerButton.click();
        await importManifest({name: 'broken.json', mimeType: 'application/json', buffer: Buffer.from('{')});
        await pluginDialog.getByRole('alert').filter({hasText: /JSON/}).waitFor();
        await importManifest(exampleFile);
        await pluginDialog.getByRole('status').filter({hasText: example.name}).waitFor();
        const removePlugin = pluginDialog.getByRole('button', {name: `移除 ${example.name}`, exact: true});
        await removePlugin.waitFor();
        await page.screenshot({path: path.join(output, 'protocol-plugin-import-800x600.png')});
        await importManifest(exampleFile);
        await pluginDialog.getByRole('alert').filter({hasText: /重复/}).waitFor();
        assert.equal(await removePlugin.count(), 1);
        await pluginDialog.getByRole('button', {name: '关闭', exact: true}).click();
        await pluginDialog.waitFor({state: 'hidden'});
        await page.getByRole('button', {name: /SSH.*交互式远程终端/}).click();
        assert.equal(await page.getByRole('dialog').getByLabel('协议', {exact: true}).inputValue(), '5');
        await page.getByRole('dialog').getByRole('button', {name: '取消', exact: true}).click();
        // Backend rejection must keep the user's input available for correction.
        await page.getByRole('button', {name: '添加设备', exact: true}).click();
        await page.getByRole('dialog').getByLabel('名称', {exact: true}).fill('错误地址测试');
        await page.getByRole('dialog').getByLabel('地址', {exact: true}).fill('127.0.0.1:70000');
        await page.getByRole('dialog').getByRole('button', {name: '确定', exact: true}).click();
        await page.getByRole('dialog').getByRole('button', {name: '确定', exact: true}).waitFor();
        assert.equal(await page.getByRole('dialog').getByLabel('地址', {exact: true}).inputValue(), '127.0.0.1:70000');
        await page.getByRole('dialog').getByRole('button', {name: '取消', exact: true}).click();

        await addDevice('TCP 回显测试', 0, `127.0.0.1:${tcp.address().port}`);
        await sendAndReceive('00 ff 80 0d 0a', '0x00 0xff 0x80 0x0d 0x0a');
        await page.getByLabel('显示格式', {exact: true}).selectOption('binary');
        await page.getByText('00000000 11111111 10000000 00001101 00001010', {exact: true}).waitFor();
        await page.getByLabel('显示格式', {exact: true}).selectOption('decimal');
        await page.getByText('0 255 128 13 10', {exact: true}).waitFor();
        // The byte view pages long frames while the clipboard still contains the whole frame.
        await page.getByRole('button', {name: '清空', exact: true}).click();
        const largeFrame = Buffer.alloc(513, 65);
        largeFrame[512] = 255;
        const largeHex = largeFrame.toString('hex');
        // Use a length-prefixed frame so the result doesn't depend on TCP chunk boundaries.
        await page.getByLabel('协议解析', {exact: true}).selectOption('length32');
        await page.getByLabel('16进制字符串', {exact: true}).fill('00000201' + largeHex);
        await page.getByRole('button', {name: '发送', exact: true}).click();
        const frameLog = page.getByLabel('接收消息', {exact: true});
        await frameLog.getByText('第 1–512 字节，共 513 字节', {exact: true}).waitFor();
        await frameLog.getByRole('button', {name: '下一段', exact: true}).click();
        await frameLog.getByText('255', {exact: true}).waitFor();
        await page.getByLabel('16进制字符串', {exact: true}).fill('aa');
        await frameLog.getByText('第 513–513 字节，共 513 字节', {exact: true}).waitFor();
        await frameLog.getByRole('button', {name: '复制文本', exact: true}).click();
        assert.equal(await app.evaluate(({clipboard}) => clipboard.readText()), Array.from(largeFrame).join(' '));
        await page.getByLabel('显示格式', {exact: true}).selectOption('binary');
        await frameLog.getByText('11111111', {exact: true}).waitFor();
        await frameLog.getByRole('button', {name: '上一段', exact: true}).click();
        assert.equal(await frameLog.getByRole('button', {name: '上一段', exact: true}).isEnabled(), false);
        await page.getByRole('button', {name: '清空', exact: true}).click();
        await page.getByLabel('协议解析', {exact: true}).selectOption('line');
        await page.getByLabel('显示格式', {exact: true}).selectOption('json');
        await page.getByLabel('16进制字符串', {exact: true}).fill('7b 22 61 22 3a');
        await page.getByRole('button', {name: '发送', exact: true}).click();
        await page.getByText(/待完成 5 字节/).waitFor();
        await page.getByLabel('16进制字符串', {exact: true}).fill('31 7d 0a');
        await page.getByRole('button', {name: '发送', exact: true}).click();
        await page.getByLabel('接收消息', {exact: true}).getByText('{ "a": 1 }', {exact: true}).waitFor();
        await page.getByRole('button', {name: '复制文本', exact: true}).click();
        assert.equal(await app.evaluate(({clipboard}) => clipboard.readText()), '{\n  "a": 1\n}');
        await noOverflow();
        await page.screenshot({path: path.join(output, 'protocol-json-800x600.png')});
        await page.getByLabel('协议解析', {exact: true}).selectOption('raw');
        await page.getByLabel('显示格式', {exact: true}).selectOption('hex');

        await page.getByLabel('发送编码', {exact: true}).selectOption('text');
        await page.getByLabel('UTF-8 文本', {exact: true}).fill('简洁测试');
        await page.getByLabel('UTF-8 文本', {exact: true}).press('Enter');
        await page.getByLabel('显示格式', {exact: true}).selectOption('text');
        await page.getByText('简洁测试', {exact: true}).waitFor();
        await page.getByRole('button', {name: '复制文本', exact: true}).last().click();
        assert.equal(await app.evaluate(({clipboard}) => clipboard.readText()), '简洁测试');
        await page.getByLabel('显示格式', {exact: true}).selectOption('hex');
        await page.getByLabel('发送编码', {exact: true}).selectOption('hex');
        assert.equal(await page.getByRole('button', {name: '添加命令', exact: true}).count(), 0);
        await page.getByRole('button', {name: '常用命令', exact: true}).click();
        await page.getByRole('button', {name: '添加命令', exact: true}).click();
        let dialog = page.getByRole('dialog');
        await dialog.getByLabel('名称', {exact: true}).fill('UTF-8 命令');
        await dialog.getByLabel('命令', {exact: true}).fill('abc');
        await dialog.getByRole('button', {name: '确定', exact: true}).click();
        await dialog.getByRole('button', {name: '确定', exact: true}).waitFor();
        assert.equal(await dialog.getByLabel('命令', {exact: true}).inputValue(), 'abc');
        await dialog.getByLabel('编码', {exact: true}).selectOption('1');
        await dialog.getByLabel('命令', {exact: true}).fill('你好');
        await dialog.getByRole('button', {name: '确定', exact: true}).click();
        await dialog.waitFor({state: 'hidden'});
        await page.getByRole('button', {name: '清空', exact: true}).click();
        await page.getByLabel('常用命令面板', {exact: true}).getByRole('button', {name: '发送', exact: true}).click();
        await page.getByText('0xe4 0xbd 0xa0 0xe5 0xa5 0xbd', {exact: true}).nth(1).waitFor();
        await noOverflow();
        await page.getByRole('alert').last().waitFor({state: 'hidden'});
        await page.screenshot({path: path.join(output, 'commands-800x600.png')});
        await page.getByRole('button', {name: '常用命令', exact: true}).click();
        for (const socket of sockets) socket.destroy();
        await page.getByRole('button', {name: '连接', exact: true}).waitFor();
        assert.equal(await page.getByRole('button', {name: '发送', exact: true}).isEnabled(), false);
        await page.getByRole('button', {name: '连接', exact: true}).click();
        await page.getByRole('button', {name: '断开连接', exact: true}).waitFor();
        await sendAndReceive('01 02', '0x01 0x02');
        await page.reload();
        await page.getByRole('button', {name: '断开连接', exact: true}).waitFor();
        await sendAndReceive('03 04', '0x03 0x04');
        console.log('UI: TCP echo, peer disconnect/reconnect, renderer reload and command validation passed.');

        // Import happened before there were any devices. A renderer reload must retain the decoder.
        await pluginSelect.selectOption(example.id);
        await page.getByRole('button', {name: '清空', exact: true}).click();
        const hexInput = page.getByLabel('16进制字符串', {exact: true});
        await hexInput.fill('01 02');
        await hexInput.press('Enter');
        await page.getByText(/待完成 2 字节/).waitFor();
        await hexInput.fill('03 04 A0 A1 A2 A3');
        await hexInput.press('Enter');
        const received = page.getByLabel('接收消息', {exact: true});
        await received.getByText('0x01 0x02 0x03 0x04', {exact: true}).waitFor();
        await received.getByText('0xa0 0xa1 0xa2 0xa3', {exact: true}).waitFor();
        await managerButton.click();
        await removePlugin.click();
        await pluginDialog.getByRole('button', {name: '确认移除', exact: true}).click();
        await removePlugin.waitFor({state: 'hidden'});
        await pluginDialog.getByRole('button', {name: '关闭', exact: true}).click();
        await pluginDialog.waitFor({state: 'hidden'});
        assert.equal(await pluginSelect.inputValue(), 'raw');
        await received.getByText('0x01 0x02', {exact: true}).waitFor();
        await page.reload();
        await pluginSelect.waitFor();
        assert.equal(await pluginSelect.getByRole('option', {name: example.name, exact: true}).count(), 0);
        console.log('UI: invalid/duplicate import, documented decoder, persistence, TCP framing and removal passed.');

        await addDevice('UDP 回显测试', 4, String(await unusedPort('udp')), {port: udp.address().port});
        await sendAndReceive('55 aa 00 ff', '0x55 0xaa 0x00 0xff');
        await page.getByRole('button', {name: '断开连接', exact: true}).click();
        await page.getByRole('button', {name: '连接', exact: true}).click();
        await page.getByRole('button', {name: '断开连接', exact: true}).waitFor();
        await sendAndReceive('a1 b2', '0xa1 0xb2');
        console.log('UI: UDP custom target and reconnect passed.');

        const hardware = await app.evaluate(() => ({serialPath: global.simulatedHardware.serialPath, hidPath: global.simulatedHardware.hidPath}));
        await addDevice('串口模拟测试', 1, hardware.serialPath);
        await sendAndReceive('00 ff 80', '0x00 0xff 0x80');
        await app.evaluate(() => new Promise((resolve, reject) => global.simulatedHardware.serialPorts.at(-1).close(error => error ? reject(error) : resolve())));
        await page.getByRole('button', {name: '连接', exact: true}).waitFor();
        await page.getByRole('button', {name: '连接', exact: true}).click();
        await page.getByRole('button', {name: '断开连接', exact: true}).waitFor();
        await sendAndReceive('11 22', '0x11 0x22');
        await addDevice('HID 模拟测试', 3, hardware.hidPath);
        await sendAndReceive('00 ff 01', '0x00 0xff 0x01');
        await app.evaluate(() => { global.simulatedHardware.hidDevices.at(-1).failNextWrite = true; });
        await page.getByRole('button', {name: '发送', exact: true}).click();
        await page.getByRole('button', {name: '连接', exact: true}).waitFor();
        assert.equal(await page.getByRole('button', {name: '发送', exact: true}).isEnabled(), false);
        await page.getByRole('button', {name: '连接', exact: true}).click();
        await page.getByRole('button', {name: '断开连接', exact: true}).waitFor();
        await sendAndReceive('00 02', '0x00 0x02');
        console.log('UI: simulated serial/HID echo, disconnect and write failure recovery passed.');

        const port = await unusedPort('tcp');
        await addDevice('HTTP 监听测试', 2, String(port));
        assert.equal(await page.getByRole('button', {name: '发送', exact: true}).count(), 0);
        const body = '中文内容\n' + 'a'.repeat(1000);
        const response = await fetch(`http://127.0.0.1:${port}`, {method: 'POST', body});
        assert.equal(response.status, 200);
        await response.text();
        await page.getByText(body, {exact: true}).waitFor();
        await page.getByRole('button', {name: '复制文本', exact: true}).click();
        assert.equal(await app.evaluate(({clipboard}) => clipboard.readText()), body);
        await noOverflow();
        await page.getByRole('alert').last().waitFor({state: 'hidden'});
        await page.screenshot({path: path.join(output, 'http-800x600.png')});
        await page.getByLabel('搜索设备', {exact: true}).fill('tcp');
        assert.equal(await page.getByRole('list', {name: '设备列表'}).getByRole('button').count(), 1);
        await page.getByLabel('搜索设备', {exact: true}).fill('no-match-connection');
        await page.getByText('没有匹配的连接', {exact: true}).waitFor();
        await page.getByRole('button', {name: '清除搜索', exact: true}).click();
        assert.equal(await page.getByRole('list', {name: '设备列表'}).getByRole('button').count(), 5);
        await noOverflow();
        await viewport(1280, 800);
        await noOverflow();
        await page.screenshot({path: path.join(output, 'http-1280x800.png')});
        await page.evaluate(async () => {
            await window.api.send('device/addDevice', {name: '开发服务器', address: 'ssh://demo.internal:22', deviceType: 0, deviceChannelType: 5, option: {username: 'admin'}});
            await window.api.send('device/addDevice', {name: '文件传输', address: 'sftp://demo.internal:22', deviceType: 0, deviceChannelType: 6, option: {username: 'admin'}});
        });
        await page.getByRole('list', {name: '设备列表'}).getByText('TCP 回显测试', {exact: true}).click();
        await sendAndReceive('48 65 6c 6c 6f 20 4e 65 74 57 6f 72 6b', '0x48 0x65 0x6c 0x6c 0x6f 0x20 0x4e 0x65 0x74 0x57 0x6f 0x72 0x6b');
        await page.getByLabel('16进制字符串', {exact: true}).fill('01 03 00 00 00 02 C4 0B');
        await page.getByRole('button', {name: '发送', exact: true}).click();
        await page.getByText('0x01 0x03 0x00 0x00 0x00 0x02 0xc4 0x0b', {exact: true}).waitFor();
        await page.getByRole('alert').last().waitFor({state: 'hidden'});
        await page.screenshot({path: path.join(output, 'workspace-1280x800.png')});
        await viewport(800, 600); await noOverflow();
        await page.screenshot({path: path.join(output, 'workspace-800x600.png')});
        await page.getByRole('list', {name: '设备列表'}).getByText('HTTP 监听测试', {exact: true}).click();
        await page.getByRole('button', {name: '删除设备', exact: true}).click();
        await page.getByRole('dialog').getByRole('button', {name: '取消', exact: true}).click();
        assert.equal((await fetch(`http://127.0.0.1:${port}`)).status, 200);
        await page.getByRole('button', {name: '删除设备', exact: true}).click();
        await page.getByRole('dialog').getByRole('button', {name: '确认删除', exact: true}).click();
        await page.getByRole('list', {name: '设备列表'}).getByText('HTTP 监听测试', {exact: true}).waitFor({state: 'hidden'});
        await assert.rejects(fetch(`http://127.0.0.1:${port}`, {signal: AbortSignal.timeout(3000)}));
        assert.deepEqual(errors, []);
        console.log('UI: HTTP receive/copy/delete, long content, 800×600 and 1280×800 layout passed; no renderer exceptions.');
    } catch (error) {
        if (app) await (await app.firstWindow()).screenshot({path: path.join(output, 'failure.png')}).catch(() => {});
        throw error;
    } finally {
        await app?.close();
        for (const socket of sockets) socket.destroy();
        tcp.close(); udp.close();
        await fs.rm(profile, {recursive: true, force: true, maxRetries: 5, retryDelay: 100});
    }
})().catch(error => { console.error(error); process.exitCode = 1; });
