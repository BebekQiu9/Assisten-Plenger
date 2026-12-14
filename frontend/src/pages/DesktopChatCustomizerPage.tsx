import { useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CheckCircle2,
  Copy,
  Download,
  Eye,
  EyeOff,
  ExternalLink,
  KeyRound,
  Monitor,
  Palette,
  RefreshCw,
  Save,
  Send,
  Sparkles,
} from 'lucide-react';
import {
  fetchDesktopChatManage,
  regenerateDesktopOverlayToken,
  saveDesktopChatConfig,
  triggerStreamTestAlert,
  triggerStreamTestChat,
  type DesktopChatOverlayConfig,
} from '../lib/api';
import { sanitizeClientCss } from '../lib/overlayStyles';

interface PreviewMessage {
  id: string;
  platform: 'youtube' | 'tiktok';
  authorName: string;
  authorRole: 'everyone' | 'member' | 'moderator' | 'broadcaster' | 'donator';
  message: string;
  amountDisplay?: string | null;
  isAlert?: boolean;
  timestamp: string;
}

const DEFAULT_CFG: DesktopChatOverlayConfig = {
  fontFamily: 'Inter',
  fontSize: 15,
  textColor: '#FFFFFF',
  authorColor: '#00FF00',
  badgeColors: {
    owner: '#f59e0b',
    moderator: '#38bdf8',
    member: '#10b981',
    donator: '#ec4899',
  },
  backgroundColor: 'rgba(10, 10, 15, 0.45)',
  borderRadius: 8,
  maxMessages: 25,
  autoFadeSeconds: 15,
  chatDirection: 'bottom',
  showTimestamps: false,
  showAvatars: true,
  showPlatformBadge: true,
  platformFilter: 'all',
  customCss: '',
};

const INITIAL_PREVIEW: PreviewMessage[] = [
  {
    id: 'p1',
    platform: 'youtube',
    authorName: 'StreamerHost',
    authorRole: 'broadcaster',
    message: 'Selamat datang di live stream malam ini!',
    timestamp: new Date().toISOString(),
  },
  {
    id: 'p2',
    platform: 'tiktok',
    authorName: 'ModPlenger',
    authorRole: 'moderator',
    message: 'Overlay desktop transparan aktif — tekan Ctrl+Shift+L untuk lock/unlock.',
    timestamp: new Date().toISOString(),
  },
  {
    id: 'p3',
    platform: 'youtube',
    authorName: 'SultanMabar',
    authorRole: 'donator',
    amountDisplay: 'Rp 50.000',
    message: 'Gas terus bang rank-nya!',
    isAlert: true,
    timestamp: new Date().toISOString(),
  },
];

function parseRgbaBg(bg: string): { hex: string; opacity: number } {
  const m = bg.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)(?:\s*,\s*([\d.]+))?\s*\)/i);
  if (m) {
    const r = Math.min(255, Number(m[1])).toString(16).padStart(2, '0');
    const g = Math.min(255, Number(m[2])).toString(16).padStart(2, '0');
    const b = Math.min(255, Number(m[3])).toString(16).padStart(2, '0');
    const a = m[4] !== undefined ? Math.min(1, Math.max(0, Number(m[4]))) : 1;
    return { hex: `#${r}${g}${b}`, opacity: Math.round(a * 100) };
  }
  return { hex: '#0a0a0f', opacity: 45 };
}

function buildRgba(hex: string, opacityPct: number): string {
  const clean = hex.replace('#', '');
  const r = parseInt(clean.slice(0, 2), 16) || 10;
  const g = parseInt(clean.slice(2, 4), 16) || 10;
  const b = parseInt(clean.slice(4, 6), 16) || 15;
  const a = (Math.min(100, Math.max(0, opacityPct)) / 100).toFixed(2);
  return `rgba(${r}, ${g}, ${b}, ${a})`;
}

export function DesktopChatCustomizerPage() {
  const queryClient = useQueryClient();
  const { data, isLoading } = useQuery({
    queryKey: ['desktop-chat-manage'],
    queryFn: fetchDesktopChatManage,
  });

  const [config, setConfig] = useState<DesktopChatOverlayConfig>(DEFAULT_CFG);
  const [bgHex, setBgHex] = useState('#0a0a0f');
  const [bgOpacity, setBgOpacity] = useState(45);
  const [revealToken, setRevealToken] = useState(false);
  const [copiedKind, setCopiedKind] = useState<'token' | 'url' | null>(null);
  const [previewMsgs, setPreviewMsgs] = useState<PreviewMessage[]>(INITIAL_PREVIEW);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const syncedRef = useRef(false);

  useEffect(() => {
    if (!data?.config || syncedRef.current) return;
    syncedRef.current = true;
    setConfig(data.config);
    const parsed = parseRgbaBg(data.config.backgroundColor);
    setBgHex(parsed.hex);
    setBgOpacity(parsed.opacity);
  }, [data]);

  const token = data?.overlayToken ?? '';
  const overlayUrl = token
    ? `${window.location.origin}/overlay/desktop-chat?token=${encodeURIComponent(token)}`
    : '';

  const regenerateMutation = useMutation({
    mutationFn: regenerateDesktopOverlayToken,
    onSuccess: () => {
      setFeedback({
        type: 'success',
        message:
          'Overlay Key baru berhasil dibuat! Key lama otomatis dinonaktifkan — silakan perbarui key di aplikasi Desktop Overlay.',
      });
      queryClient.invalidateQueries({ queryKey: ['desktop-chat-manage'] });
    },
    onError: (err) =>
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Gagal membuat Overlay Key baru.',
      }),
  });

  const saveMutation = useMutation({
    mutationFn: (regenerateToken: boolean) =>
      saveDesktopChatConfig({
        ...config,
        backgroundColor: buildRgba(bgHex, bgOpacity),
        regenerateToken,
      }),
    onSuccess: (res, regenerateToken) => {
      setConfig(res.config);
      setFeedback({
        type: 'success',
        message: regenerateToken
          ? 'Overlay Token berhasil di-regenerate! Perbarui token di aplikasi Desktop Overlay.'
          : 'Pengaturan Desktop Chat Overlay disimpan & langsung disinkronkan real-time!',
      });
      queryClient.invalidateQueries({ queryKey: ['desktop-chat-manage'] });
    },
    onError: (err) =>
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Gagal menyimpan pengaturan overlay.',
      }),
  });

  const simChatMutation = useMutation({
    mutationFn: (platform: 'youtube' | 'tiktok') =>
      triggerStreamTestChat({
        authorName: platform === 'tiktok' ? 'TikTokViewerID' : 'RakaGamerID',
        authorRole: 'member',
        platform,
        message:
          platform === 'tiktok'
            ? 'Halo bang dari TikTok Live! Overlay multi-platform mantap!'
            : 'Tes chat real-time ke Desktop Transparent Overlay! 🔥',
      }),
    onSuccess: (res) => {
      setPreviewMsgs((prev) => [
        ...prev.slice(-24),
        {
          id: res.chat.id,
          platform: res.chat.platform,
          authorName: res.chat.authorName,
          authorRole: 'member',
          message: res.chat.message,
          timestamp: res.chat.timestamp,
        },
      ]);
      setFeedback({
        type: 'success',
        message: `Pesan simulasi chat ${res.chat.platform.toUpperCase()} dikirim ke Desktop Overlay!`,
      });
    },
  });

  const simAlertMutation = useMutation({
    mutationFn: (platform: 'youtube' | 'tiktok') =>
      triggerStreamTestAlert({
        eventType: platform === 'tiktok' ? 'tip' : 'super_chat',
        actorName: platform === 'tiktok' ? 'TikTokGifter' : 'SultanMabar',
        amountDisplay: platform === 'tiktok' ? '5x Rose (5 💎)' : 'Rp 50.000',
        message:
          platform === 'tiktok'
            ? 'Mengirim 5x Rose (5 💎) di TikTok Live!'
            : 'Semangat live 1 monitor bang!',
      }),
    onSuccess: (res, platform) => {
      setPreviewMsgs((prev) => [
        ...prev.slice(-24),
        {
          id: `sim-alert-${res.event.id}`,
          platform,
          authorName: res.event.actorName,
          authorRole: 'donator',
          amountDisplay: res.event.amountDisplay,
          message: res.event.message || res.event.renderedText,
          isAlert: true,
          timestamp: res.event.createdAt,
        },
      ]);
      setFeedback({
        type: 'success',
        message:
          platform === 'tiktok'
            ? 'Simulasi Gift TikTok dikirim ke Desktop Overlay!'
            : 'Simulasi Super Chat dikirim ke Desktop Overlay!',
      });
    },
  });

  const computedBg = buildRgba(bgHex, bgOpacity);
  const safePreviewCss = useMemo(() => sanitizeClientCss(config.customCss), [config.customCss]);
  const filteredPreview =
    config.platformFilter === 'all'
      ? previewMsgs
      : previewMsgs.filter((m) => m.platform === config.platformFilter);
  const orderedPreview =
    config.chatDirection === 'top' ? [...filteredPreview].reverse() : filteredPreview;

  function resolveRoleColor(role: PreviewMessage['authorRole']): string {
    if (role === 'broadcaster') return config.badgeColors.owner;
    if (role === 'moderator') return config.badgeColors.moderator;
    if (role === 'member') return config.badgeColors.member;
    if (role === 'donator') return config.badgeColors.donator;
    return config.authorColor;
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-neutral-100">
          Desktop Transparent Chat Overlay
        </h1>
        <p className="mt-1 text-sm text-neutral-400">
          Overlay live chat melayang (always-on-top, transparan, click-through) untuk streamer 1 monitor dengan sinkronisasi desain real-time.
        </p>
      </div>

      {feedback && (
        <div
          className={`flex items-center justify-between rounded-xl border px-4 py-3 text-xs ${
            feedback.type === 'success'
              ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
              : 'border-red-500/30 bg-red-500/10 text-red-300'
          }`}
        >
          <span className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            {feedback.message}
          </span>
          <button type="button" onClick={() => setFeedback(null)} className="opacity-70 hover:opacity-100">
            Tutup
          </button>
        </div>
      )}

      {/* Overlay Token & URL Card */}
      <div className="rounded-xl border border-emerald-950/80 bg-[#0c100e] p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-semibold text-neutral-100">
            <Monitor className="h-4 w-4 text-[#00FF00]" />
            Overlay Token &amp; URL (Read-Only)
          </div>
          {overlayUrl && (
            <a
              href={overlayUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 text-xs font-medium text-[#00FF00] hover:text-emerald-300"
            >
              Buka Overlay di Tab Baru <ExternalLink className="h-3.5 w-3.5" />
            </a>
          )}
        </div>

        <div className="flex flex-col gap-2 sm:flex-row">
          <input
            type={revealToken ? 'text' : 'password'}
            readOnly
            value={isLoading ? 'Memuat token...' : token}
            className="flex-1 rounded-lg border border-neutral-800 bg-neutral-950 px-3 py-2 font-mono text-xs text-neutral-200"
          />
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setRevealToken((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-neutral-800 bg-neutral-950 px-3 py-2 text-xs text-neutral-300 hover:bg-neutral-800"
            >
              {revealToken ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
              {revealToken ? 'Sembunyikan' : 'Lihat'}
            </button>
            <button
              type="button"
              disabled={!token}
              onClick={() => {
                void navigator.clipboard?.writeText(token);
                setCopiedKind('token');
                setTimeout(() => setCopiedKind(null), 2000);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/20 disabled:opacity-50"
            >
              <Copy className="h-3.5 w-3.5" />
              {copiedKind === 'token' ? 'Key Tersalin!' : 'Copy Key'}
            </button>
            <button
              type="button"
              disabled={regenerateMutation.isPending}
              onClick={() => {
                if (
                  window.confirm(
                    'Generate / Regenerate Key baru? Key lama akan langsung dinonaktifkan dan tidak bisa dipakai lagi.'
                  )
                ) {
                  regenerateMutation.mutate();
                }
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs font-semibold text-amber-300 hover:bg-amber-500/20 disabled:opacity-50"
            >
              {regenerateMutation.isPending ? (
                <RefreshCw className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <KeyRound className="h-3.5 w-3.5" />
              )}
              {token ? 'Regenerate Key' : 'Generate Key'}
            </button>
            <a
              href={data?.downloadInfo?.downloadUrl || '/api/overlay/chat/download'}
              target={data?.downloadInfo?.available ? undefined : '_blank'}
              rel={data?.downloadInfo?.available ? undefined : 'noopener noreferrer'}
              className="ap-glow-btn inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-bold"
            >
              <Download className="h-3.5 w-3.5" />
              Download Overlay (.exe)
            </a>
            <button
              type="button"
              disabled={!overlayUrl}
              onClick={() => {
                void navigator.clipboard?.writeText(overlayUrl);
                setCopiedKind('url');
                setTimeout(() => setCopiedKind(null), 2000);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-neutral-800 bg-neutral-950 px-3 py-2 text-xs font-medium text-neutral-300 hover:bg-neutral-800 disabled:opacity-50"
            >
              <Copy className="h-3.5 w-3.5" />
              {copiedKind === 'url' ? 'URL Tersalin!' : 'Copy Full URL'}
            </button>
          </div>
        </div>
        <p className="text-[11px] text-neutral-400">
          Masukkan <strong>Server URL</strong> (<code className="text-emerald-300">{window.location.origin}</code>) dan <strong>Overlay Token</strong> di aplikasi Desktop Overlay (Tauri v2). Tekan <kbd className="rounded bg-neutral-800 px-1.5 py-0.5 font-mono text-[10px] text-neutral-200">Ctrl+Shift+L</kbd> atau <kbd className="rounded bg-neutral-800 px-1.5 py-0.5 font-mono text-[10px] text-neutral-200">F9</kbd> untuk toggle Lock (click-through) vs Unlock (geser/resize).
        </p>
      </div>

      {/* Main Customizer + Live Preview */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        <div className="rounded-xl border border-emerald-950/80 bg-[#0c100e] p-5 space-y-4 xl:col-span-7">
          <div className="flex items-center gap-2 text-sm font-semibold text-neutral-100">
            <Palette className="h-4 w-4 text-[#00FF00]" />
            Kustomisasi Tampilan Real-Time
          </div>

          {/* Font & Size */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="space-y-1">
              <span className="text-[11px] text-neutral-400">Font Family</span>
              <select
                value={config.fontFamily}
                onChange={(e) =>
                  setConfig((c) => ({
                    ...c,
                    fontFamily: e.target.value as DesktopChatOverlayConfig['fontFamily'],
                  }))
                }
                className="w-full rounded-lg border border-neutral-800 bg-neutral-950 px-3 py-2 text-xs text-neutral-100"
              >
                <option value="Inter">Inter</option>
                <option value="JetBrains Mono">JetBrains Mono</option>
                <option value="Roboto">Roboto</option>
                <option value="Poppins">Poppins</option>
              </select>
            </label>

            <label className="space-y-1">
              <span className="text-[11px] text-neutral-400">Ukuran Font ({config.fontSize}px)</span>
              <input
                type="range"
                min={11}
                max={32}
                value={config.fontSize}
                onChange={(e) => setConfig((c) => ({ ...c, fontSize: Number(e.target.value) }))}
                className="mt-2 w-full accent-[#00FF00]"
              />
            </label>
          </div>

          {/* Text, Author, Background & Opacity */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <label className="space-y-1">
              <span className="text-[11px] text-neutral-400">Warna Teks</span>
              <div className="flex items-center gap-2 rounded-lg border border-neutral-800 bg-neutral-950 px-2 py-1.5">
                <input
                  type="color"
                  value={config.textColor}
                  onChange={(e) => setConfig((c) => ({ ...c, textColor: e.target.value }))}
                  className="h-5 w-6 cursor-pointer rounded bg-transparent"
                />
                <span className="font-mono text-[10px] text-neutral-300">{config.textColor}</span>
              </div>
            </label>

            <label className="space-y-1">
              <span className="text-[11px] text-neutral-400">Warna Author</span>
              <div className="flex items-center gap-2 rounded-lg border border-neutral-800 bg-neutral-950 px-2 py-1.5">
                <input
                  type="color"
                  value={config.authorColor}
                  onChange={(e) => setConfig((c) => ({ ...c, authorColor: e.target.value }))}
                  className="h-5 w-6 cursor-pointer rounded bg-transparent"
                />
                <span className="font-mono text-[10px] text-neutral-300">{config.authorColor}</span>
              </div>
            </label>

            <label className="space-y-1">
              <span className="text-[11px] text-neutral-400">Background</span>
              <div className="flex items-center gap-2 rounded-lg border border-neutral-800 bg-neutral-950 px-2 py-1.5">
                <input
                  type="color"
                  value={bgHex}
                  onChange={(e) => setBgHex(e.target.value)}
                  className="h-5 w-6 cursor-pointer rounded bg-transparent"
                />
                <span className="font-mono text-[10px] text-neutral-300">{bgHex}</span>
              </div>
            </label>

            <label className="space-y-1">
              <span className="text-[11px] text-neutral-400">Opacity BG ({bgOpacity}%)</span>
              <input
                type="range"
                min={0}
                max={100}
                value={bgOpacity}
                onChange={(e) => setBgOpacity(Number(e.target.value))}
                className="mt-2 w-full accent-[#00FF00]"
              />
            </label>
          </div>

          {/* Badge Colors */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {(['owner', 'moderator', 'member', 'donator'] as const).map((role) => (
              <label key={role} className="space-y-1">
                <span className="text-[11px] capitalize text-neutral-400">Badge {role}</span>
                <div className="flex items-center gap-2 rounded-lg border border-neutral-800 bg-neutral-950 px-2 py-1.5">
                  <input
                    type="color"
                    value={config.badgeColors[role]}
                    onChange={(e) =>
                      setConfig((c) => ({
                        ...c,
                        badgeColors: { ...c.badgeColors, [role]: e.target.value },
                      }))
                    }
                    className="h-5 w-6 cursor-pointer rounded bg-transparent"
                  />
                  <span className="font-mono text-[10px] text-neutral-300">
                    {config.badgeColors[role]}
                  </span>
                </div>
              </label>
            ))}
          </div>

          {/* Layout & Auto-Fade */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <label className="space-y-1">
              <span className="text-[11px] text-neutral-400">Border Radius ({config.borderRadius}px)</span>
              <input
                type="range"
                min={0}
                max={24}
                value={config.borderRadius}
                onChange={(e) => setConfig((c) => ({ ...c, borderRadius: Number(e.target.value) }))}
                className="mt-2 w-full accent-[#00FF00]"
              />
            </label>

            <label className="space-y-1">
              <span className="text-[11px] text-neutral-400">Batas Pesan</span>
              <input
                type="number"
                min={3}
                max={100}
                value={config.maxMessages}
                onChange={(e) => setConfig((c) => ({ ...c, maxMessages: Number(e.target.value) }))}
                className="w-full rounded-lg border border-neutral-800 bg-neutral-950 px-2.5 py-1.5 text-xs text-neutral-100"
              />
            </label>

            <label className="space-y-1">
              <span className="text-[11px] text-neutral-400">Auto-Fade (detik, 0=off)</span>
              <input
                type="number"
                min={0}
                max={300}
                value={config.autoFadeSeconds}
                onChange={(e) =>
                  setConfig((c) => ({ ...c, autoFadeSeconds: Number(e.target.value) }))
                }
                className="w-full rounded-lg border border-neutral-800 bg-neutral-950 px-2.5 py-1.5 text-xs text-neutral-100"
              />
            </label>

            <label className="space-y-1">
              <span className="text-[11px] text-neutral-400">Arah Chat</span>
              <select
                value={config.chatDirection}
                onChange={(e) =>
                  setConfig((c) => ({
                    ...c,
                    chatDirection: e.target.value === 'top' ? 'top' : 'bottom',
                  }))
                }
                className="w-full rounded-lg border border-neutral-800 bg-neutral-950 px-2.5 py-1.5 text-xs text-neutral-100"
              >
                <option value="bottom">Terbaru di Bawah</option>
                <option value="top">Terbaru di Atas</option>
              </select>
            </label>
          </div>

          {/* Toggles & Platform Filter */}
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            <label className="flex items-center justify-between rounded-lg border border-neutral-800 bg-neutral-950/70 px-3 py-2 text-xs text-neutral-200">
              <span>Avatar Inisial</span>
              <input
                type="checkbox"
                checked={config.showAvatars}
                onChange={(e) => setConfig((c) => ({ ...c, showAvatars: e.target.checked }))}
                className="h-4 w-4 accent-[#00FF00]"
              />
            </label>
            <label className="flex items-center justify-between rounded-lg border border-neutral-800 bg-neutral-950/70 px-3 py-2 text-xs text-neutral-200">
              <span>Timestamp</span>
              <input
                type="checkbox"
                checked={config.showTimestamps}
                onChange={(e) => setConfig((c) => ({ ...c, showTimestamps: e.target.checked }))}
                className="h-4 w-4 accent-[#00FF00]"
              />
            </label>
            <label className="flex items-center justify-between rounded-lg border border-neutral-800 bg-neutral-950/70 px-3 py-2 text-xs text-neutral-200">
              <span>Badge [YT]/[TT]</span>
              <input
                type="checkbox"
                checked={config.showPlatformBadge}
                onChange={(e) => setConfig((c) => ({ ...c, showPlatformBadge: e.target.checked }))}
                className="h-4 w-4 accent-[#00FF00]"
              />
            </label>
          </div>

          <label className="block space-y-1">
            <span className="text-[11px] text-neutral-400">Filter Platform Overlay (Single / Multi-Platform)</span>
            <select
              value={config.platformFilter}
              onChange={(e) =>
                setConfig((c) => ({
                  ...c,
                  platformFilter: e.target.value as 'all' | 'youtube' | 'tiktok',
                }))
              }
              className="w-full rounded-lg border border-neutral-800 bg-neutral-950 px-3 py-2 text-xs text-neutral-100"
            >
              <option value="all">Multi-Platform (YouTube + TikTok)</option>
              <option value="youtube">Single-Platform (YouTube Saja)</option>
              <option value="tiktok">Single-Platform (TikTok Saja)</option>
            </select>
          </label>

          {/* Custom CSS */}
          <label className="block space-y-1">
            <span className="text-[11px] text-neutral-400">
              Custom CSS (opsional — disanitasi otomatis, target <code>.desktop-chat-item</code>)
            </span>
            <textarea
              rows={3}
              value={config.customCss}
              onChange={(e) => setConfig((c) => ({ ...c, customCss: e.target.value }))}
              placeholder=".desktop-chat-item { backdrop-filter: blur(6px); }"
              className="w-full rounded-lg border border-neutral-800 bg-neutral-950 px-3 py-2 font-mono text-xs text-neutral-200 focus:border-[#00FF00] focus:outline-none"
            />
          </label>

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              type="button"
              disabled={saveMutation.isPending}
              onClick={() => saveMutation.mutate(false)}
              className="ap-glow-btn inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-bold disabled:opacity-50"
            >
              <Save className="h-3.5 w-3.5" />
              {saveMutation.isPending ? 'Menyimpan...' : 'Simpan & Sinkronkan Real-Time'}
            </button>
          </div>
        </div>

        {/* Sticky Live Preview */}
        <div className="xl:col-span-5">
          <div className="sticky top-6 rounded-xl border border-emerald-950/80 bg-[#0c100e] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-neutral-100">
                Live Preview (Simulasi Layar Game)
              </span>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  disabled={simChatMutation.isPending}
                  onClick={() => simChatMutation.mutate('youtube')}
                  className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2 py-1 text-[11px] font-medium text-emerald-300 hover:bg-emerald-500/20"
                >
                  <Send className="h-3 w-3" />
                  Chat YT
                </button>
                <button
                  type="button"
                  disabled={simChatMutation.isPending}
                  onClick={() => simChatMutation.mutate('tiktok')}
                  className="inline-flex items-center gap-1 rounded-lg border border-pink-500/30 bg-pink-500/10 px-2 py-1 text-[11px] font-medium text-pink-300 hover:bg-pink-500/20"
                >
                  <Send className="h-3 w-3" />
                  Simulasi Chat TikTok
                </button>
                <button
                  type="button"
                  disabled={simAlertMutation.isPending}
                  onClick={() => simAlertMutation.mutate('tiktok')}
                  className="inline-flex items-center gap-1 rounded-lg border border-fuchsia-500/30 bg-fuchsia-500/10 px-2 py-1 text-[11px] font-medium text-fuchsia-300 hover:bg-fuchsia-500/20"
                >
                  <Sparkles className="h-3 w-3" />
                  Simulasi Gift TikTok
                </button>
              </div>
            </div>

            <div
              className={`flex h-[360px] flex-col overflow-y-auto rounded-xl border border-neutral-800 p-3.5 ${
                config.chatDirection === 'top' ? 'justify-start' : 'justify-end'
              }`}
              style={{
                background:
                  'linear-gradient(135deg, #111827 0%, #0f291e 50%, #1e1b4b 100%)',
                fontFamily: config.fontFamily,
              }}
            >
              {safePreviewCss && <style>{safePreviewCss}</style>}
              <div className="space-y-1.5">
                {orderedPreview.slice(-config.maxMessages).map((msg) => {
                  const roleColor = resolveRoleColor(msg.authorRole);
                  const initials = (msg.authorName || '?').slice(0, 1).toUpperCase();
                  return (
                    <div
                      key={msg.id}
                      className="desktop-chat-item px-3 py-2"
                      style={{
                        backgroundColor: computedBg,
                        borderRadius: `${config.borderRadius}px`,
                        fontSize: `${config.fontSize}px`,
                        color: config.textColor,
                        borderLeft: msg.isAlert ? `3px solid ${config.badgeColors.donator}` : undefined,
                        textShadow: '0 1px 3px rgba(0, 0, 0, 0.85)',
                      }}
                    >
                      <div className="flex items-start gap-2">
                        {config.showAvatars && (
                          <span
                            style={{ backgroundColor: `${roleColor}30`, color: roleColor }}
                            className="mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[10px] font-bold"
                          >
                            {initials}
                          </span>
                        )}
                        <div className="min-w-0 flex-1 leading-snug">
                          {config.showTimestamps && (
                            <span className="mr-1.5 font-mono text-[11px] opacity-60">21:45</span>
                          )}
                          {config.showPlatformBadge && (
                            <span
                              className={`mr-1.5 inline-block rounded px-1 py-0.5 font-mono text-[9px] font-bold uppercase align-middle ${
                                msg.platform === 'tiktok'
                                  ? 'bg-pink-500/25 text-pink-300'
                                  : 'bg-red-500/25 text-red-300'
                              }`}
                            >
                              {msg.platform === 'tiktok' ? 'TT' : 'YT'}
                            </span>
                          )}
                          {msg.isAlert && msg.amountDisplay && (
                            <span
                              style={{
                                backgroundColor: `${config.badgeColors.donator}30`,
                                color: config.badgeColors.donator,
                              }}
                              className="mr-1.5 inline-block rounded px-1.5 py-0.5 text-[10px] font-bold uppercase align-middle"
                            >
                              {msg.amountDisplay}
                            </span>
                          )}
                          <span style={{ color: roleColor }} className="mr-1.5 font-bold">
                            {msg.authorName}:
                          </span>
                          <span className="break-words">{msg.message}</span>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
            <p className="text-[11px] text-neutral-500">
              Auto-fade: {config.autoFadeSeconds > 0 ? `${config.autoFadeSeconds} detik` : 'Nonaktif'} · Background: <code>{computedBg}</code>
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
