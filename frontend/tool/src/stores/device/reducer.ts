import {actionTypes} from './actions'
import {MessageType} from "../../models/messageType";

const initialState = {
    error: false,
    deviceSaveStatus: "idle",
    commandSaveStatus: "idle",
    requestError: null,
    devices: [],
    messages: [],
    streamGenerations: {} as Record<string, number>,
    selectedMessages: [],
    ports: [],
    selectedDevice: null,
    hidPaths: [],
    commands: []
}

function reducer(state: any = initialState, action: any) {

    switch (action.type) {
        case actionTypes.ADD_DEVICE:
            return {...state, deviceSaveStatus: "pending"};
        case actionTypes.ADD_COMMAND:
            return {...state, commandSaveStatus: "pending"};
        case "REQUEST_FAILED":
            return {...state, requestError: action.data,
                deviceSaveStatus: action.data.actionType === actionTypes.ADD_DEVICE ? "failed" : state.deviceSaveStatus,
                commandSaveStatus: action.data.actionType === actionTypes.ADD_COMMAND ? "failed" : state.commandSaveStatus};
        case actionTypes.CALL_BACK_ADD_COMMAND:
            return {
                ...state,
                commandSaveStatus: "success",
                commands:[...state.commands,action.data]
            }
        case actionTypes.SET_HID_DEVCIE:
            return {
                ...state,
                hidPaths: action.data
            }
        case actionTypes.CALL_BACK_INIT_DATA:
            const loadedDevices = action.data.map((item: any) => ({
                deviceType: item.type,
                state: item.state === true,
                name: item.name,
                option: JSON.parse(item.option || "{}"),
                selected: false,
                deviceChannelType: item.channelType,
                address: item.address
            }));
            return {
                ...state,
                selectedDevice: loadedDevices.find((item: any) => item.address === state.selectedDevice?.address) ?? loadedDevices[0] ?? null,
                devices: loadedDevices
            };
        case actionTypes.RECIVE_MESSAGE:
            switch (action.data.messageType) {
                case MessageType.Info:
                    return {
                        ...state,
                        messages: [...state.messages, {...action.data.message, streamGeneration: state.streamGenerations?.[action.data.message.address] || 0}].slice(-1000)
                    }
                case MessageType.ChangeState:
                case MessageType.Error:
                    const tempDevices = state.devices.map((device: any) => {
                        if (device.address === action.data.message.address && typeof action.data.message.success === "boolean") {
                            return {...device, state: action.data.message.success}
                        }
                        return device;
                    });
                    const tempSelectedDevice = tempDevices.find((item: any) => item.address === state.selectedDevice?.address);
                    return {
                        ...state,
                        devices: tempDevices,
                        streamGenerations: action.data.message.success === false
                            ? {...state.streamGenerations, [action.data.message.address]: (state.streamGenerations?.[action.data.message.address] || 0) + 1}
                            : state.streamGenerations,
                        selectedDevice: tempSelectedDevice ?? null
                    }
                default:
                    return state;
            }
        case actionTypes.CALL_BACK_ADD_DEVICE:
            const device = {
                deviceType: action.data.type,
                state: false,
                name: action.data.name,
                option: JSON.parse(action.data.option || "{}"),
                selected: false,
                deviceChannelType: action.data.channelType,
                address: action.data.address
            }
            return {
                ...state,
                deviceSaveStatus: "success",
                messages: action.data.originalAddress && action.data.originalAddress !== device.address
                    ? state.messages.filter((item: any) => item.address !== action.data.originalAddress) : state.messages,
                devices: action.data.originalAddress
                    ? state.devices.map((item: any) => item.address === action.data.originalAddress ? device : item)
                    : [...state.devices.map((item: any) => ({...item, selected: false})), device],
                selectedDevice: device
            };
        case actionTypes.CALL_BACK_REMOVE_DEVICE:
            if (action.data) {
                const remaining = state.devices.filter((item: any) => item.address !== action.data);
                const selectDevice = remaining.find((item: any) => item.address === state.selectedDevice?.address) ?? remaining[0] ?? null;
                return {
                    ...state,
                    devices: state.devices.filter((item: any) => {
                        return item.address !== action.data
                    }),
                    selectedDevice: selectDevice,
                    messages: state.messages.filter((item: any) => item.address !== action.data)
                }
            }
            return state;
        case actionTypes.SELECT_DEVICE:
            return {
                ...state,
                devices: state.devices.map((item: any) => ({...item, selected: item.address === action.data.address})),
                selectedDevice: state.devices.find((item: any) => item.address === action.data.address)
            };
        case actionTypes.SET_PORTS:
            return {
                ...state,
                ports: action.data
            };
        case actionTypes.CLEAR_DEVICE_MESSAGE:
            return {
                ...state,
                messages: state.messages.filter((item: any) => item.address !== action.data)
            }
        case actionTypes.LOAD_COMMAND:
            return {
                ...state,
                commands: action.data
            }
        default:
            return state
    }
}

export default reducer
