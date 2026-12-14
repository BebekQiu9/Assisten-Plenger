import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Save, Send, Trash2 } from 'lucide-react';
import {
  createTemplate,
  fetchTemplates,
  sendTestNotification,
  updateTemplate,
  type EmbedPayload,
  type ServerItem,
} from '../lib/api';
import { ServerGate } from '../components/ServerGate';
import { ChannelField } from '../components/ChannelField';
import { DiscordEmbedPreview } from '../components/DiscordEmbedPreview';

const DEFAULT_EMBED: EmbedPayload = {
  title: 'Pengumuman Komunitas — {{server_name}}',
  description: 'Halo semuanya! Ini adalah contoh custom embed dari ASSISTEN PLENGER.',
  url: '',
  color: '#10b981',
  authorName: 'ASSISTEN PLENGER',
  authorIconUrl: '',
  thumbnailUrl: '',
  imageUrl: '',
  footerText: 'BlankBoyz Community Assistant',
  timestamp: true,
  fields: [{ name: 'Status', value: 'Aktif & Siap', inline: true }],
};

export function EmbedBuilderPage() {
  return (
    <ServerGate
      title="Embed Builder"
      description="Rancang, pratinjau secara langsung, simpan sebagai template, dan uji kirim Discord Embed."
    >
      {(server) => <EmbedBuilderInner server={server} />}
    </ServerGate>
  );
}

function EmbedBuilderInner({ server }: { server: ServerItem }) {
  const [searchParams, setSearchParams] = useSearchParams();
  const queryClient = useQueryClient();
  const templateIdParam = searchParams.get('templateId');

  const [editingTemplateId, setEditingTemplateId] = useState<number | null>(null);
  const [templateName, setTemplateName] = useState('Template Baru');
  const [embed, setEmbed] = useState<EmbedPayload>(DEFAULT_EMBED);
  const [testChannelId, setTestChannelId] = useState('');
  const [testContent, setTestContent] = useState('');
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  const canWrite = server.role !== 'viewer';

  const { data: templatesData } = useQuery({
    queryKey: ['templates', server.id],
    queryFn: () => fetchTemplates(server.id),
  });

  useEffect(() => {
    if (!templateIdParam || !templatesData?.templates) return;
    const found = templatesData.templates.find((t) => t.id === Number(templateIdParam));
    if (found) {
      setEditingTemplateId(found.id);
      setTemplateName(found.name);
      setEmbed(found.template);
    }
  }, [templateIdParam, templatesData]);

  const saveMutation = useMutation({
    mutationFn: () => {
      if (editingTemplateId) {
        return updateTemplate(server.id, editingTemplateId, { name: templateName, template: embed });
      }
      return createTemplate(server.id, { name: templateName, template: embed });
    },
    onSuccess: (res) => {
      setEditingTemplateId(res.template.id);
      setFeedback({ type: 'success', message: `Template "${res.template.name}" berhasil disimpan.` });
      queryClient.invalidateQueries({ queryKey: ['templates', server.id] });
    },
    onError: (err) =>
      setFeedback({ type: 'error', message: err instanceof Error ? err.message : 'Gagal menyimpan template.' }),
  });

  const testSendMutation = useMutation({
    mutationFn: () =>
      sendTestNotification(server.id, {
        channelId: testChannelId,
        content: testContent || undefined,
        embed,
      }),
    onSuccess: (res) =>
      setFeedback({ type: 'success', message: `${res.message} (mode: ${res.mode})` }),
    onError: (err) =>
      setFeedback({ type: 'error', message: err instanceof Error ? err.message : 'Gagal mengirim test embed.' }),
  });

  const addField = () => {
    if (embed.fields.length >= 25) return;
    setEmbed({ ...embed, fields: [...embed.fields, { name: 'Field Baru', value: 'Isi field', inline: false }] });
  };

  const updateField = (idx: number, patch: Partial<{ name: string; value: string; inline: boolean }>) => {
    setEmbed({
      ...embed,
      fields: embed.fields.map((f, i) => (i === idx ? { ...f, ...patch } : f)),
    });
  };

  const removeField = (idx: number) => {
    setEmbed({ ...embed, fields: embed.fields.filter((_, i) => i !== idx) });
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-neutral-100">Embed Builder</h1>
          <p className="mt-1 text-sm text-neutral-400">
            Variabel didukung: <code className="text-emerald-400">{'{{server_name}}'}</code>,{' '}
            <code className="text-emerald-400">{'{{title}}'}</code>,{' '}
            <code className="text-emerald-400">{'{{description}}'}</code>,{' '}
            <code className="text-emerald-400">{'{{url}}'}</code>.
          </p>
        </div>
        {editingTemplateId && (
          <button
            type="button"
            onClick={() => {
              setEditingTemplateId(null);
              setTemplateName('Template Baru');
              setEmbed(DEFAULT_EMBED);
              setSearchParams({}, { replace: true });
            }}
            className="rounded-lg border border-neutral-700 px-3 py-1.5 text-xs text-neutral-300 hover:bg-neutral-800"
          >
            Buat Template Baru
          </button>
        )}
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

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        {/* Editor */}
        <div className="rounded-xl border border-neutral-800 bg-neutral-900/60 p-5 space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-neutral-300 mb-1">Nama Template</label>
              <input
                type="text"
                value={templateName}
                onChange={(e) => setTemplateName(e.target.value)}
                className="w-full rounded-lg border border-neutral-800 bg-neutral-950 px-3 py-2 text-sm text-neutral-100"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-neutral-300 mb-1">Warna Accent</label>
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  value={/^#[0-9a-fA-F]{6}$/.test(embed.color) ? embed.color : '#10b981'}
                  onChange={(e) => setEmbed({ ...embed, color: e.target.value })}
                  className="h-9 w-10 rounded border border-neutral-700 bg-neutral-950"
                />
                <input
                  type="text"
                  value={embed.color}
                  onChange={(e) => setEmbed({ ...embed, color: e.target.value })}
                  className="w-full rounded-lg border border-neutral-800 bg-neutral-950 px-2.5 py-2 font-mono text-xs text-neutral-100"
                />
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-medium text-neutral-300 mb-1">Title (maks 256)</label>
              <input
                type="text"
                maxLength={256}
                value={embed.title}
                onChange={(e) => setEmbed({ ...embed, title: e.target.value })}
                className="w-full rounded-lg border border-neutral-800 bg-neutral-950 px-3 py-2 text-sm text-neutral-100"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-neutral-300 mb-1">Title URL (opsional)</label>
              <input
                type="url"
                value={embed.url}
                onChange={(e) => setEmbed({ ...embed, url: e.target.value })}
                placeholder="https://bot.blankboyz.xyz"
                className="w-full rounded-lg border border-neutral-800 bg-neutral-950 px-3 py-2 text-sm text-neutral-100"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-neutral-300 mb-1">Description (maks 4096)</label>
            <textarea
              rows={3}
              maxLength={4096}
              value={embed.description}
              onChange={(e) => setEmbed({ ...embed, description: e.target.value })}
              className="w-full rounded-lg border border-neutral-800 bg-neutral-950 px-3 py-2 text-sm text-neutral-100"
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-medium text-neutral-300 mb-1">Author Name</label>
              <input
                type="text"
                maxLength={256}
                value={embed.authorName}
                onChange={(e) => setEmbed({ ...embed, authorName: e.target.value })}
                className="w-full rounded-lg border border-neutral-800 bg-neutral-950 px-3 py-2 text-sm text-neutral-100"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-neutral-300 mb-1">Footer Text</label>
              <input
                type="text"
                maxLength={2048}
                value={embed.footerText}
                onChange={(e) => setEmbed({ ...embed, footerText: e.target.value })}
                className="w-full rounded-lg border border-neutral-800 bg-neutral-950 px-3 py-2 text-sm text-neutral-100"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-neutral-300 mb-1">Thumbnail URL</label>
              <input
                type="url"
                value={embed.thumbnailUrl}
                onChange={(e) => setEmbed({ ...embed, thumbnailUrl: e.target.value })}
                placeholder="https://..."
                className="w-full rounded-lg border border-neutral-800 bg-neutral-950 px-3 py-2 text-sm text-neutral-100"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-neutral-300 mb-1">Image URL</label>
              <input
                type="url"
                value={embed.imageUrl}
                onChange={(e) => setEmbed({ ...embed, imageUrl: e.target.value })}
                placeholder="https://..."
                className="w-full rounded-lg border border-neutral-800 bg-neutral-950 px-3 py-2 text-sm text-neutral-100"
              />
            </div>
          </div>

          {/* Fields */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-neutral-300">Fields ({embed.fields.length}/25)</span>
              <button
                type="button"
                onClick={addField}
                className="inline-flex items-center gap-1 rounded border border-neutral-700 px-2 py-1 text-xs text-neutral-200 hover:bg-neutral-800"
              >
                <Plus className="h-3 w-3" /> Tambah Field
              </button>
            </div>
            {embed.fields.map((field, idx) => (
              <div key={idx} className="grid grid-cols-12 gap-2 rounded-lg border border-neutral-800 bg-neutral-950 p-2.5">
                <input
                  type="text"
                  value={field.name}
                  onChange={(e) => updateField(idx, { name: e.target.value })}
                  placeholder="Nama"
                  className="col-span-4 rounded border border-neutral-800 bg-neutral-900 px-2 py-1 text-xs text-neutral-100"
                />
                <input
                  type="text"
                  value={field.value}
                  onChange={(e) => updateField(idx, { value: e.target.value })}
                  placeholder="Nilai"
                  className="col-span-5 rounded border border-neutral-800 bg-neutral-900 px-2 py-1 text-xs text-neutral-100"
                />
                <label className="col-span-2 flex items-center gap-1 text-[11px] text-neutral-400">
                  <input
                    type="checkbox"
                    checked={field.inline}
                    onChange={(e) => updateField(idx, { inline: e.target.checked })}
                  />
                  Inline
                </label>
                <button
                  type="button"
                  onClick={() => removeField(idx)}
                  className="col-span-1 flex items-center justify-center text-neutral-500 hover:text-red-400"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
            <label className="inline-flex items-center gap-2 text-xs text-neutral-300">
              <input
                type="checkbox"
                checked={embed.timestamp}
                onChange={(e) => setEmbed({ ...embed, timestamp: e.target.checked })}
              />
              Sertakan Timestamp
            </label>
            {canWrite && (
              <button
                type="button"
                disabled={saveMutation.isPending}
                onClick={() => {
                  setFeedback(null);
                  saveMutation.mutate();
                }}
                className="inline-flex items-center gap-2 rounded-lg bg-emerald-500 px-4 py-2 text-sm font-semibold text-neutral-950 hover:bg-emerald-400 disabled:opacity-50"
              >
                <Save className="h-4 w-4" />
                {saveMutation.isPending
                  ? 'Menyimpan...'
                  : editingTemplateId
                    ? 'Update Template'
                    : 'Simpan sebagai Template'}
              </button>
            )}
          </div>
        </div>

        {/* Live Preview & Quick Test Send */}
        <div className="space-y-4">
          <div className="space-y-2">
            <h2 className="text-sm font-semibold text-neutral-200">Live Discord Preview</h2>
            <DiscordEmbedPreview embed={embed} content={testContent} />
          </div>

          {canWrite && (
            <div className="rounded-xl border border-neutral-800 bg-neutral-900/60 p-5 space-y-3">
              <h3 className="text-sm font-semibold text-neutral-100">Uji Kirim Langsung ke Discord</h3>
              <ChannelField serverId={server.id} value={testChannelId} onChange={setTestChannelId} />
              <div>
                <label className="block text-xs font-medium text-neutral-300 mb-1">Pesan Teks Tambahan (opsional)</label>
                <input
                  type="text"
                  value={testContent}
                  onChange={(e) => setTestContent(e.target.value)}
                  placeholder="Contoh: @here Pengumuman terbaru!"
                  className="w-full rounded-lg border border-neutral-800 bg-neutral-950 px-3 py-2 text-sm text-neutral-100"
                />
              </div>
              <button
                type="button"
                disabled={!testChannelId || testSendMutation.isPending}
                onClick={() => {
                  setFeedback(null);
                  testSendMutation.mutate();
                }}
                className="inline-flex items-center gap-2 rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-4 py-2 text-sm font-medium text-emerald-300 hover:bg-emerald-500/25 disabled:opacity-50"
              >
                <Send className="h-4 w-4" />
                {testSendMutation.isPending ? 'Mengirim...' : 'Kirim Test Embed'}
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
