import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Bot,
  CheckCircle2,
  LogIn,
  Plug,
  PlugZap,
  Radio,
  ShieldAlert,
  Sparkles,
  UserCircle2,
  Youtube,
} from 'lucide-react';
import {
  API_BASE_URL,
  ApiError,
  connectYouTubeLive,
  disconnectYouTubeLive,
  fetchStreamCommands,
  fetchStreamProfile,
  fetchStreamTimers,
  fetchYouTubeLiveStatus,
  updateStreamProfile,
} from '../lib/api';

export function StreamOverviewPage() {
  const queryClient = useQueryClient();
  const [videoInput, setVideoInput] = useState('');
  const [liveFeedback, setLiveFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  const { data, isLoading, isError, error } = useQuery({
    queryKey: ['stream-profile'],
    queryFn: fetchStreamProfile,
    retry: (count, err) => !(err instanceof ApiError && err.status === 401) && count < 1,
  });

  const { data: liveStatus } = useQuery({
    queryKey: ['youtube-live-status'],
    queryFn: fetchYouTubeLiveStatus,
    enabled: Boolean(data?.profile),
    refetchInterval: 5_000,
  });

  const { data: commandsData } = useQuery({
    queryKey: ['stream-commands'],
    queryFn: fetchStreamCommands,
    enabled: Boolean(data?.profile),
  });

  const { data: timersData } = useQuery({
    queryKey: ['stream-timers'],
    queryFn: fetchStreamTimers,
    enabled: Boolean(data?.profile),
  });

  const toggleLiveMutation = useMutation({
    mutationFn: (isLive: boolean) => updateStreamProfile({ isLive }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['stream-profile'] });
    },
  });

  const connectMutation = useMutation({
    mutationFn: () => connectYouTubeLive({ videoUrl: videoInput.trim() || undefined }),
    onSuccess: (res) => {
      setLiveFeedback({
        type: 'success',
        message: `Terhubung ke YouTube Live Chat (${res.live.videoId}). Polling aktif tiap ${Math.round(res.live.pollingIntervalMs / 1000)} detik.`,
      });
      queryClient.invalidateQueries({ queryKey: ['youtube-live-status'] });
      queryClient.invalidateQueries({ queryKey: ['stream-profile'] });
    },
    onError: (err) => {
      setLiveFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Gagal menghubungkan ke YouTube Live.',
      });
    },
  });

  const disconnectMutation = useMutation({
    mutationFn: disconnectYouTubeLive,
    onSuccess: () => {
      setLiveFeedback({ type: 'success', message: 'Koneksi YouTube Live Chat dihentikan.' });
      queryClient.invalidateQueries({ queryKey: ['youtube-live-status'] });
      queryClient.invalidateQueries({ queryKey: ['stream-profile'] });
    },
    onError: (err) => {
      setLiveFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Gagal memutus koneksi YouTube Live.',
      });
    },
  });

  if (error instanceof ApiError && error.status === 401) {
    return (
      <div className="rounded-2xl border border-neutral-800 bg-neutral-900/50 p-10 text-center">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl border border-emerald-500/30 bg-emerald-500/10 text-emerald-400">
          <Radio className="h-6 w-6" />
        </div>
        <h1 className="mt-4 text-lg font-semibold text-neutral-100">
          Login untuk Membuka Live Stream Panel
        </h1>
        <p className="mx-auto mt-1.5 max-w-md text-sm text-neutral-400">
          Live Stream Panel terpisah dari konfigurasi server Discord Anda, menggunakan akun autentikasi yang sama.
        </p>
        <a
          href={`${API_BASE_URL}/auth/discord`}
          className="mt-5 inline-flex items-center gap-2 rounded-lg bg-emerald-500 px-5 py-2.5 text-sm font-semibold text-neutral-950 hover:bg-emerald-400"
        >
          <LogIn className="h-4 w-4" />
          Login with Discord
        </a>
      </div>
    );
  }

  const profile = data?.profile;
  const isConnected = liveStatus?.status === 'connected';

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-2xl font-bold tracking-tight text-neutral-100">Live Stream Panel</h1>
            {profile && (
              <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 text-xs font-medium uppercase text-emerald-400">
                Platform: {profile.activePlatform}
              </span>
            )}
          </div>
          <p className="mt-1 text-sm text-neutral-400">
            Kelola YouTube Live Chat (Read-Only), Stream Chat Bot, OBS Alerts, dan Widget Overlay secara terpisah dari Discord Dashboard.
          </p>
        </div>

        {profile && (
          <button
            type="button"
            disabled={toggleLiveMutation.isPending}
            onClick={() => toggleLiveMutation.mutate(!profile.isLive)}
            className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold transition-colors disabled:opacity-50 ${
              profile.isLive
                ? 'bg-red-500/15 border border-red-500/40 text-red-300 hover:bg-red-500/25'
                : 'bg-emerald-500 text-neutral-950 hover:bg-emerald-400'
            }`}
          >
            <span
              className={`h-2 w-2 rounded-full ${profile.isLive ? 'bg-red-400 animate-pulse' : 'bg-neutral-900'}`}
            />
            {profile.isLive ? 'LIVE (Klik untuk Set Offline)' : 'Offline (Set Live Mode)'}
          </button>
        )}
      </div>

      {isError && (
        <div className="flex items-center gap-2 rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-200">
          <ShieldAlert className="h-4 w-4 shrink-0" />
          {error instanceof Error ? error.message : 'Gagal memuat profil Live Stream.'}
        </div>
      )}

      {isLoading ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-32 animate-pulse rounded-xl border border-neutral-800 bg-neutral-900/50" />
          ))}
        </div>
      ) : profile ? (
        <>
          {/* YouTube Live Connection Panel (Sprint 2) */}
          <div className="rounded-xl border border-neutral-800 bg-neutral-900/60 p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Youtube className="h-5 w-5 text-red-400" />
                <div>
                  <h2 className="text-sm font-semibold text-neutral-100">
                    Koneksi YouTube Live Chat ({liveStatus?.mode === 'oauth_nightbot' ? 'Mode Bot Moderator OAuth2' : 'Read-Only API Key'})
                  </h2>
                  <p className="text-xs text-neutral-400">
                    {liveStatus?.mode === 'oauth_nightbot'
                      ? `Bot Moderator aktif: balasan command/timer & moderasi dikirim langsung ke YouTube Live Chat (${liveStatus.writeActionsSent} aksi tulis).`
                      : 'Polling live chat, Super Chat, Membership, Loyalty, dan OBS Chat Overlay hemat kuota (min 5 detik).'}
                  </p>
                </div>
              </div>

              <span
                className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium ${
                  liveStatus?.status === 'connected'
                    ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-400'
                    : liveStatus?.status === 'error'
                      ? 'border-red-500/30 bg-red-500/10 text-red-300'
                      : 'border-neutral-700 bg-neutral-800 text-neutral-400'
                }`}
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    liveStatus?.status === 'connected'
                      ? 'bg-emerald-400 animate-pulse'
                      : liveStatus?.status === 'error'
                        ? 'bg-red-400'
                        : 'bg-neutral-500'
                  }`}
                />
                {liveStatus?.status === 'connected'
                  ? 'Connected'
                  : liveStatus?.status === 'error'
                    ? 'Error'
                    : 'Disconnected'}
              </span>
            </div>

            {liveFeedback && (
              <div
                className={`flex items-center justify-between rounded-lg border px-3.5 py-2.5 text-xs ${
                  liveFeedback.type === 'success'
                    ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                    : 'border-red-500/30 bg-red-500/10 text-red-300'
                }`}
              >
                <span className="flex items-center gap-2">
                  {liveFeedback.type === 'success' ? (
                    <CheckCircle2 className="h-4 w-4 shrink-0" />
                  ) : (
                    <ShieldAlert className="h-4 w-4 shrink-0" />
                  )}
                  {liveFeedback.message}
                </span>
                <button type="button" onClick={() => setLiveFeedback(null)} className="opacity-70 hover:opacity-100">
                  Tutup
                </button>
              </div>
            )}

            {liveStatus?.lastError && (
              <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3.5 py-2 text-xs text-amber-200">
                <strong>Info / Error Terakhir:</strong> {liveStatus.lastError}
              </div>
            )}

            <form
              onSubmit={(e) => {
                e.preventDefault();
                setLiveFeedback(null);
                connectMutation.mutate();
              }}
              className="flex flex-col gap-2 sm:flex-row"
            >
              <input
                type="text"
                value={videoInput}
                onChange={(e) => setVideoInput(e.target.value)}
                placeholder="Tempel URL YouTube Live atau Video ID (kosongkan untuk deteksi otomatis dari Channel ID)"
                className="flex-1 rounded-lg border border-neutral-800 bg-neutral-950 px-3 py-2 text-xs text-neutral-100"
              />
              <div className="flex items-center gap-2">
                <button
                  type="submit"
                  disabled={connectMutation.isPending || !liveStatus?.apiKeyConfigured}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-4 py-2 text-xs font-semibold text-neutral-950 hover:bg-emerald-400 disabled:opacity-50"
                >
                  <Plug className="h-3.5 w-3.5" />
                  {connectMutation.isPending ? 'Menghubungkan...' : isConnected ? 'Reconnect' : 'Connect Live'}
                </button>
                {isConnected && (
                  <button
                    type="button"
                    disabled={disconnectMutation.isPending}
                    onClick={() => {
                      setLiveFeedback(null);
                      disconnectMutation.mutate();
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-red-500/30 bg-red-500/10 px-3.5 py-2 text-xs font-medium text-red-300 hover:bg-red-500/20 disabled:opacity-50"
                  >
                    <PlugZap className="h-3.5 w-3.5" />
                    Disconnect
                  </button>
                )}
              </div>
            </form>

            {liveStatus && (liveStatus.videoId || liveStatus.messagesProcessed > 0) && (
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 text-xs">
                <div className="rounded-lg border border-neutral-800 bg-neutral-950/70 p-2.5">
                  <div className="text-neutral-500">Video ID</div>
                  <div className="mt-0.5 font-mono text-neutral-200 truncate">{liveStatus.videoId ?? '—'}</div>
                </div>
                <div className="rounded-lg border border-neutral-800 bg-neutral-950/70 p-2.5">
                  <div className="text-neutral-500">Pesan Terproses</div>
                  <div className="mt-0.5 font-semibold text-emerald-400">{liveStatus.messagesProcessed}</div>
                </div>
                <div className="rounded-lg border border-neutral-800 bg-neutral-950/70 p-2.5">
                  <div className="text-neutral-500">OBS Alerts Terkirim</div>
                  <div className="mt-0.5 font-semibold text-amber-300">{liveStatus.alertsTriggered}</div>
                </div>
                <div className="rounded-lg border border-neutral-800 bg-neutral-950/70 p-2.5">
                  <div className="text-neutral-500">Interval Polling</div>
                  <div className="mt-0.5 font-mono text-neutral-200">{Math.round(liveStatus.pollingIntervalMs / 1000)}s</div>
                </div>
              </div>
            )}

            <p className="text-[11px] text-neutral-500">
              Mode Read-Only API Key: balasan command/timer dan peringatan moderasi diteruskan ke <strong>OBS Chat Overlay</strong> &amp; <strong>Activity Feed</strong> (tidak memposting balik ke chat YouTube sampai Google OAuth 2.0 diaktifkan di Sprint 3).
            </p>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            <div className="rounded-xl border border-neutral-800 bg-neutral-900/60 p-5 space-y-2">
              <div className="flex items-center justify-between text-xs text-neutral-400">
                <span>STATUS SIARAN</span>
                <Radio className={`h-4 w-4 ${profile.isLive ? 'text-red-400' : 'text-neutral-500'}`} />
              </div>
              <div className="text-xl font-bold text-neutral-100">
                {profile.isLive ? 'Sedang Live' : 'Offline'}
              </div>
              <p className="text-xs text-neutral-500 truncate">
                {profile.liveTitle || 'Belum ada judul siaran'} · {profile.liveCategory || 'Just Chatting'}
              </p>
            </div>

            <Link
              to="/stream/bot"
              className="rounded-xl border border-neutral-800 bg-neutral-900/60 p-5 space-y-2 hover:border-emerald-500/40 transition-colors"
            >
              <div className="flex items-center justify-between text-xs text-neutral-400">
                <span>STREAM CHAT BOT</span>
                <Bot className="h-4 w-4 text-emerald-400" />
              </div>
              <div className="text-xl font-bold text-neutral-100">
                {commandsData?.total ?? 0} Commands · {timersData?.total ?? 0} Timers
              </div>
              <p className="text-xs text-emerald-400">Kelola Moderation, Commands &amp; Timers →</p>
            </Link>

            <Link
              to="/stream/profile"
              className="rounded-xl border border-neutral-800 bg-neutral-900/60 p-5 space-y-2 hover:border-emerald-500/40 transition-colors"
            >
              <div className="flex items-center justify-between text-xs text-neutral-400">
                <span>CHANNEL &amp; PROFIL</span>
                <UserCircle2 className="h-4 w-4 text-emerald-400" />
              </div>
              <div className="text-xl font-bold text-neutral-100 truncate">
                {profile.channelHandle || 'Belum diatur'}
              </div>
              <p className="text-xs text-emerald-400">Atur Platform, Bahasa &amp; Link Donasi →</p>
            </Link>
          </div>

          <div className="rounded-xl border border-amber-500/25 bg-amber-500/5 p-5 space-y-2">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-amber-300">
              <Youtube className="h-4 w-4" />
              Catatan Deteksi Stream YouTube &amp; Isolasi Scope
            </div>
            <ul className="list-disc list-inside space-y-1 text-xs text-neutral-300">
              <li>
                Pada YouTube, bot hanya dapat mendeteksi stream berstatus <strong>public</strong> yang sudah <strong>live</strong> (tidak berlaku untuk private, unlisted, atau scheduled).
              </li>
              <li>
                <strong>Stream Commands</strong> dan <strong>Stream Timers</strong> di panel ini berjalan terpisah penuh dari Discord Custom Commands &amp; Discord Timers.
              </li>
              <li className="flex flex-wrap items-center gap-1.5 text-neutral-300">
                <Sparkles className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
                <span>
                  OBS Browser Source sudah aktif di{' '}
                  <Link to="/stream/alerts" className="text-emerald-400 hover:underline">
                    Stream Alerts
                  </Link>{' '}
                  dan{' '}
                  <Link to="/stream/widgets" className="text-emerald-400 hover:underline">
                    Widget Gallery
                  </Link>
                  .
                </span>
              </li>
            </ul>
          </div>
        </>
      ) : null}
    </div>
  );
}
