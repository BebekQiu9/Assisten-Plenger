import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Blocks, CheckCircle2, Settings2, ShieldAlert, SlidersHorizontal } from 'lucide-react';
import {
  fetchServerModules,
  toggleServerModule,
  type DiscordModuleItem,
  type ServerItem,
} from '../lib/api';
import { ServerGate } from '../components/ServerGate';

const CATEGORY_LABELS: Record<DiscordModuleItem['category'], string> = {
  moderation: 'Moderasi & Keamanan Server',
  members: 'Manajemen Member & Role',
  automation: 'Command & Otomasi Pesan',
  integrations: 'Notifikasi & Utilitas',
};

const CATEGORY_ORDER: DiscordModuleItem['category'][] = [
  'moderation',
  'members',
  'automation',
  'integrations',
];

export function ModulesPage() {
  return (
    <ServerGate
      title="Modules"
      description="Aktifkan atau nonaktifkan modul Discord secara terpusat dan masuk ke pengaturan detail tiap fitur."
    >
      {(server) => <ModulesInner server={server} />}
    </ServerGate>
  );
}

function ModulesInner({ server }: { server: ServerItem }) {
  const queryClient = useQueryClient();
  const [filterCategory, setFilterCategory] = useState<'all' | DiscordModuleItem['category']>('all');
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  const { data, isLoading, isError, error } = useQuery({
    queryKey: ['server-modules', server.id],
    queryFn: () => fetchServerModules(server.id),
  });

  const toggleMutation = useMutation({
    mutationFn: ({ moduleKey, enabled }: { moduleKey: string; enabled: boolean }) =>
      toggleServerModule(server.id, moduleKey, enabled),
    onSuccess: (res) => {
      setFeedback({
        type: 'success',
        message: `Modul "${res.module.name}" ${res.module.enabled ? 'diaktifkan' : 'dinonaktifkan'}.`,
      });
      queryClient.invalidateQueries({ queryKey: ['server-modules', server.id] });
    },
    onError: (err) => {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Gagal mengubah status modul.',
      });
    },
  });

  const modules = data?.modules ?? [];
  const canManage = data?.canManage ?? false;
  const activeCount = modules.filter((m) => m.enabled).length;

  const visibleCategories =
    filterCategory === 'all' ? CATEGORY_ORDER : CATEGORY_ORDER.filter((c) => c === filterCategory);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-2xl font-bold tracking-tight text-neutral-100">Modules</h1>
            <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 text-xs font-medium text-emerald-400">
              {activeCount}/{modules.length} Aktif
            </span>
          </div>
          <p className="mt-1 text-sm text-neutral-400">
            Server aktif: <span className="font-medium text-neutral-200">{server.name}</span> — kontrol modul Discord secara terpusat.
          </p>
        </div>

        <Link
          to="/system/settings"
          className="inline-flex items-center gap-2 rounded-lg border border-neutral-800 bg-neutral-900 px-3.5 py-2 text-xs font-medium text-neutral-200 hover:bg-neutral-800"
        >
          <SlidersHorizontal className="h-3.5 w-3.5 text-emerald-400" />
          Bot Settings
        </Link>
      </div>

      {/* Category Filter */}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => setFilterCategory('all')}
          className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
            filterCategory === 'all'
              ? 'bg-emerald-500 text-neutral-950'
              : 'border border-neutral-800 bg-neutral-900 text-neutral-300 hover:bg-neutral-800'
          }`}
        >
          Semua Modul
        </button>
        {CATEGORY_ORDER.map((cat) => (
          <button
            key={cat}
            type="button"
            onClick={() => setFilterCategory(cat)}
            className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
              filterCategory === cat
                ? 'bg-emerald-500 text-neutral-950'
                : 'border border-neutral-800 bg-neutral-900 text-neutral-300 hover:bg-neutral-800'
            }`}
          >
            {CATEGORY_LABELS[cat]}
          </button>
        ))}
      </div>

      {feedback && (
        <div
          className={`flex items-center justify-between rounded-xl border px-4 py-3 text-sm ${
            feedback.type === 'success'
              ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
              : 'border-red-500/30 bg-red-500/10 text-red-300'
          }`}
        >
          <div className="flex items-center gap-2">
            {feedback.type === 'success' ? (
              <CheckCircle2 className="h-4 w-4 shrink-0" />
            ) : (
              <ShieldAlert className="h-4 w-4 shrink-0" />
            )}
            <span>{feedback.message}</span>
          </div>
          <button type="button" onClick={() => setFeedback(null)} className="text-xs opacity-70 hover:opacity-100">
            Tutup
          </button>
        </div>
      )}

      {!canManage && !isLoading && (
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-xs text-amber-200">
          Role Anda (<strong>{server.role}</strong>) hanya dapat melihat status modul. Perubahan toggle modul memerlukan role Owner atau Administrator.
        </div>
      )}

      {isLoading ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {[1, 2, 3, 4, 5, 6].map((i) => (
            <div key={i} className="h-36 animate-pulse rounded-xl border border-neutral-800 bg-neutral-900/50" />
          ))}
        </div>
      ) : isError ? (
        <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-200">
          {error instanceof Error ? error.message : 'Gagal memuat daftar modul.'}
        </div>
      ) : (
        <div className="space-y-6">
          {visibleCategories.map((cat) => {
            const catModules = modules.filter((m) => m.category === cat);
            if (catModules.length === 0) return null;

            return (
              <section key={cat} className="space-y-3">
                <h2 className="text-xs font-semibold uppercase tracking-wider text-neutral-400">
                  {CATEGORY_LABELS[cat]}
                </h2>
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
                  {catModules.map((mod) => (
                    <div
                      key={mod.key}
                      className="flex flex-col justify-between rounded-xl border border-neutral-800 bg-neutral-900/60 p-5 hover:border-neutral-700 transition-colors"
                    >
                      <div>
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex items-center gap-2.5">
                            <div
                              className={`flex h-8 w-8 items-center justify-center rounded-lg border ${
                                mod.enabled
                                  ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-400'
                                  : 'border-neutral-800 bg-neutral-950 text-neutral-500'
                              }`}
                            >
                              <Blocks className="h-4 w-4" />
                            </div>
                            <div>
                              <h3 className="text-sm font-semibold text-neutral-100">{mod.name}</h3>
                              <span
                                className={`text-[11px] font-medium ${
                                  mod.enabled ? 'text-emerald-400' : 'text-neutral-500'
                                }`}
                              >
                                {mod.enabled ? 'Aktif' : 'Nonaktif'}
                              </span>
                            </div>
                          </div>

                          <button
                            type="button"
                            role="switch"
                            aria-checked={mod.enabled}
                            aria-label={`Toggle ${mod.name}`}
                            disabled={!canManage || toggleMutation.isPending}
                            onClick={() =>
                              toggleMutation.mutate({ moduleKey: mod.key, enabled: !mod.enabled })
                            }
                            className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors disabled:opacity-50 ${
                              mod.enabled ? 'bg-emerald-500' : 'bg-neutral-700'
                            }`}
                          >
                            <span
                              className={`inline-block h-4 w-4 transform rounded-full bg-neutral-950 transition-transform ${
                                mod.enabled ? 'translate-x-6' : 'translate-x-1'
                              }`}
                            />
                          </button>
                        </div>

                        <p className="mt-3 text-xs leading-relaxed text-neutral-400">
                          {mod.description}
                        </p>
                      </div>

                      <div className="mt-4 flex items-center justify-between border-t border-neutral-800/80 pt-3">
                        <span className="font-mono text-[11px] text-neutral-500">{mod.key}</span>
                        <Link
                          to={mod.settingsPath}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-neutral-800 bg-neutral-950 px-3 py-1.5 text-xs font-medium text-neutral-200 hover:bg-neutral-800"
                        >
                          <Settings2 className="h-3.5 w-3.5 text-emerald-400" />
                          Settings
                        </Link>
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
