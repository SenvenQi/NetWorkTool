import { describe, expect, it } from "vitest";
import fourExample from "../../../../examples/plugins/demo-four.json";
import crlfExample from "../../../../examples/plugins/demo-crlf.json";
import { decodeHistory, MAX_FRAME_BYTES } from "./index";
import {
  addPluginManifest,
  createPluginRegistry,
  loadPluginManifests,
  MAX_PLUGIN_FILE_BYTES,
  parsePluginManifest,
} from "./manifests";

const fixed = {
  schemaVersion: 1,
  id: "test-fixed",
  name: "两字节",
  framing: { type: "fixed", bytes: 2 },
};
const parse = (input: unknown) => parsePluginManifest(JSON.stringify(input));
const bytes = (...values: number[]) => Uint8Array.from(values);

function delimited(hex: string) {
  const manifest = parse({ ...fixed, framing: { type: "delimiter", hex } });
  return createPluginRegistry([manifest]).get(manifest.id).create();
}

describe("imported protocol manifests", () => {
  it("decodes the documented byte sequences with the shipped JSON files", () => {
    const registry = createPluginRegistry([parse(fourExample), parse(crlfExample)]);
    const four = registry.get("demo-four").create();
    expect(four.push(bytes(1, 2))).toEqual([]);
    expect(four.push(bytes(3, 4, 160, 161, 162, 163)))
      .toEqual([bytes(1, 2, 3, 4), bytes(160, 161, 162, 163)]);

    const crlf = registry.get("demo-crlf").create();
    expect(crlf.push(bytes(65, 13))).toEqual([]);
    expect(crlf.push(bytes(10, 66, 13, 10))).toEqual([bytes(65), bytes(66)]);
  });

  it("restores a decoder from persisted JSON and discards pre-reconnect fragments", () => {
    const empty = loadPluginManifests(null);
    const added = addPluginManifest(empty, parse(fixed));
    const registry = createPluginRegistry(loadPluginManifests(JSON.stringify(added)));
    const history = [
      { message: [9], streamGeneration: 1 },
      { message: [1], streamGeneration: 2 },
      { message: [2, 3, 4, 5], streamGeneration: 2 },
    ];
    const decoded = decodeHistory(history, fixed.id, registry);
    expect(decoded.records.map(record => record.message)).toEqual([bytes(1, 2), bytes(3, 4)]);
    expect(decoded.pending).toBe(1);
    expect(decoded.errors).toEqual([]);
    expect(empty).toEqual([]);
    expect(registry.get("raw").id).toBe("raw");
  });

  it("rejects collisions, capacity overflow and corrupt storage", () => {
    const existing = Array.from({ length: 32 }, (_, index) => parse({ ...fixed, id: `test-${index}` }));
    expect(() => addPluginManifest([], parse({ ...fixed, id: "raw" }))).toThrow();
    expect(() => addPluginManifest([existing[0]], existing[0])).toThrow();
    expect(() => addPluginManifest(existing, parse(fixed))).toThrow();
    expect(existing).toHaveLength(32);
    for (const corrupt of ["[", "{}", JSON.stringify([existing[0], existing[0]])]) {
      expect(() => loadPluginManifests(corrupt)).toThrow();
    }
  });

  it("rejects unsupported or ambiguous declarations and oversized files", () => {
    for (const invalid of [
      { ...fixed, schemaVersion: 2 },
      { ...fixed, id: "Demo()" },
      { ...fixed, name: "  " },
      { ...fixed, script: "return 1" },
      { ...fixed, framing: { ...fixed.framing, unknown: 1 } },
      ...[0, -1, 1.5, MAX_FRAME_BYTES + 1, "2"].map(size => ({
        ...fixed, framing: { type: "fixed", bytes: size },
      })),
      ...["", "1", "xx", "ff".repeat(17)].map(hex => ({
        ...fixed, framing: { type: "delimiter", hex },
      })),
    ]) {
      expect(() => parse(invalid)).toThrow();
    }
    const json = JSON.stringify(fixed);
    // The Chinese name makes this more than 16 KiB in UTF-8 despite its JS length.
    expect(() => parsePluginManifest(json.padEnd(MAX_PLUGIN_FILE_BYTES, " "))).toThrow();
  });

  it("matches a self-overlapping delimiter split across chunks and preserves empty frames", () => {
    const decoder = delimited("aa AA bb");
    expect(decoder.push(bytes(1, 170, 170))).toEqual([]);
    expect(decoder.pending()).toBe(3);
    expect(decoder.push(bytes(170, 187, 170, 170, 187, 2)))
      .toEqual([bytes(1, 170), bytes()]);
    expect(decoder.pending()).toBe(1);
  });

  it("allows a split delimiter after exactly 1 MiB and resynchronizes when its prefix mismatches", () => {
    const data = new Uint8Array(MAX_FRAME_BYTES);
    const decoder = delimited("0D0A");
    expect(decoder.push(data)).toEqual([]);
    expect(decoder.push(bytes(13))).toEqual([]);
    const frames = decoder.push(bytes(10));
    expect(frames).toHaveLength(1);
    expect(frames[0].byteLength).toBe(MAX_FRAME_BYTES);
    expect(decoder.pending()).toBe(0);

    const overflow = delimited("0D0A");
    overflow.push(data);
    overflow.push(bytes(13));
    // The second CR overflows the payload and starts the delimiter for the bad frame.
    expect(overflow.push(bytes(13))).toEqual([]);
    expect(overflow.takeErrors?.()).toHaveLength(1);
    expect(overflow.push(bytes(10, 65, 13, 10))).toEqual([bytes(65)]);
    expect(overflow.takeErrors?.()).toEqual([]);
  });

  it("discards a long unterminated tail and reports each oversize frame only once", () => {
    const decoder = delimited("0D 0A");
    const oversized = new Uint8Array(MAX_FRAME_BYTES + 1);
    decoder.push(oversized);
    expect(decoder.takeErrors?.()).toHaveLength(1);
    decoder.push(oversized);
    expect(decoder.takeErrors?.()).toEqual([]);
    // A lone LF does not end the bad frame. The second CRLF ends the good frame.
    expect(decoder.push(bytes(10, 65, 13, 10, 66, 13, 10))).toEqual([bytes(66)]);
    expect(decoder.takeErrors?.()).toEqual([]);

    // Multiple new bad frames between reads produce one bounded error summary.
    decoder.push(oversized);
    decoder.push(bytes(13, 10));
    decoder.push(oversized);
    expect(decoder.takeErrors?.()).toHaveLength(1);
    expect(decoder.takeErrors?.()).toEqual([]);
  });

  it("retains the newest 1000 records when a chunk contains thousands of frames", () => {
    const registry = createPluginRegistry([parse(fixed)]);
    const input = new Uint8Array(6000);
    for (let i = 0; i < 3000; i++) {
      input[i * 2] = i >> 8;
      input[i * 2 + 1] = i & 255;
    }
    const result = decodeHistory([{ message: input }], fixed.id, registry);
    expect(result.records).toHaveLength(1000);
    expect(result.records[0].message).toEqual(bytes(7, 208));
    expect(result.records[999].message).toEqual(bytes(11, 183));
  });
});
