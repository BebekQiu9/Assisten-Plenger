import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  Activity,
  BarChart3,
  Bell,
  Bot,
  Clock,
  Copy,
  Database,
  KeyRound,
  MessageSquareCode,
  Server,
  ShieldAlert,
} from 'lucide-react';
import { ApiError, fetchHealth, fetchOverview, fetchServerGuildInfo } from '../lib/api';
import { useActiveServer } from '../lib/serverContext';

export function OverviewPage() {
  const { activeServer } = useActiveServer();
  const [copiedId, setCopiedId] = useState(false);

  const { data: health, isLoading: healthLoading, isError: healthError } = useQuery({
    queryKey: ['health'],
    queryFn: fetchHealth,
    retry: 1,
    refetchInterval: 30_000,
  });

  const { data: overview, error: overviewError } = useQuery({
    queryKey: ['overview'],
    queryFn: fetchOverview,
    retry: (count, err) => {
      if (err instanceof ApiError && err.status === 401) return false;
      return count < 1;
    },
  });

  const { data: guildInfo } = useQuery({
    queryKey: ['server-guild-info', activeServer?.id],
    queryFn: () => fetchServerGuildInfo(activeServer!.id),
    enabled: Boolean(activeServer?.id),
    retry: 1,
  });

  const isUnauthenticated = overviewError instanceof ApiError && overviewError.status === 401;
  const apiOnline = Boolean(health && health.status === 'ok');
  const dbConnected = health?.database === 'connected';
  const botStatus = health?.bot.status ?? 'unknown';

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-neutral-100">Overview</h1>
        <p className="mt-1 text-sm text-neutral-400">
          Status layanan ASSISTEN PLENGER dan ringkasan sistem secara real-time dari database &amp; worker.
        </p>
      </div>

      {healthError && (
        <div className="flex items-start gap-3 rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-sm text-amber-200">
          <ShieldAlert className="h-5 w-5 shrink-0 text-amber-400 mt-0.5" />
          <div>
            <div className="font-semibold">Backend API belum terjangkau</div>
            <p className="text-amber-200/80 mt-0.5">
              Pastikan aplikasi dijalankan dengan <code className="text-xs bg-black/30 px-1.5 py-0.5 rounded">node start.js</code> atau{' '}
              <code className="text-xs bg-black/30 px-1.5 py-0.5 rounded">node start.js --dev</code> di root proyek.
            </p>
          </div>
        </div>
      )}

      {/* Active Server Info Card (Dyno Reference) */}
      {activeServer && (
        <div className="rounded-xl border border-neutral-800 bg-neutral-900/60 p-5 space-y-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-3 min-w-0">
              {activeServer.iconUrl ? (
                <img
                  src={activeServer.iconUrl}
                  alt={activeServer.name}
                  className="h-12 w-12 rounded-xl border border-neutral-800 object-cover shrink-0"
                />
              ) : (
                <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-neutral-800 bg-neutral-950 text-sm font-bold text-emerald-400 shrink-0">
                  {activeServer.name.slice(0, 2).toUpperCase()}
                </div>
              )}
              <div className="min-w-0">
                <h2 className="text-base font-semibold text-neutral-100 truncate">{activeServer.name}</h2>
                <p className="text-xs text-neutral-400 font-mono">ID: {activeServer.discordGuildId}</p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard?.writeText(activeServer.discordGuildId);
                  setCopiedId(true);
                  setTimeout(() => setCopiedId(false), 2000);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-neutral-800 bg-neutral-950 px-3 py-1.5 text-xs font-medium text-neutral-200 hover:bg-neutral-800"
              >
                <Copy className="h-3.5 w-3.5 text-emerald-400" />
                {copiedId ? 'Tersalin!' : 'Copy Server ID'}
              </button>
              <Link
                to="/stats"
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3.5 py-1.5 text-xs font-semibold text-neutral-950 hover:bg-emerald-400"
              >
                <BarChart3 className="h-3.5 w-3.5" />
                View Server Stats
              </Link>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
            <div className="rounded-lg border border-neutral-800/80 bg-neutral-950/60 p-3">
              <div className="text-[11px] text-neutral-500">Members</div>
              <div className="mt-1 text-lg font-bold text-neutral-100">{guildInfo?.stats.members ?? '—'}</div>
            </div>
            <div className="rounded-lg border border-neutral-800/80 bg-neutral-950/60 p-3">
              <div className="text-[11px] text-neutral-500">Categories</div>
              <div className="mt-1 text-lg font-bold text-neutral-100">{guildInfo?.stats.categories ?? '—'}</div>
            </div>
            <div className="rounded-lg border border-neutral-800/80 bg-neutral-950/60 p-3">
              <div className="text-[11px] text-neutral-500">Text Channels</div>
              <div className="mt-1 text-lg font-bold text-neutral-100">{guildInfo?.stats.textChannels ?? '—'}</div>
            </div>
            <div className="rounded-lg border border-neutral-800/80 bg-neutral-950/60 p-3">
              <div className="text-[11px] text-neutral-500">Voice Channels</div>
              <div className="mt-1 text-lg font-bold text-neutral-100">{guildInfo?.stats.voiceChannels ?? '—'}</div>
            </div>
            <div className="rounded-lg border border-neutral-800/80 bg-neutral-950/60 p-3">
              <div className="text-[11px] text-neutral-500">Roles</div>
              <div className="mt-1 text-lg font-bold text-neutral-100">{guildInfo?.stats.roles ?? '—'}</div>
            </div>
          </div>
        </div>
      )}

      {/* System Infrastructure Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatusCard
          title="Backend API"
          value={healthLoading ? 'Checking...' : apiOnline ? 'Online' : 'Offline'}
          badge={apiOnline ? 'success' : 'error'}
          subtitle={health ? `Uptime: ${health.uptimeSeconds}s` : 'Tidak terhubung'}
          icon={Activity}
        />
        <StatusCard
          title="MySQL Database"
          value={healthLoading ? 'Checking...' : dbConnected ? 'Connected' : 'Disconnected'}
          badge={dbConnected ? 'success' : 'warning'}
          subtitle="Schema v1 (13 tabel inti)"
          icon={Database}
        />
        <StatusCard
          title="Discord Bot"
          value={healthLoading ? 'Checking...' : botStatus}
          badge={botStatus === 'online' ? 'success' : 'warning'}
          subtitle={health?.bot.tag ?? 'Token belum dikonfigurasi'}
          icon={Bot}
        />
        <StatusCard
          title="Bot Guilds"
          value={String(health?.bot.guilds ?? 0)}
          badge="neutral"
          subtitle={overview ? `${overview.stats.connectedServers} server di akun Anda` : 'Login untuk sinkronisasi'}
          icon={Server}
        />
      </div>

      {/* Live Tenant Stats (Authenticated) */}
      {overview && (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <MetricCard
            label="Integrasi Aktif"
            value={overview.stats.activeIntegrations}
            hint={`${overview.stats.activeSubscriptions} subscription aktif`}
            to="/system/integrations"
            icon={KeyRound}
          />
          <MetricCard
            label="Custom Commands"
            value={overview.stats.activeCommands}
            hint="Command aktif di semua server"
            to="/commands"
            icon={MessageSquareCode}
          />
          <MetricCard
            label="Timers Aktif"
            value={overview.stats.activeTimers}
            hint="Pesan terjadwal otomatis"
            to="/timers"
            icon={Clock}
          />
          <MetricCard
            label="Notifikasi Terkirim"
            value={overview.stats.notificationsSent}
            hint={`${overview.stats.notificationsFailed} pengiriman gagal`}
            to="/logs"
            icon={Bell}
          />
        </div>
      )}

      {/* Recent Activity */}
      <div className="rounded-xl border border-neutral-800 bg-neutral-900/60 p-6">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-base font-semibold text-neutral-100">Aktivitas Terbaru</h2>
          <Link to="/logs" className="text-xs font-medium text-emerald-400 hover:text-emerald-300">
            Lihat Semua Log →
          </Link>
        </div>

        {isUnauthenticated ? (
          <p className="mt-3 text-sm text-neutral-400">
            Klik <strong>Login with Discord</strong> di sidebar untuk melihat statistik server dan riwayat aktivitas akun Anda.
          </p>
        ) : overview && overview.recentLogs.length > 0 ? (
          <div className="mt-4 divide-y divide-neutral-800/80">
            {overview.recentLogs.map((log) => (
              <div key={log.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm">
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="rounded border border-neutral-700 bg-neutral-800/80 px-2 py-0.5 text-[11px] font-medium text-neutral-300">
                    {log.category}
                  </span>
                  <span className="font-mono text-xs text-neutral-200 truncate">{log.action}</span>
                  {log.serverName && (
                    <span className="text-xs text-neutral-500 truncate">• {log.serverName}</span>
                  )}
                </div>
                <span className="text-xs text-neutral-500">
                  {new Date(log.createdAt).toLocaleString('id-ID')}
                </span>
              </div>
            ))}
          </div>
        ) : (
          <p className="mt-3 text-sm text-neutral-500">
            Belum ada catatan aktivitas. Mulai hubungkan server atau buat konfigurasi pertama Anda.
          </p>
        )}
      </div>
    </div>
  );
}

function StatusCard({
  title,
  value,
  subtitle,
  badge,
  icon: Icon,
}: {
  title: string;
  value: string;
  subtitle: string;
  badge: 'success' | 'warning' | 'error' | 'neutral';
  icon: React.ComponentType<{ className?: string }>;
}) {
  const dotColors = {
    success: 'bg-emerald-400',
    warning: 'bg-amber-400',
    error: 'bg-red-400',
    neutral: 'bg-neutral-500',
  };

  return (
    <div className="rounded-xl border border-neutral-800 bg-neutral-900/60 p-5">
      <div className="flex items-center justify-between">
        <span className="text-xs font-medium uppercase tracking-wider text-neutral-400">{title}</span>
        <Icon className="h-4 w-4 text-neutral-500" />
      </div>
      <div className="mt-3 flex items-center gap-2">
        <span className={`h-2.5 w-2.5 rounded-full ${dotColors[badge]}`} />
        <span className="text-xl font-semibold text-neutral-100 capitalize">{value}</span>
      </div>
      <p className="mt-1.5 text-xs text-neutral-500 truncate">{subtitle}</p>
    </div>
  );
}

function MetricCard({
  label,
  value,
  hint,
  to,
  icon: Icon,
}: {
  label: string;
  value: number;
  hint: string;
  to: string;
  icon: React.ComponentType<{ className?: string }>;
}) {
  return (
    <Link
      to={to}
      className="block rounded-xl border border-neutral-800 bg-neutral-900/60 p-5 hover:border-emerald-500/40 transition-colors"
    >
      <div className="flex items-center justify-between">
        <span className="text-xs font-medium uppercase tracking-wider text-neutral-400">{label}</span>
        <Icon className="h-4 w-4 text-emerald-400" />
      </div>
      <div className="mt-2.5 text-2xl font-bold text-neutral-100">{value}</div>
      <p className="mt-1 text-xs text-neutral-500">{hint}</p>
    </Link>
  );
}
