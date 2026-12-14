import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Save, ShieldAlert, UserPlus } from 'lucide-react';
import {
  fetchWelcomeConfig,
  updateWelcomeConfig,
  type ServerItem,
  type WelcomeConfig,
} from '../lib/api';
import { ServerGate } from '../components/ServerGate';
import { ChannelField } from '../components/ChannelField';

const DEFAULT_CONFIG: WelcomeConfig = {
  welcomeEnabled: false,
  welcomeChannelId: null,
  welcomeMessage: 'Selamat datang {user.mention} di **{guild}**! Kamu adalah member ke-{member_count}.',
  welcomeUseEmbed: true,
  welcomeEmbedColor: '#10b981',
  autoRoleId: null,
  goodbyeEnabled: false,
  goodbyeChannelId: null,
  goodbyeMessage: '**{user.tag}** telah meninggalkan **{guild}**. (Total member: {member_count})',
  goodbyeUseEmbed: true,
  goodbyeEmbedColor: '#ef4444',
  updatedAt: null,
};

export function WelcomePage() {
  return (
    <ServerGate
      title="Welcome & Auto-Role"
      description="Atur pesan sambutan (Welcome), pesan perpisahan (Goodbye), dan Auto-Role otomatis saat member baru bergabung."
    >
      {(server) => <WelcomeInner server={server} />}
    </ServerGate>
  );
}

function WelcomeInner({ server }: { server: ServerItem }) {
  const queryClient = useQueryClient();
  const isAdmin = server.role === 'owner' || server.role === 'administrator';

  const { data, isLoading, isError, error } = useQuery({
    queryKey: ['welcome-config', server.id],
    queryFn: () => fetchWelcomeConfig(server.id),
  });

  const [form, setForm] = useState<WelcomeConfig>(DEFAULT_CONFIG);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  useEffect(() => {
    if (data?.config) {
      setForm(data.config);
    }
  }, [data]);

  const saveMutation = useMutation({
    mutationFn: () =>
      updateWelcomeConfig(server.id, {
        welcomeEnabled: form.welcomeEnabled,
        welcomeChannelId: form.welcomeChannelId || null,
        welcomeMessage: form.welcomeMessage,
        welcomeUseEmbed: form.welcomeUseEmbed,
        welcomeEmbedColor: form.welcomeEmbedColor,
        autoRoleId: form.autoRoleId || null,
        goodbyeEnabled: form.goodbyeEnabled,
        goodbyeChannelId: form.goodbyeChannelId || null,
        goodbyeMessage: form.goodbyeMessage,
        goodbyeUseEmbed: form.goodbyeUseEmbed,
        goodbyeEmbedColor: form.goodbyeEmbedColor,
      }),
    onSuccess: () => {
      setFeedback({ type: 'success', message: 'Konfigurasi Welcome, Goodbye, & Auto-Role berhasil disimpan.' });
      queryClient.invalidateQueries({ queryKey: ['welcome-config', server.id] });
    },
    onError: (err) =>
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Gagal menyimpan konfigurasi welcome.',
      }),
  });

  const roles = data?.roles ?? [];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-neutral-100">Welcome &amp; Auto-Role</h1>
        <p className="mt-1 text-sm text-neutral-400">
          Server aktif: <span className="font-medium text-neutral-200">{server.name}</span> • Variabel didukung:{' '}
          <code className="text-emerald-400">{'{user}'}</code>,{' '}
          <code className="text-emerald-400">{'{user.mention}'}</code>,{' '}
          <code className="text-emerald-400">{'{user.tag}'}</code>,{' '}
          <code className="text-emerald-400">{'{guild}'}</code>,{' '}
          <code className="text-emerald-400">{'{member_count}'}</code>.
        </p>
      </div>

      <div className="rounded-xl border border-neutral-800 bg-neutral-900/50 p-3.5 text-xs text-neutral-400">
        Pastikan <strong>Server Members Intent</strong> aktif di Discord Developer Portal dan role tertinggi bot berada di atas role Auto-Role yang dipilih (izin <code>ManageRoles</code>).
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

      {isError && (
        <div className="flex items-center gap-2 rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-200">
          <ShieldAlert className="h-4 w-4 shrink-0" />
          {error instanceof Error ? error.message : 'Gagal memuat konfigurasi welcome.'}
        </div>
      )}

      {isLoading ? (
        <div className="rounded-xl border border-neutral-800 bg-neutral-900/60 p-8 text-center text-sm text-neutral-400">
          Memuat konfigurasi Welcome &amp; Auto-Role...
        </div>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setFeedback(null);
            saveMutation.mutate();
          }}
          className="space-y-6"
        >
          {/* Welcome + Auto-Role Section */}
          <div className="rounded-xl border border-neutral-800 bg-neutral-900/60 p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <UserPlus className="h-4 w-4 text-emerald-400" />
                <h2 className="text-sm font-semibold text-neutral-100">Welcome Message &amp; Auto-Role</h2>
              </div>
              <label className="inline-flex items-center gap-2 text-xs font-medium text-neutral-200">
                <input
                  type="checkbox"
                  disabled={!isAdmin}
                  checked={form.welcomeEnabled}
                  onChange={(e) => setForm({ ...form, welcomeEnabled: e.target.checked })}
                />
                Aktifkan Welcome Message
              </label>
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <ChannelField
                serverId={server.id}
                label="Channel Welcome"
                required={false}
                value={form.welcomeChannelId ?? ''}
                onChange={(val) => setForm({ ...form, welcomeChannelId: val || null })}
              />

              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-neutral-300">
                  Auto-Role saat Member Bergabung (Opsional)
                </label>
                {roles.length > 0 ? (
                  <select
                    disabled={!isAdmin}
                    value={form.autoRoleId ?? ''}
                    onChange={(e) => setForm({ ...form, autoRoleId: e.target.value || null })}
                    className="w-full rounded-lg border border-neutral-800 bg-neutral-950 px-3 py-2 text-sm text-neutral-100 disabled:opacity-60"
                  >
                    <option value="">-- Tidak ada Auto-Role --</option>
                    {roles.map((r) => (
                      <option key={r.id} value={r.id} disabled={!r.assignableByBot}>
                        @{r.name} {!r.assignableByBot ? '(Di atas role bot / managed)' : ''}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    type="text"
                    disabled={!isAdmin}
                    value={form.autoRoleId ?? ''}
                    onChange={(e) => setForm({ ...form, autoRoleId: e.target.value || null })}
                    placeholder="Masukkan Discord Role ID (17-20 digit)"
                    className="w-full rounded-lg border border-neutral-800 bg-neutral-950 px-3 py-2 font-mono text-sm text-neutral-100 disabled:opacity-60"
                  />
                )}
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-neutral-300 mb-1.5">Pesan Welcome</label>
              <textarea
                rows={3}
                disabled={!isAdmin}
                value={form.welcomeMessage}
                onChange={(e) => setForm({ ...form, welcomeMessage: e.target.value })}
                className="w-full rounded-lg border border-neutral-800 bg-neutral-950 px-3 py-2 text-sm text-neutral-100 disabled:opacity-60"
              />
            </div>

            <div className="flex flex-wrap items-center gap-6">
              <label className="inline-flex items-center gap-2 text-xs text-neutral-300">
                <input
                  type="checkbox"
                  disabled={!isAdmin}
                  checked={form.welcomeUseEmbed}
                  onChange={(e) => setForm({ ...form, welcomeUseEmbed: e.target.checked })}
                />
                Kirim sebagai Discord Embed
              </label>

              {form.welcomeUseEmbed && (
                <div className="flex items-center gap-2 text-xs text-neutral-300">
                  <span>Warna Embed:</span>
                  <input
                    type="color"
                    disabled={!isAdmin}
                    value={form.welcomeEmbedColor}
                    onChange={(e) => setForm({ ...form, welcomeEmbedColor: e.target.value })}
                    className="h-7 w-9 rounded border border-neutral-700 bg-neutral-950"
                  />
                  <code className="text-neutral-400">{form.welcomeEmbedColor}</code>
                </div>
              )}
            </div>
          </div>

          {/* Goodbye Section */}
          <div className="rounded-xl border border-neutral-800 bg-neutral-900/60 p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-neutral-100">Goodbye / Leave Message</h2>
              <label className="inline-flex items-center gap-2 text-xs font-medium text-neutral-200">
                <input
                  type="checkbox"
                  disabled={!isAdmin}
                  checked={form.goodbyeEnabled}
                  onChange={(e) => setForm({ ...form, goodbyeEnabled: e.target.checked })}
                />
                Aktifkan Goodbye Message
              </label>
            </div>

            <ChannelField
              serverId={server.id}
              label="Channel Goodbye"
              required={false}
              value={form.goodbyeChannelId ?? ''}
              onChange={(val) => setForm({ ...form, goodbyeChannelId: val || null })}
            />

            <div>
              <label className="block text-xs font-medium text-neutral-300 mb-1.5">Pesan Goodbye</label>
              <textarea
                rows={3}
                disabled={!isAdmin}
                value={form.goodbyeMessage}
                onChange={(e) => setForm({ ...form, goodbyeMessage: e.target.value })}
                className="w-full rounded-lg border border-neutral-800 bg-neutral-950 px-3 py-2 text-sm text-neutral-100 disabled:opacity-60"
              />
            </div>

            <div className="flex flex-wrap items-center gap-6">
              <label className="inline-flex items-center gap-2 text-xs text-neutral-300">
                <input
                  type="checkbox"
                  disabled={!isAdmin}
                  checked={form.goodbyeUseEmbed}
                  onChange={(e) => setForm({ ...form, goodbyeUseEmbed: e.target.checked })}
                />
                Kirim sebagai Discord Embed
              </label>

              {form.goodbyeUseEmbed && (
                <div className="flex items-center gap-2 text-xs text-neutral-300">
                  <span>Warna Embed:</span>
                  <input
                    type="color"
                    disabled={!isAdmin}
                    value={form.goodbyeEmbedColor}
                    onChange={(e) => setForm({ ...form, goodbyeEmbedColor: e.target.value })}
                    className="h-7 w-9 rounded border border-neutral-700 bg-neutral-950"
                  />
                  <code className="text-neutral-400">{form.goodbyeEmbedColor}</code>
                </div>
              )}
            </div>
          </div>

          {isAdmin ? (
            <button
              type="submit"
              disabled={saveMutation.isPending}
              className="inline-flex items-center gap-2 rounded-lg bg-emerald-500 px-5 py-2.5 text-sm font-semibold text-neutral-950 hover:bg-emerald-400 disabled:opacity-50"
            >
              <Save className="h-4 w-4" />
              {saveMutation.isPending ? 'Menyimpan...' : 'Simpan Konfigurasi Welcome & Goodbye'}
            </button>
          ) : (
            <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3.5 text-xs text-amber-200">
              Hanya Owner atau Administrator yang dapat mengubah konfigurasi Welcome &amp; Auto-Role.
            </div>
          )}
        </form>
      )}
    </div>
  );
}
