import { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Cloud,
  Copy,
  Database,
  Download,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Server,
  Sparkles,
  Trash2,
  Upload,
  X,
  XCircle,
} from 'lucide-react';
import {
  SelfHostedSyncAdapter,
  WebDAVSyncAdapter,
  type CurrencyCode,
  type SyncSnapshot,
  type WorkspaceSettings,
} from '@brickdesk/core';
import { Select, cn } from '@brickdesk/ui';
import { readJsonFile } from '../utils/download';

export interface SettingsSyncModalProps {
  open: boolean;
  onClose: () => void;
  settings: WorkspaceSettings;
  onSaveSettings: (patch: Partial<WorkspaceSettings>) => Promise<WorkspaceSettings>;
  onSyncCompleted: (message: string, ok: boolean) => Promise<void> | void;
  onExportMarkdown: () => Promise<void>;
  onExportJson: () => Promise<void>;
  onImportSnapshot: (
    snapshot: SyncSnapshot,
    mode: 'merge' | 'replace',
  ) => Promise<void>;
  onLoadDemo?: () => Promise<void>;
  onClearAll?: () => Promise<void>;
  onShowGuide?: () => void;
}

const CURRENCIES: readonly CurrencyCode[] = ['CNY', 'USD', 'HKD', 'EUR', 'JPY'];
const DEFAULT_SYNC_ENDPOINT = 'https://sync.brickdesk.cn';

export function SettingsSyncModal({
  open,
  onClose,
  settings,
  onSaveSettings,
  onSyncCompleted,
  onExportMarkdown,
  onExportJson,
  onImportSnapshot,
  onLoadDemo,
  onClearAll,
  onShowGuide,
}: SettingsSyncModalProps) {
  const [tab, setTab] = useState<'self-hosted' | 'webdav' | 'data'>(
    settings.activeSyncProvider === 'webdav' ? 'webdav' : 'self-hosted',
  );
  const [webdav, setWebdav] = useState(settings.webdav);
  const [selfHosted, setSelfHosted] = useState(() => ({
    ...settings.selfHosted,
    endpoint: settings.selfHosted.endpoint || DEFAULT_SYNC_ENDPOINT,
    autoSyncIntervalMinutes: settings.selfHosted.autoSyncIntervalMinutes ?? 5,
  }));
  const [defaultCurrency, setDefaultCurrency] = useState<CurrencyCode>(
    settings.defaultCurrency,
  );
  const [layoutWidth, setLayoutWidth] = useState<'normal' | 'wide'>(
    settings.layoutWidth ?? 'wide',
  );
  const [emailCode, setEmailCode] = useState('');
  const [showSyncKey, setShowSyncKey] = useState(false);
  const [importMode, setImportMode] = useState<'merge' | 'replace'>('merge');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<{ ok: boolean; message: string } | null>(
    null,
  );
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setWebdav(settings.webdav);
      setSelfHosted({
        ...settings.selfHosted,
        endpoint: settings.selfHosted.endpoint || DEFAULT_SYNC_ENDPOINT,
        autoSyncIntervalMinutes: settings.selfHosted.autoSyncIntervalMinutes ?? 5,
      });
      setDefaultCurrency(settings.defaultCurrency);
      setLayoutWidth(settings.layoutWidth ?? 'wide');
      setStatus(null);
    }
  }, [open, settings]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose, open]);

  if (!open) {
    return null;
  }

  const handleSaveWebdav = async () => {
    setBusy(true);
    setStatus(null);
    try {
      await onSaveSettings({
        webdav,
        activeSyncProvider: 'webdav',
      });
      setStatus({ ok: true, message: '云盘同步配置已保存到本地' });
    } catch (err) {
      setStatus({
        ok: false,
        message: err instanceof Error ? err.message : '保存失败',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleTestWebdav = async () => {
    setBusy(true);
    setStatus(null);
    try {
      const adapter = new WebDAVSyncAdapter({ config: webdav });
      const res = await adapter.testConnection();
      setStatus({ ok: res.ok, message: res.message });
    } finally {
      setBusy(false);
    }
  };

  const handleRunWebdavSync = async () => {
    setBusy(true);
    setStatus(null);
    try {
      await onSaveSettings({ webdav, activeSyncProvider: 'webdav' });
      const adapter = new WebDAVSyncAdapter({ config: webdav });
      const res = await adapter.sync();
      setStatus({ ok: res.ok, message: res.message });
      await onSyncCompleted(res.message, res.ok);
    } finally {
      setBusy(false);
    }
  };

  const handleIssueQuickKey = async () => {
    const endpoint = (selfHosted.endpoint || DEFAULT_SYNC_ENDPOINT).trim();
    setBusy(true);
    setStatus(null);
    try {
      const adapter = new SelfHostedSyncAdapter({
        config: { ...selfHosted, endpoint },
      });
      const res = await adapter.issueQuickKey(selfHosted.email || undefined);
      if (res.ok && res.syncKey) {
        const next = {
          ...selfHosted,
          endpoint,
          syncKey: res.syncKey,
          enabled: true,
        };
        setSelfHosted(next);
        setShowSyncKey(true);
        await onSaveSettings({
          selfHosted: next,
          activeSyncProvider: 'self-hosted',
        });
        setStatus({
          ok: true,
          message: '已生成专属同步密钥并启用云端同步，请妥善复制保存以便在其他设备复用',
        });
      } else {
        setStatus({ ok: false, message: res.message || '生成密钥失败' });
      }
    } catch (err) {
      setStatus({
        ok: false,
        message: err instanceof Error ? err.message : '生成密钥失败',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleCopySyncKey = async () => {
    if (!selfHosted.syncKey.trim()) return;
    try {
      await navigator.clipboard.writeText(selfHosted.syncKey.trim());
      setStatus({ ok: true, message: '同步密钥已复制到剪贴板' });
    } catch {
      setStatus({ ok: false, message: '复制失败，请手动选中复制' });
    }
  };

  const handleTestSelfHosted = async () => {
    const endpoint = (selfHosted.endpoint || DEFAULT_SYNC_ENDPOINT).trim();
    setBusy(true);
    setStatus(null);
    try {
      const adapter = new SelfHostedSyncAdapter({
        config: { ...selfHosted, endpoint },
      });
      const res = await adapter.testConnection();
      setStatus({ ok: res.ok, message: res.message });
    } finally {
      setBusy(false);
    }
  };

  const handleSendEmailCode = async () => {
    if (!selfHosted.endpoint.trim() || !selfHosted.email.trim()) {
      setStatus({ ok: false, message: '请先填写同步服务地址与绑定邮箱' });
      return;
    }
    setBusy(true);
    setStatus(null);
    try {
      const adapter = new SelfHostedSyncAdapter({ config: selfHosted });
      const res = await adapter.requestEmailCode(selfHosted.email);
      setStatus({ ok: res.ok, message: res.message || '验证码已发送' });
    } catch (err) {
      setStatus({
        ok: false,
        message: err instanceof Error ? err.message : '发送验证码失败',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyEmailCode = async () => {
    if (!emailCode.trim()) {
      setStatus({ ok: false, message: '请输入收到的邮箱验证码' });
      return;
    }
    setBusy(true);
    setStatus(null);
    try {
      const adapter = new SelfHostedSyncAdapter({ config: selfHosted });
      const res = await adapter.verifyEmailCode(selfHosted.email, emailCode);
      if (res.ok && res.syncKey) {
        const next = { ...selfHosted, syncKey: res.syncKey, enabled: true };
        setSelfHosted(next);
        await onSaveSettings({
          selfHosted: next,
          activeSyncProvider: 'self-hosted',
        });
        setStatus({ ok: true, message: '验证成功，已自动填入并保存同步密钥' });
      } else {
        setStatus({ ok: false, message: res.message || '验证失败' });
      }
    } catch (err) {
      setStatus({
        ok: false,
        message: err instanceof Error ? err.message : '验证失败',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleRunSelfHostedSync = async () => {
    setBusy(true);
    setStatus(null);
    try {
      const nextCfg = {
        ...selfHosted,
        endpoint: (selfHosted.endpoint || DEFAULT_SYNC_ENDPOINT).trim(),
        enabled: true,
      };
      setSelfHosted(nextCfg);
      await onSaveSettings({
        selfHosted: nextCfg,
        activeSyncProvider: 'self-hosted',
      });
      const adapter = new SelfHostedSyncAdapter({ config: nextCfg });
      const res = await adapter.sync();
      setStatus({ ok: res.ok, message: res.message });
      await onSyncCompleted(res.message, res.ok);
    } finally {
      setBusy(false);
    }
  };

  const handleFileChange = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    setStatus(null);
    try {
      const snapshot = await readJsonFile<SyncSnapshot>(file);
      if (!Array.isArray(snapshot.pages) || !Array.isArray(snapshot.blocks)) {
        throw new Error('备份文件格式不符合要求');
      }
      await onImportSnapshot(snapshot, importMode);
      setStatus({
        ok: true,
        message:
          importMode === 'merge'
            ? '已按最新时间自动合并导入本地备份'
            : '已使用备份文件恢复工作台数据',
      });
    } catch (err) {
      setStatus({
        ok: false,
        message: err instanceof Error ? err.message : '导入失败',
      });
    } finally {
      setBusy(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-[2px]"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <div className="w-full max-w-2xl overflow-hidden rounded-2xl border border-[var(--solo-border-strong)] bg-[var(--solo-surface)] shadow-[var(--solo-shadow)]">
        <div className="flex items-center justify-between border-b border-[var(--solo-border)] px-5 py-3.5">
          <div>
            <h2 className="text-sm font-semibold text-[var(--solo-text)]">
              同步、备份与偏好设置
            </h2>
            <p className="text-[11px] text-[var(--solo-text-subtle)]">
              数据优先保存在本机，可随时启用多端云同步或导出完整备份
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-[var(--solo-text-subtle)] hover:bg-[var(--solo-surface-hover)] hover:text-[var(--solo-text)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex flex-wrap gap-1 border-b border-[var(--solo-border)] px-5 pt-2">
          {[
            { id: 'self-hosted' as const, label: '云端同步', icon: Server },
            { id: 'webdav' as const, label: '坚果云 / 网盘', icon: Cloud },
            { id: 'data' as const, label: '偏好与备份', icon: Database },
          ].map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setTab(item.id);
                  setStatus(null);
                }}
                className={cn(
                  'inline-flex items-center gap-1.5 border-b-2 px-3 py-2 text-xs font-medium transition-colors',
                  tab === item.id
                    ? 'border-[var(--solo-accent)] text-[var(--solo-text)]'
                    : 'border-transparent text-[var(--solo-text-subtle)] hover:text-[var(--solo-text)]',
                )}
              >
                <Icon className="h-3.5 w-3.5" />
                {item.label}
              </button>
            );
          })}
        </div>

        <div className="solo-scroll max-h-[70vh] space-y-4 overflow-y-auto p-5">
          {tab === 'self-hosted' ? (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--solo-border)] bg-[var(--solo-bg)] p-3">
                <div>
                  <div className="text-xs font-semibold text-[var(--solo-text)]">
                    快速启用多端增量同步
                  </div>
                  <div className="text-[11px] text-[var(--solo-text-subtle)]">
                    无需注册，一键生成专属密钥即可在网页端、插件与桌面端实时同步
                  </div>
                </div>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleIssueQuickKey()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--solo-accent)] px-3 py-1.5 text-xs font-medium text-white hover:opacity-90 disabled:opacity-50"
                >
                  <KeyRound className="h-3.5 w-3.5" />
                  一键生成专属密钥
                </button>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="sm:col-span-2">
                  <label className="mb-1 block text-[11px] text-[var(--solo-text-muted)]">
                    同步服务地址
                  </label>
                  <input
                    value={selfHosted.endpoint}
                    onChange={(e) =>
                      setSelfHosted((p) => ({ ...p, endpoint: e.target.value }))
                    }
                    placeholder={DEFAULT_SYNC_ENDPOINT}
                    className="solo-input font-mono text-xs"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] text-[var(--solo-text-muted)]">
                    自动同步间隔（分钟）
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={240}
                    value={selfHosted.autoSyncIntervalMinutes ?? 5}
                    onChange={(e) =>
                      setSelfHosted((p) => ({
                        ...p,
                        autoSyncIntervalMinutes: Math.max(
                          0,
                          Number(e.target.value) || 0,
                        ),
                      }))
                    }
                    className="solo-input font-mono text-xs"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-[11px] text-[var(--solo-text-muted)]">
                  同步密钥（Sync Key）
                </label>
                <div className="flex gap-2">
                  <input
                    type={showSyncKey ? 'text' : 'password'}
                    value={selfHosted.syncKey}
                    onChange={(e) =>
                      setSelfHosted((p) => ({ ...p, syncKey: e.target.value }))
                    }
                    placeholder="点击上方一键生成，或粘贴其他设备的已有密钥"
                    className="solo-input flex-1 font-mono text-xs"
                  />
                  <button
                    type="button"
                    onClick={() => setShowSyncKey((v) => !v)}
                    title={showSyncKey ? '隐藏密钥' : '显示密钥'}
                    className="rounded-lg border border-[var(--solo-border-strong)] px-2.5 text-[var(--solo-text-muted)] hover:text-[var(--solo-text)]"
                  >
                    {showSyncKey ? (
                      <EyeOff className="h-3.5 w-3.5" />
                    ) : (
                      <Eye className="h-3.5 w-3.5" />
                    )}
                  </button>
                  <button
                    type="button"
                    disabled={!selfHosted.syncKey.trim()}
                    onClick={() => void handleCopySyncKey()}
                    title="复制密钥"
                    className="rounded-lg border border-[var(--solo-border-strong)] px-2.5 text-[var(--solo-text-muted)] hover:text-[var(--solo-text)] disabled:opacity-40"
                  >
                    <Copy className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-[var(--solo-text)]">
                <input
                  type="checkbox"
                  checked={selfHosted.enabled}
                  onChange={(e) =>
                    setSelfHosted((p) => ({ ...p, enabled: e.target.checked }))
                  }
                  className="accent-[var(--solo-accent)]"
                />
                启用自动定时增量同步
              </label>

              <details className="rounded-xl border border-[var(--solo-border)] bg-[var(--solo-bg)] px-3 py-2.5">
                <summary className="cursor-pointer text-[11px] font-medium text-[var(--solo-text-muted)]">
                  可选：通过邮箱验证码绑定或找回密钥
                </summary>
                <div className="mt-2.5 space-y-2">
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                    <input
                      value={selfHosted.email}
                      onChange={(e) =>
                        setSelfHosted((p) => ({ ...p, email: e.target.value }))
                      }
                      placeholder="绑定邮箱"
                      className="solo-input text-xs sm:col-span-2"
                    />
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleSendEmailCode()}
                      className="rounded-lg border border-[var(--solo-border-strong)] px-3 py-1.5 text-xs text-[var(--solo-text)] hover:bg-[var(--solo-surface-hover)] disabled:opacity-50"
                    >
                      发送验证码
                    </button>
                  </div>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                    <input
                      value={emailCode}
                      onChange={(e) => setEmailCode(e.target.value)}
                      placeholder="输入 6 位邮箱验证码"
                      className="solo-input font-mono text-xs sm:col-span-2"
                    />
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleVerifyEmailCode()}
                      className="rounded-lg border border-[var(--solo-accent)] bg-[var(--solo-accent-soft)] px-3 py-1.5 text-xs font-medium text-[var(--solo-accent)] disabled:opacity-50"
                    >
                      验证并获取密钥
                    </button>
                  </div>
                </div>
              </details>

              {selfHosted.lastSyncAt ? (
                <p className="text-[11px] text-[var(--solo-text-subtle)]">
                  上次同步时间：
                  {new Date(selfHosted.lastSyncAt).toLocaleString('zh-CN')}
                </p>
              ) : null}

              <div className="flex flex-wrap justify-end gap-2 pt-1">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleTestSelfHosted()}
                  className="rounded-lg border border-[var(--solo-border-strong)] px-3 py-1.5 text-xs text-[var(--solo-text)] hover:bg-[var(--solo-surface-hover)] disabled:opacity-50"
                >
                  测试连接
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    void onSaveSettings({
                      selfHosted,
                      activeSyncProvider: 'self-hosted',
                    }).then(() =>
                      setStatus({ ok: true, message: '云端同步配置已保存' }),
                    )
                  }
                  className="rounded-lg border border-[var(--solo-border-strong)] px-3 py-1.5 text-xs text-[var(--solo-text)] hover:bg-[var(--solo-surface-hover)] disabled:opacity-50"
                >
                  保存配置
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleRunSelfHostedSync()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--solo-accent)] px-3.5 py-1.5 text-xs font-medium text-white disabled:opacity-50"
                >
                  {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                  立即增量同步
                </button>
              </div>
            </div>
          ) : null}

          {tab === 'webdav' ? (
            <div className="space-y-3">
              <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-[var(--solo-text)]">
                <input
                  type="checkbox"
                  checked={webdav.enabled}
                  onChange={(e) =>
                    setWebdav((p) => ({ ...p, enabled: e.target.checked }))
                  }
                  className="accent-[var(--solo-accent)]"
                />
                启用自动加密云盘同步
              </label>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="sm:col-span-2">
                  <label className="mb-1 block text-[11px] text-[var(--solo-text-muted)]">
                    网盘同步地址（默认坚果云）
                  </label>
                  <input
                    value={webdav.endpoint}
                    onChange={(e) =>
                      setWebdav((p) => ({ ...p, endpoint: e.target.value }))
                    }
                    placeholder="https://dav.jianguoyun.com/dav/"
                    className="solo-input font-mono text-xs"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] text-[var(--solo-text-muted)]">
                    账号邮箱
                  </label>
                  <input
                    value={webdav.username}
                    onChange={(e) =>
                      setWebdav((p) => ({ ...p, username: e.target.value }))
                    }
                    placeholder="name@example.com"
                    className="solo-input text-xs"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] text-[var(--solo-text-muted)]">
                    应用专用密码
                  </label>
                  <input
                    type="password"
                    value={webdav.password}
                    onChange={(e) =>
                      setWebdav((p) => ({ ...p, password: e.target.value }))
                    }
                    placeholder="在网盘安全设置中生成"
                    className="solo-input font-mono text-xs"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] text-[var(--solo-text-muted)]">
                    云端目录
                  </label>
                  <input
                    value={webdav.remoteDir}
                    onChange={(e) =>
                      setWebdav((p) => ({ ...p, remoteDir: e.target.value }))
                    }
                    placeholder="BrickDesk"
                    className="solo-input text-xs"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] text-[var(--solo-text-muted)]">
                    自动同步间隔（分钟，0 为手动）
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={240}
                    value={webdav.autoSyncIntervalMinutes}
                    onChange={(e) =>
                      setWebdav((p) => ({
                        ...p,
                        autoSyncIntervalMinutes: Math.max(
                          0,
                          Number(e.target.value) || 0,
                        ),
                      }))
                    }
                    className="solo-input font-mono text-xs"
                  />
                </div>
              </div>

              <div className="space-y-2 rounded-xl border border-[var(--solo-border)] bg-[var(--solo-bg)] p-3">
                <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-[var(--solo-text)]">
                  <input
                    type="checkbox"
                    checked={webdav.encryptSnapshot}
                    onChange={(e) =>
                      setWebdav((p) => ({
                        ...p,
                        encryptSnapshot: e.target.checked,
                      }))
                    }
                    className="accent-[var(--solo-accent)]"
                  />
                  端到端加密云端备份（推荐）
                </label>
                {webdav.encryptSnapshot ? (
                  <input
                    type="password"
                    value={webdav.encryptionPassphrase}
                    onChange={(e) =>
                      setWebdav((p) => ({
                        ...p,
                        encryptionPassphrase: e.target.value,
                      }))
                    }
                    placeholder="设置加密口令（多设备保持一致，丢失无法找回）"
                    className="solo-input text-xs"
                  />
                ) : null}
              </div>

              {webdav.lastSyncAt ? (
                <p className="text-[11px] text-[var(--solo-text-subtle)]">
                  上次同步时间：{new Date(webdav.lastSyncAt).toLocaleString('zh-CN')}
                </p>
              ) : null}

              <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleTestWebdav()}
                  className="rounded-lg border border-[var(--solo-border-strong)] px-3 py-1.5 text-xs text-[var(--solo-text)] hover:bg-[var(--solo-surface-hover)] disabled:opacity-50"
                >
                  测试连接
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleSaveWebdav()}
                  className="rounded-lg border border-[var(--solo-border-strong)] px-3 py-1.5 text-xs text-[var(--solo-text)] hover:bg-[var(--solo-surface-hover)] disabled:opacity-50"
                >
                  保存配置
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleRunWebdavSync()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--solo-accent)] px-3.5 py-1.5 text-xs font-medium text-white hover:opacity-90 disabled:opacity-50"
                >
                  {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                  立即双向同步
                </button>
              </div>
            </div>
          ) : null}

          {tab === 'data' ? (
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-3 rounded-xl border border-[var(--solo-border)] bg-[var(--solo-bg)] p-3.5">
                <div>
                  <div className="text-xs font-semibold text-[var(--solo-text)]">
                    默认结算币种
                  </div>
                  <div className="text-[11px] text-[var(--solo-text-subtle)]">
                    用于新项目、记账及月度净收入汇总
                  </div>
                </div>
                <Select
                  value={defaultCurrency}
                  options={CURRENCIES.map((code) => ({ value: code, label: code }))}
                  onChange={(next) => {
                    setDefaultCurrency(next);
                    void onSaveSettings({ defaultCurrency: next }).then(() =>
                      setStatus({ ok: true, message: `已切换默认币种为 ${next}` }),
                    );
                  }}
                  className="w-28 shrink-0"
                  ariaLabel="默认结算币种"
                />
              </div>

              <div className="flex items-center justify-between gap-3 rounded-xl border border-[var(--solo-border)] bg-[var(--solo-bg)] p-3.5">
                <div>
                  <div className="text-xs font-semibold text-[var(--solo-text)]">
                    工作台主区宽度
                  </div>
                  <div className="text-[11px] text-[var(--solo-text-subtle)]">
                    宽屏模式下短区块自动 50% 双列并排，也可在每个区块右上角单独切换
                  </div>
                </div>
                <div className="inline-flex shrink-0 rounded-lg border border-[var(--solo-border)] bg-[var(--solo-surface)] p-0.5 text-[11px]">
                  {(
                    [
                      { id: 'wide', label: '宽屏自适应' },
                      { id: 'normal', label: '舒适居中' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => {
                        setLayoutWidth(opt.id);
                        void onSaveSettings({ layoutWidth: opt.id }).then(() =>
                          setStatus({ ok: true, message: `已切换为${opt.label}` }),
                        );
                      }}
                      className={cn(
                        'rounded px-2.5 py-1',
                        layoutWidth === opt.id
                          ? 'bg-[var(--solo-accent)] text-white'
                          : 'text-[var(--solo-text-muted)]',
                      )}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--solo-border)] bg-[var(--solo-bg)] p-3.5">
                <div>
                  <div className="text-xs font-semibold text-[var(--solo-text)]">
                    示例数据与新手引导
                  </div>
                  <div className="text-[11px] text-[var(--solo-text-subtle)]">
                    快速体验完整功能演示，或清空数据重新开始记录
                  </div>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {onShowGuide ? (
                    <button
                      type="button"
                      onClick={() => {
                        onShowGuide();
                        onClose();
                      }}
                      className="inline-flex items-center gap-1 rounded-lg border border-[var(--solo-border-strong)] px-2.5 py-1.5 text-[11px] text-[var(--solo-text)] hover:bg-[var(--solo-surface-hover)]"
                    >
                      <Sparkles className="h-3 w-3 text-[var(--solo-accent)]" />
                      新手引导
                    </button>
                  ) : null}
                  {onLoadDemo ? (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => {
                        setBusy(true);
                        void onLoadDemo()
                          .then(() => {
                            setStatus({ ok: true, message: '已载入示例演示数据' });
                          })
                          .finally(() => setBusy(false));
                      }}
                      className="rounded-lg border border-[var(--solo-border-strong)] px-2.5 py-1.5 text-[11px] text-[var(--solo-text)] hover:bg-[var(--solo-surface-hover)]"
                    >
                      载入示例
                    </button>
                  ) : null}
                  {onClearAll ? (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => {
                        if (!window.confirm('确认清空当前全部页面与区块数据？（同步与偏好设置会保留）')) {
                          return;
                        }
                        setBusy(true);
                        void onClearAll()
                          .then(() => {
                            setStatus({ ok: true, message: '已清空数据，可从空白工作台开始' });
                          })
                          .finally(() => setBusy(false));
                      }}
                      className="inline-flex items-center gap-1 rounded-lg border border-[var(--solo-danger)]/40 px-2.5 py-1.5 text-[11px] text-[var(--solo-danger)] hover:bg-[var(--solo-danger-soft)]"
                    >
                      <Trash2 className="h-3 w-3" />
                      清空数据
                    </button>
                  ) : null}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <button
                  type="button"
                  onClick={() => void onExportMarkdown()}
                  className="flex items-center justify-center gap-2 rounded-xl border border-[var(--solo-border-strong)] bg-[var(--solo-surface-elevated)] px-4 py-3 text-xs font-medium text-[var(--solo-text)] hover:border-[var(--solo-accent)] hover:bg-[var(--solo-surface-hover)]"
                >
                  <Download className="h-4 w-4 text-[var(--solo-accent)]" />
                  导出当前日期为 Markdown
                </button>
                <button
                  type="button"
                  onClick={() => void onExportJson()}
                  className="flex items-center justify-center gap-2 rounded-xl border border-[var(--solo-border-strong)] bg-[var(--solo-surface-elevated)] px-4 py-3 text-xs font-medium text-[var(--solo-text)] hover:border-[var(--solo-accent)] hover:bg-[var(--solo-surface-hover)]"
                >
                  <Download className="h-4 w-4 text-[var(--solo-accent)]" />
                  导出全库 JSON 备份
                </button>
              </div>

              <div className="space-y-2.5 rounded-xl border border-[var(--solo-border)] bg-[var(--solo-bg)] p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs font-semibold text-[var(--solo-text)]">
                    从本地备份文件恢复
                  </div>
                  <div className="inline-flex rounded-lg border border-[var(--solo-border)] bg-[var(--solo-surface)] p-0.5 text-[11px]">
                    <button
                      type="button"
                      onClick={() => setImportMode('merge')}
                      className={cn(
                        'rounded px-2 py-0.5',
                        importMode === 'merge'
                          ? 'bg-[var(--solo-accent)] text-white'
                          : 'text-[var(--solo-text-muted)]',
                      )}
                    >
                      智能合并
                    </button>
                    <button
                      type="button"
                      onClick={() => setImportMode('replace')}
                      className={cn(
                        'rounded px-2 py-0.5',
                        importMode === 'replace'
                          ? 'bg-[var(--solo-danger)] text-white'
                          : 'text-[var(--solo-text-muted)]',
                      )}
                    >
                      覆盖恢复
                    </button>
                  </div>
                </div>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="application/json,.json"
                  onChange={(e) => void handleFileChange(e.target.files?.[0])}
                  className="hidden"
                />
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-lg border border-dashed border-[var(--solo-border-strong)] px-4 py-2.5 text-xs text-[var(--solo-text-muted)] hover:border-[var(--solo-accent)] hover:text-[var(--solo-text)]"
                >
                  <Upload className="h-3.5 w-3.5" />
                  选择 JSON 备份文件并{importMode === 'merge' ? '合并导入' : '覆盖恢复'}
                </button>
              </div>
            </div>
          ) : null}

          {status ? (
            <div
              className={cn(
                'flex items-center gap-2 rounded-lg border px-3 py-2 text-xs',
                status.ok
                  ? 'border-[var(--solo-success)]/40 bg-[var(--solo-success-soft)] text-[var(--solo-success)]'
                  : 'border-[var(--solo-danger)]/40 bg-[var(--solo-danger-soft)] text-[var(--solo-danger)]',
              )}
            >
              {status.ok ? (
                <CheckCircle2 className="h-4 w-4 shrink-0" />
              ) : (
                <XCircle className="h-4 w-4 shrink-0" />
              )}
              <span>{status.message}</span>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
