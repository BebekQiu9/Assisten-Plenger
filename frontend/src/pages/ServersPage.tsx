import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CheckCircle2,
  ExternalLink,
  LogIn,
  RefreshCw,
  Server,
  ShieldAlert,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import {
  API_BASE_URL,
  ApiError,
  disconnectServer,
  fetchBotInviteUrl,
  fetchServers,
  type BotPresenceStatus,
  type ServerItem,
} from '../lib/api';
import { ChannelAuditModal } from '../features/servers/ChannelAuditModal';
import { DisconnectServerModal } from '../features/servers/DisconnectServerModal';

const BOT_STATUS_META: Record<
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

export function ServersPage() {
  const queryClient = useQueryClient();
  const [auditTarget, setAuditTarget] = useState<ServerItem | null>(null);
  const [disconnectTarget, setDisconnectTarget] = useState<ServerItem | null>(null);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);
  const [invitingKey, setInvitingKey] = useState<string | null>(null);

  const { data, isLoading, isError, error, refetch, isFetching } = useQuery({
    queryKey: ['servers'],
    queryFn: fetchServers,
    retry: (count, err) => {
      if (err instanceof ApiError && err.status === 401) return false;
      return count < 1;
    },
  });

  const disconnectMutation = useMutation({
    mutationFn: (serverId: number) => disconnectServer(serverId),
    onSuccess: (res) => {
      setDisconnectTarget(null);
      setFeedback({ type: 'success', message: res.message });
      queryClient.invalidateQueries({ queryKey: ['servers'] });
    },
  });

  const handleInviteBot = async (guildId?: string) => {
    const key = guildId ?? 'global';
    setInvitingKey(key);
    setFeedback(null);
    try {
      const { url } = await fetchBotInviteUrl(guildId);
      window.open(url, '_blank', 'noopener,noreferrer');
    } catch (err) {
      setFeedback({
        type: 'error',
        message:
          err instanceof Error
            ? err.message
            : 'Gagal membuat OAuth2 invite URL untuk bot.',
      });
    } finally {
      setInvitingKey(null);
    }
  };

  const isUnauthorized = error instanceof ApiError && error.status === 401;
  const servers = data?.servers ?? [];

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-neutral-100">
            Discord Servers
          </h1>
          <p className="mt-1 text-sm text-neutral-400">
            Hubungkan server Discord, undang bot via OAuth2, dan audit izin channel.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => refetch()}
            disabled={isFetching || isUnauthorized}
            className="inline-flex items-center gap-2 rounded-lg border border-neutral-800 bg-neutral-900 px-3.5 py-2 text-xs font-medium text-neutral-200 hover:bg-neutral-800 disabled:opacity-50 transition-colors"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isFetching ? 'animate-spin' : ''}`} />
            Refresh
          </button>
          <button
            type="button"
            onClick={() => handleInviteBot()}
            disabled={invitingKey === 'global' || isUnauthorized}
            className="inline-flex items-center gap-2 rounded-lg bg-emerald-500 px-4 py-2 text-xs font-semibold text-neutral-950 hover:bg-emerald-400 disabled:opacity-50 transition-colors"
          >
            <ExternalLink className="h-3.5 w-3.5" />
            Undang Bot
          </button>
        </div>
      </div>

      {/* Feedback Banner */}
      {feedback && (
        <div
          className={`flex items-center justify-between gap-3 rounded-xl border px-4 py-3 text-sm ${
            feedback.type === 'success'
              ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
              : 'border-red-500/30 bg-red-500/10 text-red-300'
          }`}
        >
          <div className="flex items-center gap-2.5">
            {feedback.type === 'success' ? (
              <CheckCircle2 className="h-4 w-4 shrink-0" />
            ) : (
              <ShieldAlert className="h-4 w-4 shrink-0" />
            )}
            <span>{feedback.message}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-xs opacity-70 hover:opacity-100"
          >
            Tutup
          </button>
        </div>
      )}

      {/* Loading State */}
      {isLoading ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {[1, 2, 3, 4].map((i) => (
            <div
              key={i}
              className="h-40 animate-pulse rounded-xl border border-neutral-800 bg-neutral-900/50"
            />
          ))}
        </div>
      ) : isUnauthorized ? (
        /* Unauthenticated State */
        <div className="rounded-2xl border border-neutral-800 bg-neutral-900/50 p-10 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl border border-emerald-500/30 bg-emerald-500/10 text-emerald-400">
            <LogIn className="h-6 w-6" />
          </div>
          <h2 className="mt-4 text-lg font-semibold text-neutral-100">
            Login dengan Discord untuk Mengelola Server
          </h2>
          <p className="mx-auto mt-1.5 max-w-md text-sm text-neutral-400">
            Daftar server yang dapat Anda kelola akan disinkronkan secara aman melalui Discord
            OAuth2 dengan pemeriksaan izin di backend.
          </p>
          <a
            href={`${API_BASE_URL}/auth/discord`}
            className="mt-5 inline-flex items-center gap-2 rounded-lg bg-emerald-500 px-5 py-2.5 text-sm font-semibold text-neutral-950 hover:bg-emerald-400 transition-colors"
          >
            <LogIn className="h-4 w-4" />
            Login with Discord
          </a>
        </div>
      ) : isError ? (
        /* Error State */
        <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-6 text-sm text-red-200">
          <div className="flex items-start gap-3">
            <ShieldAlert className="h-5 w-5 shrink-0 text-red-400 mt-0.5" />
            <div className="space-y-2">
              <div className="font-semibold">Gagal memuat daftar server Discord</div>
              <p className="text-red-200/80">
                {error instanceof Error ? error.message : 'Terjadi kesalahan pada server.'}
              </p>
              <button
                type="button"
                onClick={() => refetch()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-red-500/40 bg-red-500/15 px-3 py-1.5 text-xs font-medium text-red-100 hover:bg-red-500/25"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Coba Lagi
              </button>
            </div>
          </div>
        </div>
      ) : servers.length === 0 ? (
        /* Empty State */
        <div className="rounded-2xl border border-dashed border-neutral-800 bg-neutral-900/40 p-10 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl border border-neutral-800 bg-neutral-900 text-neutral-400">
            <Server className="h-6 w-6" />
          </div>
          <h2 className="mt-4 text-base font-semibold text-neutral-100">
            Belum ada server Discord yang terhubung
          </h2>
          <p className="mx-auto mt-1.5 max-w-md text-sm text-neutral-400">
            Pastikan akun Discord Anda memiliki izin <strong className="text-neutral-300">Administrator</strong> atau{' '}
            <strong className="text-neutral-300">Manage Server</strong>, lalu undang bot ke server Anda.
          </p>
          <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => handleInviteBot()}
              className="inline-flex items-center gap-2 rounded-lg bg-emerald-500 px-4 py-2 text-xs font-semibold text-neutral-950 hover:bg-emerald-400 transition-colors"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              Undang Bot ke Server
            </button>
            <a
              href={`${API_BASE_URL}/auth/discord`}
              className="inline-flex items-center gap-2 rounded-lg border border-neutral-800 bg-neutral-900 px-4 py-2 text-xs font-medium text-neutral-200 hover:bg-neutral-800"
            >
              Sinkronkan Ulang via Discord
            </a>
          </div>
        </div>
      ) : (
        /* Server Cards */
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {servers.map((server) => {
            const statusMeta = BOT_STATUS_META[server.botStatus];
            const canDisconnect = server.role === 'owner' || server.role === 'administrator';

            return (
              <div
                key={server.id}
                className="flex flex-col justify-between rounded-xl border border-neutral-800 bg-neutral-900/60 p-5 hover:border-neutral-700 transition-colors"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    {server.iconUrl ? (
                      <img
                        src={server.iconUrl}
                        alt={server.name}
                        className="h-11 w-11 shrink-0 rounded-xl border border-neutral-800 object-cover"
                      />
                    ) : (
                      <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-neutral-800 bg-neutral-950 text-sm font-bold text-emerald-400">
                        {server.name.slice(0, 2).toUpperCase()}
                      </div>
                    )}
                    <div className="min-w-0">
                      <h3 className="text-base font-semibold text-neutral-100 truncate">
                        {server.name}
                      </h3>
                      <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-neutral-500">
                        <span className="font-mono">{server.discordGuildId}</span>
                        <span>·</span>
                        <span className="capitalize text-neutral-400">{server.role}</span>
                      </div>
                    </div>
                  </div>

                  <span
                    className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium ${statusMeta.badgeClass}`}
                  >
                    <span className={`h-1.5 w-1.5 rounded-full ${statusMeta.dotClass}`} />
                    {statusMeta.label}
                  </span>
                </div>

                <div className="mt-5 flex flex-wrap items-center gap-2 border-t border-neutral-800/80 pt-4">
                  <button
                    type="button"
                    onClick={() => handleInviteBot(server.discordGuildId)}
                    disabled={invitingKey === server.discordGuildId}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500/15 border border-emerald-500/30 px-3 py-1.5 text-xs font-medium text-emerald-300 hover:bg-emerald-500/25 disabled:opacity-50 transition-colors"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    Undang Bot
                  </button>

                  <button
                    type="button"
                    onClick={() => setAuditTarget(server)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-neutral-700 bg-neutral-900 px-3 py-1.5 text-xs font-medium text-neutral-200 hover:bg-neutral-800 transition-colors"
                  >
                    <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
                    Cek Izin Channel
                  </button>

                  {canDisconnect && (
                    <button
                      type="button"
                      onClick={() => {
                        disconnectMutation.reset();
                        setDisconnectTarget(server);
                      }}
                      className="ml-auto inline-flex items-center gap-1.5 rounded-lg border border-red-500/25 bg-red-500/10 px-3 py-1.5 text-xs font-medium text-red-300 hover:bg-red-500/20 transition-colors"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Putuskan Koneksi
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Channel Audit Modal */}
      {auditTarget && (
        <ChannelAuditModal
          server={auditTarget}
          onClose={() => setAuditTarget(null)}
          onInviteBot={(guildId) => handleInviteBot(guildId)}
        />
      )}

      {/* Disconnect Confirmation Modal */}
      {disconnectTarget && (
        <DisconnectServerModal
          server={disconnectTarget}
          isPending={disconnectMutation.isPending}
          errorMessage={
            disconnectMutation.isError
              ? disconnectMutation.error instanceof Error
                ? disconnectMutation.error.message
                : 'Gagal memutuskan koneksi server.'
              : null
          }
          onCancel={() => {
            if (!disconnectMutation.isPending) {
              setDisconnectTarget(null);
            }
          }}
          onConfirm={() => disconnectMutation.mutate(disconnectTarget.id)}
        />
      )}
    </div>
  );
}
