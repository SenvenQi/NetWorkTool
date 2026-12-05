/** Build-time protocol plugins. Each decoder belongs to one receive history. */
export interface ProtocolDecoder {
  push(bytes: Uint8Array): Uint8Array[];
  pending(): number;
}
export interface ProtocolPlugin {
  id: string;
  name: string;
  create(): ProtocolDecoder;
}
export const MAX_FRAME_BYTES = 1024 * 1024;
export class ProtocolRegistry {
  private plugins = new Map<string, ProtocolPlugin>();
  register(plugin: ProtocolPlugin) {
    if (!/^[a-z][a-z0-9-]*$/.test(plugin.id) || this.plugins.has(plugin.id))
      throw new Error(`无效或重复的协议插件: ${plugin.id}`);
    this.plugins.set(plugin.id, plugin);
  }
  list() { return Array.from(this.plugins.values()); }
  get(id: string) {
    const plugin = this.plugins.get(id);
    if (!plugin) throw new Error(`未知协议插件: ${id}`);
    return plugin;
  }
}
function framed(mode: "line" | "length"): ProtocolDecoder {
  let pending = new Uint8Array(0);
  return {
    pending: () => pending.length,
    push(bytes) {
      const merged = new Uint8Array(pending.length + bytes.length);
      merged.set(pending); merged.set(bytes, pending.length);
      pending = new Uint8Array(0);
      const frames: Uint8Array[] = [];
      let start = 0;
      while (start < merged.length) {
        if (mode === "line") {
          const end = merged.indexOf(10, start);
          if (end < 0) break;
          if (end - start > MAX_FRAME_BYTES) throw new Error("报文超过 1 MiB");
          frames.push(merged.slice(start, end > start && merged[end - 1] === 13 ? end - 1 : end));
          start = end + 1;
        } else {
          if (merged.length - start < 4) break;
          const length = new DataView(merged.buffer, merged.byteOffset + start, 4).getUint32(0);
          if (length > MAX_FRAME_BYTES) throw new Error("长度字段超过 1 MiB，请检查协议选择");
          if (merged.length - start - 4 < length) break;
          frames.push(merged.slice(start + 4, start + 4 + length));
          start += 4 + length;
        }
        if (frames.length >= 2000) frames.splice(0, frames.length - 1000);
      }
      pending = merged.slice(start);
      if (pending.length > MAX_FRAME_BYTES + (mode === "length" ? 4 : 0)) {
        pending = new Uint8Array(0);
        throw new Error("未完成报文超过 1 MiB");
      }
      return frames.slice(-1000);
    },
  };
}
export const protocolRegistry = new ProtocolRegistry();
protocolRegistry.register({ id: "raw", name: "原始数据", create: () => ({ push: bytes => [bytes], pending: () => 0 }) });
protocolRegistry.register({ id: "line", name: "按行 LF / CRLF", create: () => framed("line") });
protocolRegistry.register({ id: "length32", name: "4 字节大端长度", create: () => framed("length") });
export type DisplayFormat = "hex" | "text" | "json" | "binary" | "decimal";
export function formatBytes(bytes: Uint8Array, format: string): string {
  if (format === "hex") return Array.from(bytes, byte => "0x" + byte.toString(16).padStart(2, "0")).join(" ");
  if (format === "binary") return Array.from(bytes, byte => byte.toString(2).padStart(8, "0")).join(" ");
  if (format === "decimal") return Array.from(bytes).join(" ");
  const text = new TextDecoder().decode(bytes);
  if (format === "json") {
    try { return JSON.stringify(JSON.parse(text), null, 2); }
    catch { return `无效 JSON（保留原文）\n${text}`; }
  }
  return text;
}
export function decodeHistory(messages: any[], id: string, registry: ProtocolRegistry = protocolRegistry) {
  const records: any[] = [];
  const errors: string[] = [];
  let decoder = registry.get(id).create();
  let generation = messages[0]?.streamGeneration;
  for (const message of messages) {
    if (message.streamGeneration !== generation) {
      decoder = registry.get(id).create();
      generation = message.streamGeneration;
    }
    try {
      for (const bytes of decoder.push(new Uint8Array(message.message)))
        records.push({ ...message, message: bytes });
      if (records.length > 1000) records.splice(0, records.length - 1000);
    } catch (error) {
      errors.push(error instanceof Error ? error.message : String(error));
      decoder = registry.get(id).create();
    }
  }
  return { records: records.slice(-1000), errors, pending: decoder.pending() };
}
