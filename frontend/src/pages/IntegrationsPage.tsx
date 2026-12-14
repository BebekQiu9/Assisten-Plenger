import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Copy, KeyRound, Plus, ShieldAlert, Trash2 } from 'lucide-react';
import {
  createApiKey,
  deleteServerIntegration,
  fetchApiKeys,
  fetchServerIntegrations,
  revokeApiKey,
  updateServerIntegration,
  type ServerItem,
} from '../lib/api';
import { ServerGate } from '../components/ServerGate';

export function IntegrationsPage() {
  return (
    <ServerGate
      title="API & Integrations"
      description="Pantau status kesiapan provider eksternal, kelola integrasi server, dan buat API Key ter-hash."
    >
      {(server) => <IntegrationsInner server={server} />}
    </ServerGate>
  );
}

function IntegrationsInner({ server }: { server: ServerItem }) {
  const queryClient = useQueryClient();
  const isAdmin = server.role === 'owner' || server.role === 'administrator';

  const [keyName, setKeyName] = useState('');
  const [expiresInDays, setExpiresInDays] = useState<string>('90');
  const [newPlainKey, setNewPlainKey] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  const { data: intData, isLoading: intLoading } = useQuery({
    queryKey: ['server-integrations', server.id],
    queryFn: () => fetchServerIntegrations(server.id),
  });

  const { data: keysData, isError: keysError, error: keysErrObj } = useQuery({
    queryKey: ['api-keys', server.id],
    queryFn: () => fetchApiKeys(server.id),
    enabled: isAdmin,
    retry: false,
  });

  const toggleIntMutation = useMutation({
    mutationFn: ({ id, status }: { id: number; status: 'active' | 'inactive' }) =>
      updateServerIntegration(server.id, id, { status }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['server-integrations', server.id] }),
  });

  const deleteIntMutation = useMutation({
    mutationFn: (id: number) => deleteServerIntegration(server.id, id),
    onSuccess: () => {
      setFeedback({ type: 'success', message: 'Integrasi berhasil dihapus.' });
      queryClient.invalidateQueries({ queryKey: ['server-integrations', server.id] });
    },
  });

  const createKeyMutation = useMutation({
    mutationFn: () =>
      createApiKey(server.id, {
        name: keyName.trim(),
        expiresInDays: expiresInDays ? Number(expiresInDays) : null,
      }),
    onSuccess: (res) => {
      setNewPlainKey(res.plainTextKey);
      setKeyName('');
      setFeedback({ type: 'success', message: 'API Key berhasil dibuat. Salin sekarang karena tidak akan ditampilkan lagi.' });
      queryClient.invalidateQueries({ queryKey: ['api-keys', server.id] });
    },
    onError: (err) =>
      setFeedback({ type: 'error', message: err instanceof Error ? err.message : 'Gagal membuat API Key.' }),
  });

  const revokeKeyMutation = useMutation({
    mutationFn: (keyId: number) => revokeApiKey(server.id, keyId),
    onSuccess: () => {
      setFeedback({ type: 'success', message: 'API Key berhasil dicabut.' });
      queryClient.invalidateQueries({ queryKey: ['api-keys', server.id] });
    },
  });

  const copyKey = async () => {
    if (!newPlainKey) return;
    try {
      await navigator.clipboard.writeText(newPlainKey);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore clipboard error
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-neutral-100">API &amp; Integrations</h1>
        <p className="mt-1 text-sm text-neutral-400">
          Server aktif: <span className="font-medium text-neutral-200">{server.name}</span> • Secret &amp; token tidak pernah dikirim ke browser.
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

      {/* Provider Availability Matrix */}
      <div className="rounded-xl border border-neutral-800 bg-neutral-900/60 p-5 space-y-4">
        <h2 className="text-sm font-semibold text-neutral-100">Status Kesiapan Provider (Backend Environment)</h2>
        {intLoading ? (
          <p className="text-xs text-neutral-400">Memuat status provider...</p>
        ) : (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {(intData?.providers ?? []).map((p) => (
              <Link
                key={p.id}
                to={`/notifications/${p.id}`}
                className="rounded-lg border border-neutral-800 bg-neutral-950/70 p-3.5 hover:border-emerald-500/40 transition-colors space-y-1.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-neutral-100">{p.name}</span>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
                      p.availability === 'available'
                        ? 'bg-emerald-500/15 text-emerald-400'
                        : p.availability === 'requires_credentials'
                          ? 'bg-amber-500/15 text-amber-300'
                          : 'bg-neutral-800 text-neutral-400'
                    }`}
                  >
                    {p.availabilityLabel}
                  </span>
                </div>
                <p className="text-xs text-neutral-500 line-clamp-2">{p.description}</p>
              </Link>
            ))}
          </div>
        )}
      </div>

      {/* Configured Server Integrations */}
      <div className="rounded-xl border border-neutral-800 bg-neutral-900/60 p-5 space-y-3">
        <h2 className="text-sm font-semibold text-neutral-100">
          Integrasi Terdaftar di Server Ini ({intData?.integrations.length ?? 0})
        </h2>
        {(intData?.integrations ?? []).length === 0 ? (
          <p className="text-xs text-neutral-500">
            Belum ada integrasi terdaftar. Tambahkan melalui salah satu menu di grup <strong>NOTIFICATIONS</strong>.
          </p>
        ) : (
          <div className="divide-y divide-neutral-800">
            {intData!.integrations.map((item) => (
              <div key={item.id} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
                <div>
                  <div className="font-medium text-neutral-100">{item.displayName}</div>
                  <div className="text-xs text-neutral-500">
                    Provider: <span className="uppercase text-neutral-300">{item.provider}</span> • Dibuat:{' '}
                    {new Date(item.createdAt).toLocaleDateString('id-ID')}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={!isAdmin || toggleIntMutation.isPending}
                    onClick={() =>
                      toggleIntMutation.mutate({
                        id: item.id,
                        status: item.status === 'active' ? 'inactive' : 'active',
                      })
                    }
                    className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${
                      item.status === 'active'
                        ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-400'
                        : 'border-neutral-700 bg-neutral-800 text-neutral-400'
                    }`}
                  >
                    {item.status}
                  </button>
                  {isAdmin && (
                    <button
                      type="button"
                      onClick={() => deleteIntMutation.mutate(item.id)}
                      className="rounded p-1.5 text-neutral-400 hover:bg-red-500/15 hover:text-red-400"
                      title="Hapus integrasi"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* API Keys */}
      <div className="rounded-xl border border-neutral-800 bg-neutral-900/60 p-5 space-y-4">
        <div className="flex items-center gap-2">
          <KeyRound className="h-4 w-4 text-emerald-400" />
          <h2 className="text-sm font-semibold text-neutral-100">Server API Keys (SHA-256 Hashed)</h2>
        </div>

        {!isAdmin ? (
          <p className="text-xs text-neutral-400">
            Hanya Owner atau Administrator yang dapat melihat dan membuat API Key server.
          </p>
        ) : (
          <>
            {newPlainKey && (
              <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-4 space-y-2">
                <div className="text-xs font-semibold text-emerald-200">
                  API Key Baru (Simpan sekarang — hanya ditampilkan sekali!):
                </div>
                <div className="flex items-center justify-between gap-2 rounded-lg bg-black/40 px-3 py-2">
                  <code className="text-xs text-emerald-300 break-all">{newPlainKey}</code>
                  <button
                    type="button"
                    onClick={() => void copyKey()}
                    className="shrink-0 rounded bg-neutral-800 px-2 py-1 text-neutral-200 hover:bg-neutral-700"
                  >
                    {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => setNewPlainKey(null)}
                  className="text-xs text-emerald-300 underline"
                >
                  Tutup
                </button>
              </div>
            )}

            <form
              onSubmit={(e) => {
                e.preventDefault();
                setFeedback(null);
                createKeyMutation.mutate();
              }}
              className="grid grid-cols-1 gap-3 sm:grid-cols-3"
            >
              <input
                type="text"
                required
                value={keyName}
                onChange={(e) => setKeyName(e.target.value)}
                placeholder="Nama key (contoh: CI/CD Deploy)"
                className="rounded-lg border border-neutral-800 bg-neutral-950 px-3 py-2 text-sm text-neutral-100"
              />
              <input
                type="number"
                min={1}
                max={365}
                value={expiresInDays}
                onChange={(e) => setExpiresInDays(e.target.value)}
                placeholder="Masa berlaku (hari)"
                className="rounded-lg border border-neutral-800 bg-neutral-950 px-3 py-2 text-sm text-neutral-100"
              />
              <button
                type="submit"
                disabled={createKeyMutation.isPending}
                className="inline-flex items-center justify-center gap-2 rounded-lg bg-emerald-500 px-4 py-2 text-sm font-semibold text-neutral-950 hover:bg-emerald-400 disabled:opacity-50"
              >
                <Plus className="h-4 w-4" />
                Buat API Key
              </button>
            </form>

            {keysError && (
              <div className="flex items-center gap-2 text-xs text-red-300">
                <ShieldAlert className="h-4 w-4" />
                {keysErrObj instanceof Error ? keysErrObj.message : 'Gagal memuat API Keys.'}
              </div>
            )}

            {(keysData?.apiKeys ?? []).length === 0 ? (
              <p className="text-xs text-neutral-500">Belum ada API Key aktif untuk server ini.</p>
            ) : (
              <div className="divide-y divide-neutral-800">
                {keysData!.apiKeys.map((k) => (
                  <div key={k.id} className="flex items-center justify-between py-2.5 text-xs">
                    <div>
                      <div className="font-medium text-neutral-200">{k.name}</div>
                      <div className="text-neutral-500">
                        Dibuat: {new Date(k.createdAt).toLocaleDateString('id-ID')} • Kedaluwarsa:{' '}
                        {k.expiresAt ? new Date(k.expiresAt).toLocaleDateString('id-ID') : 'Tidak ada'}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => revokeKeyMutation.mutate(k.id)}
                      className="rounded border border-red-500/30 bg-red-500/10 px-2.5 py-1 text-red-300 hover:bg-red-500/20"
                    >
                      Revoke
                    </button>
                  </div>
                ))}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
