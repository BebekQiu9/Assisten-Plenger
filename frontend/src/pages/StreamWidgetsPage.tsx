import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Copy,
  ExternalLink,
  Layers,
  MessageSquare,
  Palette,
  Pause,
  Play,
  RotateCcw,
  Save,
  Send,
  SkipForward,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  fetchStreamActivityFeed,
  fetchStreamWidgets,
  replayStreamAlert,
  sendStreamOverlayControl,
  triggerStreamTestChat,
  updateStreamWidget,
  type StreamWidgetType,
} from '../lib/api';
import {
  DEFAULT_CHAT_OVERLAY_SETTINGS,
  getChatBubbleClassName,
  parseChatOverlaySettings,
  sanitizeClientCss,
  type ChatDirection,
  type ChatOverlaySettings,
  type ChatThemePreset,
} from '../lib/overlayStyles';

interface PreviewChatMsg {
  id: string;
  platform: 'youtube' | 'tiktok';
  authorName: string;
  authorRole: 'everyone' | 'member' | 'vip' | 'moderator' | 'broadcaster' | 'bot';
  message: string;
  isBot?: boolean;
}

const INITIAL_PREVIEW_CHATS: PreviewChatMsg[] = [
  {
    id: 'demo-1',
    platform: 'youtube',
    authorName: 'RakaGamerID',
    authorRole: 'member',
    message: 'Halo bang! Baru mampir, gas main rank malam ini!',
  },
  {
    id: 'demo-2',
    platform: 'youtube',
    authorName: 'ModPlenger',
    authorRole: 'moderator',
    message: 'Jangan lupa like & subscribe ya guys!',
  },
  {
    id: 'demo-3',
    platform: 'youtube',
    authorName: 'ASSISTEN PLENGER',
    authorRole: 'bot',
    message: 'Discord resmi: discord.gg/assisten-plenger',
    isBot: true,
  },
];

const SIMULATED_POOL: Omit<PreviewChatMsg, 'id'>[] = [
  {
    platform: 'youtube',
    authorName: 'DinaStream',
    authorRole: 'everyone',
    message: 'Overlay chat barunya bersih dan enak dibaca banget!',
  },
  {
    platform: 'youtube',
    authorName: 'SultanMabar',
    authorRole: 'member',
    message: 'Gokil clutch 1v4 barusan! 🔥🔥',
  },
  {
    platform: 'tiktok',
    authorName: 'BudiSantoso',
    authorRole: 'everyone',
    message: 'Salam dari TikTok Live bang!',
  },
  {
    platform: 'youtube',
    authorName: 'StreamerHost',
    authorRole: 'broadcaster',
    message: 'Terima kasih banyak semuanya yang sudah hadir!',
  },
];

const CHAT_PRESETS: { value: ChatThemePreset; label: string; desc: string }[] = [
  { value: 'glass_card', label: 'Glass Card', desc: 'Semi-transparan blur modern' },
  { value: 'transparent_clean', label: 'Transparent Clean', desc: 'Teks bersih dengan shadow' },
  { value: 'dark_terminal', label: 'Dark Terminal', desc: 'Monospace gelap bergaya terminal' },
  { value: 'compact_bubble', label: 'Compact Bubble', desc: 'Kapsul ringkas padat' },
];

export function StreamWidgetsPage() {
  const queryClient = useQueryClient();
  const [copiedWidget, setCopiedWidget] = useState<string | null>(null);
  const [muted, setMuted] = useState(false);
  const [paused, setPaused] = useState(false);
  const [statusNote, setStatusNote] = useState<string | null>(null);

  const [selectedWidget, setSelectedWidget] = useState<StreamWidgetType>('chat_overlay');
  const [chatSettings, setChatSettings] = useState<ChatOverlaySettings>(DEFAULT_CHAT_OVERLAY_SETTINGS);
  const [goalTitle, setGoalTitle] = useState('Upgrade Mic & Setup');
  const [goalCurrent, setGoalCurrent] = useState(250000);
  const [goalTarget, setGoalTarget] = useState(1000000);
  const [goalCurrency, setGoalCurrency] = useState('Rp');
  const [genericCss, setGenericCss] = useState('');

  const [previewChats, setPreviewChats] = useState<PreviewChatMsg[]>(INITIAL_PREVIEW_CHATS);
  const [simIndex, setSimIndex] = useState(0);

  const { data: widgetsData } = useQuery({
    queryKey: ['stream-widgets'],
    queryFn: fetchStreamWidgets,
  });

  const { data: feedData } = useQuery({
    queryKey: ['stream-activity-feed'],
    queryFn: fetchStreamActivityFeed,
    refetchInterval: 15_000,
  });

  const activeWidget = widgetsData?.widgets.find((w) => w.widgetType === selectedWidget);

  useEffect(() => {
    if (!activeWidget) return;
    if (activeWidget.widgetType === 'chat_overlay') {
      setChatSettings(parseChatOverlaySettings(activeWidget.settings));
    } else if (activeWidget.widgetType === 'donation_goal') {
      setGoalTitle(String(activeWidget.settings.title ?? 'Upgrade Mic & Setup'));
      setGoalCurrent(Number(activeWidget.settings.currentAmount ?? 250000));
      setGoalTarget(Number(activeWidget.settings.targetAmount ?? 1000000));
      setGoalCurrency(String(activeWidget.settings.currency ?? 'Rp'));
      setGenericCss(String(activeWidget.settings.customCss ?? ''));
    } else {
      setGenericCss(String(activeWidget.settings.customCss ?? ''));
    }
  }, [activeWidget]);

  const toggleMutation = useMutation({
    mutationFn: ({ widgetType, enabled }: { widgetType: StreamWidgetType; enabled: boolean }) =>
      updateStreamWidget(widgetType, { enabled }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['stream-widgets'] }),
  });

  const saveSettingsMutation = useMutation({
    mutationFn: () => {
      if (selectedWidget === 'chat_overlay') {
        return updateStreamWidget('chat_overlay', { settings: { ...chatSettings } });
      }
      if (selectedWidget === 'donation_goal') {
        return updateStreamWidget('donation_goal', {
          settings: {
            title: goalTitle,
            currentAmount: goalCurrent,
            targetAmount: Math.max(1, goalTarget),
            currency: goalCurrency,
            customCss: genericCss,
          },
        });
      }
      return updateStreamWidget(selectedWidget, {
        settings: {
          ...(activeWidget?.settings ?? {}),
          customCss: genericCss,
        },
      });
    },
    onSuccess: () => {
      setStatusNote(
        `Pengaturan visual ${activeWidget?.name ?? selectedWidget} disimpan & langsung diterapkan ke OBS Overlay.`
      );
      queryClient.invalidateQueries({ queryKey: ['stream-widgets'] });
    },
  });

  const simChatMutation = useMutation({
    mutationFn: (sample: Omit<PreviewChatMsg, 'id'>) => triggerStreamTestChat(sample),
    onSuccess: (res) => {
      setPreviewChats((prev) => [...prev.slice(-24), res.chat]);
      setStatusNote(`Simulasi chat dari ${res.chat.authorName} terkirim ke Live Preview & OBS Chat Overlay.`);
    },
  });

  const replayMutation = useMutation({
    mutationFn: (eventId: number) => replayStreamAlert(eventId),
    onSuccess: () => setStatusNote('Alert diputar ulang ke OBS Overlay.'),
  });

  const controlMutation = useMutation({
    mutationFn: (action: 'mute' | 'unmute' | 'pause' | 'resume' | 'skip') =>
      sendStreamOverlayControl(action),
    onSuccess: (res) => setStatusNote(`Perintah overlay "${res.action}" terkirim.`),
  });

  const token = widgetsData?.overlayToken ?? '';

  function handleSimulateChat() {
    const sample = SIMULATED_POOL[simIndex % SIMULATED_POOL.length];
    setSimIndex((i) => i + 1);
    simChatMutation.mutate(sample);
  }

  const visiblePreviewChats = previewChats.slice(-chatSettings.maxMessages);
  const orderedPreviewChats =
    chatSettings.direction === 'top_down'
      ? [...visiblePreviewChats].reverse()
      : visiblePreviewChats;
  const chatCustomCss = sanitizeClientCss(chatSettings.customCss);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-neutral-100">Widget Gallery &amp; OBS Customizer</h1>
        <p className="mt-1 text-sm text-neutral-400">
          Kelola 6 widget OBS Browser Source, kustomisasi tema Chat Overlay, Custom CSS aman, dan uji Live Preview.
        </p>
      </div>

      {statusNote && (
        <div className="flex items-center justify-between rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-xs text-emerald-300">
          <span>{statusNote}</span>
          <button type="button" onClick={() => setStatusNote(null)} className="opacity-70 hover:opacity-100">
            Tutup
          </button>
        </div>
      )}

      {/* Widget Gallery */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
        {(widgetsData?.widgets ?? []).map((w) => {
          const url = token ? `${window.location.origin}/overlay/${w.widgetType}/${token}` : '';
          const isSelected = selectedWidget === w.widgetType;
          return (
            <div
              key={w.widgetType}
              className={`flex flex-col justify-between rounded-xl border p-5 space-y-4 transition-colors ${
                isSelected
                  ? 'border-emerald-500/60 bg-emerald-950/15'
                  : 'border-neutral-800 bg-neutral-900/60'
              }`}
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => setSelectedWidget(w.widgetType)}
                    className="flex items-center gap-2 text-left"
                  >
                    <Layers className="h-4 w-4 text-emerald-400 shrink-0" />
                    <h2 className="text-sm font-semibold text-neutral-100 hover:text-emerald-300">
                      {w.name}
                    </h2>
                  </button>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={w.enabled}
                    onClick={() => toggleMutation.mutate({ widgetType: w.widgetType, enabled: !w.enabled })}
                    className={`relative inline-flex h-5 w-10 shrink-0 items-center rounded-full transition-colors ${
                      w.enabled ? 'bg-emerald-500' : 'bg-neutral-700'
                    }`}
                  >
                    <span
                      className={`inline-block h-3.5 w-3.5 transform rounded-full bg-neutral-950 transition-transform ${
                        w.enabled ? 'translate-x-5' : 'translate-x-1'
                      }`}
                    />
                  </button>
                </div>
                <p className="mt-2 text-xs leading-relaxed text-neutral-400">{w.description}</p>
              </div>

              <div className="flex items-center gap-2 border-t border-neutral-800/80 pt-3">
                <button
                  type="button"
                  onClick={() => setSelectedWidget(w.widgetType)}
                  className={`rounded-lg px-2.5 py-1.5 text-xs font-medium ${
                    isSelected
                      ? 'bg-emerald-500 text-neutral-950'
                      : 'border border-neutral-800 bg-neutral-950 text-neutral-300 hover:bg-neutral-800'
                  }`}
                >
                  Kustomisasi
                </button>
                <button
                  type="button"
                  disabled={!url}
                  onClick={() => {
                    void navigator.clipboard?.writeText(url);
                    setCopiedWidget(w.widgetType);
                    setTimeout(() => setCopiedWidget(null), 2000);
                  }}
                  className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-neutral-800 bg-neutral-950 px-3 py-1.5 text-xs font-medium text-neutral-200 hover:bg-neutral-800"
                >
                  <Copy className="h-3.5 w-3.5 text-emerald-400" />
                  {copiedWidget === w.widgetType ? 'Tersalin!' : 'Copy URL'}
                </button>
                {url && (
                  <a
                    href={url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="rounded-lg border border-neutral-800 bg-neutral-950 p-1.5 text-neutral-400 hover:bg-neutral-800 hover:text-neutral-100"
                    title="Preview widget di tab baru"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Interactive Widget Customizer + Live Preview */}
      <div className="rounded-xl border border-neutral-800 bg-neutral-900/60 p-5 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-neutral-800 pb-3">
          <div className="flex items-center gap-2">
            <Palette className="h-4 w-4 text-emerald-400" />
            <h2 className="text-sm font-semibold text-neutral-100">
              Kustomisasi Visual: {activeWidget?.name ?? selectedWidget}
            </h2>
          </div>
          <span className="text-[11px] text-neutral-400">
            Perubahan disimpan ke profil &amp; langsung mendorong update real-time ke OBS
          </span>
        </div>

        {selectedWidget === 'chat_overlay' ? (
          <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
            {/* Chat Overlay Config Controls */}
            <div className="space-y-4 xl:col-span-7">
              {/* Theme Presets */}
              <div className="space-y-2">
                <span className="text-xs font-medium text-neutral-300">Preset Tema Visual</span>
                <div className="grid grid-cols-2 gap-2">
                  {CHAT_PRESETS.map((preset) => (
                    <button
                      key={preset.value}
                      type="button"
                      onClick={() => setChatSettings((s) => ({ ...s, themePreset: preset.value }))}
                      className={`rounded-lg border p-2.5 text-left transition-colors ${
                        chatSettings.themePreset === preset.value
                          ? 'border-emerald-500 bg-emerald-500/10'
                          : 'border-neutral-800 bg-neutral-950 hover:border-neutral-700'
                      }`}
                    >
                      <div className="text-xs font-semibold text-neutral-100">{preset.label}</div>
                      <div className="text-[11px] text-neutral-400">{preset.desc}</div>
                    </button>
                  ))}
                </div>
              </div>

              {/* Font Size, Username Color, Direction */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <label className="space-y-1">
                  <span className="text-[11px] text-neutral-400">Ukuran Font ({chatSettings.fontSize}px)</span>
                  <input
                    type="range"
                    min={11}
                    max={26}
                    value={chatSettings.fontSize}
                    onChange={(e) => setChatSettings((s) => ({ ...s, fontSize: Number(e.target.value) }))}
                    className="mt-2 w-full accent-emerald-500"
                  />
                </label>

                <label className="space-y-1">
                  <span className="text-[11px] text-neutral-400">Warna Username</span>
                  <div className="flex items-center gap-2 rounded-lg border border-neutral-800 bg-neutral-950 px-2.5 py-1.5">
                    <input
                      type="color"
                      value={chatSettings.usernameColor}
                      onChange={(e) => setChatSettings((s) => ({ ...s, usernameColor: e.target.value }))}
                      className="h-5 w-6 cursor-pointer rounded bg-transparent"
                    />
                    <span className="font-mono text-[11px] text-neutral-300">{chatSettings.usernameColor}</span>
                  </div>
                </label>

                <label className="space-y-1">
                  <span className="text-[11px] text-neutral-400">Arah Chat</span>
                  <select
                    value={chatSettings.direction}
                    onChange={(e) =>
                      setChatSettings((s) => ({ ...s, direction: e.target.value as ChatDirection }))
                    }
                    className="w-full rounded-lg border border-neutral-800 bg-neutral-950 px-2.5 py-2 text-xs text-neutral-100"
                  >
                    <option value="bottom_up">Bottom-Up (Terbaru di Bawah)</option>
                    <option value="top_down">Top-Down (Terbaru di Atas)</option>
                  </select>
                </label>
              </div>

              {/* Max Messages & Auto Hide */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="space-y-1">
                  <span className="text-[11px] text-neutral-400">Batas Maksimal Baris Pesan</span>
                  <input
                    type="number"
                    min={3}
                    max={50}
                    value={chatSettings.maxMessages}
                    onChange={(e) => setChatSettings((s) => ({ ...s, maxMessages: Number(e.target.value) }))}
                    className="w-full rounded-lg border border-neutral-800 bg-neutral-950 px-3 py-2 text-xs text-neutral-100"
                  />
                </label>

                <label className="space-y-1">
                  <span className="text-[11px] text-neutral-400">Auto-Hide Setelah (detik, 0 = permanen)</span>
                  <input
                    type="number"
                    min={0}
                    max={300}
                    value={chatSettings.hideAfterSeconds}
                    onChange={(e) =>
                      setChatSettings((s) => ({ ...s, hideAfterSeconds: Number(e.target.value) }))
                    }
                    className="w-full rounded-lg border border-neutral-800 bg-neutral-950 px-3 py-2 text-xs text-neutral-100"
                  />
                </label>
              </div>

              {/* Toggles */}
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <label className="flex items-center justify-between rounded-lg border border-neutral-800 bg-neutral-950/60 px-3.5 py-2.5 text-xs text-neutral-200">
                  <span>Tampilkan Avatar Inisial</span>
                  <input
                    type="checkbox"
                    checked={chatSettings.showAvatar}
                    onChange={(e) => setChatSettings((s) => ({ ...s, showAvatar: e.target.checked }))}
                    className="h-4 w-4 accent-emerald-500"
                  />
                </label>
                <label className="flex items-center justify-between rounded-lg border border-neutral-800 bg-neutral-950/60 px-3.5 py-2.5 text-xs text-neutral-200">
                  <span>Tampilkan Badge Platform (YT / TT)</span>
                  <input
                    type="checkbox"
                    checked={chatSettings.showPlatformBadge}
                    onChange={(e) =>
                      setChatSettings((s) => ({ ...s, showPlatformBadge: e.target.checked }))
                    }
                    className="h-4 w-4 accent-emerald-500"
                  />
                </label>
              </div>

              {/* Custom CSS */}
              <label className="block space-y-1">
                <span className="text-[11px] text-neutral-400">
                  Custom CSS Chat Overlay (opsional — disanitasi otomatis, target <code>.overlay-chat-item</code>)
                </span>
                <textarea
                  rows={3}
                  value={chatSettings.customCss}
                  onChange={(e) => setChatSettings((s) => ({ ...s, customCss: e.target.value }))}
                  placeholder=".overlay-chat-item { letter-spacing: 0.01em; }"
                  className="w-full rounded-lg border border-neutral-800 bg-neutral-950 px-3 py-2 font-mono text-xs text-neutral-200 focus:border-emerald-500 focus:outline-none"
                />
              </label>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={saveSettingsMutation.isPending}
                  onClick={() => saveSettingsMutation.mutate()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-4 py-2 text-xs font-semibold text-neutral-950 hover:bg-emerald-400 disabled:opacity-50"
                >
                  <Save className="h-3.5 w-3.5" />
                  {saveSettingsMutation.isPending ? 'Menyimpan...' : 'Simpan Chat Overlay'}
                </button>
                <button
                  type="button"
                  onClick={() => setChatSettings(DEFAULT_CHAT_OVERLAY_SETTINGS)}
                  className="rounded-lg border border-neutral-800 bg-neutral-950 px-3 py-2 text-xs text-neutral-300 hover:bg-neutral-800"
                >
                  Reset Default
                </button>
              </div>
            </div>

            {/* Interactive Chat Overlay Live Preview */}
            <div className="xl:col-span-5">
              <div className="rounded-xl border border-neutral-800 bg-neutral-950 p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-semibold text-neutral-100">
                    <MessageSquare className="h-4 w-4 text-emerald-400" />
                    Live Preview Chat Overlay
                  </div>
                  <button
                    type="button"
                    disabled={simChatMutation.isPending}
                    onClick={handleSimulateChat}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-[11px] font-medium text-emerald-300 hover:bg-emerald-500/20 disabled:opacity-50"
                  >
                    <Send className="h-3 w-3" />
                    Simulasi Chat
                  </button>
                </div>

                <div
                  className={`flex h-[320px] flex-col overflow-y-auto rounded-xl border border-neutral-800 p-3.5 ${
                    chatSettings.direction === 'top_down' ? 'justify-start' : 'justify-end'
                  }`}
                  style={{
                    backgroundImage:
                      'radial-gradient(circle at 1px 1px, rgba(255,255,255,0.08) 1px, transparent 0)',
                    backgroundSize: '16px 16px',
                    backgroundColor: '#0c0c0e',
                  }}
                >
                  {chatCustomCss && <style>{chatCustomCss}</style>}
                  <div className="space-y-1.5">
                    {orderedPreviewChats.map((msg) => {
                      const initials = (msg.authorName || '?').slice(0, 1).toUpperCase();
                      return (
                        <div
                          key={msg.id}
                          style={{ fontSize: `${chatSettings.fontSize}px` }}
                          className={`overlay-chat-item overlay-anim-slide_up ${getChatBubbleClassName(
                            chatSettings.themePreset,
                            msg.isBot
                          )}`}
                        >
                          <div className="flex items-start gap-2">
                            {chatSettings.showAvatar && (
                              <span
                                style={{
                                  backgroundColor: `${chatSettings.usernameColor}28`,
                                  color: chatSettings.usernameColor,
                                }}
                                className="mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[10px] font-bold"
                              >
                                {initials}
                              </span>
                            )}
                            <div className="min-w-0 flex-1 leading-snug">
                              {chatSettings.showPlatformBadge && (
                                <span
                                  className={`mr-1.5 inline-block rounded px-1 py-0.5 text-[9px] font-bold uppercase align-middle ${
                                    msg.platform === 'tiktok'
                                      ? 'bg-pink-500/20 text-pink-300'
                                      : 'bg-red-500/20 text-red-300'
                                  }`}
                                >
                                  {msg.platform === 'tiktok' ? 'TT' : 'YT'}
                                </span>
                              )}
                              <span
                                style={
                                  msg.authorRole === 'everyone' || msg.authorRole === 'member'
                                    ? { color: chatSettings.usernameColor }
                                    : undefined
                                }
                                className={`mr-1.5 font-bold ${
                                  msg.authorRole === 'broadcaster'
                                    ? 'text-amber-400'
                                    : msg.authorRole === 'moderator'
                                      ? 'text-sky-400'
                                      : msg.isBot
                                        ? 'text-emerald-300'
                                        : ''
                                }`}
                              >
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
                  Tombol <strong>Simulasi Chat</strong> juga mengirim pesan contoh langsung ke OBS Browser Source yang sedang terbuka.
                </p>
              </div>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            {selectedWidget === 'donation_goal' && (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <label className="space-y-1">
                  <span className="text-[11px] text-neutral-400">Judul Target</span>
                  <input
                    type="text"
                    value={goalTitle}
                    onChange={(e) => setGoalTitle(e.target.value)}
                    className="w-full rounded-lg border border-neutral-800 bg-neutral-950 px-3 py-2 text-xs text-neutral-100"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[11px] text-neutral-400">Mata Uang</span>
                  <input
                    type="text"
                    value={goalCurrency}
                    onChange={(e) => setGoalCurrency(e.target.value)}
                    className="w-full rounded-lg border border-neutral-800 bg-neutral-950 px-3 py-2 text-xs text-neutral-100"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[11px] text-neutral-400">Terkumpul Saat Ini</span>
                  <input
                    type="number"
                    min={0}
                    value={goalCurrent}
                    onChange={(e) => setGoalCurrent(Number(e.target.value))}
                    className="w-full rounded-lg border border-neutral-800 bg-neutral-950 px-3 py-2 text-xs text-neutral-100"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[11px] text-neutral-400">Target Donasi</span>
                  <input
                    type="number"
                    min={1}
                    value={goalTarget}
                    onChange={(e) => setGoalTarget(Number(e.target.value))}
                    className="w-full rounded-lg border border-neutral-800 bg-neutral-950 px-3 py-2 text-xs text-neutral-100"
                  />
                </label>
              </div>
            )}

            <label className="block space-y-1">
              <span className="text-[11px] text-neutral-400">
                Custom CSS untuk {activeWidget?.name ?? selectedWidget} (opsional — disanitasi otomatis)
              </span>
              <textarea
                rows={3}
                value={genericCss}
                onChange={(e) => setGenericCss(e.target.value)}
                placeholder="/* Contoh: ubah gaya container overlay */"
                className="w-full rounded-lg border border-neutral-800 bg-neutral-950 px-3 py-2 font-mono text-xs text-neutral-200 focus:border-emerald-500 focus:outline-none"
              />
            </label>

            <button
              type="button"
              disabled={saveSettingsMutation.isPending}
              onClick={() => saveSettingsMutation.mutate()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-4 py-2 text-xs font-semibold text-neutral-950 hover:bg-emerald-400 disabled:opacity-50"
            >
              <Save className="h-3.5 w-3.5" />
              {saveSettingsMutation.isPending ? 'Menyimpan...' : 'Simpan Pengaturan Widget'}
            </button>
          </div>
        )}
      </div>

      {/* Live Activity Feed & Overlay Controls */}
      <div className="rounded-xl border border-neutral-800 bg-neutral-900/60 p-5 space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-sm font-semibold text-neutral-100">Activity Feed &amp; Kontrol Alert</h2>
            <p className="text-xs text-neutral-400">Replay, mute, pause, atau skip alert aktif pada OBS Browser Source.</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                const next = !muted;
                setMuted(next);
                controlMutation.mutate(next ? 'mute' : 'unmute');
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-neutral-800 bg-neutral-950 px-3 py-1.5 text-xs text-neutral-200 hover:bg-neutral-800"
            >
              {muted ? <VolumeX className="h-3.5 w-3.5 text-red-400" /> : <Volume2 className="h-3.5 w-3.5 text-emerald-400" />}
              {muted ? 'Unmute' : 'Mute'}
            </button>
            <button
              type="button"
              onClick={() => {
                const next = !paused;
                setPaused(next);
                controlMutation.mutate(next ? 'pause' : 'resume');
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-neutral-800 bg-neutral-950 px-3 py-1.5 text-xs text-neutral-200 hover:bg-neutral-800"
            >
              {paused ? <Play className="h-3.5 w-3.5 text-emerald-400" /> : <Pause className="h-3.5 w-3.5 text-amber-400" />}
              {paused ? 'Resume' : 'Pause'}
            </button>
            <button
              type="button"
              onClick={() => controlMutation.mutate('skip')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-neutral-800 bg-neutral-950 px-3 py-1.5 text-xs text-neutral-200 hover:bg-neutral-800"
            >
              <SkipForward className="h-3.5 w-3.5 text-sky-400" />
              Skip
            </button>
          </div>
        </div>

        <div className="divide-y divide-neutral-800 rounded-lg border border-neutral-800 bg-neutral-950/60">
          {(feedData?.events ?? []).length === 0 ? (
            <div className="p-6 text-center text-xs text-neutral-500">
              Belum ada event alert. Coba klik tombol Test Alert di halaman <strong>Alerts</strong>.
            </div>
          ) : (
            (feedData?.events ?? []).map((ev) => (
              <div key={ev.id} className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[10px] uppercase text-emerald-300">
                      {ev.eventType}
                    </span>
                    <span className="font-semibold text-neutral-100">{ev.actorName}</span>
                    {ev.amountDisplay && <span className="text-emerald-400 font-medium">{ev.amountDisplay}</span>}
                    {ev.isTest && <span className="text-[10px] text-amber-400">(TEST)</span>}
                  </div>
                  {ev.message && <p className="mt-0.5 text-xs text-neutral-400 truncate">{ev.message}</p>}
                </div>
                <button
                  type="button"
                  disabled={replayMutation.isPending}
                  onClick={() => replayMutation.mutate(ev.id)}
                  className="inline-flex items-center gap-1.5 self-start sm:self-center rounded-lg border border-neutral-800 bg-neutral-900 px-2.5 py-1 text-xs text-neutral-200 hover:bg-neutral-800"
                >
                  <RotateCcw className="h-3 w-3 text-emerald-400" />
                  Replay
                </button>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
