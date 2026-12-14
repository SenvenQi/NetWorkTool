import { AsyncQueue } from "../../commons/asyncQueue";
import {Device} from "../entities/device";
import {IDeviceContext} from "../../domains/ideviceContext";
import {IDatabaseManager} from "./DatabaseManager";
import {Command} from "../entities/command";

export class DeviceRepo implements IDeviceContext {
    private readonly writes = new AsyncQueue();
    private databaseManager: IDatabaseManager;

    constructor(@IDatabaseManager databaseManager: IDatabaseManager) {
        this.databaseManager = databaseManager;
    }

    public async addCommand(name: string, command: string): Promise<Command> {
        return this.writes.run(async () => {
            await this.databaseManager.ready;
            return await this.databaseManager.dataSource.manager.save(new Command(name, command));
        });
    }

    public async addDevice(name: string, address: string, option: string, type: number, channelType: number) {
        return this.writes.run(async () => {
            await this.databaseManager.ready;
            return this.databaseManager.dataSource.transaction(async manager => {
                if (await manager.findOneBy(Device, { address })) throw new Error("不可添加同地址设备");
                return manager.save(new Device(name, address, option || "{}", type, channelType));
            });
        });
    }

    public async removeDevice(address: string) {
        return this.writes.run(async () => {
            await this.databaseManager.ready;
            const deviceRepository = this.databaseManager.dataSource.getRepository(Device)
            const device = await deviceRepository.findOneBy({address: address})
            if (device) return deviceRepository.remove(device);
        });
    }

    public async getDevice(address: string) {
        await this.databaseManager.ready;
        return await this.databaseManager.dataSource.getRepository(Device).findOneBy({address: address})
    }

    public async getAllDevice() {
        await this.databaseManager.ready;
        return await this.databaseManager.dataSource.getRepository(Device).find()
    }

    async getCredential(id: string) {
        const device = await this.databaseManager.dataSource.getRepository(Device)
            .findOne({where: {id}, select: {id: true, credential: true}});
        return device?.credential;
    }

    async setCredential(id: string, credential: string) {
        await this.writes.run(() => this.databaseManager.dataSource.manager.update(Device, {id}, {credential}));
    }

    async updateDevice(address: string, changes: Partial<Device>) {
        return this.writes.run(() => this.databaseManager.dataSource.transaction(async manager => {
            const device = await manager.findOneBy(Device, {address});
            if (!device) throw new Error("设备不存在");
            if (address !== changes.address && await manager.findOneBy(Device, {address: changes.address}))
                throw new Error("不可使用已有设备地址");
            if (address !== changes.address || device.channelType !== changes.channelType || device.option !== changes.option)
                device.credential = null;
            return manager.save(Object.assign(device, changes));
        }));
    }

    public async loadCommand() {
        await this.databaseManager.ready;
        const commandRepository = this.databaseManager.dataSource.getRepository(Command)
        return await commandRepository.find();
    }
}
