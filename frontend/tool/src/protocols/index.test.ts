import { describe, expect, it } from "vitest";
import { decodeHistory, formatBytes, MAX_FRAME_BYTES, protocolRegistry, ProtocolRegistry } from "./index";
const bytes = (text: string) => new TextEncoder().encode(text);
describe("protocol plugins", () => {
  it("handles split UTF-8 and coalesced CRLF records", () => {
    const decoder = protocolRegistry.get("line").create();
    const input = bytes("你好\r\nnext\n");
    expect(decoder.push(input.slice(0, 2))).toEqual([]);
    expect(decoder.push(input.slice(2)).map(frame => formatBytes(frame, "text"))).toEqual(["你好", "next"]);
    expect(decoder.pending()).toBe(0);
  });
  it("keeps independent decoders and rejects duplicate plugin IDs", () => {
    const a = protocolRegistry.get("line").create();
    const b = protocolRegistry.get("line").create();
    a.push(bytes("partial"));
    expect(b.push(bytes("ok\n")).map(frame => formatBytes(frame, "text"))).toEqual(["ok"]);
    const registry = new ProtocolRegistry();
    registry.register(protocolRegistry.get("raw"));
    expect(() => registry.register(protocolRegistry.get("raw"))).toThrow(/重复/);
  });
  it("handles split length headers and multiple binary frames", () => {
    const decoder = protocolRegistry.get("length32").create();
    expect(decoder.push(new Uint8Array([0, 0]))).toEqual([]);
    expect(decoder.push(new Uint8Array([0, 2, 0, 255, 0, 0, 0, 0]))).toEqual([new Uint8Array([0, 255]), new Uint8Array()]);
  });
  it("isolates malformed frames while retaining the raw history", () => {
    const messages = [{ message: [255, 255, 255, 255] }, { message: [0, 0, 0, 1, 65] }];
    const result = decodeHistory(messages, "length32");
    expect(result.errors).toHaveLength(1);
    expect(formatBytes(result.records[0].message, "text")).toBe("A");
    expect(decodeHistory(messages, "raw").records).toHaveLength(2);
  });
  it("accepts exactly 1 MiB followed by a split CRLF terminator", () => {
    const decoder = protocolRegistry.get("line").create();
    expect(decoder.push(new Uint8Array(MAX_FRAME_BYTES))).toEqual([]);
    expect(decoder.push(bytes("\r"))).toEqual([]);
    const frames = decoder.push(bytes("\n"));
    expect(frames).toHaveLength(1);
    expect(frames[0].byteLength).toBe(MAX_FRAME_BYTES);
    expect(decoder.takeErrors?.()).toEqual([]);
  });

  it("keeps good lines around an oversized line in the same receive block", () => {
    const head = bytes("first\n");
    const tail = bytes("\nlast\n");
    const input = new Uint8Array(head.length + MAX_FRAME_BYTES + 1 + tail.length);
    input.set(head);
    input.set(tail, input.length - tail.length);
    const decoded = decodeHistory([{ message: input }], "line");
    expect(decoded.records.map(record => formatBytes(record.message, "text"))).toEqual(["first", "last"]);
    expect(decoded.errors).toHaveLength(1);
    expect(decoded.pending).toBe(0);
  });

  it("does not join partial frames across reconnects", () => {
    const decoded = decodeHistory([
      { message: bytes("old"), streamGeneration: 0 },
      { message: bytes("new\n"), streamGeneration: 1 },
    ], "line");
    expect(decoded.records.map(record => formatBytes(record.message, "text"))).toEqual(["new"]);
  });
  it("formats bytes and preserves malformed JSON as text", () => {
    expect(formatBytes(new Uint8Array([0, 255]), "binary")).toBe("00000000 11111111");
    expect(formatBytes(new Uint8Array([0, 255]), "decimal")).toBe("0 255");
    expect(formatBytes(bytes('{"a":1}'), "json")).toBe('{\n  "a": 1\n}');
    expect(formatBytes(bytes("invalid"), "json")).toContain("invalid");
  });
});
