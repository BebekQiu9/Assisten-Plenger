import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { MessageSquareCode, Pencil, Plus, Search, ShieldAlert, Trash2 } from 'lucide-react';
import {
  createCommand,
  deleteCommand,
  fetchCommands,
  updateCommand,
  type CustomCommandItem,
  type ServerItem,
} from '../lib/api';
import { ServerGate } from '../components/ServerGate';

export function CustomCommandsPage() {
  return (
    <ServerGate
      title="Custom Commands"
      description="Kelola command kustom (!discord, !rules, !website) lengkap dengan permission level dan cooldown."
    >
      {(server) => <CustomCommandsInner server={server} />}
    </ServerGate>
  );
}

function CustomCommandsInner({ server }: { server: ServerItem }) {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState<CustomCommandItem | null>(null);
  const [trigger, setTrigger] = useState('');
  const [response, setResponse] = useState('');
  const [permissionLevel, setPermissionLevel] = useState<'everyone' | 'moderator' | 'administrator'>('everyone');
  const [cooldownSeconds, setCooldownSeconds] = useState(5);
  const [enabled, setEnabled] = useState(true);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  const canWrite = server.role !== 'viewer';

  const { data, isLoading, isError, error } = useQuery({
    queryKey: ['commands', server.id],
    queryFn: () => fetchCommands(server.id),
  });

  const resetForm = () => {
    setEditing(null);
    setTrigger('');
    setResponse('');
    setPermissionLevel('everyone');
    setCooldownSeconds(5);
    setEnabled(true);
  };

  const saveMutation = useMutation({
    mutationFn: async () => {
      if (editing) {
        return updateCommand(server.id, editing.id, {
          trigger,
          response,
          permissionLevel,
          cooldownSeconds,
          enabled,
        });
      }
      return createCommand(server.id, {
        trigger,
        response,
        permissionLevel,
        cooldownSeconds,
        enabled,
      });
    },
    onSuccess: () => {
      setFeedback({
        type: 'success',
        message: editing ? 'Custom command berhasil diperbarui.' : 'Custom command berhasil dibuat.',
      });
      resetForm();
      queryClient.invalidateQueries({ queryKey: ['commands', server.id] });
    },
    onError: (err) => {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Gagal menyimpan custom command.',
      });
    },
  });

  const toggleMutation = useMutation({
    mutationFn: (cmd: CustomCommandItem) =>
      updateCommand(server.id, cmd.id, { enabled: !cmd.enabled }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['commands', server.id] }),
    onError: (err) =>
      setFeedback({ type: 'error', message: err instanceof Error ? err.message : 'Gagal mengubah status.' }),
  });

  const deleteMutation = useMutation({
    mutationFn: (commandId: number) => deleteCommand(server.id, commandId),
    onSuccess: () => {
      setFeedback({ type: 'success', message: 'Custom command berhasil dihapus.' });
      queryClient.invalidateQueries({ queryKey: ['commands', server.id] });
    },
    onError: (err) =>
      setFeedback({ type: 'error', message: err instanceof Error ? err.message : 'Gagal menghapus command.' }),
  });

  const commands = (data?.commands ?? []).filter(
    (c) =>
      !search.trim() ||
      c.trigger.toLowerCase().includes(search.toLowerCase()) ||
      c.response.toLowerCase().includes(search.toLowerCase())
  );

  const startEdit = (cmd: CustomCommandItem) => {
    setEditing(cmd);
    setTrigger(cmd.trigger);
    setResponse(cmd.response);
    setPermissionLevel(cmd.permissionLevel);
    setCooldownSeconds(cmd.cooldownSeconds);
    setEnabled(cmd.enabled);
    setFeedback(null);
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-neutral-100">Custom Commands</h1>
        <p className="mt-1 text-sm text-neutral-400">
          Server aktif: <span className="font-medium text-neutral-200">{server.name}</span> ({server.role})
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
              {editing ? `Edit Command ${editing.trigger}` : 'Tambah Custom Command'}
            </h2>
            {editing && (
              <button type="button" onClick={resetForm} className="text-xs text-neutral-400 hover:text-neutral-200">
                Batal Edit
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <label className="block text-xs font-medium text-neutral-300 mb-1">Trigger *</label>
              <input
                type="text"
                required
                value={trigger}
                onChange={(e) => setTrigger(e.target.value)}
                placeholder="!discord"
                className="w-full rounded-lg border border-neutral-800 bg-neutral-950 px-3 py-2 font-mono text-sm text-neutral-100 focus:border-emerald-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-neutral-300 mb-1">Permission Level</label>
              <select
                value={permissionLevel}
                onChange={(e) => setPermissionLevel(e.target.value as 'everyone' | 'moderator' | 'administrator')}
                className="w-full rounded-lg border border-neutral-800 bg-neutral-950 px-3 py-2 text-sm text-neutral-100 focus:border-emerald-500 focus:outline-none"
              >
                <option value="everyone">Everyone</option>
                <option value="moderator">Moderator</option>
                <option value="administrator">Administrator</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-neutral-300 mb-1">Cooldown (detik)</label>
              <input
                type="number"
                min={0}
                max={86400}
                value={cooldownSeconds}
                onChange={(e) => setCooldownSeconds(Number(e.target.value))}
                className="w-full rounded-lg border border-neutral-800 bg-neutral-950 px-3 py-2 text-sm text-neutral-100 focus:border-emerald-500 focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-neutral-300 mb-1">Response Pesan *</label>
            <textarea
              required
              rows={3}
              value={response}
              onChange={(e) => setResponse(e.target.value)}
              placeholder="Join komunitas kami: https://discord.gg/example"
              className="w-full rounded-lg border border-neutral-800 bg-neutral-950 px-3 py-2 text-sm text-neutral-100 focus:border-emerald-500 focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <label className="inline-flex items-center gap-2 text-xs text-neutral-300">
              <input
                type="checkbox"
                checked={enabled}
                onChange={(e) => setEnabled(e.target.checked)}
                className="rounded border-neutral-700 bg-neutral-950 text-emerald-500"
              />
              Aktifkan command ini
            </label>

            <button
              type="submit"
              disabled={saveMutation.isPending}
              className="inline-flex items-center gap-2 rounded-lg bg-emerald-500 px-4 py-2 text-sm font-semibold text-neutral-950 hover:bg-emerald-400 disabled:opacity-50"
            >
              <Plus className="h-4 w-4" />
              {saveMutation.isPending ? 'Menyimpan...' : editing ? 'Simpan Perubahan' : 'Buat Command'}
            </button>
          </div>
        </form>
      )}

      {/* Search & Table */}
      <div className="space-y-3">
        <div className="relative max-w-sm">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-neutral-500" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari trigger atau isi response..."
            className="w-full rounded-lg border border-neutral-800 bg-neutral-900 py-2 pl-9 pr-3 text-sm text-neutral-100 focus:border-emerald-500 focus:outline-none"
          />
        </div>

        {isError && (
          <div className="flex items-center gap-2 rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-200">
            <ShieldAlert className="h-4 w-4 shrink-0" />
            {error instanceof Error ? error.message : 'Gagal memuat custom commands.'}
          </div>
        )}

        {isLoading ? (
          <div className="rounded-xl border border-neutral-800 bg-neutral-900/60 p-8 text-center text-sm text-neutral-400">
            Memuat daftar custom commands...
          </div>
        ) : commands.length === 0 ? (
          <div className="rounded-xl border border-dashed border-neutral-800 bg-neutral-900/40 p-8 text-center">
            <MessageSquareCode className="mx-auto h-8 w-8 text-neutral-600" />
            <p className="mt-3 text-sm text-neutral-300">Belum ada custom command pada server ini.</p>
            <p className="mt-1 text-xs text-neutral-500">Buat command pertama seperti !discord atau !rules di formulir atas.</p>
          </div>
        ) : (
          <div className="overflow-hidden rounded-xl border border-neutral-800 bg-neutral-900/60">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-neutral-800 bg-neutral-950/70 text-xs uppercase text-neutral-400">
                  <tr>
                    <th className="px-4 py-3">Trigger</th>
                    <th className="px-4 py-3">Response</th>
                    <th className="px-4 py-3">Izin</th>
                    <th className="px-4 py-3">Cooldown</th>
                    <th className="px-4 py-3">Status</th>
                    {canWrite && <th className="px-4 py-3 text-right">Aksi</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-800/80">
                  {commands.map((cmd) => (
                    <tr key={cmd.id} className="hover:bg-neutral-900/80">
                      <td className="px-4 py-3 font-mono text-xs font-semibold text-emerald-400">{cmd.trigger}</td>
                      <td className="max-w-md truncate px-4 py-3 text-xs text-neutral-300">{cmd.response}</td>
                      <td className="px-4 py-3 text-xs capitalize text-neutral-400">{cmd.permissionLevel}</td>
                      <td className="px-4 py-3 text-xs text-neutral-400">{cmd.cooldownSeconds}s</td>
                      <td className="px-4 py-3">
                        <button
                          type="button"
                          disabled={!canWrite || toggleMutation.isPending}
                          onClick={() => toggleMutation.mutate(cmd)}
                          className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${
                            cmd.enabled
                              ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-400'
                              : 'border-neutral-700 bg-neutral-800 text-neutral-400'
                          }`}
                        >
                          {cmd.enabled ? 'Aktif' : 'Nonaktif'}
                        </button>
                      </td>
                      {canWrite && (
                        <td className="px-4 py-3 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => startEdit(cmd)}
                              className="rounded-md p-1.5 text-neutral-400 hover:bg-neutral-800 hover:text-neutral-100"
                              title="Edit"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => deleteMutation.mutate(cmd.id)}
                              className="rounded-md p-1.5 text-neutral-400 hover:bg-red-500/15 hover:text-red-400"
                              title="Hapus"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
