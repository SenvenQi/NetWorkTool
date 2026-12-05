import { formatJsonText } from "./formatJson";

import { delimitedDecoder, MAX_FRAME_BYTES } from "./delimited";

/** Build-time protocol plugins. Each decoder belongs to one receive history. */
export interface ProtocolDecoder {
  push(bytes: Uint8Array): Uint8Array[];
  pending(): number;
  /** Drain recoverable frame errors after push without discarding sibling frames. */
  takeErrors?(): string[];
}
export interface ProtocolPlugin {
  id: string;
  name: string;
  create(): ProtocolDecoder;
}
export { MAX_FRAME_BYTES };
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
function lengthDecoder(): ProtocolDecoder {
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
        if (merged.length - start < 4) break;
        const length = new DataView(merged.buffer, merged.byteOffset + start, 4).getUint32(0);
        if (length > MAX_FRAME_BYTES) throw new Error("长度字段超过 1 MiB，请检查协议选择");
        if (merged.length - start - 4 < length) break;
        frames.push(merged.slice(start + 4, start + 4 + length));
        start += 4 + length;
        if (frames.length >= 2000) frames.splice(0, frames.length - 1000);
      }
      pending = merged.slice(start);
      if (pending.length > MAX_FRAME_BYTES + 4) {
        pending = new Uint8Array(0);
        throw new Error("未完成报文超过 1 MiB");
      }
      return frames.slice(-1000);
    },
  };
}
export const protocolRegistry = new ProtocolRegistry();
protocolRegistry.register({ id: "raw", name: "原始数据", create: () => ({ push: bytes => [bytes], pending: () => 0 }) });
protocolRegistry.register({ id: "line", name: "按行 LF / CRLF", create: () => delimitedDecoder(Uint8Array.of(10), true) });
protocolRegistry.register({ id: "length32", name: "4 字节大端长度", create: lengthDecoder });
export type DisplayFormat = "hex" | "text" | "json" | "binary" | "decimal";
export function formatBytes(bytes: Uint8Array, format: string): string {
  if (format === "hex") return Array.from(bytes, byte => "0x" + byte.toString(16).padStart(2, "0")).join(" ");
  if (format === "binary") return Array.from(bytes, byte => byte.toString(2).padStart(8, "0")).join(" ");
  if (format === "decimal") return Array.from(bytes).join(" ");
  const text = new TextDecoder().decode(bytes);
  return format === "json" ? formatJsonText(text) : text;
}
export interface ReceiveBlock {
  message: ArrayLike<number>;
  streamGeneration?: number;
  time?: number;
  address?: string;
}

type Frame = ReceiveBlock & { message: Uint8Array };
type History = { records: Frame[]; errors: string[]; pending: number };

// Redux appends immutable receive blocks and evicts from the front. Keep the
// decoder at the last consumed byte even as the first retained block changes.
export function createHistoryReader(plugin: ProtocolPlugin) {
  let decoder = plugin.create();
  let previous: readonly ReceiveBlock[] = [];
  let generation: number | undefined;
  let snapshot: History = { records: [], errors: [], pending: 0 };
  const sourceOf = new WeakMap<Frame, ReceiveBlock>();
  let notices: { block: ReceiveBlock; text: string }[] = [];

  return (blocks: readonly ReceiveBlock[]): History => {
    // Check that the new prefix is exactly the old suffix. An empty overlap
    // means a clear, replaced history, or a gap: replay with a fresh decoder.
    const start = previous.indexOf(blocks[0]);
    const overlap = start < 0 ? 0 : previous.length - start;
    const continues = overlap > 0 && overlap <= blocks.length
      && previous.slice(start).every((block, index) => block === blocks[index]);
    if (continues && start === 0 && overlap === blocks.length) return snapshot;

    let records: Frame[] = [];
    if (continues) {
      if (start === 0) {
        records = snapshot.records.slice();
      } else {
        const retained = new Set(blocks.slice(0, overlap));
        records = snapshot.records.filter(frame => retained.has(sourceOf.get(frame)!));
        notices = notices.filter(notice => retained.has(notice.block));
      }
    } else {
      if (previous.length) decoder = plugin.create();
      generation = blocks[0]?.streamGeneration;
      notices = [];
    }

    for (let i = continues ? overlap : 0; i < blocks.length; i++) {
      const block = blocks[i];
      if (generation !== block.streamGeneration) {
        decoder = plugin.create();
        generation = block.streamGeneration;
      }
      try {
        for (const bytes of decoder.push(new Uint8Array(block.message))) {
          const frame = { ...block, message: bytes };
          sourceOf.set(frame, block);
          records.push(frame);
        }
        for (const text of decoder.takeErrors?.() ?? []) notices.push({ block, text });
      } catch (error) {
        notices.push({ block, text: error instanceof Error ? error.message : String(error) });
        decoder = plugin.create();
      }
      if (records.length > 1000) records = records.slice(-1000);
      if (notices.length > 1000) notices = notices.slice(-1000);
    }
    previous = blocks;
    snapshot = { records, errors: notices.map(notice => notice.text), pending: decoder.pending() };
    return snapshot;
  };
}

export function decodeHistory(messages: readonly ReceiveBlock[], id: string, registry: ProtocolRegistry = protocolRegistry) {
  return createHistoryReader(registry.get(id))(messages);
}
