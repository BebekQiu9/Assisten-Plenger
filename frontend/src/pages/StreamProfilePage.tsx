import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bot, CheckCircle2, Link2, Music2, Radio, Save, ShieldAlert, Unlink, Youtube } from 'lucide-react';
import {
  API_BASE_URL,
  connectTikTokLive,
  disconnectTikTokLive,
  disconnectYouTubeOAuth,
  fetchStreamProfile,
  fetchTikTokLiveStatus,
  fetchYouTubeOAuthStatus,
  updateStreamProfile,
  updateTikTokLiveConfig,
  type StreamPlatform,
} from '../lib/api';

const PLATFORMS: { id: StreamPlatform; label: string; note: string }[] = [
  { id: 'youtube', label: 'YouTube', note: 'Public live chat & upload monitor' },
  { id: 'twitch', label: 'Twitch', note: 'Helix & EventSub live stream' },
  { id: 'kick', label: 'Kick', note: 'Koneksi bertahap' },
  { id: 'tiktok', label: 'TikTok', note: 'Koneksi bertahap' },
];

export function StreamProfilePage() {
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const { data, isLoading, isError, error } = useQuery({
    queryKey: ['stream-profile'],
    queryFn: fetchStreamProfile,
  });
  const { data: ytOAuth } = useQuery({
    queryKey: ['youtube-oauth-status'],
    queryFn: fetchYouTubeOAuthStatus,
  });
  const { data: tiktokStatus } = useQuery({
    queryKey: ['tiktok-live-status'],
    queryFn: fetchTikTokLiveStatus,
    refetchInterval: 10_000,
  });

  const [ttUsername, setTtUsername] = useState('');
  const [ttEnabled, setTtEnabled] = useState(false);
  const [ttBotEnabled, setTtBotEnabled] = useState(false);
  const [ttBotSessionInput, setTtBotSessionInput] = useState('');
  const [ttPlatformMode, setTtPlatformMode] = useState<'all' | 'youtube' | 'tiktok'>('all');

  useEffect(() => {
    if (!tiktokStatus) return;
    setTtUsername(tiktokStatus.tiktokUsername || '');
    setTtEnabled(tiktokStatus.tiktokEnabled);
    setTtBotEnabled(tiktokStatus.tiktokBotEnabled);
    setTtPlatformMode(tiktokStatus.overlayPlatformMode || 'all');
  }, [tiktokStatus?.tiktokUsername, tiktokStatus?.tiktokEnabled, tiktokStatus?.tiktokBotEnabled, tiktokStatus?.overlayPlatformMode]);

  const saveTikTokMutation = useMutation({
    mutationFn: (opts?: { clearBotSession?: boolean }) =>
      updateTikTokLiveConfig({
        tiktokUsername: ttUsername.trim(),
        tiktokEnabled: ttEnabled,
        tiktokBotEnabled: ttBotEnabled,
        overlayPlatformMode: ttPlatformMode,
        ...(opts?.clearBotSession
          ? { clearBotSession: true }
          : ttBotSessionInput.trim()
            ? { botSessionId: ttBotSessionInput.trim() }
            : {}),
      }),
    onSuccess: (_res, opts) => {
      setTtBotSessionInput('');
      setFeedback({
        type: 'success',
        message: opts?.clearBotSession
          ? 'Sesi Bot TikTok terenkripsi berhasil dihapus.'
          : 'Pengaturan TikTok Live & Bot Moderator berhasil disimpan.',
      });
      queryClient.invalidateQueries({ queryKey: ['tiktok-live-status'] });
    },
    onError: (err) =>
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Gagal menyimpan pengaturan TikTok Live.',
      }),
  });

  const connectTikTokMutation = useMutation({
    mutationFn: connectTikTokLive,
    onSuccess: () => {
      setFeedback({ type: 'success', message: 'Menghubungkan ke room TikTok Live...' });
      queryClient.invalidateQueries({ queryKey: ['tiktok-live-status'] });
    },
  });

  const disconnectTikTokMutation = useMutation({
    mutationFn: disconnectTikTokLive,
    onSuccess: () => {
      setFeedback({ type: 'success', message: 'Koneksi TikTok Live diputuskan.' });
      queryClient.invalidateQueries({ queryKey: ['tiktok-live-status'] });
    },
  });

  const disconnectYtMutation = useMutation({
    mutationFn: disconnectYouTubeOAuth,
    onSuccess: () => {
      setFeedback({ type: 'success', message: 'Koneksi YouTube OAuth 2.0 telah diputuskan (kembali ke mode Read-Only).' });
      queryClient.invalidateQueries({ queryKey: ['youtube-oauth-status'] });
      queryClient.invalidateQueries({ queryKey: ['youtube-live-status'] });
    },
    onError: (err) => {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Gagal memutus koneksi YouTube OAuth.',
      });
    },
  });

  useEffect(() => {
    const ytAuth = searchParams.get('ytAuth');
    if (!ytAuth) return;
    if (ytAuth === 'connected') {
      setFeedback({
        type: 'success',
        message: 'Akun YouTube OAuth 2.0 berhasil terhubung! Mode Moderasi & Balas Chat otomatis kini aktif.',
      });
      queryClient.invalidateQueries({ queryKey: ['youtube-oauth-status'] });
      queryClient.invalidateQueries({ queryKey: ['stream-profile'] });
    } else {
      setFeedback({
        type: 'error',
        message: `Otorisasi YouTube OAuth gagal (${ytAuth}). Silakan coba lagi.`,
      });
    }
    const next = new URLSearchParams(searchParams);
    next.delete('ytAuth');
    setSearchParams(next, { replace: true });
  }, [searchParams, setSearchParams, queryClient]);

  const [activePlatform, setActivePlatform] = useState<StreamPlatform>('youtube');
  const [broadcastLanguage, setBroadcastLanguage] = useState('id');
  const [channelHandle, setChannelHandle] = useState('');
  const [channelId, setChannelId] = useState('');
  const [donationLink, setDonationLink] = useState('');
  const [isLive, setIsLive] = useState(false);
  const [liveTitle, setLiveTitle] = useState('');
  const [liveCategory, setLiveCategory] = useState('');
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  useEffect(() => {
    if (data?.profile) {
      setActivePlatform(data.profile.activePlatform);
      setBroadcastLanguage(data.profile.broadcastLanguage);
      setChannelHandle(data.profile.channelHandle ?? '');
      setChannelId(data.profile.channelId ?? '');
      setDonationLink(data.profile.donationLink ?? '');
      setIsLive(data.profile.isLive);
      setLiveTitle(data.profile.liveTitle ?? '');
      setLiveCategory(data.profile.liveCategory ?? '');
    }
  }, [data]);

  const saveMutation = useMutation({
    mutationFn: () =>
      updateStreamProfile({
        activePlatform,
        broadcastLanguage,
        channelHandle: channelHandle.trim() || null,
        channelId: channelId.trim() || null,
        donationLink: donationLink.trim() || null,
        isLive,
        liveTitle: liveTitle.trim() || null,
        liveCategory: liveCategory.trim() || null,
      }),
    onSuccess: () => {
      setFeedback({ type: 'success', message: 'Profil Live Stream berhasil disimpan.' });
      queryClient.invalidateQueries({ queryKey: ['stream-profile'] });
    },
    onError: (err) => {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Gagal menyimpan profil Live Stream.',
      });
    },
  });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-neutral-100">Stream Profile</h1>
        <p className="mt-1 text-sm text-neutral-400">
          Atur identitas streamer, platform aktif, bahasa siaran, link donasi, dan status live.
        </p>
      </div>

      {feedback && (
        <div
          className={`flex items-center gap-2 rounded-xl border p-3.5 text-sm ${
            feedback.type === 'success'
              ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200'
              : 'border-red-500/30 bg-red-500/10 text-red-200'
          }`}
        >
          {feedback.type === 'success' ? (
            <CheckCircle2 className="h-4 w-4 shrink-0" />
          ) : (
            <ShieldAlert className="h-4 w-4 shrink-0" />
          )}
          {feedback.message}
        </div>
      )}

      {isError && (
        <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-200">
          {error instanceof Error ? error.message : 'Gagal memuat profil stream.'}
        </div>
      )}

      {/* Connected Accounts */}
      <div className="rounded-xl border border-neutral-800 bg-neutral-900/60 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-neutral-100">Connected Accounts</h2>
            <p className="text-xs text-neutral-400">
              Hubungkan akun channel milik streamer (untuk identitas siaran &amp; deteksi subscriber baru). Aksi moderasi chat dijalankan oleh Akun Bot Global terpisah.
            </p>
          </div>
          <span
            className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium ${
              ytOAuth?.botConfigured
                ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                : 'border-amber-500/30 bg-amber-500/10 text-amber-300'
            }`}
          >
            <Bot className="h-3.5 w-3.5" />
            {ytOAuth?.botConfigured
              ? `Global Bot Aktif${ytOAuth.botChannelTitle ? `: ${ytOAuth.botChannelTitle}` : ''}`
              : ytOAuth?.connected
                ? 'Bot Mode: Fallback Akun Streamer'
                : 'Global Bot Belum Diset'}
          </span>
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
          {/* Discord Account */}
          <div className="flex flex-col justify-between rounded-xl border border-neutral-800 bg-neutral-950/70 p-4 space-y-3">
            <div className="space-y-1">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-neutral-100">Discord</span>
                <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-medium text-emerald-400">
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                  Connected
                </span>
              </div>
              <div className="text-xs text-neutral-300">
                {data?.discordAccount
                  ? `${data.discordAccount.globalName || data.discordAccount.username} (@${data.discordAccount.username})`
                  : 'Memuat akun Discord...'}
              </div>
              <p className="text-[11px] text-neutral-500">
                Digunakan untuk autentikasi dashboard &amp; pengumuman live otomatis ke server Discord.
              </p>
            </div>
          </div>

          {/* YouTube Streamer Account */}
          <div className="flex flex-col justify-between rounded-xl border border-neutral-800 bg-neutral-950/70 p-4 space-y-3">
            <div className="space-y-1">
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 text-xs font-semibold text-neutral-100">
                  <Youtube className="h-3.5 w-3.5 text-red-400" />
                  YouTube Streamer
                </span>
                <span
                  className={`rounded-full border px-2 py-0.5 text-[10px] font-medium ${
                    ytOAuth?.connected
                      ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-400'
                      : 'border-neutral-700 bg-neutral-900 text-neutral-400'
                  }`}
                >
                  {ytOAuth?.connected ? 'Connected' : 'Not Connected'}
                </span>
              </div>
              <div className="text-xs text-neutral-300">
                {ytOAuth?.connected
                  ? `${ytOAuth.channelTitle || 'YouTube Channel'} (${ytOAuth.channelId || '—'})`
                  : 'Channel YouTube milik streamer belum terhubung.'}
              </div>
              <p className="text-[11px] text-neutral-500">
                Diperlukan untuk mendeteksi Subscriber baru secara real-time &amp; sinkronisasi ID channel.
              </p>
            </div>
            <div>
              {ytOAuth?.connected ? (
                <button
                  type="button"
                  disabled={disconnectYtMutation.isPending}
                  onClick={() => disconnectYtMutation.mutate()}
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-1.5 text-xs font-medium text-red-300 hover:bg-red-500/20 disabled:opacity-50"
                >
                  <Unlink className="h-3.5 w-3.5" />
                  Disconnect Streamer
                </button>
              ) : (
                <a
                  href={ytOAuth?.configured ? `${API_BASE_URL}/stream/auth/google/connect` : undefined}
                  aria-disabled={!ytOAuth?.configured}
                  onClick={(e) => {
                    if (!ytOAuth?.configured) e.preventDefault();
                  }}
                  className={`inline-flex w-full items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                    ytOAuth?.configured
                      ? 'bg-emerald-500 text-neutral-950 hover:bg-emerald-400'
                      : 'cursor-not-allowed border border-neutral-800 bg-neutral-900 text-neutral-500'
                  }`}
                >
                  <Link2 className="h-3.5 w-3.5" />
                  Connect YouTube Channel
                </a>
              )}
            </div>
          </div>

          {/* TikTok Live Slot */}
          <div className="flex flex-col justify-between rounded-xl border border-neutral-800 bg-neutral-950/70 p-4 space-y-3">
            <div className="space-y-1">
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 text-xs font-semibold text-neutral-100">
                  <Music2 className="h-3.5 w-3.5 text-pink-400" />
                  TikTok Live
                </span>
                <span
                  className={`rounded-full border px-2 py-0.5 text-[10px] font-medium ${
                    tiktokStatus?.status === 'connected'
                      ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-400'
                      : tiktokStatus?.status === 'room_offline' || tiktokStatus?.status === 'connecting'
                        ? 'border-amber-500/30 bg-amber-500/10 text-amber-300'
                        : 'border-neutral-700 bg-neutral-900 text-neutral-400'
                  }`}
                >
                  {tiktokStatus?.status === 'connected'
                    ? 'Connected'
                    : tiktokStatus?.status === 'connecting'
                      ? 'Connecting...'
                      : tiktokStatus?.status === 'room_offline'
                        ? 'Room Offline'
                        : 'Disconnected'}
                </span>
              </div>
              <div className="text-xs text-neutral-300">
                {tiktokStatus?.tiktokUsername
                  ? `@${tiktokStatus.tiktokUsername}`
                  : 'Belum ada username TikTok.'}
              </div>
              <p className="text-[11px] text-neutral-500">
                Chat: {tiktokStatus?.messagesProcessed ?? 0} · Gift: {tiktokStatus?.giftsProcessed ?? 0} · Bot: {tiktokStatus?.botMessagesSent ?? 0}
              </p>
            </div>
            <div className="flex items-center gap-2">
              {tiktokStatus?.status === 'connected' || tiktokStatus?.status === 'connecting' || tiktokStatus?.status === 'room_offline' ? (
                <button
                  type="button"
                  disabled={disconnectTikTokMutation.isPending}
                  onClick={() => disconnectTikTokMutation.mutate()}
                  className="w-full rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-1.5 text-xs font-medium text-red-300 hover:bg-red-500/20"
                >
                  Disconnect TikTok
                </button>
              ) : (
                <button
                  type="button"
                  disabled={!tiktokStatus?.tiktokUsername || connectTikTokMutation.isPending}
                  onClick={() => connectTikTokMutation.mutate()}
                  className="w-full rounded-lg border border-pink-500/30 bg-pink-500/10 px-3 py-1.5 text-xs font-semibold text-pink-300 hover:bg-pink-500/20 disabled:opacity-40"
                >
                  Connect TikTok Live
                </button>
              )}
            </div>
          </div>
        </div>

        {/* TikTok Live & Bot Moderator Configuration Panel */}
        <div className="rounded-xl border border-neutral-800 bg-neutral-950/80 p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-semibold text-neutral-100">
              <Music2 className="h-4 w-4 text-pink-400" />
              Pengaturan TikTok Live &amp; Bot Moderator (AES-256-GCM)
            </div>
            <span
              className={`rounded-full border px-2 py-0.5 text-[10px] font-medium ${
                tiktokStatus?.botStatus === 'ready'
                  ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                  : tiktokStatus?.botStatus === 'session_expired' || tiktokStatus?.botStatus === 'rate_limited'
                    ? 'border-red-500/30 bg-red-500/10 text-red-300'
                    : 'border-neutral-700 bg-neutral-900 text-neutral-400'
              }`}
            >
              Bot Sender:{' '}
              {tiktokStatus?.botStatus === 'ready'
                ? 'Tersimpan & Aktif'
                : tiktokStatus?.botStatus === 'session_expired'
                  ? 'Session Expired'
                  : tiktokStatus?.botStatus === 'rate_limited'
                    ? 'Rate Limited (Auto-Pause)'
                    : 'Belum Diatur'}
            </span>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <label className="space-y-1">
              <span className="text-[11px] text-neutral-400">TikTok Username (@uniqueId)</span>
              <input
                type="text"
                value={ttUsername}
                onChange={(e) => setTtUsername(e.target.value)}
                placeholder="@username_tiktok"
                className="w-full rounded-lg border border-neutral-800 bg-neutral-950 px-3 py-2 text-xs text-neutral-100"
              />
            </label>

            <label className="space-y-1">
              <span className="text-[11px] text-neutral-400">Mode Platform Command &amp; Overlay</span>
              <select
                value={ttPlatformMode}
                onChange={(e) =>
                  setTtPlatformMode(e.target.value as 'all' | 'youtube' | 'tiktok')
                }
                className="w-full rounded-lg border border-neutral-800 bg-neutral-950 px-3 py-2 text-xs text-neutral-100"
              >
                <option value="all">Semua Platform (YT + TT)</option>
                <option value="youtube">YouTube Saja</option>
                <option value="tiktok">TikTok Saja</option>
              </select>
            </label>

            <label className="space-y-1">
              <span className="text-[11px] text-neutral-400">
                Session ID / Cookie Bot (Opsional — Terenkripsi)
              </span>
              <input
                type="password"
                value={ttBotSessionInput}
                onChange={(e) => setTtBotSessionInput(e.target.value)}
                placeholder={
                  tiktokStatus?.hasBotSession
                    ? '•••••••• (kosongkan untuk pertahankan sesi lama)'
                    : 'Tempel sessionid akun bot TikTok'
                }
                className="w-full rounded-lg border border-neutral-800 bg-neutral-950 px-3 py-2 font-mono text-xs text-neutral-100"
              />
            </label>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-4">
              <label className="inline-flex items-center gap-2 text-xs text-neutral-300">
                <input
                  type="checkbox"
                  checked={ttEnabled}
                  onChange={(e) => setTtEnabled(e.target.checked)}
                  className="accent-emerald-500"
                />
                Aktifkan Reader TikTok Live
              </label>
              <label className="inline-flex items-center gap-2 text-xs text-neutral-300">
                <input
                  type="checkbox"
                  checked={ttBotEnabled}
                  onChange={(e) => setTtBotEnabled(e.target.checked)}
                  className="accent-emerald-500"
                />
                Aktifkan Bot Sender (Command &amp; Timer)
              </label>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {tiktokStatus?.hasBotSession && (
                <button
                  type="button"
                  disabled={saveTikTokMutation.isPending}
                  onClick={() => saveTikTokMutation.mutate({ clearBotSession: true })}
                  className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-1.5 text-xs font-medium text-red-300 hover:bg-red-500/20"
                >
                  Hapus Sesi Bot
                </button>
              )}
              <button
                type="button"
                disabled={saveTikTokMutation.isPending}
                onClick={() => saveTikTokMutation.mutate({})}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3.5 py-1.5 text-xs font-semibold text-neutral-950 hover:bg-emerald-400 disabled:opacity-50"
              >
                <Save className="h-3.5 w-3.5" />
                {saveTikTokMutation.isPending ? 'Menyimpan...' : 'Simpan TikTok Live'}
              </button>
            </div>
          </div>

          {tiktokStatus?.lastError && (
            <p className="text-[11px] text-amber-300">Status: {tiktokStatus.lastError}</p>
          )}
          <p className="text-[11px] text-neutral-500">
            Tip Keamanan: Gunakan akun TikTok khusus bot dan jadikan <strong>Moderator</strong> di room TikTok Live Anda. Sesi disimpan terenkripsi AES-256-GCM dan dilindungi antrean rate-limit (min jeda 3 detik, cooldown command 15 detik, auto-pause jika expired).
          </p>
        </div>

        {/* Global Permanent YouTube Bot Moderator Status Bar */}
        <div className="flex flex-col gap-3 rounded-xl border border-neutral-800 bg-neutral-950/80 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-neutral-100">
              <Bot className="h-4 w-4 text-emerald-400" />
              Global YouTube Bot Moderator (Akun Bot Permanen)
            </div>
            <p className="text-[11px] text-neutral-400 leading-relaxed">
              {ytOAuth?.botConfigured
                ? `Akun Bot Permanen (${ytOAuth.botChannelTitle || 'Global Bot'}) aktif via YOUTUBE_BOT_REFRESH_TOKEN. Semua balasan command, timer, hapus pesan, dan timeout dikirim menggunakan identitas Bot ini.`
                : 'Set YOUTUBE_BOT_REFRESH_TOKEN di backend/.env agar balasan chat & moderasi dikirim atas nama Akun Bot khusus (bukan akun pribadi streamer).'}
            </p>
          </div>
          {ytOAuth?.configured && (
            <a
              href={`${API_BASE_URL}/stream/auth/google/bot-url?redirect=1`}
              className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-1.5 text-xs font-medium text-emerald-300 hover:bg-emerald-500/20"
            >
              <Link2 className="h-3.5 w-3.5" />
              {ytOAuth.botConfigured ? 'Perbarui Token Bot' : 'Setup Akun Bot'}
            </a>
          )}
        </div>
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          setFeedback(null);
          saveMutation.mutate();
        }}
        className="rounded-xl border border-neutral-800 bg-neutral-900/60 p-5 space-y-5"
      >
        <div className="space-y-2">
          <label className="block text-xs font-medium text-neutral-300">Platform Streaming Aktif</label>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {PLATFORMS.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => setActivePlatform(p.id)}
                className={`rounded-xl border p-3 text-left transition-colors ${
                  activePlatform === p.id
                    ? 'border-emerald-500/50 bg-emerald-500/10 text-emerald-300'
                    : 'border-neutral-800 bg-neutral-950 text-neutral-300 hover:border-neutral-700'
                }`}
              >
                <div className="text-sm font-semibold">{p.label}</div>
                <div className="mt-0.5 text-[11px] text-neutral-500">{p.note}</div>
              </button>
            ))}
          </div>
        </div>

        {!isLoading && (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-medium text-neutral-300 mb-1.5">Channel Handle</label>
              <input
                type="text"
                value={channelHandle}
                onChange={(e) => setChannelHandle(e.target.value)}
                placeholder="@namachannel"
                className="w-full rounded-lg border border-neutral-800 bg-neutral-950 px-3 py-2 text-sm text-neutral-100"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-neutral-300 mb-1.5">Channel ID (Opsional)</label>
              <input
                type="text"
                value={channelId}
                onChange={(e) => setChannelId(e.target.value)}
                placeholder="UCxxxxxxxx / Twitch ID"
                className="w-full rounded-lg border border-neutral-800 bg-neutral-950 px-3 py-2 font-mono text-sm text-neutral-100"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-neutral-300 mb-1.5">Broadcast Language</label>
              <select
                value={broadcastLanguage}
                onChange={(e) => setBroadcastLanguage(e.target.value)}
                className="w-full rounded-lg border border-neutral-800 bg-neutral-950 px-3 py-2 text-sm text-neutral-100"
              >
                <option value="id">Indonesian (ID)</option>
                <option value="en">English (EN)</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-neutral-300 mb-1.5">Donation Link</label>
              <input
                type="url"
                value={donationLink}
                onChange={(e) => setDonationLink(e.target.value)}
                placeholder="https://saweria.co/username"
                className="w-full rounded-lg border border-neutral-800 bg-neutral-950 px-3 py-2 text-sm text-neutral-100"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-neutral-300 mb-1.5">Judul Siaran Aktif</label>
              <input
                type="text"
                value={liveTitle}
                onChange={(e) => setLiveTitle(e.target.value)}
                placeholder="Mabar Valorant Ranked!"
                className="w-full rounded-lg border border-neutral-800 bg-neutral-950 px-3 py-2 text-sm text-neutral-100"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-neutral-300 mb-1.5">Kategori / Game</label>
              <input
                type="text"
                value={liveCategory}
                onChange={(e) => setLiveCategory(e.target.value)}
                placeholder="Just Chatting / Valorant / GTA RP"
                className="w-full rounded-lg border border-neutral-800 bg-neutral-950 px-3 py-2 text-sm text-neutral-100"
              />
            </div>
          </div>
        )}

        <label className="inline-flex items-center gap-2 text-xs text-neutral-300">
          <input type="checkbox" checked={isLive} onChange={(e) => setIsLive(e.target.checked)} />
          <Radio className="h-3.5 w-3.5 text-red-400" />
          Tandai status siaran sebagai <strong>LIVE</strong> (mengaktifkan Stream Commands &amp; Timers yang mensyaratkan live)
        </label>

        <div>
          <button
            type="submit"
            disabled={saveMutation.isPending}
            className="inline-flex items-center gap-2 rounded-lg bg-emerald-500 px-4 py-2 text-sm font-semibold text-neutral-950 hover:bg-emerald-400 disabled:opacity-50"
          >
            <Save className="h-4 w-4" />
            {saveMutation.isPending ? 'Menyimpan...' : 'Simpan Profil Stream'}
          </button>
        </div>
      </form>
    </div>
  );
}
