import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  BarChart3,
  Download,
  MessageSquare,
  Shield,
  ShieldAlert,
  TrendingDown,
  TrendingUp,
  UserMinus,
  UserPlus,
  Users,
} from 'lucide-react';
import {
  fetchServerStats,
  getServerStatsCsvUrl,
  type DailyStatPoint,
  type ServerItem,
  type StatsRange,
} from '../lib/api';
import { ServerGate } from '../components/ServerGate';

const RANGES: { id: StatsRange; label: string }[] = [
  { id: 'today', label: 'Today' },
  { id: '7d', label: '7 days' },
  { id: '30d', label: '30 days' },
  { id: '90d', label: '90 days' },
];

export function ServerStatsPage() {
  return (
    <ServerGate
      title="Server Stats"
      description="Analitik pertumbuhan member, aktivitas chat (non-bot), dan tindakan moderasi server."
    >
      {(server) => <ServerStatsInner server={server} />}
    </ServerGate>
  );
}

function ServerStatsInner({ server }: { server: ServerItem }) {
  const [range, setRange] = useState<StatsRange>('7d');
  const [compare, setCompare] = useState(true);

  const { data, isLoading, isError, error } = useQuery({
    queryKey: ['server-stats', server.id, range, compare],
    queryFn: () => fetchServerStats(server.id, range, compare),
  });

  return (
    <div className="space-y-6">
      {/* Header & Controls */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-neutral-100">Server Stats</h1>
          <p className="mt-1 text-sm text-neutral-400">
            Server aktif: <span className="font-medium text-neutral-200">{server.name}</span>
            {data && (
              <>
                {' '}· Timezone: <span className="font-mono text-neutral-300">{data.timezone}</span>
                {data.trackingSince && <> · Data sejak {data.trackingSince}</>}
              </>
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="inline-flex rounded-lg border border-neutral-800 bg-neutral-900 p-1">
            {RANGES.map((r) => (
              <button
                key={r.id}
                type="button"
                onClick={() => setRange(r.id)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                  range === r.id
                    ? 'bg-emerald-500 text-neutral-950'
                    : 'text-neutral-400 hover:text-neutral-100'
                }`}
              >
                {r.label}
              </button>
            ))}
          </div>

          <label className="inline-flex items-center gap-2 rounded-lg border border-neutral-800 bg-neutral-900 px-3 py-2 text-xs text-neutral-300 cursor-pointer">
            <input
              type="checkbox"
              checked={compare}
              onChange={(e) => setCompare(e.target.checked)}
            />
            Bandingkan periode
          </label>

          <a
            href={getServerStatsCsvUrl(server.id, range)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-neutral-800 bg-neutral-900 px-3.5 py-2 text-xs font-medium text-neutral-200 hover:bg-neutral-800"
          >
            <Download className="h-3.5 w-3.5 text-emerald-400" />
            Export CSV
          </a>
        </div>
      </div>

      <div className="rounded-xl border border-neutral-800 bg-neutral-900/40 px-4 py-2.5 text-xs text-neutral-400">
        Catatan: Penghitungan pesan dan active chatters <strong>mengecualikan bot</strong>, dan pengelompokan hari mengikuti zona waktu server.
      </div>

      {isLoading ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[1, 2, 3, 4, 5, 6, 7, 8].map((i) => (
            <div key={i} className="h-28 animate-pulse rounded-xl border border-neutral-800 bg-neutral-900/50" />
          ))}
        </div>
      ) : isError ? (
        <div className="flex items-center gap-2 rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-200">
          <ShieldAlert className="h-4 w-4 shrink-0" />
          {error instanceof Error ? error.message : 'Gagal memuat statistik server.'}
        </div>
      ) : data ? (
        <>
          {/* KPI Metric Cards */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <StatMetricCard
              title="Members"
              value={String(data.metrics.members.value)}
              subtitle={`${data.metrics.members.online} online`}
              delta={data.metrics.members.changePercent}
              icon={Users}
            />
            <StatMetricCard
              title="Joined"
              value={String(data.metrics.joined.value)}
              subtitle={`Dalam ${range}`}
              delta={data.metrics.joined.changePercent}
              icon={UserPlus}
            />
            <StatMetricCard
              title="Left"
              value={String(data.metrics.left.value)}
              subtitle={`Dalam ${range}`}
              delta={data.metrics.left.changePercent}
              icon={UserMinus}
            />
            <StatMetricCard
              title="Net Growth"
              value={`${data.metrics.netGrowth.value >= 0 ? '+' : ''}${data.metrics.netGrowth.value}`}
              subtitle="Joined − Left"
              delta={data.metrics.netGrowth.changePercent}
              icon={BarChart3}
            />
            <StatMetricCard
              title="Messages"
              value={String(data.metrics.messages.value)}
              subtitle="Non-bot messages"
              delta={data.metrics.messages.changePercent}
              icon={MessageSquare}
            />
            <StatMetricCard
              title="Avg. Daily Active Chatters"
              value={String(data.metrics.avgDailyActiveChatters.value)}
              subtitle="Rata-rata user unik/hari"
              delta={data.metrics.avgDailyActiveChatters.changePercent}
              icon={Users}
            />
            <StatMetricCard
              title="Automod Actions"
              value={String(data.metrics.automodActions.value)}
              subtitle="Tindakan filter otomatis"
              delta={data.metrics.automodActions.changePercent}
              icon={Shield}
            />
            <StatMetricCard
              title="Mod Actions"
              value={String(data.metrics.modActions.value)}
              subtitle="Warn / Timeout / Kick / Ban"
              delta={data.metrics.modActions.changePercent}
              icon={Shield}
            />
          </div>

          {/* Charts */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <MemberCountChart series={data.series} />
            <JoinsLeavesChart series={data.series} />
          </div>
        </>
      ) : null}
    </div>
  );
}

function StatMetricCard({
  title,
  value,
  subtitle,
  delta,
  icon: Icon,
}: {
  title: string;
  value: string;
  subtitle: string;
  delta: number | null;
  icon: React.ComponentType<{ className?: string }>;
}) {
  return (
    <div className="rounded-xl border border-neutral-800 bg-neutral-900/60 p-5">
      <div className="flex items-center justify-between">
        <span className="text-xs font-medium uppercase tracking-wider text-neutral-400">{title}</span>
        <Icon className="h-4 w-4 text-neutral-500" />
      </div>
      <div className="mt-3 flex items-baseline justify-between gap-2">
        <span className="text-2xl font-bold text-neutral-100">{value}</span>
        {delta !== null && (
          <span
            className={`inline-flex items-center gap-0.5 text-xs font-medium ${
              delta >= 0 ? 'text-emerald-400' : 'text-red-400'
            }`}
          >
            {delta >= 0 ? <TrendingUp className="h-3 w-3" /> : <TrendingDown className="h-3 w-3" />}
            {delta >= 0 ? '+' : ''}
            {delta}%
          </span>
        )}
      </div>
      <p className="mt-1 text-xs text-neutral-500">{subtitle}</p>
    </div>
  );
}

function MemberCountChart({ series }: { series: DailyStatPoint[] }) {
  const max = Math.max(1, ...series.map((p) => p.memberCount));
  const points = series
    .map((p, idx) => {
      const x = series.length === 1 ? 50 : (idx / (series.length - 1)) * 100;
      const y = 100 - (p.memberCount / max) * 85 - 5;
      return `${x},${y}`;
    })
    .join(' ');

  return (
    <div className="rounded-xl border border-neutral-800 bg-neutral-900/60 p-5 space-y-3">
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-semibold text-neutral-100">Member Count</h2>
        <span className="text-xs text-neutral-500">
          {series[0]?.date} → {series[series.length - 1]?.date}
        </span>
      </div>
      <div className="h-44 w-full rounded-lg border border-neutral-800/80 bg-neutral-950/60 p-3">
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="h-full w-full">
          <polyline
            fill="none"
            stroke="#10b981"
            strokeWidth="2"
            vectorEffect="non-scaling-stroke"
            points={points}
          />
        </svg>
      </div>
    </div>
  );
}

function JoinsLeavesChart({ series }: { series: DailyStatPoint[] }) {
  const max = Math.max(1, ...series.map((p) => Math.max(p.joins, p.leaves)));
  const visible = series.slice(-14);

  return (
    <div className="rounded-xl border border-neutral-800 bg-neutral-900/60 p-5 space-y-3">
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-semibold text-neutral-100">Joins &amp; Leaves</h2>
        <div className="flex items-center gap-3 text-[11px] text-neutral-400">
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-full bg-emerald-400" /> Joins
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-full bg-red-400" /> Leaves
          </span>
        </div>
      </div>
      <div className="flex h-44 items-end gap-1.5 rounded-lg border border-neutral-800/80 bg-neutral-950/60 p-3">
        {visible.map((p) => (
          <div key={p.date} className="flex flex-1 flex-col items-center gap-1 h-full justify-end">
            <div className="flex w-full items-end justify-center gap-0.5 flex-1">
              <div
                title={`${p.date}: +${p.joins} joins`}
                style={{ height: `${Math.max(4, (p.joins / max) * 100)}%` }}
                className="w-2 rounded-t bg-emerald-500/80"
              />
              <div
                title={`${p.date}: -${p.leaves} leaves`}
                style={{ height: `${Math.max(4, (p.leaves / max) * 100)}%` }}
                className="w-2 rounded-t bg-red-500/80"
              />
            </div>
            <span className="text-[9px] text-neutral-500">{p.date.slice(5)}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
