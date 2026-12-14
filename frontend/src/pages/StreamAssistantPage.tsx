import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { CheckCircle2, Radio, Send, Youtube } from 'lucide-react';
import { fetchServerIntegrations, type ServerItem } from '../lib/api';
import { ServerGate } from '../components/ServerGate';

export function StreamAssistantPage() {
  return (
    <ServerGate
      title="Stream Assistant"
      description="Pusat integrasi live status, stream alerts, dan persiapan chat integration untuk Twitch & YouTube (Phase 4)."
    >
      {(server) => <StreamAssistantInner server={server} />}
    </ServerGate>
  );
}

function StreamAssistantInner({ server }: { server: ServerItem }) {
  const { data, isLoading } = useQuery({
    queryKey: ['server-integrations', server.id],
    queryFn: () => fetchServerIntegrations(server.id),
  });

  const streamIntegrations = (data?.integrations ?? []).filter(
    (i) => i.provider === 'twitch' || i.provider === 'youtube'
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-neutral-100">Stream Assistant</h1>
          <p className="mt-1 text-sm text-neutral-400">
            Server aktif: <span className="font-medium text-neutral-200">{server.name}</span>
          </p>
        </div>
        <span className="rounded-full border border-amber-500/30 bg-amber-500/10 px-2.5 py-0.5 text-xs font-medium text-amber-300">
          Phase 4 — Bertahap (PRD 5.15)
        </span>
      </div>

      {/* Live Readiness Cards */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <div className="rounded-xl border border-neutral-800 bg-neutral-900/60 p-5 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-sm font-semibold text-neutral-100">
              <Radio className="h-4 w-4 text-purple-400" />
              Twitch EventSub &amp; Stream Alerts
            </div>
            <span
              className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                data?.runtime.twitchConfigured
                  ? 'bg-emerald-500/15 text-emerald-400'
                  : 'bg-amber-500/15 text-amber-300'
              }`}
            >
              {isLoading ? '...' : data?.runtime.twitchConfigured ? 'Kredensial Aktif' : 'Perlu Kredensial'}
            </span>
          </div>
          <p className="text-xs text-neutral-400">
            Notifikasi live/offline dan event alert Twitch memerlukan TWITCH_CLIENT_ID &amp; TWITCH_CLIENT_SECRET di backend/.env.
          </p>
          <Link
            to="/notifications/twitch"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-400 hover:text-emerald-300"
          >
            Kelola Subscription Twitch →
          </Link>
        </div>

        <div className="rounded-xl border border-neutral-800 bg-neutral-900/60 p-5 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-sm font-semibold text-neutral-100">
              <Youtube className="h-4 w-4 text-red-400" />
              YouTube Live &amp; Upload Monitor
            </div>
            <span
              className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                data?.runtime.youtubeApiKeyConfigured
                  ? 'bg-emerald-500/15 text-emerald-400'
                  : 'bg-amber-500/15 text-amber-300'
              }`}
            >
              {isLoading ? '...' : data?.runtime.youtubeApiKeyConfigured ? 'API Key Aktif' : 'Perlu API Key'}
            </span>
          </div>
          <p className="text-xs text-neutral-400">
            Status live &amp; jadwal livestream YouTube memanfaatkan YOUTUBE_API_KEY di backend dengan batasan kuota resmi Google.
          </p>
          <Link
            to="/notifications/youtube"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-400 hover:text-emerald-300"
          >
            Kelola Subscription YouTube →
          </Link>
        </div>
      </div>

      {/* Connected Stream Integrations */}
      <div className="rounded-xl border border-neutral-800 bg-neutral-900/60 p-5 space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-neutral-100">Integrasi Streaming Terdaftar di Server Ini</h2>
          <Link
            to="/tools/test-notification"
            className="inline-flex items-center gap-1.5 rounded-lg border border-neutral-700 bg-neutral-800 px-3 py-1.5 text-xs font-medium text-neutral-200 hover:bg-neutral-700"
          >
            <Send className="h-3.5 w-3.5" />
            Uji Kirim Alert
          </Link>
        </div>

        {streamIntegrations.length === 0 ? (
          <p className="text-xs text-neutral-500">
            Belum ada integrasi Twitch atau YouTube pada server ini. Tambahkan melalui menu Notifications &rarr; YouTube / Twitch.
          </p>
        ) : (
          <div className="divide-y divide-neutral-800">
            {streamIntegrations.map((item) => (
              <div key={item.id} className="flex items-center justify-between py-2.5 text-sm">
                <div>
                  <div className="font-medium text-neutral-100">{item.displayName}</div>
                  <div className="text-xs text-neutral-500 uppercase">{item.provider}</div>
                </div>
                <span className="inline-flex items-center gap-1 rounded-full border border-neutral-700 bg-neutral-800 px-2.5 py-0.5 text-[11px] text-neutral-300">
                  <CheckCircle2 className="h-3 w-3 text-emerald-400" />
                  {item.status}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* PRD Phase 4 Scope */}
      <div className="rounded-xl border border-neutral-800 bg-neutral-900/40 p-5 space-y-2">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-neutral-400">
          Cakupan Fitur Bertahap (PRD Section 5.15)
        </h3>
        <ul className="list-disc list-inside space-y-1 text-xs text-neutral-400">
          <li>Live chat integration &amp; stream commands memerlukan worker persisten (VPS/dedicated worker).</li>
          <li>Event follow / subscription / donation hanya diaktifkan bila izin akun &amp; API resmi platform mendukung.</li>
          <li>Untuk alert custom saat ini (Saweria, Trakteer, OBS, dll.), Anda sudah dapat menggunakan menu <strong>Notifications &rarr; Webhooks</strong>.</li>
        </ul>
      </div>
    </div>
  );
}
