import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Send } from 'lucide-react';
import {
  fetchTemplates,
  sendTestNotification,
  type EmbedPayload,
  type ServerItem,
} from '../lib/api';
import { ServerGate } from '../components/ServerGate';
import { ChannelField } from '../components/ChannelField';
import { DiscordEmbedPreview } from '../components/DiscordEmbedPreview';

const QUICK_EMBED: EmbedPayload = {
  title: 'Test Notification — {{server_name}}',
  description: 'Bot ASSISTEN PLENGER berhasil mengirim pesan uji coba ke channel ini.',
  url: 'https://bot.blankboyz.xyz',
  color: '#10b981',
  authorName: 'ASSISTEN PLENGER',
  authorIconUrl: '',
  thumbnailUrl: '',
  imageUrl: '',
  footerText: 'Test Notification Tool',
  timestamp: true,
  fields: [],
};

export function TestNotificationPage() {
  return (
    <ServerGate
      title="Test Notification"
      description="Kirim notifikasi uji coba ke channel Discord menggunakan pesan kustom atau template embed tersimpan."
    >
      {(server) => <TestNotificationInner server={server} />}
    </ServerGate>
  );
}

function TestNotificationInner({ server }: { server: ServerItem }) {
  const [searchParams] = useSearchParams();
  const [channelId, setChannelId] = useState('');
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>(searchParams.get('templateId') || '');
  const [content, setContent] = useState('');
  const [title, setTitle] = useState(QUICK_EMBED.title);
  const [description, setDescription] = useState(QUICK_EMBED.description);
  const [color, setColor] = useState(QUICK_EMBED.color);
  const [thumbnailUrl, setThumbnailUrl] = useState('');
  const [showTimestamp, setShowTimestamp] = useState(true);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  const canWrite = server.role !== 'viewer';

  const { data: templatesData } = useQuery({
    queryKey: ['templates', server.id],
    queryFn: () => fetchTemplates(server.id),
  });

  const templates = templatesData?.templates ?? [];
  const activeTemplate = templates.find((t) => String(t.id) === selectedTemplateId) ?? null;

  const previewEmbed: EmbedPayload = activeTemplate
    ? activeTemplate.template
    : { ...QUICK_EMBED, title, description, color, thumbnailUrl, timestamp: showTimestamp };

  const sendMutation = useMutation({
    mutationFn: () =>
      sendTestNotification(server.id, {
        channelId: channelId.trim(),
        content: content.trim() || undefined,
        templateId: activeTemplate ? activeTemplate.id : null,
        embed: activeTemplate ? undefined : previewEmbed,
      }),
    onSuccess: (res) =>
      setFeedback({
        type: 'success',
        message: `${res.message} (Channel: ${res.channelId}, Mode: ${res.mode}, Message ID: ${res.messageId})`,
      }),
    onError: (err) =>
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Gagal mengirim test notification.',
      }),
  });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-neutral-100">Test Notification</h1>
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

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setFeedback(null);
            sendMutation.mutate();
          }}
          className="rounded-xl border border-neutral-800 bg-neutral-900/60 p-5 space-y-4"
        >
          <ChannelField serverId={server.id} value={channelId} onChange={setChannelId} />

          <div>
            <label className="block text-xs font-medium text-neutral-300 mb-1.5">
              Pilih Template Tersimpan (Opsional)
            </label>
            <select
              value={selectedTemplateId}
              onChange={(e) => setSelectedTemplateId(e.target.value)}
              className="w-full rounded-lg border border-neutral-800 bg-neutral-950 px-3 py-2 text-sm text-neutral-100"
            >
              <option value="">-- Gunakan Pesan Uji Kustom --</option>
              {templates.map((tpl) => (
                <option key={tpl.id} value={tpl.id}>
                  {tpl.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-neutral-300 mb-1.5">
              Pesan Teks Di Luar Embed (Opsional)
            </label>
            <input
              type="text"
              value={content}
              onChange={(e) => setContent(e.target.value)}
              placeholder="Contoh: Uji coba koneksi notifikasi!"
              className="w-full rounded-lg border border-neutral-800 bg-neutral-950 px-3 py-2 text-sm text-neutral-100"
            />
          </div>

          {!activeTemplate && (
            <>
              <div>
                <label className="block text-xs font-medium text-neutral-300 mb-1.5">Judul Embed</label>
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  className="w-full rounded-lg border border-neutral-800 bg-neutral-950 px-3 py-2 text-sm text-neutral-100"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-neutral-300 mb-1.5">Deskripsi Embed</label>
                <textarea
                  rows={3}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="w-full rounded-lg border border-neutral-800 bg-neutral-950 px-3 py-2 text-sm text-neutral-100"
                />
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <label className="space-y-1">
                  <span className="text-xs text-neutral-300">Warna Embed</span>
                  <div className="flex items-center gap-2 rounded-lg border border-neutral-800 bg-neutral-950 px-2.5 py-1.5">
                    <input
                      type="color"
                      value={color}
                      onChange={(e) => setColor(e.target.value)}
                      className="h-5 w-6 cursor-pointer rounded bg-transparent"
                    />
                    <span className="font-mono text-xs text-neutral-300">{color}</span>
                  </div>
                </label>
                <label className="space-y-1">
                  <span className="text-xs text-neutral-300">URL Thumbnail (Opsional)</span>
                  <input
                    type="url"
                    value={thumbnailUrl}
                    onChange={(e) => setThumbnailUrl(e.target.value)}
                    placeholder="https://..."
                    className="w-full rounded-lg border border-neutral-800 bg-neutral-950 px-3 py-1.5 text-xs text-neutral-100"
                  />
                </label>
                <label className="flex items-center gap-2 self-end rounded-lg border border-neutral-800 bg-neutral-950 px-3 py-2 text-xs text-neutral-300">
                  <input
                    type="checkbox"
                    checked={showTimestamp}
                    onChange={(e) => setShowTimestamp(e.target.checked)}
                    className="accent-emerald-500"
                  />
                  Tampilkan Timestamp
                </label>
              </div>
            </>
          )}

          <button
            type="submit"
            disabled={!canWrite || !channelId || sendMutation.isPending}
            className="inline-flex items-center gap-2 rounded-lg bg-emerald-500 px-4 py-2 text-sm font-semibold text-neutral-950 hover:bg-emerald-400 disabled:opacity-50"
          >
            <Send className="h-4 w-4" />
            {sendMutation.isPending ? 'Mengirim ke Discord...' : 'Kirim Test Notification'}
          </button>
        </form>

        <div className="space-y-2">
          <h2 className="text-sm font-semibold text-neutral-200">Pratinjau Pesan</h2>
          <DiscordEmbedPreview embed={previewEmbed} content={content} />
        </div>
      </div>
    </div>
  );
}
