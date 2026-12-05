import { expect, it } from "vitest";
import { formatBytes } from "./index";

const format = (text: string) => formatBytes(new TextEncoder().encode(text), "json");

it("preserves the exact JSON tokens copied from a protocol frame", () => {
  const input = '{"10":9007199254740993,"2":-0,"2":1.00e+003,"huge":1e400}';
  expect(format(input)).toBe([
    "{", '  "10": 9007199254740993,', '  "2": -0,', '  "2": 1.00e+003,', '  "huge": 1e400', "}",
  ].join("\n"));
});

it("indents only outside strings, including nested and empty containers", () => {
  const raw = String.raw`"\u4E2D ,:\"[]{}\\ "`;
  const input = `{ "str" : ${raw}, "empty": [ {}, [] ], "val":true }`;
  expect(format(input)).toBe([
    "{", `  "str": ${raw},`, '  "empty": [', "    {},", "    []", "  ],", '  "val": true', "}",
  ].join("\n"));
  expect(format(" [1,] ")).toBe("无效 JSON（保留原文）\n [1,] ");
});

it("keeps the complete original text when a large or deeply nested frame exceeds the preview budget", () => {
  const deep = "[".repeat(5000) + "0" + "]".repeat(5000);
  const large = ' ["' + "a".repeat(262144) + '"] ';
  // The source fits; indentation alone pushes the output over its budget.
  const expands = "[".repeat(50) + "0,".repeat(3000) + "0" + "]".repeat(50);
  for (const text of [deep, large, expands]) expect(format(text)).toBe(text);
});
