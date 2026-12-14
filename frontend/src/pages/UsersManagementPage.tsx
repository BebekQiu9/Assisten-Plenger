import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ShieldAlert, Trash2, Users } from 'lucide-react';
import {
  fetchAuthMe,
  fetchServerMembers,
  removeServerMember,
  updateServerMemberRole,
  type ServerItem,
  type ServerRole,
} from '../lib/api';
import { ServerGate } from '../components/ServerGate';

const ROLES: ServerRole[] = ['owner', 'administrator', 'moderator', 'editor', 'viewer'];

const ROLE_DESCRIPTIONS: Record<ServerRole, string> = {
  owner: 'Pemilik tenant/server; akses penuh termasuk penetapan Owner.',
  administrator: 'Mengelola semua fitur, anggota, API key, dan pengaturan server.',
  moderator: 'Mengelola moderasi, commands, timers, dan notifikasi.',
  editor: 'Mengelola custom commands, timers, template embed, dan notifikasi.',
  viewer: 'Hanya melihat konfigurasi dan activity logs (read-only).',
};

export function UsersManagementPage() {
  return (
    <ServerGate
      title="User Management"
      description="Atur role internal aplikasi (Owner, Administrator, Moderator, Editor, Viewer) per server."
    >
      {(server) => <UsersManagementInner server={server} />}
    </ServerGate>
  );
}

function UsersManagementInner({ server }: { server: ServerItem }) {
  const queryClient = useQueryClient();
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const isAdmin = server.role === 'owner' || server.role === 'administrator';

  const { data: authData } = useQuery({ queryKey: ['auth-me'], queryFn: fetchAuthMe });
  const { data, isLoading, isError, error } = useQuery({
    queryKey: ['server-members', server.id],
    queryFn: () => fetchServerMembers(server.id),
  });

  const roleMutation = useMutation({
    mutationFn: ({ membershipId, role }: { membershipId: number; role: ServerRole }) =>
      updateServerMemberRole(server.id, membershipId, role),
    onSuccess: () => {
      setFeedback({ type: 'success', message: 'Role anggota berhasil diperbarui.' });
      queryClient.invalidateQueries({ queryKey: ['server-members', server.id] });
    },
    onError: (err) =>
      setFeedback({ type: 'error', message: err instanceof Error ? err.message : 'Gagal memperbarui role.' }),
  });

  const removeMutation = useMutation({
    mutationFn: (membershipId: number) => removeServerMember(server.id, membershipId),
    onSuccess: () => {
      setFeedback({ type: 'success', message: 'Akses anggota berhasil dihapus.' });
      queryClient.invalidateQueries({ queryKey: ['server-members', server.id] });
    },
    onError: (err) =>
      setFeedback({ type: 'error', message: err instanceof Error ? err.message : 'Gagal menghapus anggota.' }),
  });

  const members = data?.members ?? [];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-neutral-100">User Management</h1>
        <p className="mt-1 text-sm text-neutral-400">
          Server aktif: <span className="font-medium text-neutral-200">{server.name}</span> • Role Anda:{' '}
          <span className="capitalize text-emerald-400">{server.role}</span>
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
          {error instanceof Error ? error.message : 'Gagal memuat daftar anggota.'}
        </div>
      )}

      {isLoading ? (
        <div className="rounded-xl border border-neutral-800 bg-neutral-900/60 p-8 text-center text-sm text-neutral-400">
          Memuat daftar pengguna server...
        </div>
      ) : members.length === 0 ? (
        <div className="rounded-xl border border-dashed border-neutral-800 bg-neutral-900/40 p-8 text-center">
          <Users className="mx-auto h-8 w-8 text-neutral-600" />
          <p className="mt-3 text-sm text-neutral-300">Belum ada pengguna terdaftar pada server ini.</p>
        </div>
      ) : (
        <div className="overflow-hidden rounded-xl border border-neutral-800 bg-neutral-900/60">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-neutral-800 bg-neutral-950/70 text-xs uppercase text-neutral-400">
                <tr>
                  <th className="px-4 py-3">Pengguna</th>
                  <th className="px-4 py-3">Discord ID</th>
                  <th className="px-4 py-3">Role Aplikasi</th>
                  <th className="px-4 py-3">Bergabung</th>
                  {isAdmin && <th className="px-4 py-3 text-right">Aksi</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-800/80">
                {members.map((member) => {
                  const isSelf = authData?.user?.id === member.userId;
                  const canEditRow = isAdmin && !isSelf && (member.role !== 'owner' || server.role === 'owner');
                  return (
                    <tr key={member.id} className="hover:bg-neutral-900/80">
                      <td className="px-4 py-3">
                        <div className="font-medium text-neutral-100">
                          {member.globalName || member.username}{' '}
                          {isSelf && <span className="text-xs text-emerald-400">(Anda)</span>}
                        </div>
                        <div className="text-xs text-neutral-500">@{member.username}</div>
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-neutral-400">{member.discordId}</td>
                      <td className="px-4 py-3">
                        {canEditRow ? (
                          <select
                            value={member.role}
                            disabled={roleMutation.isPending}
                            onChange={(e) => {
                              setFeedback(null);
                              roleMutation.mutate({
                                membershipId: member.id,
                                role: e.target.value as ServerRole,
                              });
                            }}
                            className="rounded-lg border border-neutral-700 bg-neutral-950 px-2.5 py-1 text-xs capitalize text-neutral-200"
                          >
                            {ROLES.filter((r) => r !== 'owner' || server.role === 'owner').map((r) => (
                              <option key={r} value={r}>
                                {r}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <span className="rounded-full border border-neutral-700 bg-neutral-800 px-2.5 py-0.5 text-xs capitalize text-neutral-300">
                            {member.role}
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-xs text-neutral-400">
                        {new Date(member.createdAt).toLocaleDateString('id-ID')}
                      </td>
                      {isAdmin && (
                        <td className="px-4 py-3 text-right">
                          {canEditRow && member.role !== 'owner' ? (
                            <button
                              type="button"
                              onClick={() => {
                                setFeedback(null);
                                removeMutation.mutate(member.id);
                              }}
                              className="rounded p-1.5 text-neutral-400 hover:bg-red-500/15 hover:text-red-400"
                              title="Hapus akses server"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          ) : (
                            <span className="text-xs text-neutral-600">—</span>
                          )}
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Role Reference */}
      <div className="rounded-xl border border-neutral-800 bg-neutral-900/40 p-5 space-y-2.5">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-neutral-400">
          Matriks Role Aplikasi (PRD Section 3)
        </h2>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-5">
          {ROLES.map((r) => (
            <div key={r} className="rounded-lg border border-neutral-800 bg-neutral-950/70 p-3">
              <div className="text-xs font-semibold capitalize text-emerald-400">{r}</div>
              <p className="mt-1 text-[11px] text-neutral-400">{ROLE_DESCRIPTIONS[r]}</p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
