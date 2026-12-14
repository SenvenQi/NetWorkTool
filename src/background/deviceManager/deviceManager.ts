import SshDeviceClient from "./sshDeviceClient";
import IDeviceOption from "../domains/deviceOption";
import DeviceSocketClient from './deviceSocketClient'
import {Buffer} from "buffer";
import {IDeviceManager} from "../domains/ideviceManager";
import DeviceSerialportClient from "./deviceSerialportClient";
import IDevice from "../domains/device";
import {DeviceChannelType} from "../domains/deviceChannelType";
import {MessageType} from "../domains/messageType";
import {IMainWindowService, IWindowService, ResultMessage} from "../service/windowService";
import DeviceHttpServer from "./deviceHttpServer";
import HidDeviceClient from "./hidDeviceClient";
import UdpDeviceClient from "./udpDeviceClient";

export default class DeviceManager implements IDeviceManager {
    private readonly connecting = new Set<string>();
    public deviceClients: IDevice[];
    constructor(@IMainWindowService private windowService:IWindowService) {
        this.deviceClients = [];
    }

    sendMessage(data:ResultMessage){
        this.windowService.sendMessage(data);
    }

    isActive(address: string) {
        return this.connecting.has(address) || this.deviceClients.some(client => client.address === address && client.state);
    }

    addDeviceClient(deviceOptions: IDeviceOption): void | Promise<void> {
        let device = this.deviceClients.find(item => item.address === deviceOptions.address);
        if (!device) {
            let deviceClient: IDevice & { connect(): void | Promise<void> };
            // Events from a disposed connection must never mutate its replacement.
            const push = (data: ResultMessage) => {
                if (!this.deviceClients.includes(deviceClient)) return;
                if (data.type === "RECIVE_MESSAGE" && typeof data.data.message?.success === "boolean") {
                    this.connecting.delete(deviceOptions.address);
                }
                this.sendMessage(data);
            };
            const remove = (address: string) => {
                if (this.deviceClients.includes(deviceClient)) this.removeDeviceClient(address);
            };
            switch (deviceOptions.deviceChannelType) {
                case DeviceChannelType.Ssh:
                case DeviceChannelType.Sftp:
                    deviceClient = new SshDeviceClient(deviceOptions, push);
                    break;
                case DeviceChannelType.HttpServer:
                    deviceClient = new DeviceHttpServer(deviceOptions,push,remove)
                    break;
                case DeviceChannelType.Serialport:
                    deviceClient = new DeviceSerialportClient(deviceOptions,push,remove)
                    break;
                case DeviceChannelType.Socket:
                    deviceClient = new DeviceSocketClient(deviceOptions,push,remove)
                    break;
                case DeviceChannelType.HidDevice:
                    deviceClient = new HidDeviceClient(deviceOptions,push,remove)
                    break;
                case DeviceChannelType.UdpDevice:
                    deviceClient = new UdpDeviceClient(deviceOptions,push,remove)
                    break;
            }
            if (!deviceClient) throw new Error("不支持的设备通道");
            this.deviceClients.push(deviceClient);
            this.connecting.add(deviceOptions.address);
            try { return deviceClient.connect(); } catch (error) {
                this.removeDeviceClient(deviceOptions.address);
                throw error;
            }
        } else if (device.state === false && !this.connecting.has(device.address)) {
            this.removeDeviceClient(device.address);
            return this.addDeviceClient(deviceOptions);
        } else if (device instanceof SshDeviceClient) {
            return device.connect();
        }
    }

    sendMessageByAddress(address: string, command: Buffer) {
        const deviceClient = this.deviceClients.find(item => item.address === address);
        if (!deviceClient || !deviceClient.state) throw new Error("设备未连接");
        if (deviceClient.sendMessage(command) === false) throw new Error("此设备不支持发送");
    }

    removeDeviceClient(address: string): void {
        const deviceClient = this.deviceClients.find(item => item.address === address);
        if (deviceClient) {
            this.deviceClients = this.deviceClients.filter(item => item !== deviceClient);
            this.connecting.delete(address);
            deviceClient.state = false;
            try { deviceClient.dispose(); }
            catch (error) {
                this.windowService.sendMessage({type: "RECIVE_MESSAGE", data: {messageType: MessageType.Error,
                    message: {success: false, address, info: `关闭设备失败: ${error}`}}});
            }
            this.windowService.sendMessage({type:"RECIVE_MESSAGE",data:{ messageType: MessageType.ChangeState, message: { success: false, address: address, info: "连接已断开" } }})

        }
    }
}
