import { describe, expect, it } from "vitest";
import { createHistoryReader, protocolRegistry } from "./index";
import { createPluginRegistry } from "./manifests";

const fixed = createPluginRegistry([{
  schemaVersion: 1, id: "four", name: "Four bytes", framing: { type: "fixed", bytes: 4 },
}]).get("four");

describe("live receive history", () => {
  it("keeps framing aligned and consumes only newly received blocks when the raw history rolls", () => {
    let pushes = 0;
    const read = createHistoryReader({
      ...fixed,
      create() {
        const decoder = fixed.create();
        return { ...decoder, push(bytes) { pushes++; return decoder.push(bytes); } };
      },
    });
    const blocks = Array.from({ length: 1004 }, (_, i) => ({ message: [i % 256], time: i }));
    const before = read(blocks.slice(0, 1000));
    const afterOne = read(blocks.slice(1, 1001));
    expect(afterOne.pending).toBe(1);
    expect(afterOne.records.at(-1)).toBe(before.records.at(-1));
    const afterFour = read(blocks.slice(4));
    expect(afterFour.records[0].time).toBe(7);
    expect(Array.from(afterFour.records.at(-1)!.message)).toEqual([232, 233, 234, 235]);
    expect(before.records[0].time).toBe(3);
    expect(read(blocks.slice(4))).toBe(afterFour);
    expect(pushes).toBe(1004);
  });

  it("drops partial bytes on clear, reconnect and a gap in the retained stream", () => {
    const read = createHistoryReader(fixed);
    const old = { message: [9, 8], streamGeneration: 0 };
    const next = { message: [1, 2], streamGeneration: 1 };
    read([old]);
    expect(read([old, next]).pending).toBe(2);
    expect(read([]).pending).toBe(0);
    expect(read([{ message: [7] }]).pending).toBe(1);
    const gap = read([{ message: [3, 4, 5, 6] }]);
    expect(gap.pending).toBe(0);
    expect(Array.from(gap.records[0].message)).toEqual([3, 4, 5, 6]);
  });

  it("removes errors whose source has rolled out while retaining later decoded data", () => {
    const read = createHistoryReader(protocolRegistry.get("length32"));
    const bad = { message: [255, 255, 255, 255] };
    const good = { message: [0, 0, 0, 1, 9] };
    expect(read([bad, good]).errors).toHaveLength(1);
    const next = read([good, { message: [0, 0, 0, 1, 10] }]);
    expect(next.errors).toEqual([]);
    expect(next.records.map(record => record.message[0])).toEqual([9, 10]);
  });
});
