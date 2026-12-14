import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Activity, LogIn, RefreshCw, Search, ShieldAlert } from 'lucide-react';
import { API_BASE_URL, ApiError, fetchActivityLogs } from '../lib/api';
import { useActiveServer } from '../lib/serverContext';

const CATEGORIES = [
  { value: '', label: 'Semua Kategori' },
  { value: 'auth', label: 'Auth' },
  { value: 'servers', label: 'Servers' },
  { value: 'commands', label: 'Commands' },
  { value: 'timers', label: 'Timers' },
  { value: 'moderation', label: 'Moderation' },
  { value: 'notifications', label: 'Notifications' },
  { value: 'templates', label: 'Templates' },
  { value: 'tools', label: 'Tools' },
  { value: 'users', label: 'Users' },
  { value: 'settings', label: 'Settings' },
  { value: 'system', label: 'System' },
];

export function ActivityLogsPage() {
  const { servers } = useActiveServer();
  const [serverFilter, setServerFilter] = useState<string>('');
  const [category, setCategory] = useState<string>('');
  const [search, setSearch] = useState<string>('');
  const [page, setPage] = useState<number>(1);

  const { data, isLoading, isError, error, refetch, isFetching } = useQuery({
    queryKey: ['activity-logs', serverFilter, category, search, page],
    queryFn: () =>
      fetchActivityLogs({
        serverId: serverFilter ? Number(serverFilter) : undefined,
        category: category || undefined,
        search: search.trim() || undefined,
        page,
        limit: 20,
      }),
    retry: (count, err) => {
      if (err instanceof ApiError && err.status === 401) return false;
      return count < 1;
    },
  });

  const isUnauthorized = error instanceof ApiError && error.status === 401;
  const logs = data?.logs ?? [];
  const pagination = data?.pagination;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-neutral-100">Activity Logs</h1>
          <p className="mt-1 text-sm text-neutral-400">
            Pantau jejak audit perubahan konfigurasi, pengiriman notifikasi, dan aktivitas autentikasi.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void refetch()}
          disabled={isFetching}
          className="inline-flex items-center gap-2 rounded-lg border border-neutral-800 bg-neutral-900 px-3.5 py-2 text-sm font-medium text-neutral-200 hover:bg-neutral-800 transition-colors disabled:opacity-50"
        >
          <RefreshCw className={`h-4 w-4 ${isFetching ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {isUnauthorized ? (
        <div className="rounded-xl border border-neutral-800 bg-neutral-900/60 p-8 text-center">
          <LogIn className="mx-auto h-8 w-8 text-emerald-400" />
          <h2 className="mt-3 text-base font-semibold text-neutral-100">Login Discord Diperlukan</h2>
          <p className="mt-1 text-sm text-neutral-400">
            Silakan login untuk melihat log aktivitas pada server yang Anda kelola.
          </p>
          <a
            href={`${API_BASE_URL}/auth/discord`}
            className="mt-4 inline-flex items-center gap-2 rounded-lg bg-emerald-500 px-4 py-2 text-sm font-semibold text-neutral-950 hover:bg-emerald-400"
          >
            Login with Discord
          </a>
        </div>
      ) : (
        <>
          {/* Filters */}
          <div className="grid grid-cols-1 gap-3 rounded-xl border border-neutral-800 bg-neutral-900/60 p-4 sm:grid-cols-3">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-neutral-500" />
              <input
                type="text"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
                placeholder="Cari action, server, atau user..."
                className="w-full rounded-lg border border-neutral-800 bg-neutral-950 py-2 pl-9 pr-3 text-sm text-neutral-100 focus:border-emerald-500 focus:outline-none"
              />
            </div>

            <select
              value={serverFilter}
              onChange={(e) => {
                setServerFilter(e.target.value);
                setPage(1);
              }}
              className="rounded-lg border border-neutral-800 bg-neutral-950 px-3 py-2 text-sm text-neutral-100 focus:border-emerald-500 focus:outline-none"
            >
              <option value="">Semua Server</option>
              {servers.map((srv) => (
                <option key={srv.id} value={srv.id}>
                  {srv.name}
                </option>
              ))}
            </select>

            <select
              value={category}
              onChange={(e) => {
                setCategory(e.target.value);
                setPage(1);
              }}
              className="rounded-lg border border-neutral-800 bg-neutral-950 px-3 py-2 text-sm text-neutral-100 focus:border-emerald-500 focus:outline-none"
            >
              {CATEGORIES.map((c) => (
                <option key={c.value} value={c.value}>
                  {c.label}
                </option>
              ))}
            </select>
          </div>

          {isError && (
            <div className="flex items-start gap-2.5 rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-200">
              <ShieldAlert className="h-5 w-5 shrink-0 text-red-400 mt-0.5" />
              <div>{error instanceof Error ? error.message : 'Gagal memuat activity logs.'}</div>
            </div>
          )}

          {isLoading ? (
            <div className="rounded-xl border border-neutral-800 bg-neutral-900/60 p-8 text-center text-sm text-neutral-400">
              Memuat catatan aktivitas...
            </div>
          ) : logs.length === 0 ? (
            <div className="rounded-xl border border-dashed border-neutral-800 bg-neutral-900/40 p-8 text-center">
              <Activity className="mx-auto h-8 w-8 text-neutral-600" />
              <p className="mt-3 text-sm text-neutral-300">Tidak ada log aktivitas yang cocok dengan filter.</p>
            </div>
          ) : (
            <div className="overflow-hidden rounded-xl border border-neutral-800 bg-neutral-900/60">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-neutral-800 bg-neutral-950/70 text-xs uppercase text-neutral-400">
                    <tr>
                      <th className="px-4 py-3">Waktu</th>
                      <th className="px-4 py-3">Kategori</th>
                      <th className="px-4 py-3">Action</th>
                      <th className="px-4 py-3">Server</th>
                      <th className="px-4 py-3">Aktor</th>
                      <th className="px-4 py-3">Detail</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-neutral-800/80">
                    {logs.map((log) => (
                      <tr key={log.id} className="hover:bg-neutral-900/80">
                        <td className="whitespace-nowrap px-4 py-3 text-xs text-neutral-400">
                          {new Date(log.createdAt).toLocaleString('id-ID')}
                        </td>
                        <td className="px-4 py-3">
                          <span className="rounded-full border border-neutral-700 bg-neutral-800 px-2 py-0.5 text-[11px] font-medium text-neutral-300">
                            {log.category}
                          </span>
                        </td>
                        <td className="px-4 py-3 font-mono text-xs text-emerald-300">{log.action}</td>
                        <td className="px-4 py-3 text-xs text-neutral-300">{log.serverName ?? '—'}</td>
                        <td className="px-4 py-3 text-xs text-neutral-300">
                          {log.actorUsername ? `@${log.actorUsername}` : 'System'}
                        </td>
                        <td className="max-w-xs truncate px-4 py-3 font-mono text-[11px] text-neutral-500">
                          {log.metadata ? JSON.stringify(log.metadata) : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {pagination && pagination.totalPages > 1 && (
                <div className="flex items-center justify-between border-t border-neutral-800 px-4 py-3 text-xs text-neutral-400">
                  <span>
                    Halaman {pagination.page} dari {pagination.totalPages} ({pagination.total} total log)
                  </span>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={page <= 1}
                      onClick={() => setPage((p) => Math.max(1, p - 1))}
                      className="rounded border border-neutral-700 px-2.5 py-1 hover:bg-neutral-800 disabled:opacity-40"
                    >
                      Sebelumnya
                    </button>
                    <button
                      type="button"
                      disabled={page >= pagination.totalPages}
                      onClick={() => setPage((p) => p + 1)}
                      className="rounded border border-neutral-700 px-2.5 py-1 hover:bg-neutral-800 disabled:opacity-40"
                    >
                      Berikutnya
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
