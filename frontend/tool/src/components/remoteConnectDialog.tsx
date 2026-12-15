import { useEffect, useState } from "react";
import {
  Alert,
  Button,
  Checkbox,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControlLabel,
  Stack,
  TextField,
  Typography,
} from "@mui/material";

export const remoteError = (error: any) =>
  (error.message || String(error)).replace(
    /^Error invoking remote method '[^']+': (?:Error: )?/,
    "",
  );

export default function RemoteConnectDialog({ device, useRememberedLogin, close }: any) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [privateKey, setPrivateKey] = useState("");
  const [passphrase, setPassphrase] = useState("");
  const [remember, setRemember] = useState(false);
  const [savedUsername, setSavedUsername] = useState("");
  const [canRemember, setCanRemember] = useState(false);
  const useSaved = Boolean(savedUsername && savedUsername === username && !password);
  const [method, setMethod] = useState("password");
  const [fingerprint, setFingerprint] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [connecting, setConnecting] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    setFingerprint("");
    setConfirmed(false);
    window.api
      .send("device/inspectSshHost", device.address)
      .then(async (result: any) => {
        if (!active) return;
        setRemember(Boolean(result.savedUsername));
        setSavedUsername(result.savedUsername || "");
        setCanRemember(Boolean(result.canRemember));
        setFingerprint(result.fingerprint);
        setUsername(result.username);
        if (useRememberedLogin && result.savedUsername) {
          setConnecting(true);
          await window.api.send("device/connectRemote", {
            address: device.address,
            auth: { username: result.savedUsername, hostKey: result.fingerprint },
            useSaved: true,
            remember: true,
          });
          if (active) close();
        }
      })
      .catch((error: any) => {
        if (active) {
          setSavedUsername("");
          setError(remoteError(error));
        }
      })
      .finally(() => {
        if (active) {
          setConnecting(false);
          setLoading(false);
        }
      });
    return () => {
      active = false;
    };
  }, [device.address, useRememberedLogin, close, attempt]);
  const connect = async () => {
    setConnecting(true);
    setError("");
    try {
      await window.api.send("device/connectRemote", {
        address: device.address,
        remember: method === "password" && remember,
        useSaved: method === "password" && useSaved,
        auth: {
          username,
          hostKey: fingerprint,
          ...(method === "password"
            ? { password }
            : { privateKey, passphrase }),
        },
      });
      close();
    } catch (error) {
      setError(remoteError(error));
    } finally {
      setConnecting(false);
    }
  };
  const cancel = async () => {
    if (connecting)
      await window.api
        .send("device/closeDevice", device.address)
        .catch(() => {});
    close();
  };
  return (
    <Dialog open onClose={cancel} fullWidth maxWidth="sm">
      <DialogTitle>
        连接 {device.deviceChannelType === 5 ? "SSH" : "SFTP"}
      </DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ pt: 1 }}>
          <Typography variant="body2" sx={{ overflowWrap: "anywhere" }}>
            {device.address}
          </Typography>
          {error && <Alert severity="error">{error}</Alert>}
          {loading ? (
            <Typography role="status">{connecting ? "正在使用已保存的密码连接…" : "正在获取服务器指纹…"}</Typography>
          ) : fingerprint ? (
            <>
              <Typography variant="body2">
                请通过可信渠道核对服务器公钥指纹：
              </Typography>
              <Typography
                variant="body2"
                sx={{
                  fontFamily: "monospace",
                  overflowWrap: "anywhere",
                  bgcolor: "#f2f6f7",
                  p: 1.5,
                  borderRadius: 2,
                  color: "text.secondary",
                  fontSize: 12,
                }}
              >
                {fingerprint}
              </Typography>
              <FormControlLabel
                control={
                  <Checkbox
                    checked={confirmed}
                    disabled={connecting}
                    onChange={(event) => setConfirmed(event.target.checked)}
                  />
                }
                label="已核对服务器指纹"
              />
            <TextField
              label="用户名"
              value={username}
              disabled={connecting}
              onChange={(event) => setUsername(event.target.value)}
              autoComplete="off"
            />
            <TextField
              label="认证方式"
              select
              SelectProps={{ native: true }}
              value={method}
              disabled={connecting}
              onChange={(event) => setMethod(event.target.value)}
            >
              <option value="password">密码</option>
              <option value="key">私钥</option>
            </TextField>
            {method === "password" ? (
              <>
                <TextField
                  helperText={useSaved ? "已保存密码，输入可替换" : undefined}
                  label="密码"
                  type="password"
                  value={password}
                  disabled={connecting}
                  onChange={(event) => setPassword(event.target.value)}
                  autoComplete="new-password"
                />
                <FormControlLabel control={<Checkbox checked={remember} disabled={!canRemember || connecting}
                  onChange={event => setRemember(event.target.checked)} />}
                  label={canRemember ? "记住密码" : "系统安全存储不可用，无法记住密码"} />
              </>
            ) : (
              <>
                <Button
                  disabled={connecting}
                  onClick={async () => {
                    try {
                      const key = await window.api.send("device/chooseSshKey");
                      if (key) setPrivateKey(key.content);
                    } catch (error) {
                      setError(remoteError(error));
                    }
                  }}
                >
                  选择私钥文件
                </Button>
                <TextField
                  label="私钥内容"
                  multiline
                  minRows={3}
                  maxRows={5}
                  value={privateKey}
                  disabled={connecting}
                  onChange={(event) => setPrivateKey(event.target.value)}
                />
                <TextField
                  label="私钥口令（可选）"
                  type="password"
                  value={passphrase}
                  disabled={connecting}
                  onChange={(event) => setPassphrase(event.target.value)}
                  autoComplete="new-password"
                />
              </>
            )}
            <Typography variant="caption" color="text.secondary">
              私钥和私钥口令仅用于本次连接。
            </Typography>
            </>
          ) : (
            <Button onClick={() => setAttempt((value) => value + 1)}>
              重试获取指纹
            </Button>
          )}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={cancel}>取消</Button>
        <Button
          variant="contained"
          onClick={connect}
          disabled={
            connecting ||
            loading ||
            !confirmed ||
            !username.trim() ||
            !(method === "password" ? password || useSaved : privateKey)
          }
        >
          {connecting ? "连接中…" : "连接"}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
