import { useMemo, useRef, useState } from "react";
import {
  Alert, Box, Button, Dialog, DialogActions, DialogContent, DialogTitle,
  Stack, Typography,
} from "@mui/material";
import { ContentCopy, UploadFile } from "@mui/icons-material";
import {
  addPluginManifest, createPluginRegistry, loadPluginManifests, MAX_PLUGIN_FILE_BYTES,
  parsePluginManifest, PLUGIN_STORAGE_KEY, PluginManifest,
} from "../protocols/manifests";
import { mono } from "../styles/mainTheme";

const sample: PluginManifest = {
  schemaVersion: 1,
  id: "demo-four",
  name: "每四字节",
  framing: { type: "fixed", bytes: 4 },
};
const sampleText = JSON.stringify(sample, null, 2);

function errorText(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

interface Library {
  manifests: PluginManifest[];
  loadError: string;
}

function readLibrary(): Library {
  try {
    const manifests = loadPluginManifests(localStorage.getItem(PLUGIN_STORAGE_KEY));
    return { manifests, loadError: "" };
  } catch (error) {
    return { manifests: [], loadError: `无法读取已保存的插件。${errorText(error)}` };
  }
}

export function useProtocolPlugins() {
  const [library, setLibrary] = useState(readLibrary);
  const registry = useMemo(() => createPluginRegistry(library.manifests), [library.manifests]);

  function save(next: PluginManifest[]) {
    try {
      if (next.length) localStorage.setItem(PLUGIN_STORAGE_KEY, JSON.stringify(next));
      else localStorage.removeItem(PLUGIN_STORAGE_KEY);
    } catch (error) {
      throw new Error(`无法保存插件更改。${errorText(error)}`);
    }
    setLibrary({ manifests: next, loadError: "" });
  }

  return { ...library, registry, save };
}

interface DialogProps {
  library: ReturnType<typeof useProtocolPlugins>;
  onClose: () => void;
  onRemove: (id: string) => void;
  onCopy: (text: string) => void;
}

type Notice = { severity: "success" | "error"; text: string };

export function ProtocolPluginDialog({ library, onClose, onRemove, onCopy }: DialogProps) {
  const input = useRef<HTMLInputElement>(null);
  const [reading, setReading] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [removing, setRemoving] = useState<PluginManifest | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);

  async function importFile(file: File) {
    setReading(true);
    setNotice(null);
    setRemoving(null);
    try {
      if (!/\.json$/i.test(file.name)) throw new Error("请选择 .json 插件文件。");
      if (file.size > MAX_PLUGIN_FILE_BYTES) throw new Error("插件文件不能超过 16 KiB。");
      const bytes = await file.arrayBuffer();
      let text: string;
      try {
        text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
      } catch {
        throw new Error("请将插件文件保存为 UTF-8 编码。");
      }
      const manifest = parsePluginManifest(text);
      library.save(addPluginManifest(library.manifests, manifest));
      setNotice({ severity: "success", text: `已导入“${manifest.name}”。请在连接的“协议解析”中选择它。` });
    } catch (error) {
      setNotice({ severity: "error", text: errorText(error) });
    } finally {
      setReading(false);
    }
  }

  function removePlugin(manifest: PluginManifest) {
    try {
      library.save(library.manifests.filter(item => item.id !== manifest.id));
      onRemove(manifest.id);
      setRemoving(null);
      setNotice({ severity: "success", text: `已移除“${manifest.name}”。` });
    } catch (error) {
      setNotice({ severity: "error", text: errorText(error) });
    }
  }

  function resetLibrary() {
    try {
      library.save([]);
      setConfirmReset(false);
      setNotice({ severity: "success", text: "插件列表已重置，可以重新导入。" });
    } catch (error) {
      setNotice({ severity: "error", text: errorText(error) });
    }
  }

  return (
    <Dialog open onClose={reading ? undefined : onClose} fullWidth maxWidth="sm" aria-labelledby="plugin-manager-title">
      <DialogTitle id="plugin-manager-title">协议插件</DialogTitle>
      <DialogContent dividers>
        <Stack spacing={2}>
          {library.loadError && <Alert severity="warning">
            {library.loadError} 重置会清除本机保存的插件清单。
            <Box>
              <Button size="small" onClick={confirmReset ? resetLibrary : () => setConfirmReset(true)}>
                {confirmReset ? "确认重置" : "重置插件列表"}
              </Button>
              {confirmReset && <Button size="small" onClick={() => setConfirmReset(false)}>取消</Button>}
            </Box>
          </Alert>}
          <Stack alignItems="flex-start" spacing={1}>
            <Button variant="contained" startIcon={<UploadFile />} disabled={reading || !!library.loadError}
              onClick={() => input.current?.click()}>{reading ? "正在导入…" : "导入 JSON"}</Button>
            <input ref={input} type="file" hidden accept=".json,application/json" aria-label="插件 JSON 文件"
              disabled={reading || !!library.loadError}
              onChange={event => {
                const file = event.currentTarget.files?.[0];
                event.currentTarget.value = "";
                if (file) void importFile(file);
              }} />
            <Typography variant="caption" color="text.secondary">选择 UTF-8 编码的 .json 文件，最大 16 KiB。</Typography>
          </Stack>
          {notice && <Alert severity={notice.severity} role={notice.severity === "error" ? "alert" : "status"}
            sx={{ overflowWrap: "anywhere" }}>{notice.text}</Alert>}
          <Box>
            <Typography variant="subtitle2" sx={{ mb: 0.5 }}>已导入插件（{library.manifests.length}）</Typography>
            {library.manifests.map(manifest => (
              <Box key={manifest.id} sx={{ py: 1, borderBottom: "1px solid", borderColor: "divider" }}>
                <Stack direction="row" spacing={1} alignItems="center">
                  <Box sx={{ minWidth: 0, flex: 1, overflowWrap: "anywhere" }}>
                    <Typography variant="body2">{manifest.name}</Typography>
                    <Typography variant="caption" color="text.secondary" sx={{ fontFamily: mono }}>{manifest.id}</Typography>
                  </Box>
                  <Button size="small" color="error" disabled={reading} aria-label={`移除 ${manifest.name}`}
                    onClick={() => { setRemoving(manifest); setNotice(null); }}>移除</Button>
                </Stack>
                {removing?.id === manifest.id && <Box sx={{ mt: 0.5 }}>
                  <Typography variant="body2">移除后，使用此插件的连接将切回原始数据。</Typography>
                  <Button size="small" color="error" onClick={() => removePlugin(manifest)}>确认移除</Button>
                  <Button size="small" onClick={() => setRemoving(null)}>取消</Button>
                </Box>}
              </Box>
            ))}
          </Box>
          <Box component="details" sx={{ fontSize: 13, "& summary": { cursor: "pointer" } }}>
            <summary>编写示例</summary>
            <Typography variant="body2" sx={{ mt: 1 }}>复制示例，保存为 UTF-8 编码的 demo-four.json 后导入。此插件每收到 4 字节输出一帧。</Typography>
            <Box component="pre" sx={{ p: 1.5, bgcolor: "background.default", borderRadius: 1, overflow: "auto", fontFamily: mono }}>{sampleText}</Box>
            <Button size="small" startIcon={<ContentCopy />} onClick={() => onCopy(sampleText)}>复制示例</Button>
          </Box>
        </Stack>
      </DialogContent>
      <DialogActions><Button onClick={onClose} disabled={reading}>关闭</Button></DialogActions>
    </Dialog>
  );
}
