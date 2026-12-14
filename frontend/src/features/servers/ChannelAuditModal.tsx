import { useQuery } from '@tanstack/react-query';
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  Hash,
  Loader2,
  Megaphone,
  RefreshCw,
  ShieldAlert,
  X,
} from 'lucide-react';
import {
  fetchServerChannels,
  type BotPresenceStatus,
  type ServerItem,
} from '../../lib/api';

interface ChannelAuditModalProps {
  server: ServerItem;
  onClose: () => void;
  onInviteBot: (guildId: string) => void;
}

const BOT_STATUS_STYLES: Record<
  BotPresenceStatus,
  { label: string; badgeClass: string; dotClass: string }
> = {
  online: {
    label: 'Online',
    badgeClass: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-400',
    dotClass: 'bg-emerald-400',
  },
  offline: {
    label: 'Offline',
    badgeClass: 'border-amber-500/30 bg-amber-500/10 text-amber-400',
    dotClass: 'bg-amber-400',
  },
  missing_access: {
    label: 'Missing Access',
    badgeClass: 'border-red-500/30 bg-red-500/10 text-red-400',
    dotClass: 'bg-red-400',
  },
};

export function ChannelAuditModal({
  server,
  onClose,
  onInviteBot,
}: ChannelAuditModalProps) {
  const { data, isLoading, isError, error, refetch, isFetching } = useQuery({
    queryKey: ['server-channels', server.id],
    queryFn: () => fetchServerChannels(server.id),
    retry: 1,
  });

  const statusMeta = BOT_STATUS_STYLES[data?.botStatus ?? server.botStatus];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="fixed inset-0 bg-black/75 backdrop-blur-xs" onClick={onClose} />

      <div className="relative z-10 flex max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-neutral-800 bg-neutral-950 shadow-2xl">
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-neutral-800 px-6 py-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2.5">
              <h2 className="text-lg font-semibold text-neutral-100 truncate">
                Audit Izin Channel
              </h2>
              <span
                className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium ${statusMeta.badgeClass}`}
              >
                <span className={`h-1.5 w-1.5 rounded-full ${statusMeta.dotClass}`} />
                {statusMeta.label}
              </span>
            </div>
            <p className="mt-1 text-xs text-neutral-400 truncate">
              {server.name} · Guild ID: <span className="font-mono">{server.discordGuildId}</span>
            </p>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => refetch()}
              disabled={isFetching}
              className="rounded-lg border border-neutral-800 bg-neutral-900 p-2 text-neutral-300 hover:bg-neutral-800 hover:text-neutral-100 disabled:opacity-50"
              title="Periksa ulang"
            >
              <RefreshCw className={`h-4 w-4 ${isFetching ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-neutral-800 bg-neutral-900 p-2 text-neutral-400 hover:bg-neutral-800 hover:text-neutral-100"
              aria-label="Tutup modal"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-4">
          {isLoading ? (
            <div className="flex flex-col items-center justify-center py-12 text-neutral-400">
              <Loader2 className="h-7 w-7 animate-spin text-emerald-400" />
              <p className="mt-3 text-sm">Memeriksa izin channel di Discord...</p>
            </div>
          ) : isError ? (
            <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-200">
              <div className="flex items-start gap-3">
                <ShieldAlert className="h-5 w-5 shrink-0 text-red-400 mt-0.5" />
                <div>
                  <div className="font-semibold">Gagal memeriksa izin channel</div>
                  <p className="mt-1 text-red-200/80">
                    {error instanceof Error ? error.message : 'Terjadi kesalahan saat memuat channel.'}
                  </p>
                </div>
              </div>
            </div>
          ) : data ? (
            <>
              {data.note && (
                <div className="rounded-xl border border-neutral-800 bg-neutral-900/70 px-4 py-3 text-xs text-neutral-300">
                  {data.note}
                </div>
              )}

              {/* Summary Strip */}
              <div className="grid grid-cols-3 gap-3">
                <div className="rounded-xl border border-neutral-800 bg-neutral-900/60 p-3">
                  <div className="text-[11px] uppercase tracking-wider text-neutral-500">
                    Total Channel
                  </div>
                  <div className="mt-1 text-lg font-semibold text-neutral-100">
                    {data.summary.total}
                  </div>
                </div>
                <div className="rounded-xl border border-emerald-500/20 bg-emerald-500/5 p-3">
                  <div className="text-[11px] uppercase tracking-wider text-emerald-400/80">
                    Siap Digunakan
                  </div>
                  <div className="mt-1 text-lg font-semibold text-emerald-400">
                    {data.summary.ready}
                  </div>
                </div>
                <div className="rounded-xl border border-amber-500/20 bg-amber-500/5 p-3">
                  <div className="text-[11px] uppercase tracking-wider text-amber-400/80">
                    Izin Kurang
                  </div>
                  <div className="mt-1 text-lg font-semibold text-amber-400">
                    {data.summary.needsAttention}
                  </div>
                </div>
              </div>

              {/* Channel List or Empty State */}
              {data.channels.length === 0 ? (
                <div className="rounded-xl border border-dashed border-neutral-800 bg-neutral-900/40 p-8 text-center">
                  <p className="text-sm font-medium text-neutral-200">
                    {data.botStatus === 'missing_access'
                      ? 'Bot belum berada di server ini'
                      : 'Tidak ada channel teks atau pengumuman yang terdeteksi'}
                  </p>
                  <p className="mt-1.5 text-xs text-neutral-400">
                    {data.botStatus === 'missing_access'
                      ? 'Undang bot terlebih dahulu ke server ini, lalu klik tombol periksa ulang.'
                      : 'Pastikan bot online dan memiliki izin melihat channel pada server Discord.'}
                  </p>
                  {data.botStatus === 'missing_access' && (
                    <button
                      type="button"
                      onClick={() => onInviteBot(server.discordGuildId)}
                      className="mt-4 inline-flex items-center gap-2 rounded-lg bg-emerald-500 px-4 py-2 text-xs font-semibold text-neutral-950 hover:bg-emerald-400 transition-colors"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                      Undang Bot ke Server Ini
                    </button>
                  )}
                </div>
              ) : (
                <div className="divide-y divide-neutral-800/80 rounded-xl border border-neutral-800 bg-neutral-900/40 overflow-hidden">
                  {data.channels.map((ch) => (
                    <div
                      key={ch.id}
                      className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        {ch.type === 'announcement' ? (
                          <Megaphone className="h-4 w-4 shrink-0 text-neutral-400" />
                        ) : (
                          <Hash className="h-4 w-4 shrink-0 text-neutral-400" />
                        )}
                        <div className="min-w-0">
                          <div className="text-sm font-medium text-neutral-100 truncate">
                            #{ch.name}
                          </div>
                          <div className="text-[11px] text-neutral-500">
                            {ch.type === 'announcement' ? 'Announcement' : 'Text'} ·{' '}
                            <span className="font-mono">{ch.id}</span>
                          </div>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 sm:justify-end">
                        {ch.ready ? (
                          <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 text-xs font-medium text-emerald-400">
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            Siap
                          </span>
                        ) : (
                          <>
                            <span className="inline-flex items-center gap-1 text-xs font-medium text-amber-400 mr-1">
                              <AlertTriangle className="h-3.5 w-3.5" />
                              Kurang:
                            </span>
                            {ch.missingPermissions.map((perm) => (
                              <span
                                key={perm}
                                className="rounded-md border border-red-500/30 bg-red-500/10 px-2 py-0.5 text-[11px] font-mono text-red-300"
                              >
                                {perm}
                              </span>
                            ))}
                          </>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </>
          ) : null}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between border-t border-neutral-800 px-6 py-3.5 text-xs text-neutral-500">
          <span>Izin wajib: ViewChannel, SendMessages, EmbedLinks</span>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-neutral-800 bg-neutral-900 px-3.5 py-1.5 text-xs font-medium text-neutral-200 hover:bg-neutral-800"
          >
            Tutup
          </button>
        </div>
      </div>
    </div>
  );
}
