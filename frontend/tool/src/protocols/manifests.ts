import {
  MAX_FRAME_BYTES,
  ProtocolDecoder,
  ProtocolRegistry,
  protocolRegistry,
} from "./index";

export const MAX_PLUGIN_FILE_BYTES = 16 * 1024;
export const PLUGIN_STORAGE_KEY = "networktool.protocol-manifests.v1";
const MAX_PLUGINS = 32;
const MAX_DELIMITER_BYTES = 16;

export interface PluginManifest {
  schemaVersion: 1;
  id: string;
  name: string;
  framing: { type: "fixed"; bytes: number } | { type: "delimiter"; hex: string };
}

function fields(value: unknown, allowed: string[], location: string): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error(`${location} 必须是 JSON 对象`);
  }
  const extra = Object.keys(value).find(key => !allowed.includes(key));
  if (extra !== undefined) throw new Error(`${location} 包含未知字段 ${extra}`);
  return value as Record<string, unknown>;
}

function validateManifest(value: unknown): PluginManifest {
  const input = fields(value, ["schemaVersion", "id", "name", "framing"], "插件");
  if (input.schemaVersion !== 1) throw new Error("插件需要 schemaVersion: 1");
  const { id } = input;
  if (typeof id !== "string" || !/^[a-z][a-z0-9-]{0,63}$/.test(id)) {
    throw new Error("id 需要以小写字母开头，限 1–64 个小写字母、数字或连字符");
  }
  const name = typeof input.name === "string" ? input.name.trim() : "";
  if (!name || Array.from(name).length > 64 || /[\u0000-\u001f\u007f-\u009f]/.test(name)) {
    throw new Error("name 需要 1–64 个字符，且不能包含控制字符");
  }
  const rule = fields(input.framing, ["type", "bytes", "hex"], "framing");
  let framing: PluginManifest["framing"];
  if (rule.type === "fixed") {
    fields(rule, ["type", "bytes"], "fixed");
    if (typeof rule.bytes !== "number" || !Number.isInteger(rule.bytes) || rule.bytes < 1 || rule.bytes > MAX_FRAME_BYTES) {
      throw new Error("fixed.bytes 必须是 1–1048576 之间的整数");
    }
    framing = { type: "fixed", bytes: rule.bytes };
  } else if (rule.type === "delimiter") {
    fields(rule, ["type", "hex"], "delimiter");
    const hex = typeof rule.hex === "string" ? rule.hex.trim() : "";
    if (!/^(?:[\da-fA-F]{2}\s*)+$/.test(hex)) throw new Error("delimiter.hex 需要完整的十六进制字节，例如 0D 0A");
    const bytes = hex.match(/[\da-fA-F]{2}/g)!;
    if (bytes.length > MAX_DELIMITER_BYTES) throw new Error("分隔符最多 16 字节");
    framing = { type: "delimiter", hex: bytes.join(" ").toUpperCase() };
  } else {
    throw new Error("framing.type 仅支持 fixed 或 delimiter");
  }
  return { schemaVersion: 1, id, name, framing };
}

export function parsePluginManifest(text: string): PluginManifest {
  if (text.length > MAX_PLUGIN_FILE_BYTES || new TextEncoder().encode(text).length > MAX_PLUGIN_FILE_BYTES) {
    throw new Error("插件文件不能超过 16 KiB");
  }
  let value: unknown;
  try {
    value = JSON.parse(text.replace(/^\uFEFF/, ""));
  } catch {
    throw new Error("插件文件必须是有效的 UTF-8 JSON");
  }
  return validateManifest(value);
}

export function addPluginManifest(manifests: PluginManifest[], manifest: PluginManifest): PluginManifest[] {
  if (protocolRegistry.list().some(plugin => plugin.id === manifest.id) || manifests.some(plugin => plugin.id === manifest.id)) {
    throw new Error(`插件 id 重复：${manifest.id}`);
  }
  if (manifests.length >= MAX_PLUGINS) throw new Error("最多可导入 32 个协议插件");
  return [...manifests, manifest];
}

export function loadPluginManifests(serialized: string | null): PluginManifest[] {
  if (serialized === null) return [];
  // Only normalized manifests are persisted. Bound even hand-edited storage before parsing.
  if (serialized.length > MAX_PLUGINS * MAX_PLUGIN_FILE_BYTES) throw new Error("已保存的协议插件数据过大");
  let values: unknown;
  try { values = JSON.parse(serialized); }
  catch { throw new Error("已保存的协议插件 JSON 损坏"); }
  if (!Array.isArray(values) || values.length > MAX_PLUGINS) throw new Error("已保存的协议插件列表无效");
  let result: PluginManifest[] = [];
  for (const value of values) result = addPluginManifest(result, validateManifest(value));
  return result;
}

// A single receive block can contain more frames than the receive pane retains.
function keepFrame(frames: Uint8Array[], frame: Uint8Array) {
  frames.push(frame);
  if (frames.length === 2000) frames.splice(0, 1000);
}

function fixedDecoder(size: number): ProtocolDecoder {
  let partial: Uint8Array | undefined;
  let used = 0;
  return {
    pending: () => used,
    push(bytes) {
      const frames: Uint8Array[] = [];
      let offset = 0;
      if (partial) {
        const take = Math.min(size - used, bytes.length);
        partial.set(bytes.subarray(0, take), used);
        used += take;
        if (used < size) return frames;
        frames.push(partial);
        partial = undefined;
        used = 0;
        offset = take;
      }
      // Drop old complete frames before allocating, keeping the same 1000-frame window as the pane.
      const complete = Math.floor((bytes.length - offset) / size);
      offset += Math.max(0, complete - 1000) * size;
      while (offset + size <= bytes.length) {
        frames.push(bytes.slice(offset, offset + size));
        offset += size;
      }
      if (offset < bytes.length) {
        partial = new Uint8Array(size);
        partial.set(bytes.subarray(offset));
        used = bytes.length - offset;
      }
      return frames.slice(-1000);
    },
  };
}

function delimiterDecoder(hex: string): ProtocolDecoder {
  const delimiter = Uint8Array.from(hex.split(" "), byte => parseInt(byte, 16));
  // Prefix fallback lets self-overlapping delimiters match across arbitrary receive blocks.
  const prefix = new Uint8Array(delimiter.length);
  for (let i = 1, j = 0; i < delimiter.length; i++) {
    while (j > 0 && delimiter[i] !== delimiter[j]) j = prefix[j - 1];
    if (delimiter[i] === delimiter[j]) j++;
    prefix[i] = j;
  }
  let matched = 0;
  let used = 0;
  let partial = new Uint8Array(256);
  return {
    pending: () => used,
    push(bytes) {
      const frames: Uint8Array[] = [];
      for (let i = 0; i < bytes.length; i++) {
        const byte = bytes[i];
        if (used === partial.length) {
          const larger = new Uint8Array(Math.min(used * 2, MAX_FRAME_BYTES + delimiter.length));
          larger.set(partial);
          partial = larger;
        }
        partial[used++] = byte;
        while (matched > 0 && byte !== delimiter[matched]) matched = prefix[matched - 1];
        if (byte === delimiter[matched]) matched++;
        if (used - matched > MAX_FRAME_BYTES) {
          used = matched = 0;
          throw new Error("报文超过 1 MiB");
        }
        if (matched === delimiter.length) {
          keepFrame(frames, partial.slice(0, used - matched));
          used = matched = 0;
        }
      }
      return frames.slice(-1000);
    },
  };
}

export function createPluginRegistry(manifests: PluginManifest[]): ProtocolRegistry {
  const registry = new ProtocolRegistry();
  for (const plugin of protocolRegistry.list()) registry.register(plugin);
  for (const { id, name, framing } of manifests) {
    registry.register({
      id, name,
      create: () => framing.type === "fixed" ? fixedDecoder(framing.bytes) : delimiterDecoder(framing.hex),
    });
  }
  return registry;
}
