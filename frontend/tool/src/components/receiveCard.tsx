import { memo, useMemo, useState } from "react";
import { Box, Button, IconButton, Paper, Stack, Tooltip, Typography } from "@mui/material";
import { ContentCopy } from "@mui/icons-material";
import { formatBytes } from "../protocols";
import { mono } from "../styles/mainTheme";

const BYTES_PER_PAGE = 512;

interface ReceiveRecord {
  time: number;
  message: Uint8Array | number[] | ArrayBuffer | string;
}

// Multiple frames from one receive block share a timestamp. Key by record identity
// so dropping the oldest record does not reset pagination on every other card.
const recordKeys = new WeakMap<ReceiveRecord, number>();
let nextRecordKey = 0;

export function receiveRecordKey(record: ReceiveRecord) {
  let key = recordKeys.get(record);
  if (key === undefined) {
    key = nextRecordKey++;
    recordKeys.set(record, key);
  }
  return key;
}

interface ReceiveCardProps {
  item: ReceiveRecord;
  display: string;
  copyText: (value: string | Uint8Array) => void;
}

// Historic records stay immutable when other connections receive data or the send box changes.
export default memo(function ReceiveCard({ item, display, copyText }: ReceiveCardProps) {
  const { message } = item;
  const bytes = useMemo(() => {
    if (typeof message === "string") return null;
    return message instanceof Uint8Array ? message : new Uint8Array(message);
  }, [message]);
  const byteFormat = display === "hex" || display === "binary" || display === "decimal";
  const paged = byteFormat && bytes !== null && bytes.length > BYTES_PER_PAGE;
  const [pageOffset, setPageOffset] = useState(0);
  const offset = paged ? pageOffset : 0;
  const end = Math.min(offset + BYTES_PER_PAGE, bytes?.length ?? 0);
  const text = useMemo(() => {
    if (typeof message === "string") return message;
    if (!bytes) return "";
    return formatBytes(paged ? bytes.subarray(offset, end) : bytes, display);
  }, [message, bytes, display, paged, offset, end]);
  const copyLabel = bytes && display === "hex" ? "复制数组到剪切板" : "复制文本";

  function copyRecord() {
    if (bytes && display === "hex") {
      copyText(bytes);
    } else if (bytes && paged) {
      // Format the full record only on request. Keep temporary per-byte arrays page-sized.
      const parts = [];
      for (let i = 0; i < bytes.length; i += BYTES_PER_PAGE) {
        parts.push(formatBytes(bytes.subarray(i, i + BYTES_PER_PAGE), display));
      }
      copyText(parts.join(" "));
    } else {
      copyText(text);
    }
  }

  return (
    <Paper sx={{ p: 1.5, mb: 1, border: "1px solid", borderColor: "#e7edf1", borderRadius: 2 }}>
      <Stack direction="row" alignItems="center" spacing={1} sx={{ mb: 1 }}>
        <Box sx={{ width: 5, height: 5, borderRadius: "50%", bgcolor: "primary.main" }} />
        <Typography sx={{ fontSize: 10, color: "primary.main", fontWeight: 700, letterSpacing: 0.8 }}>
          RECEIVED
        </Typography>
        <Typography variant="caption" sx={{ fontFamily: mono, fontSize: 10, color: "text.secondary" }}>
          {new Date(item.time).toLocaleTimeString("zh-CN", { hour12: false })}
        </Typography>
        <Box sx={{ flex: "1 !important" }} />
        <Tooltip title={paged ? "复制完整报文" : copyLabel}>
          <IconButton size="small" aria-label={copyLabel} onClick={copyRecord}>
            <ContentCopy sx={{ fontSize: 14 }} />
          </IconButton>
        </Tooltip>
      </Stack>
      {paged && bytes && (
        <Stack direction="row" alignItems="center" sx={{ flexWrap: "wrap", gap: 0.5, mb: 1 }}>
          <Typography variant="caption" color="text.secondary" sx={{ flexGrow: 1 }}>
            第 {offset + 1}–{end} 字节，共 {bytes.length} 字节
          </Typography>
          <Button size="small" disabled={offset === 0} onClick={() => setPageOffset(offset - BYTES_PER_PAGE)}>
            上一段
          </Button>
          <Button size="small" disabled={end === bytes.length} onClick={() => setPageOffset(end)}>
            下一段
          </Button>
        </Stack>
      )}
      <Typography component="div" sx={{ fontFamily: mono, fontSize: 12, lineHeight: 1.9, whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>
        {text}
      </Typography>
    </Paper>
  );
});
