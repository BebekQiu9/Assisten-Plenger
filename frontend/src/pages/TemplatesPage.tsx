import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Code2, FileText, Plus, Send, ShieldAlert, Trash2 } from 'lucide-react';
import { deleteTemplate, fetchTemplates, type ServerItem } from '../lib/api';
import { ServerGate } from '../components/ServerGate';
import { DiscordEmbedPreview } from '../components/DiscordEmbedPreview';

export function TemplatesPage() {
  return (
    <ServerGate
      title="Templates"
      description="Kelola template Discord embed tersimpan yang dapat digunakan kembali pada notifikasi dan uji kirim."
    >
      {(server) => <TemplatesInner server={server} />}
    </ServerGate>
  );
}

function TemplatesInner({ server }: { server: ServerItem }) {
  const queryClient = useQueryClient();
  const canWrite = server.role !== 'viewer';

  const { data, isLoading, isError, error } = useQuery({
    queryKey: ['templates', server.id],
    queryFn: () => fetchTemplates(server.id),
  });

  const deleteMutation = useMutation({
    mutationFn: (templateId: number) => deleteTemplate(server.id, templateId),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['templates', server.id] }),
  });

  const templates = data?.templates ?? [];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-neutral-100">Templates</h1>
          <p className="mt-1 text-sm text-neutral-400">
            Server aktif: <span className="font-medium text-neutral-200">{server.name}</span>
          </p>
        </div>
        <Link
          to="/tools/embed-builder"
          className="inline-flex items-center gap-2 rounded-lg bg-emerald-500 px-4 py-2 text-sm font-semibold text-neutral-950 hover:bg-emerald-400"
        >
          <Plus className="h-4 w-4" />
          Buat Template di Embed Builder
        </Link>
      </div>

      {isError && (
        <div className="flex items-center gap-2 rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-200">
          <ShieldAlert className="h-4 w-4 shrink-0" />
          {error instanceof Error ? error.message : 'Gagal memuat template.'}
        </div>
      )}

      {isLoading ? (
        <div className="rounded-xl border border-neutral-800 bg-neutral-900/60 p-8 text-center text-sm text-neutral-400">
          Memuat daftar template...
        </div>
      ) : templates.length === 0 ? (
        <div className="rounded-xl border border-dashed border-neutral-800 bg-neutral-900/40 p-8 text-center">
          <FileText className="mx-auto h-8 w-8 text-neutral-600" />
          <p className="mt-3 text-sm text-neutral-300">Belum ada template tersimpan di server ini.</p>
          <Link
            to="/tools/embed-builder"
            className="mt-4 inline-flex items-center gap-2 rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-3.5 py-2 text-xs font-medium text-emerald-300 hover:bg-emerald-500/25"
          >
            Buka Embed Builder
          </Link>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          {templates.map((tpl) => (
            <div key={tpl.id} className="rounded-xl border border-neutral-800 bg-neutral-900/60 p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold text-neutral-100">{tpl.name}</h2>
                  <p className="text-[11px] text-neutral-500">
                    Diperbarui: {new Date(tpl.updatedAt).toLocaleString('id-ID')}
                  </p>
                </div>
                <div className="flex items-center gap-1.5">
                  <Link
                    to={`/tools/embed-builder?templateId=${tpl.id}`}
                    className="inline-flex items-center gap-1 rounded-md border border-neutral-700 bg-neutral-800 px-2.5 py-1 text-xs text-neutral-200 hover:bg-neutral-700"
                  >
                    <Code2 className="h-3.5 w-3.5" /> Edit
                  </Link>
                  <Link
                    to={`/tools/test-notification?templateId=${tpl.id}`}
                    className="inline-flex items-center gap-1 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-xs text-emerald-300 hover:bg-emerald-500/20"
                  >
                    <Send className="h-3.5 w-3.5" /> Uji
                  </Link>
                  {canWrite && (
                    <button
                      type="button"
                      onClick={() => deleteMutation.mutate(tpl.id)}
                      className="rounded-md p-1.5 text-neutral-400 hover:bg-red-500/15 hover:text-red-400"
                      title="Hapus template"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>
              <DiscordEmbedPreview embed={tpl.template} />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
