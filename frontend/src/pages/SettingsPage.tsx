import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Save, ShieldAlert } from 'lucide-react';
import {
  fetchAuthMe,
  fetchServerGuildInfo,
  fetchServerSettings,
  updateServerSettings,
  type ServerItem,
  type ServerSettingsData,
} from '../lib/api';
import { ServerGate } from '../components/ServerGate';
import { ChannelField } from '../components/ChannelField';

export function SettingsPage() {
  return (
    <ServerGate
      title="Bot & Server Settings"
      description="Kelola command prefix, nickname bot, manager roles, updates channel, zona waktu, retensi log, dan preferensi server."
    >
      {(server) => <SettingsInner server={server} />}
    </ServerGate>
  );
}

function SettingsInner({ server }: { server: ServerItem }) {
  const queryClient = useQueryClient();
  const isAdmin = server.role === 'owner' || server.role === 'administrator';

  const { data: authData } = useQuery({ queryKey: ['auth-me'], queryFn: fetchAuthMe });
  const { data: guildInfo } = useQuery({
    queryKey: ['server-guild-info', server.id],
    queryFn: () => fetchServerGuildInfo(server.id),
    retry: 1,
  });
  const { data, isLoading, isError, error } = useQuery({
    queryKey: ['server-settings', server.id],
    queryFn: () => fetchServerSettings(server.id),
  });

  const [form, setForm] = useState<ServerSettingsData>({
    language: 'id',
    timezone: 'Asia/Jakarta',
    commandPrefix: '!',
    botNickname: null,
    managerRoleIds: [],
    updatesChannelId: null,
    disableModuleWarnings: false,
    logRetentionDays: 30,
    defaultCooldownSeconds: 10,
    allowRoleMentions: true,
  });
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  useEffect(() => {
    if (data?.settings) {
      setForm(data.settings);
    }
  }, [data]);

  const saveMutation = useMutation({
    mutationFn: () => updateServerSettings(server.id, form),
    onSuccess: (res) => {
      const nickNote =
        res.nicknameSyncStatus === 'synced'
          ? ' Nickname bot di Discord juga telah diperbarui.'
          : res.nicknameSyncStatus === 'failed'
            ? ' (Pengaturan tersimpan, tetapi gagal sinkron nickname bot — periksa izin Change Nickname).'
            : '';
      setFeedback({ type: 'success', message: `Pengaturan server berhasil disimpan.${nickNote}` });
      queryClient.invalidateQueries({ queryKey: ['server-settings', server.id] });
    },
    onError: (err) =>
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Gagal menyimpan pengaturan.',
      }),
  });

  const toggleManagerRole = (roleId: string) => {
    setForm((prev) => {
      const exists = prev.managerRoleIds.includes(roleId);
      return {
        ...prev,
        managerRoleIds: exists
          ? prev.managerRoleIds.filter((id) => id !== roleId)
          : [...prev.managerRoleIds, roleId],
      };
    });
  };

  const roles = (guildInfo?.roles ?? []).filter((r) => !r.managed);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-neutral-100">Bot &amp; Server Settings</h1>
        <p className="mt-1 text-sm text-neutral-400">
          Server aktif: <span className="font-medium text-neutral-200">{server.name}</span>
        </p>
      </div>

      {feedback && (
        <div
          className={`rounded-xl border p-3.5 text-sm ${
            feedback.type === 'success'
              ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200'
              : 'border-red-500/30 bg-red-500/10 text-red-200'
          }`}
        >
          {feedback.message}
        </div>
      )}

      {/* User Account Profile */}
      {authData?.user && (
        <div className="rounded-xl border border-neutral-800 bg-neutral-900/60 p-5 space-y-2">
          <h2 className="text-sm font-semibold text-neutral-100">Profil Akun Discord</h2>
          <div className="grid grid-cols-1 gap-2 text-xs text-neutral-400 sm:grid-cols-3">
            <div>
              <span className="text-neutral-500">Display Name:</span>{' '}
              <span className="text-neutral-200">{authData.user.globalName || authData.user.username}</span>
            </div>
            <div>
              <span className="text-neutral-500">Username:</span>{' '}
              <span className="text-neutral-200">@{authData.user.username}</span>
            </div>
            <div>
              <span className="text-neutral-500">Discord ID:</span>{' '}
              <span className="font-mono text-neutral-200">{authData.user.discordId}</span>
            </div>
          </div>
        </div>
      )}

      {isError && (
        <div className="flex items-center gap-2 rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-200">
          <ShieldAlert className="h-4 w-4 shrink-0" />
          {error instanceof Error ? error.message : 'Gagal memuat pengaturan server.'}
        </div>
      )}

      {/* Bot Settings & Server Preferences Form */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          setFeedback(null);
          saveMutation.mutate();
        }}
        className="rounded-xl border border-neutral-800 bg-neutral-900/60 p-5 space-y-5"
      >
        <h2 className="text-sm font-semibold text-neutral-100">Bot Settings &amp; Preferensi Server</h2>

        {isLoading ? (
          <p className="text-xs text-neutral-400">Memuat preferensi...</p>
        ) : (
          <>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-medium text-neutral-300 mb-1.5">
                  Command Prefix
                </label>
                <input
                  type="text"
                  maxLength={5}
                  required
                  disabled={!isAdmin}
                  value={form.commandPrefix}
                  onChange={(e) => setForm({ ...form, commandPrefix: e.target.value.replace(/\s+/g, '') })}
                  placeholder="!"
                  className="w-full rounded-lg border border-neutral-800 bg-neutral-950 px-3 py-2 font-mono text-sm text-neutral-100 disabled:opacity-60"
                />
                <p className="mt-1 text-[11px] text-neutral-500">
                  Awalan command teks bot di server ini (contoh: <code className="text-neutral-300">!</code> atau <code className="text-neutral-300">?</code>).
                </p>
              </div>

              <div>
                <label className="block text-xs font-medium text-neutral-300 mb-1.5">
                  Bot Nickname
                </label>
                <input
                  type="text"
                  maxLength={32}
                  disabled={!isAdmin}
                  value={form.botNickname ?? ''}
                  onChange={(e) => setForm({ ...form, botNickname: e.target.value || null })}
                  placeholder="ASSISTEN PLENGER"
                  className="w-full rounded-lg border border-neutral-800 bg-neutral-950 px-3 py-2 text-sm text-neutral-100 disabled:opacity-60"
                />
                <p className="mt-1 text-[11px] text-neutral-500">
                  Kosongkan untuk memakai nama default bot di Discord.
                </p>
              </div>

              <div>
                <label className="block text-xs font-medium text-neutral-300 mb-1.5">
                  Updates Channel
                </label>
                <ChannelField
                  serverId={server.id}
                  value={form.updatesChannelId ?? ''}
                  onChange={(val) => setForm({ ...form, updatesChannelId: val || null })}
                  disabled={!isAdmin}
                  required={false}
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-neutral-300 mb-1.5">Zona Waktu</label>
                <select
                  disabled={!isAdmin}
                  value={form.timezone}
                  onChange={(e) => setForm({ ...form, timezone: e.target.value })}
                  className="w-full rounded-lg border border-neutral-800 bg-neutral-950 px-3 py-2 text-sm text-neutral-100 disabled:opacity-60"
                >
                  <option value="Asia/Jakarta">Asia/Jakarta (WIB / UTC+7)</option>
                  <option value="Asia/Makassar">Asia/Makassar (WITA / UTC+8)</option>
                  <option value="Asia/Jayapura">Asia/Jayapura (WIT / UTC+9)</option>
                  <option value="UTC">UTC</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-neutral-300 mb-1.5">Bahasa Dashboard</label>
                <select
                  disabled={!isAdmin}
                  value={form.language}
                  onChange={(e) => setForm({ ...form, language: e.target.value as 'id' | 'en' })}
                  className="w-full rounded-lg border border-neutral-800 bg-neutral-950 px-3 py-2 text-sm text-neutral-100 disabled:opacity-60"
                >
                  <option value="id">Bahasa Indonesia (ID)</option>
                  <option value="en">English (EN)</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-neutral-300 mb-1.5">
                  Retensi Activity Log (hari, 7–365)
                </label>
                <input
                  type="number"
                  min={7}
                  max={365}
                  disabled={!isAdmin}
                  value={form.logRetentionDays}
                  onChange={(e) => setForm({ ...form, logRetentionDays: Number(e.target.value) })}
                  className="w-full rounded-lg border border-neutral-800 bg-neutral-950 px-3 py-2 text-sm text-neutral-100 disabled:opacity-60"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-neutral-300 mb-1.5">
                  Default Cooldown Notifikasi (detik)
                </label>
                <input
                  type="number"
                  min={0}
                  max={3600}
                  disabled={!isAdmin}
                  value={form.defaultCooldownSeconds}
                  onChange={(e) => setForm({ ...form, defaultCooldownSeconds: Number(e.target.value) })}
                  className="w-full rounded-lg border border-neutral-800 bg-neutral-950 px-3 py-2 text-sm text-neutral-100 disabled:opacity-60"
                />
              </div>
            </div>

            {/* Manager Roles */}
            <div className="space-y-2">
              <label className="block text-xs font-medium text-neutral-300">
                Manager Roles (selain Owner/Administrator)
              </label>
              {roles.length === 0 ? (
                <p className="text-xs text-neutral-500">
                  Daftar role server akan muncul otomatis saat bot online di server ini.
                </p>
              ) : (
                <div className="flex flex-wrap gap-2">
                  {roles.map((r) => {
                    const selected = form.managerRoleIds.includes(r.id);
                    return (
                      <button
                        key={r.id}
                        type="button"
                        disabled={!isAdmin}
                        onClick={() => toggleManagerRole(r.id)}
                        className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors disabled:opacity-60 ${
                          selected
                            ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                            : 'border-neutral-800 bg-neutral-950 text-neutral-400 hover:text-neutral-200'
                        }`}
                      >
                        @{r.name}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="space-y-2.5 pt-1">
              <label className="flex items-center gap-2 text-xs text-neutral-300">
                <input
                  type="checkbox"
                  disabled={!isAdmin}
                  checked={form.disableModuleWarnings}
                  onChange={(e) => setForm({ ...form, disableModuleWarnings: e.target.checked })}
                />
                Disable warnings for disabled commands/modules
              </label>

              <label className="flex items-center gap-2 text-xs text-neutral-300">
                <input
                  type="checkbox"
                  disabled={!isAdmin}
                  checked={form.allowRoleMentions}
                  onChange={(e) => setForm({ ...form, allowRoleMentions: e.target.checked })}
                />
                Izinkan role mention pada template notifikasi server ini
              </label>
            </div>
          </>
        )}

        {isAdmin && (
          <div>
            <button
              type="submit"
              disabled={saveMutation.isPending}
              className="inline-flex items-center gap-2 rounded-lg bg-emerald-500 px-4 py-2 text-sm font-semibold text-neutral-950 hover:bg-emerald-400 disabled:opacity-50"
            >
              <Save className="h-4 w-4" />
              {saveMutation.isPending ? 'Menyimpan...' : 'Simpan Pengaturan'}
            </button>
          </div>
        )}
      </form>

      {/* Runtime & Security Section */}
      <div className="rounded-xl border border-neutral-800 bg-neutral-900/60 p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <h2 className="text-sm font-semibold text-neutral-100">Runtime &amp; Keamanan Koneksi</h2>
          <p className="text-xs text-neutral-400">
            Environment: <code className="text-neutral-200">{data?.environment.nodeEnv ?? '—'}</code> • Inline Bot:{' '}
            <code className="text-neutral-200">{data?.environment.inlineBotEnabled ? 'ENABLED' : 'WORKER SEPARATE'}</code>
          </p>
        </div>
        <Link
          to="/servers"
          className="rounded-lg border border-red-500/30 bg-red-500/10 px-3.5 py-2 text-xs font-medium text-red-300 hover:bg-red-500/20"
        >
          Kelola / Putuskan Koneksi Server
        </Link>
      </div>
    </div>
  );
}
