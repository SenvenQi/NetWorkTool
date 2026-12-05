import type { ProtocolDecoder } from "./index";

export const MAX_FRAME_BYTES = 1024 * 1024;

export function delimitedDecoder(delimiter: Uint8Array, stripTrailingCR = false): ProtocolDecoder {
  // Prefix fallback handles overlapping delimiters, including matches split between chunks.
  const prefix = new Uint8Array(delimiter.length);
  for (let i = 1, j = 0; i < delimiter.length; i++) {
    while (j > 0 && delimiter[i] !== delimiter[j]) j = prefix[j - 1];
    if (delimiter[i] === delimiter[j]) j++;
    prefix[i] = j;
  }

  const capacity = MAX_FRAME_BYTES + delimiter.length + (stripTrailingCR ? 1 : 0);
  let partial = new Uint8Array(256);
  let used = 0;
  let matched = 0;
  let discarding = false;
  let oversized = 0;

  return {
    pending: () => used,
    takeErrors() {
      if (!oversized) return [];
      const notice = `已丢弃 ${oversized} 条超过 1 MiB 的报文`;
      oversized = 0;
      return [notice];
    },
    push(bytes) {
      const frames: Uint8Array[] = [];
      for (let i = 0; i < bytes.length; i++) {
        const byte = bytes[i];
        while (matched > 0 && byte !== delimiter[matched]) matched = prefix[matched - 1];
        if (byte === delimiter[matched]) matched++;
        const atBoundary = matched === delimiter.length;

        if (!discarding) {
          if (used === partial.length) {
            const larger = new Uint8Array(Math.min(used * 2, capacity));
            larger.set(partial);
            partial = larger;
          }
          partial[used++] = byte;
          // A partial delimiter and a potential CR in CRLF do not count as payload.
          let payload = used - matched;
          if (stripTrailingCR && payload > 0 && partial[payload - 1] === 13) payload--;
          if (payload > MAX_FRAME_BYTES) {
            oversized++;
            discarding = true;
            used = 0;
          } else if (atBoundary) {
            frames.push(partial.slice(0, payload));
            if (frames.length === 2000) frames.splice(0, 1000);
          }
        }

        // Even while dropping a frame, keep matching until its delimiter actually arrives.
        if (atBoundary) {
          used = 0;
          matched = 0;
          discarding = false;
        }
      }
      return frames.slice(-1000);
    },
  };
}
