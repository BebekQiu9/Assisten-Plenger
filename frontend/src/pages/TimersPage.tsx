import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Clock, Pencil, Plus, ShieldAlert, Trash2 } from 'lucide-react';
import {
  createTimer,
  deleteTimer,
  fetchTimers,
  updateTimer,
  type ServerItem,
  type TimerItem,
} from '../lib/api';
import { ServerGate } from '../components/ServerGate';
import { ChannelField } from '../components/ChannelField';

export function TimersPage() {
  return (
    <ServerGate
      title="Timers"
      description="Atur pesan otomatis terjadwal ke channel Discord dengan batas minimum interval anti-spam (60 detik)."
    >
      {(server) => <TimersInner server={server} />}
    </ServerGate>
  );
}

function TimersInner({ server }: { server: ServerItem }) {
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState<TimerItem | null>(null);
  const [channelId, setChannelId] = useState('');
  const [message, setMessage] = useState('');
  const [intervalSeconds, setIntervalSeconds] = useState(900);
  const [enabled, setEnabled] = useState(true);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  const canWrite = server.role !== 'viewer';

  const { data, isLoading, isError, error } = useQuery({
    queryKey: ['timers', server.id],
    queryFn: () => fetchTimers(server.id),
  });

  const resetForm = () => {
    setEditing(null);
    setChannelId('');
    setMessage('');
    setIntervalSeconds(900);
    setEnabled(true);
  };

  const saveMutation = useMutation({
    mutationFn: async () => {
      if (editing) {
        return updateTimer(server.id, editing.id, {
          destinationChannelId: channelId,
          message,
          intervalSeconds,
          enabled,
        });
      }
      return createTimer(server.id, {
        destinationChannelId: channelId,
        message,
        intervalSeconds,
        enabled,
      });
    },
    onSuccess: () => {
      setFeedback({ type: 'success', message: editing ? 'Timer diperbarui.' : 'Timer berhasil ditambahkan.' });
      resetForm();
      queryClient.invalidateQueries({ queryKey: ['timers', server.id] });
    },
    onError: (err) =>
      setFeedback({ type: 'error', message: err instanceof Error ? err.message : 'Gagal menyimpan timer.' }),
  });

  const toggleMutation = useMutation({
    mutationFn: (timer: TimerItem) => updateTimer(server.id, timer.id, { enabled: !timer.enabled }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['timers', server.id] }),
  });

  const deleteMutation = useMutation({
    mutationFn: (timerId: number) => deleteTimer(server.id, timerId),
    onSuccess: () => {
      setFeedback({ type: 'success', message: 'Timer berhasil dihapus.' });
      queryClient.invalidateQueries({ queryKey: ['timers', server.id] });
    },
  });

  const timers = data?.timers ?? [];

  const startEdit = (timer: TimerItem) => {
    setEditing(timer);
    setChannelId(timer.destinationChannelId);
    setMessage(timer.message);
    setIntervalSeconds(timer.intervalSeconds);
    setEnabled(timer.enabled);
    setFeedback(null);
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-neutral-100">Timers</h1>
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

      {canWrite && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setFeedback(null);
            saveMutation.mutate();
          }}
          className="rounded-xl border border-neutral-800 bg-neutral-900/60 p-5 space-y-4"
        >
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-neutral-100">
              {editing ? `Edit Timer #${editing.id}` : 'Buat Timer Baru'}
            </h2>
            {editing && (
              <button type="button" onClick={resetForm} className="text-xs text-neutral-400 hover:text-neutral-200">
                Batal Edit
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <ChannelField serverId={server.id} value={channelId} onChange={setChannelId} />

            <div>
              <label className="block text-xs font-medium text-neutral-300 mb-1.5">
                Interval Pengiriman (detik, min 60s) *
              </label>
              <input
                type="number"
                min={60}
                max={604800}
                required
                value={intervalSeconds}
                onChange={(e) => setIntervalSeconds(Number(e.target.value))}
                className="w-full rounded-lg border border-neutral-800 bg-neutral-950 px-3 py-2 text-sm text-neutral-100 focus:border-emerald-500 focus:outline-none"
              />
              <p className="mt-1 text-[11px] text-neutral-500">
                ≈ {Math.round(intervalSeconds / 60)} menit sekali (default 900 detik = 15 menit).
              </p>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-neutral-300 mb-1.5">Pesan Timer *</label>
            <textarea
              required
              rows={3}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="Jangan lupa baca #rules dan subscribe channel YouTube kami!"
              className="w-full rounded-lg border border-neutral-800 bg-neutral-950 px-3 py-2 text-sm text-neutral-100 focus:border-emerald-500 focus:outline-none"
            />
          </div>

          {message.trim() && (
            <div className="rounded-lg border border-neutral-800 bg-neutral-950/80 p-3">
              <div className="text-[11px] font-medium text-neutral-500 mb-1">Preview Pesan</div>
              <p className="whitespace-pre-wrap text-xs text-neutral-200">{message}</p>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3">
            <label className="inline-flex items-center gap-2 text-xs text-neutral-300">
              <input
                type="checkbox"
                checked={enabled}
                onChange={(e) => setEnabled(e.target.checked)}
              />
              Aktifkan timer
            </label>

            <button
              type="submit"
              disabled={saveMutation.isPending}
              className="inline-flex items-center gap-2 rounded-lg bg-emerald-500 px-4 py-2 text-sm font-semibold text-neutral-950 hover:bg-emerald-400 disabled:opacity-50"
            >
              <Plus className="h-4 w-4" />
              {saveMutation.isPending ? 'Menyimpan...' : editing ? 'Simpan Perubahan' : 'Buat Timer'}
            </button>
          </div>
        </form>
      )}

      {isError && (
        <div className="flex items-center gap-2 rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-200">
          <ShieldAlert className="h-4 w-4 shrink-0" />
          {error instanceof Error ? error.message : 'Gagal memuat daftar timer.'}
        </div>
      )}

      {isLoading ? (
        <div className="rounded-xl border border-neutral-800 bg-neutral-900/60 p-8 text-center text-sm text-neutral-400">
          Memuat daftar timer...
        </div>
      ) : timers.length === 0 ? (
        <div className="rounded-xl border border-dashed border-neutral-800 bg-neutral-900/40 p-8 text-center">
          <Clock className="mx-auto h-8 w-8 text-neutral-600" />
          <p className="mt-3 text-sm text-neutral-300">Belum ada timer terjadwal untuk server ini.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {timers.map((timer) => (
            <div
              key={timer.id}
              className="rounded-xl border border-neutral-800 bg-neutral-900/60 p-4 flex flex-col justify-between gap-3"
            >
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-xs text-neutral-400">
                    Channel: {timer.destinationChannelId}
                  </span>
                  <button
                    type="button"
                    disabled={!canWrite || toggleMutation.isPending}
                    onClick={() => toggleMutation.mutate(timer)}
                    className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${
                      timer.enabled
                        ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-400'
                        : 'border-neutral-700 bg-neutral-800 text-neutral-400'
                    }`}
                  >
                    {timer.enabled ? 'Aktif' : 'Nonaktif'}
                  </button>
                </div>
                <p className="whitespace-pre-wrap text-sm text-neutral-200">{timer.message}</p>
              </div>

              <div className="flex items-center justify-between border-t border-neutral-800 pt-3 text-xs text-neutral-500">
                <span>
                  Setiap {timer.intervalSeconds}s ({Math.round(timer.intervalSeconds / 60)}m) • Terakhir:{' '}
                  {timer.lastSentAt ? new Date(timer.lastSentAt).toLocaleString('id-ID') : 'Belum pernah'}
                </span>
                {canWrite && (
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => startEdit(timer)}
                      className="rounded p-1.5 text-neutral-400 hover:bg-neutral-800 hover:text-neutral-100"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => deleteMutation.mutate(timer.id)}
                      className="rounded p-1.5 text-neutral-400 hover:bg-red-500/15 hover:text-red-400"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
