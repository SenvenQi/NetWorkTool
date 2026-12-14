// Use the original text when indentation would expand a frame beyond the display budget.
const MAX_PRETTY_LENGTH = 256 * 1024;
const MAX_DEPTH = 64;

export function formatJsonText(text: string): string {
  if (text.length > MAX_PRETTY_LENGTH) return text;
  try {
    JSON.parse(text);
  } catch {
    return `无效 JSON（保留原文）\n${text}`;
  }

  // The native parser checks syntax only. Re-emitting its return value would round
  // numbers, reorder integer-like keys, and discard duplicate members.
  const tokens = /"(?:[^"\\]|\\.)*"|[{}\[\],:]|[^\s{}\[\],:"]+/g;
  let output = "";
  let depth = 0;
  let previous = "";
  let match: RegExpExecArray | null;
  while ((match = tokens.exec(text)) !== null) {
    const token = match[0];
    const opening = token === "{" || token === "[";
    const closing = token === "}" || token === "]";
    const afterOpening = previous === "{" || previous === "[";
    if (closing) depth--;

    let space = "";
    if (previous === ":") space = " ";
    if (previous === "," || (afterOpening && !closing) || (closing && !afterOpening)) {
      space = "\n" + "  ".repeat(depth);
    }
    if (output.length + space.length + token.length > MAX_PRETTY_LENGTH) return text;
    output += space + token;

    if (opening && ++depth > MAX_DEPTH) return text;
    previous = token;
  }
  return output;
}
