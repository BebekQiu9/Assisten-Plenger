import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  BellRing,
  CheckCircle2,
  Copy,
  Eye,
  EyeOff,
  ExternalLink,
  Palette,
  Play,
  RefreshCw,
  Save,
  Sparkles,
  Volume2,
} from 'lucide-react';
import {
  fetchStreamAlerts,
  rotateStreamOverlayToken,
  triggerStreamTestAlert,
  updateStreamAlertConfig,
  type StreamAlertEventType,
} from '../lib/api';
import {
  DEFAULT_ALERT_VISUAL_SETTINGS,
  getAlertCardInlineStyle,
  parseAlertVisualSettings,
  renderPreviewAlertText,
  sanitizeClientCss,
  type AlertAnimationIn,
  type AlertAnimationOut,
  type AlertCardStyle,
  type AlertFontFamily,
  type AlertVisualSettings,
} from '../lib/overlayStyles';

const TEST_BUTTONS: { type: StreamAlertEventType; label: string }[] = [
  { type: 'subscription', label: 'Test Subscriber Baru' },
  { type: 'super_chat', label: 'Test Super Chat' },
  { type: 'follow', label: 'Test Follow' },
  { type: 'member', label: 'Test Member' },
  { type: 'gifted_member', label: 'Test Gift Sub' },
  { type: 'tip', label: 'Test Tip / Donate' },
];

const TEMPLATE_VARS = ['{user}', '{amount}', '{message}', '{tier}', '{platform}'];

const PREVIEW_SAMPLES: Record<
  StreamAlertEventType,
  { user: string; amount: string; message: string; tier: string; platform: string }
> = {
  subscription: {
    user: 'RakaGamerID',
    amount: '',
    message: 'Baru saja subscribe channel YouTube!',
    tier: 'Subscriber',
    platform: 'YouTube',
  },
  follow: {
    user: 'DinaStream',
    amount: '',
    message: 'Baru saja follow channel kamu!',
    tier: 'Follower',
    platform: 'YouTube',
  },
  super_chat: {
    user: 'SultanMabar',
    amount: 'Rp 50.000',
    message: 'Gas terus bang main rank-nya, jangan kasih kendor!',
    tier: 'Super Chat',
    platform: 'YouTube',
  },
  member: {
    user: 'BudiSantoso',
    amount: 'Tier 1',
    message: 'Akhirnya join membership juga!',
    tier: 'Tier 1',
    platform: 'YouTube',
  },
  gifted_member: {
    user: 'KakakBaik',
    amount: '5x',
    message: 'Membagikan 5 Gift Membership ke penonton!',
    tier: 'Tier 1',
    platform: 'YouTube',
  },
  tip: {
    user: 'PendukungSetia',
    amount: 'Rp 25.000',
    message: 'Buat beli kopi bang!',
    tier: 'Donasi',
    platform: 'YouTube',
  },
  jewels: {
    user: 'ViewerPro',
    amount: '500',
    message: 'Kirim 500 Jewels!',
    tier: 'Jewels',
    platform: 'YouTube',
  },
};

export function StreamAlertsPage() {
  const queryClient = useQueryClient();
  const { data, isLoading } = useQuery({
    queryKey: ['stream-alerts'],
    queryFn: fetchStreamAlerts,
  });

  const [selectedType, setSelectedType] = useState<StreamAlertEventType>('subscription');
  const [revealUrl, setRevealUrl] = useState(false);
  const [copied, setCopied] = useState(false);
  const [previewKey, setPreviewKey] = useState(0);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  const activeConfig = data?.configs.find((c) => c.eventType === selectedType);
  const [enabled, setEnabled] = useState(true);
  const [style, setStyle] = useState<'compact' | 'banner' | 'card'>('compact');
  const [durationSec, setDurationSec] = useState(5);
  const [templateText, setTemplateText] = useState('');
  const [visual, setVisual] = useState<AlertVisualSettings>(DEFAULT_ALERT_VISUAL_SETTINGS);
  const syncedKeyRef = useRef<string | null>(null);

  useEffect(() => {
    if (!activeConfig) return;
    const nextKey = `${selectedType}:${activeConfig.updatedAt ?? 'default'}`;
    if (syncedKeyRef.current === nextKey) return;
    syncedKeyRef.current = nextKey;

    setEnabled(activeConfig.enabled);
    setStyle(activeConfig.style);
    setDurationSec(Math.round((activeConfig.durationMs || 5000) / 1000));
    setTemplateText(activeConfig.templateText);
    setVisual(parseAlertVisualSettings(activeConfig.settings));
    setPreviewKey((k) => k + 1);
  }, [selectedType, activeConfig]);

  const overlayUrl = data?.overlayToken
    ? `${window.location.origin}/overlay/alerts/${data.overlayToken}`
    : '';

  const saveMutation = useMutation({
    mutationFn: () =>
      updateStreamAlertConfig(selectedType, {
        enabled,
        style,
        durationMs: Math.min(Math.max(durationSec * 1000, 1500), 20000),
        templateText: templateText.trim() || activeConfig?.templateText || '{user} baru saja berinteraksi!',
        settings: { ...visual },
      }),
    onSuccess: () => {
      syncedKeyRef.current = null;
      setFeedback({
        type: 'success',
        message: `Pengaturan alert ${activeConfig?.label ?? selectedType} berhasil disimpan.`,
      });
      queryClient.invalidateQueries({ queryKey: ['stream-alerts'] });
    },
    onError: (err) =>
      setFeedback({ type: 'error', message: err instanceof Error ? err.message : 'Gagal menyimpan alert.' }),
  });

  const testMutation = useMutation({
    mutationFn: (eventType: StreamAlertEventType) =>
      triggerStreamTestAlert({
        eventType,
        ...(eventType === selectedType && visual.defaultMessage.trim()
          ? { message: visual.defaultMessage.trim() }
          : {}),
      }),
    onSuccess: (res) => {
      setFeedback({
        type: 'success',
        message: `Test Alert terkirim ke OBS Overlay: "${res.event.renderedText}"`,
      });
      queryClient.invalidateQueries({ queryKey: ['stream-activity-feed'] });
    },
    onError: (err) =>
      setFeedback({ type: 'error', message: err instanceof Error ? err.message : 'Gagal mengirim test alert.' }),
  });

  const rotateMutation = useMutation({
    mutationFn: rotateStreamOverlayToken,
    onSuccess: () => {
      setFeedback({
        type: 'success',
        message: 'Token Browser Source berhasil dirotasi! Perbarui URL di OBS/Streamlabs Anda.',
      });
      queryClient.invalidateQueries({ queryKey: ['stream-alerts'] });
      queryClient.invalidateQueries({ queryKey: ['stream-widgets'] });
    },
  });

  const sample = PREVIEW_SAMPLES[selectedType];
  const previewSubMessage = visual.defaultMessage.trim()
    ? renderPreviewAlertText(visual.defaultMessage, {
        ...sample,
        event: activeConfig?.label ?? selectedType,
      })
    : sample.message;
  const previewRenderedText = renderPreviewAlertText(
    templateText || activeConfig?.templateText || '{user} baru saja berinteraksi!',
    {
      ...sample,
      message: previewSubMessage,
      event: activeConfig?.label ?? selectedType,
    }
  );
  const previewCustomCss = sanitizeClientCss(visual.customCss);

  function playLocalSound() {
    if (!visual.soundUrl) return;
    try {
      const audio = new Audio(visual.soundUrl);
      audio.volume = Math.min(Math.max(visual.soundVolume / 100, 0), 1);
      void audio.play().catch(() => {});
    } catch {
      // ignore
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-neutral-100">Stream Alerts &amp; OBS Customizer</h1>
        <p className="mt-1 text-sm text-neutral-400">
          Kustomisasi penuh tampilan, animasi, GIF, audio SFX, dan preview real-time Alert Box untuk OBS Browser Source.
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

      {/* OBS Browser Source URL */}
      <div className="rounded-xl border border-neutral-800 bg-neutral-900/60 p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-semibold text-neutral-100">
            <BellRing className="h-4 w-4 text-emerald-400" />
            OBS / Streamlabs Browser Source URL
          </div>
          {overlayUrl && (
            <a
              href={overlayUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-400 hover:text-emerald-300"
            >
              Buka Overlay di Tab Baru <ExternalLink className="h-3.5 w-3.5" />
            </a>
          )}
        </div>

        <div className="flex flex-col gap-2 sm:flex-row">
          <input
            type={revealUrl ? 'text' : 'password'}
            readOnly
            value={isLoading ? 'Memuat URL...' : overlayUrl}
            className="flex-1 rounded-lg border border-neutral-800 bg-neutral-950 px-3 py-2 font-mono text-xs text-neutral-200"
          />
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setRevealUrl((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-neutral-800 bg-neutral-950 px-3 py-2 text-xs text-neutral-300 hover:bg-neutral-800"
            >
              {revealUrl ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
              {revealUrl ? 'Sembunyikan' : 'Lihat'}
            </button>
            <button
              type="button"
              disabled={!overlayUrl}
              onClick={() => {
                void navigator.clipboard?.writeText(overlayUrl);
                setCopied(true);
                setTimeout(() => setCopied(false), 2000);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3.5 py-2 text-xs font-semibold text-neutral-950 hover:bg-emerald-400 disabled:opacity-50"
            >
              <Copy className="h-3.5 w-3.5" />
              {copied ? 'Tersalin!' : 'Copy URL'}
            </button>
            <button
              type="button"
              disabled={rotateMutation.isPending}
              onClick={() => {
                if (window.confirm('Rotasi token? URL OBS yang lama akan langsung berhenti bekerja.')) {
                  rotateMutation.mutate();
                }
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs font-medium text-red-300 hover:bg-red-500/20"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${rotateMutation.isPending ? 'animate-spin' : ''}`} />
              Rotate
            </button>
          </div>
        </div>

        <div className="flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
          <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400 mt-0.5" />
          <span>
            <strong>Peringatan Keamanan:</strong> Jangan bagikan URL Browser Source ke publik atau layar stream. Jika bocor, segera klik <strong>Rotate</strong>.
          </span>
        </div>
      </div>

      {/* Test Alert Bar */}
      <div className="rounded-xl border border-neutral-800 bg-neutral-900/60 p-5 space-y-3">
        <div className="flex items-center gap-2 text-sm font-semibold text-neutral-100">
          <Sparkles className="h-4 w-4 text-emerald-400" />
          Test Alert Langsung ke OBS Overlay
        </div>
        <div className="flex flex-wrap gap-2">
          {TEST_BUTTONS.map((btn) => (
            <button
              key={btn.type}
              type="button"
              disabled={testMutation.isPending}
              onClick={() => {
                setSelectedType(btn.type);
                setPreviewKey((k) => k + 1);
                testMutation.mutate(btn.type);
              }}
              className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-1.5 text-xs font-medium text-emerald-300 hover:bg-emerald-500/20 disabled:opacity-50"
            >
              {btn.label}
            </button>
          ))}
        </div>
      </div>

      {/* Per-Event Tabs + Split Editor & Live Preview */}
      <div className="rounded-xl border border-neutral-800 bg-neutral-900/60 p-5 space-y-5">
        <div className="flex flex-wrap gap-2 border-b border-neutral-800 pb-3">
          {(data?.configs ?? []).map((cfg) => (
            <button
              key={cfg.eventType}
              type="button"
              onClick={() => setSelectedType(cfg.eventType)}
              className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                selectedType === cfg.eventType
                  ? 'bg-emerald-500 text-neutral-950'
                  : 'border border-neutral-800 bg-neutral-950 text-neutral-300 hover:bg-neutral-800'
              }`}
            >
              {cfg.label}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
          {/* Editor Form */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              setFeedback(null);
              saveMutation.mutate();
            }}
            className="space-y-4 xl:col-span-7"
          >
            <div className="flex items-center justify-between rounded-lg border border-neutral-800 bg-neutral-950/60 px-4 py-2.5">
              <div>
                <div className="text-xs font-semibold text-neutral-100">
                  Aktifkan Alert {activeConfig?.label ?? selectedType}
                </div>
                <div className="text-[11px] text-neutral-400">
                  Tampilkan alert di OBS Browser Source saat event ini terjadi.
                </div>
              </div>
              <input
                type="checkbox"
                checked={enabled}
                onChange={(e) => setEnabled(e.target.checked)}
                className="h-4 w-4 accent-emerald-500"
              />
            </div>

            {/* Template Text + Variable Chips */}
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-neutral-300">Template Judul Alert *</label>
              <input
                type="text"
                required
                value={templateText}
                onChange={(e) => setTemplateText(e.target.value)}
                placeholder="{user} baru saja subscribe channel!"
                className="w-full rounded-lg border border-neutral-800 bg-neutral-950 px-3 py-2 text-xs text-neutral-100 focus:border-emerald-500 focus:outline-none"
              />
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] text-neutral-500">Sisipkan variabel:</span>
                {TEMPLATE_VARS.map((v) => (
                  <button
                    key={v}
                    type="button"
                    onClick={() => setTemplateText((prev) => `${prev}${prev.endsWith(' ') || !prev ? '' : ' '}${v}`)}
                    className="rounded border border-neutral-800 bg-neutral-950 px-1.5 py-0.5 font-mono text-[10px] text-emerald-300 hover:border-emerald-500/50"
                  >
                    {v}
                  </button>
                ))}
              </div>
            </div>

            {/* Optional Sub-message / Default Alert Message */}
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-neutral-300">
                Pesan Tambahan / Sub-teks Alert (Opsional)
              </label>
              <input
                type="text"
                value={visual.defaultMessage}
                onChange={(e) => setVisual((v) => ({ ...v, defaultMessage: e.target.value }))}
                placeholder="Contoh: Terima kasih sudah mendukung siaran di {platform}!"
                className="w-full rounded-lg border border-neutral-800 bg-neutral-950 px-3 py-2 text-xs text-neutral-100 focus:border-emerald-500 focus:outline-none"
              />
            </div>

            {/* Colors & Card Style */}
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <label className="space-y-1">
                <span className="text-[11px] text-neutral-400">Warna Aksen</span>
                <div className="flex items-center gap-2 rounded-lg border border-neutral-800 bg-neutral-950 px-2 py-1.5">
                  <input
                    type="color"
                    value={visual.accentColor}
                    onChange={(e) => setVisual((v) => ({ ...v, accentColor: e.target.value }))}
                    className="h-5 w-6 cursor-pointer rounded bg-transparent"
                  />
                  <span className="font-mono text-[11px] text-neutral-300">{visual.accentColor}</span>
                </div>
              </label>

              <label className="space-y-1">
                <span className="text-[11px] text-neutral-400">Warna Teks</span>
                <div className="flex items-center gap-2 rounded-lg border border-neutral-800 bg-neutral-950 px-2 py-1.5">
                  <input
                    type="color"
                    value={visual.textColor}
                    onChange={(e) => setVisual((v) => ({ ...v, textColor: e.target.value }))}
                    className="h-5 w-6 cursor-pointer rounded bg-transparent"
                  />
                  <span className="font-mono text-[11px] text-neutral-300">{visual.textColor}</span>
                </div>
              </label>

              <label className="space-y-1">
                <span className="text-[11px] text-neutral-400">Warna Card</span>
                <div className="flex items-center gap-2 rounded-lg border border-neutral-800 bg-neutral-950 px-2 py-1.5">
                  <input
                    type="color"
                    value={visual.backgroundColor}
                    onChange={(e) => setVisual((v) => ({ ...v, backgroundColor: e.target.value }))}
                    className="h-5 w-6 cursor-pointer rounded bg-transparent"
                  />
                  <span className="font-mono text-[11px] text-neutral-300">{visual.backgroundColor}</span>
                </div>
              </label>

              <label className="space-y-1">
                <span className="text-[11px] text-neutral-400">Gaya Card</span>
                <select
                  value={visual.cardStyle}
                  onChange={(e) => setVisual((v) => ({ ...v, cardStyle: e.target.value as AlertCardStyle }))}
                  className="w-full rounded-lg border border-neutral-800 bg-neutral-950 px-2.5 py-2 text-xs text-neutral-100"
                >
                  <option value="glass">Glass</option>
                  <option value="solid">Solid</option>
                  <option value="neon">Neon Glow</option>
                  <option value="minimal">Minimal Transparan</option>
                </select>
              </label>
            </div>

            {/* Typography & Timing */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <label className="space-y-1">
                <span className="text-[11px] text-neutral-400">Font Family</span>
                <select
                  value={visual.fontFamily}
                  onChange={(e) => setVisual((v) => ({ ...v, fontFamily: e.target.value as AlertFontFamily }))}
                  className="w-full rounded-lg border border-neutral-800 bg-neutral-950 px-2.5 py-2 text-xs text-neutral-100"
                >
                  <option value="Inter">Inter (Modern)</option>
                  <option value="Poppins">Poppins (Rounded)</option>
                  <option value="Montserrat">Montserrat (Bold)</option>
                  <option value="JetBrains Mono">JetBrains Mono (Terminal)</option>
                  <option value="Comic Neue">Comic Neue (Playful)</option>
                </select>
              </label>

              <label className="space-y-1">
                <span className="text-[11px] text-neutral-400">Ukuran Teks ({visual.fontSize}px)</span>
                <input
                  type="range"
                  min={14}
                  max={36}
                  value={visual.fontSize}
                  onChange={(e) => setVisual((v) => ({ ...v, fontSize: Number(e.target.value) }))}
                  className="mt-2 w-full accent-emerald-500"
                />
              </label>

              <label className="space-y-1">
                <span className="text-[11px] text-neutral-400">Durasi Tampil (detik)</span>
                <input
                  type="number"
                  min={2}
                  max={20}
                  value={durationSec}
                  onChange={(e) => setDurationSec(Number(e.target.value))}
                  className="w-full rounded-lg border border-neutral-800 bg-neutral-950 px-3 py-2 text-xs text-neutral-100"
                />
              </label>
            </div>

            {/* Animations */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="space-y-1">
                <span className="text-[11px] text-neutral-400">Animasi Masuk</span>
                <select
                  value={visual.animationIn}
                  onChange={(e) => {
                    setVisual((v) => ({ ...v, animationIn: e.target.value as AlertAnimationIn }));
                    setPreviewKey((k) => k + 1);
                  }}
                  className="w-full rounded-lg border border-neutral-800 bg-neutral-950 px-2.5 py-2 text-xs text-neutral-100"
                >
                  <option value="pop">Pop</option>
                  <option value="bounce">Bounce</option>
                  <option value="fade">Fade In</option>
                  <option value="slide_up">Slide Up</option>
                  <option value="slide_left">Slide Left</option>
                </select>
              </label>

              <label className="space-y-1">
                <span className="text-[11px] text-neutral-400">Animasi Keluar</span>
                <select
                  value={visual.animationOut}
                  onChange={(e) => setVisual((v) => ({ ...v, animationOut: e.target.value as AlertAnimationOut }))}
                  className="w-full rounded-lg border border-neutral-800 bg-neutral-950 px-2.5 py-2 text-xs text-neutral-100"
                >
                  <option value="fade">Fade Out</option>
                  <option value="slide_down">Slide Down</option>
                  <option value="scale">Scale Out</option>
                </select>
              </label>
            </div>

            {/* Media URLs & SFX Volume */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="space-y-1">
                <span className="text-[11px] text-neutral-400">URL Gambar / GIF Kustom (opsional)</span>
                <input
                  type="url"
                  value={visual.imageUrl}
                  onChange={(e) => setVisual((v) => ({ ...v, imageUrl: e.target.value }))}
                  placeholder="https://media.giphy.com/.../alert.gif"
                  className="w-full rounded-lg border border-neutral-800 bg-neutral-950 px-3 py-2 text-xs text-neutral-100"
                />
              </label>

              <label className="space-y-1">
                <span className="text-[11px] text-neutral-400">URL Audio / SFX Kustom (opsional)</span>
                <input
                  type="url"
                  value={visual.soundUrl}
                  onChange={(e) => setVisual((v) => ({ ...v, soundUrl: e.target.value }))}
                  placeholder="https://example.com/sfx/sub-alert.mp3"
                  className="w-full rounded-lg border border-neutral-800 bg-neutral-950 px-3 py-2 text-xs text-neutral-100"
                />
              </label>
            </div>

            <div className="flex flex-wrap items-center gap-4 rounded-lg border border-neutral-800 bg-neutral-950/60 px-4 py-2.5">
              <div className="flex-1 min-w-[160px] space-y-1">
                <div className="flex items-center justify-between text-[11px] text-neutral-400">
                  <span className="flex items-center gap-1.5">
                    <Volume2 className="h-3.5 w-3.5 text-emerald-400" />
                    Volume Audio SFX
                  </span>
                  <span className="font-mono text-neutral-200">{visual.soundVolume}%</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={visual.soundVolume}
                  onChange={(e) => setVisual((v) => ({ ...v, soundVolume: Number(e.target.value) }))}
                  className="w-full accent-emerald-500"
                />
              </div>
              <button
                type="button"
                disabled={!visual.soundUrl}
                onClick={playLocalSound}
                className="rounded-lg border border-neutral-800 bg-neutral-900 px-3 py-1.5 text-xs text-neutral-200 hover:bg-neutral-800 disabled:opacity-40"
              >
                Tes Audio
              </button>
            </div>

            {/* Custom CSS */}
            <label className="block space-y-1">
              <span className="text-[11px] text-neutral-400">
                Custom CSS Overlay (opsional — disanitasi otomatis, target <code>.overlay-alert-card</code>)
              </span>
              <textarea
                rows={3}
                value={visual.customCss}
                onChange={(e) => setVisual((v) => ({ ...v, customCss: e.target.value }))}
                placeholder=".overlay-alert-card { border-radius: 24px; }"
                className="w-full rounded-lg border border-neutral-800 bg-neutral-950 px-3 py-2 font-mono text-xs text-neutral-200 focus:border-emerald-500 focus:outline-none"
              />
            </label>

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="submit"
                disabled={saveMutation.isPending}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-4 py-2 text-xs font-semibold text-neutral-950 hover:bg-emerald-400 disabled:opacity-50"
              >
                <Save className="h-3.5 w-3.5" />
                {saveMutation.isPending ? 'Menyimpan...' : 'Simpan Pengaturan Alert'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setVisual(DEFAULT_ALERT_VISUAL_SETTINGS);
                  setPreviewKey((k) => k + 1);
                }}
                className="rounded-lg border border-neutral-800 bg-neutral-950 px-3 py-2 text-xs text-neutral-300 hover:bg-neutral-800"
              >
                Reset Visual
              </button>
            </div>
          </form>

          {/* Interactive Live Preview Panel */}
          <div className="xl:col-span-5">
            <div className="sticky top-6 rounded-xl border border-neutral-800 bg-neutral-950 p-4 space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 text-xs font-semibold text-neutral-100">
                  <Palette className="h-4 w-4 text-emerald-400" />
                  Live Preview OBS Alert
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setPreviewKey((k) => k + 1);
                    playLocalSound();
                  }}
                  className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-[11px] font-medium text-emerald-300 hover:bg-emerald-500/20"
                >
                  <Play className="h-3 w-3" />
                  Putar Preview
                </button>
              </div>

              {/* Checkerboard transparent OBS canvas simulation */}
              <div
                className="relative flex min-h-[290px] items-center justify-center overflow-hidden rounded-xl border border-neutral-800 p-5"
                style={{
                  backgroundImage:
                    'radial-gradient(circle at 1px 1px, rgba(255,255,255,0.08) 1px, transparent 0)',
                  backgroundSize: '16px 16px',
                  backgroundColor: '#0c0c0e',
                }}
              >
                {previewCustomCss && <style>{previewCustomCss}</style>}
                <div
                  key={previewKey}
                  style={getAlertCardInlineStyle(visual)}
                  className={`overlay-alert-card w-full rounded-2xl p-5 text-center overlay-anim-${visual.animationIn}`}
                >
                  {visual.imageUrl && (
                    <img
                      src={visual.imageUrl}
                      alt="Preview GIF"
                      className="mx-auto mb-3 max-h-28 rounded-xl object-contain"
                    />
                  )}
                  <div
                    style={{
                      backgroundColor: `${visual.accentColor}26`,
                      color: visual.accentColor,
                    }}
                    className="inline-block rounded-full px-3 py-0.5 text-[10px] font-bold uppercase tracking-wider"
                  >
                    {activeConfig?.label ?? selectedType.replace('_', ' ')}
                  </div>
                  <div
                    style={{ fontSize: `${visual.fontSize}px`, color: visual.textColor }}
                    className="mt-2 font-extrabold leading-snug"
                  >
                    {previewRenderedText}
                  </div>
                  {previewSubMessage && !previewRenderedText.includes(previewSubMessage) && (
                    <p
                      style={{ color: `${visual.textColor}cc` }}
                      className="mt-2 text-xs leading-relaxed"
                    >
                      {previewSubMessage}
                    </p>
                  )}
                </div>
              </div>

              <div className="flex items-center justify-between text-[11px] text-neutral-500">
                <span>Durasi: {durationSec} detik · Animasi: {visual.animationIn}</span>
                <span>Simpan untuk menerapkan ke OBS</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
