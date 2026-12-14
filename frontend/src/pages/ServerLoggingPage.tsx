import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Save, ScrollText, ShieldAlert } from 'lucide-react';
import {
  fetchServerLoggingConfig,
  updateServerLoggingConfig,
  type ServerItem,
  type ServerLoggingConfig,
} from '../lib/api';
import { ServerGate } from '../components/ServerGate';
import { ChannelField } from '../components/ChannelField';

const DEFAULT_LOGGING: ServerLoggingConfig = {
  enabled: false,
  logChannelId: null,
  events: {
    messageDelete: true,
    messageEdit: true,
    memberJoin: true,
    memberLeave: true,
    memberBan: true,
    memberUnban: true,
  },
  updatedAt: null,
};

const EVENT_TOGGLES: {
  key: keyof ServerLoggingConfig['events'];
  label: string;
  desc: string;
}[] = [
  { key: 'messageDelete', label: 'Message Delete', desc: 'Catat pesan teks yang dihapus oleh member.' },
  { key: 'messageEdit', label: 'Message Edit', desc: 'Catat perbandingan isi pesan sebelum dan sesudah diedit.' },
  { key: 'memberJoin', label: 'Member Join', desc: 'Catat saat member baru bergabung ke server (perlu Server Members Intent).' },
  { key: 'memberLeave', label: 'Member Leave', desc: 'Catat saat member keluar dari server.' },
  { key: 'memberBan', label: 'Member Ban', desc: 'Catat saat member di-ban dari server beserta alasannya.' },
  { key: 'memberUnban', label: 'Member Unban', desc: 'Catat saat ban seorang member dicabut.' },
];

export function ServerLoggingPage() {
  return (
    <ServerGate
      title="Server Logging"
      description="Kirim ringkasan embed otomatis untuk event pesan, member, dan ban ke channel log Discord pilihan."
    >
      {(server) => <ServerLoggingInner server={server} />}
    </ServerGate>
  );
}

function ServerLoggingInner({ server }: { server: ServerItem }) {
  const queryClient = useQueryClient();
  const canWrite = ['owner', 'administrator', 'moderator'].includes(server.role);

  const { data, isLoading, isError, error } = useQuery({
    queryKey: ['server-logging', server.id],
    queryFn: () => fetchServerLoggingConfig(server.id),
  });

  const [form, setForm] = useState<ServerLoggingConfig>(DEFAULT_LOGGING);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  useEffect(() => {
    if (data?.config) {
      setForm(data.config);
    }
  }, [data]);

  const saveMutation = useMutation({
    mutationFn: () =>
      updateServerLoggingConfig(server.id, {
        enabled: form.enabled,
        logChannelId: form.logChannelId || null,
        events: form.events,
      }),
    onSuccess: () => {
      setFeedback({ type: 'success', message: 'Konfigurasi Server Logging berhasil disimpan.' });
      queryClient.invalidateQueries({ queryKey: ['server-logging', server.id] });
    },
    onError: (err) =>
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Gagal menyimpan konfigurasi server logging.',
      }),
  });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-neutral-100">Server Logging</h1>
        <p className="mt-1 text-sm text-neutral-400">
          Server aktif: <span className="font-medium text-neutral-200">{server.name}</span> • Anti-loop aktif otomatis (event dari bot &amp; di dalam channel log sendiri dilewati).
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

      {isError && (
        <div className="flex items-center gap-2 rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-200">
          <ShieldAlert className="h-4 w-4 shrink-0" />
          {error instanceof Error ? error.message : 'Gagal memuat konfigurasi logging.'}
        </div>
      )}

      {isLoading ? (
        <div className="rounded-xl border border-neutral-800 bg-neutral-900/60 p-8 text-center text-sm text-neutral-400">
          Memuat konfigurasi Server Logging...
        </div>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setFeedback(null);
            saveMutation.mutate();
          }}
          className="rounded-xl border border-neutral-800 bg-neutral-900/60 p-5 space-y-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <ScrollText className="h-4 w-4 text-emerald-400" />
              <h2 className="text-sm font-semibold text-neutral-100">Channel &amp; Event Logging</h2>
            </div>
            <label className="inline-flex items-center gap-2 text-xs font-medium text-neutral-200">
              <input
                type="checkbox"
                disabled={!canWrite}
                checked={form.enabled}
                onChange={(e) => setForm({ ...form, enabled: e.target.checked })}
              />
              Aktifkan Server Logging
            </label>
          </div>

          <ChannelField
            serverId={server.id}
            label="Channel Log Discord"
            required={false}
            value={form.logChannelId ?? ''}
            onChange={(val) => setForm({ ...form, logChannelId: val || null })}
          />

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {EVENT_TOGGLES.map((item) => (
              <label
                key={item.key}
                className="flex items-start gap-3 rounded-lg border border-neutral-800 bg-neutral-950/70 p-3.5 cursor-pointer hover:border-neutral-700"
              >
                <input
                  type="checkbox"
                  disabled={!canWrite}
                  checked={form.events[item.key]}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      events: { ...form.events, [item.key]: e.target.checked },
                    })
                  }
                  className="mt-0.5"
                />
                <div className="space-y-0.5">
                  <div className="text-xs font-semibold text-neutral-100">{item.label}</div>
                  <p className="text-[11px] text-neutral-500">{item.desc}</p>
                </div>
              </label>
            ))}
          </div>

          {canWrite ? (
            <button
              type="submit"
              disabled={saveMutation.isPending}
              className="inline-flex items-center gap-2 rounded-lg bg-emerald-500 px-5 py-2.5 text-sm font-semibold text-neutral-950 hover:bg-emerald-400 disabled:opacity-50"
            >
              <Save className="h-4 w-4" />
              {saveMutation.isPending ? 'Menyimpan...' : 'Simpan Konfigurasi Logging'}
            </button>
          ) : (
            <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3.5 text-xs text-amber-200">
              Hanya Owner, Administrator, atau Moderator yang dapat mengubah konfigurasi Server Logging.
            </div>
          )}
        </form>
      )}
    </div>
  );
}
