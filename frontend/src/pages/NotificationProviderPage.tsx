import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell, Check, Copy, Palette, Plus, ShieldAlert, Trash2 } from 'lucide-react';
import {
  createNotificationSubscription,
  deleteNotificationSubscription,
  fetchNotificationProviders,
  fetchNotificationSubscriptions,
  fetchTemplates,
  updateNotificationSubscription,
  type EmbedPayload,
  type NotificationProviderId,
  type NotificationSubscriptionItem,
  type ServerItem,
} from '../lib/api';
import { ServerGate } from '../components/ServerGate';
import { ChannelField } from '../components/ChannelField';
import { DiscordEmbedPreview } from '../components/DiscordEmbedPreview';

const EMBED_VARS = ['{title}', '{url}', '{channel}', '{platform}'];

export function NotificationProviderPage({ provider }: { provider: NotificationProviderId }) {
  const { data: providersData } = useQuery({
    queryKey: ['notification-providers'],
    queryFn: fetchNotificationProviders,
    staleTime: 5 * 60_000,
  });

  const meta = providersData?.providers.find((p) => p.id === provider);
  const title = meta ? `${meta.name} Notifications` : `Notifications (${provider})`;
  const description = meta?.description ?? 'Kelola subscription notifikasi ke channel Discord.';

  return (
    <ServerGate title={title} description={description}>
      {(server) => <NotificationProviderInner server={server} provider={provider} />}
    </ServerGate>
  );
}

function NotificationProviderInner({
  server,
  provider,
}: {
  server: ServerItem;
  provider: NotificationProviderId;
}) {
  const queryClient = useQueryClient();
  const [displayName, setDisplayName] = useState('');
  const [sourceTarget, setSourceTarget] = useState('');
  const [channelId, setChannelId] = useState('');
  const [eventType, setEventType] = useState('');
  const [templateId, setTemplateId] = useState<string>('');
  const [keywordsRaw, setKeywordsRaw] = useState('');
  const [roleMentionId, setRoleMentionId] = useState('');
  const [cooldownSeconds, setCooldownSeconds] = useState(0);
  const [enabled, setEnabled] = useState(true);
  const [useCustomEmbed, setUseCustomEmbed] = useState(provider === 'youtube');
  const [embedTitle, setEmbedTitle] = useState('🔴 LIVE: {title}');
  const [embedDescription, setEmbedDescription] = useState(
    '**{channel}** sedang aktif di **{platform}**!\nTonton sekarang: {url}'
  );
  const [embedColor, setEmbedColor] = useState(provider === 'youtube' ? '#ef4444' : '#10b981');
  const [showThumbnail, setShowThumbnail] = useState(true);
  const [showLink, setShowLink] = useState(true);
  const [showTimestamp, setShowTimestamp] = useState(true);
  const [generatedSecret, setGeneratedSecret] = useState<{ secret: string; webhookUrl: string } | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  const canWrite = server.role !== 'viewer';

  const { data: providersData } = useQuery({
    queryKey: ['notification-providers'],
    queryFn: fetchNotificationProviders,
    staleTime: 5 * 60_000,
  });

  const meta = providersData?.providers.find((p) => p.id === provider);
  const effectiveEventType = eventType || meta?.eventTypes[0]?.value || `${provider}.event`;

  const { data: subsData, isLoading, isError, error } = useQuery({
    queryKey: ['notifications', server.id, provider],
    queryFn: () => fetchNotificationSubscriptions(server.id, provider),
  });

  const { data: templatesData } = useQuery({
    queryKey: ['templates', server.id],
    queryFn: () => fetchTemplates(server.id),
  });

  const createMutation = useMutation({
    mutationFn: () =>
      createNotificationSubscription(server.id, {
        provider,
        displayName: displayName.trim(),
        sourceTarget: sourceTarget.trim(),
        destinationChannelId: channelId.trim(),
        eventType: effectiveEventType,
        templateId: templateId ? Number(templateId) : null,
        filters: {
          keywords: keywordsRaw
            .split(',')
            .map((k) => k.trim())
            .filter(Boolean),
          roleMentionId: roleMentionId.trim() || undefined,
          ...(useCustomEmbed
            ? {
                customEmbed: {
                  enabled: true,
                  title: embedTitle.trim(),
                  description: embedDescription.trim(),
                  color: embedColor,
                  showThumbnail,
                  showLink,
                  showTimestamp,
                },
              }
            : {}),
        },
        cooldownSeconds,
        enabled,
      }),
    onSuccess: (res) => {
      setFeedback({ type: 'success', message: 'Subscription notifikasi berhasil dibuat.' });
      if (res.generatedSecret && res.subscription.webhookUrl) {
        setGeneratedSecret({
          secret: res.generatedSecret,
          webhookUrl: res.subscription.webhookUrl,
        });
      }
      setDisplayName('');
      setSourceTarget('');
      setKeywordsRaw('');
      setRoleMentionId('');
      setCooldownSeconds(0);
      queryClient.invalidateQueries({ queryKey: ['notifications', server.id, provider] });
      queryClient.invalidateQueries({ queryKey: ['server-integrations', server.id] });
    },
    onError: (err) =>
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Gagal membuat subscription notifikasi.',
      }),
  });

  const toggleMutation = useMutation({
    mutationFn: (sub: NotificationSubscriptionItem) =>
      updateNotificationSubscription(server.id, sub.id, { enabled: !sub.enabled }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['notifications', server.id, provider] }),
  });

  const deleteMutation = useMutation({
    mutationFn: (subscriptionId: number) => deleteNotificationSubscription(server.id, subscriptionId),
    onSuccess: () => {
      setFeedback({ type: 'success', message: 'Subscription berhasil dihapus.' });
      queryClient.invalidateQueries({ queryKey: ['notifications', server.id, provider] });
    },
  });

  const copyText = async (label: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(label);
      setTimeout(() => setCopiedKey(null), 2000);
    } catch {
      // ignore clipboard error
    }
  };

  const subscriptions = subsData?.subscriptions ?? [];
  const templates = templatesData?.templates ?? [];

  const isLiveEvent = effectiveEventType.includes('live') || effectiveEventType.includes('online');
  const previewChannel = displayName.trim() || sourceTarget.trim() || 'BlankBoyz Live';
  const previewPlatform = meta?.name ?? provider.toUpperCase();
  const previewTitleRaw = isLiveEvent
    ? 'Mabar Rank Malam Minggu — Push Mythic!'
    : 'Video Terbaru: Setup OBS & Bot Discord Lengkap';
  const previewUrl =
    provider === 'youtube'
      ? 'https://www.youtube.com/watch?v=dQw4w9WgXcQ'
      : 'https://bot.blankboyz.xyz';

  const replaceVars = (txt: string) =>
    txt
      .replaceAll('{title}', previewTitleRaw)
      .replaceAll('{{title}}', previewTitleRaw)
      .replaceAll('{url}', previewUrl)
      .replaceAll('{{url}}', previewUrl)
      .replaceAll('{channel}', previewChannel)
      .replaceAll('{{author}}', previewChannel)
      .replaceAll('{platform}', previewPlatform)
      .replaceAll('{{source}}', previewPlatform);

  const liveEmbedPreview: EmbedPayload = {
    title: replaceVars(embedTitle || (isLiveEvent ? '🔴 LIVE: {title}' : '{title}')),
    description: replaceVars(
      embedDescription || '**{channel}** baru saja update di **{platform}**!\n{url}'
    ),
    url: showLink ? previewUrl : '',
    color: embedColor,
    authorName: `${previewChannel} • ${previewPlatform}`,
    authorIconUrl: '',
    thumbnailUrl: '',
    imageUrl: showThumbnail ? 'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg' : '',
    footerText: `ASSISTEN PLENGER • ${provider.toUpperCase()}`,
    timestamp: showTimestamp,
    fields: [],
  };

  const availabilityBadgeStyle =
    meta?.availability === 'available'
      ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-400'
      : meta?.availability === 'requires_credentials'
        ? 'border-amber-500/30 bg-amber-500/10 text-amber-300'
        : 'border-neutral-700 bg-neutral-800 text-neutral-300';

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-2xl font-bold tracking-tight text-neutral-100">
              {meta?.name ?? provider} Notifications
            </h1>
            {meta && (
              <span className={`rounded-full border px-2.5 py-0.5 text-xs font-medium ${availabilityBadgeStyle}`}>
                {meta.availabilityLabel}
              </span>
            )}
          </div>
          <p className="mt-1 text-sm text-neutral-400">{meta?.description}</p>
        </div>
      </div>

      {meta?.notes && (
        <div
          className={`rounded-xl border p-4 text-xs leading-relaxed ${
            meta.availability === 'limited_optional'
              ? 'border-amber-500/30 bg-amber-500/10 text-amber-200'
              : 'border-neutral-800 bg-neutral-900/60 text-neutral-300'
          }`}
        >
          <strong>Catatan Provider ({meta.phase}):</strong> {meta.notes}
        </div>
      )}

      {generatedSecret && (
        <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-5 space-y-3">
          <div className="text-sm font-semibold text-emerald-200">
            Webhook Berhasil Dibuat — Simpan Secret Sekarang (Hanya Ditampilkan Sekali!)
          </div>
          <div className="space-y-2 text-xs">
            <div className="flex items-center justify-between gap-2 rounded-lg bg-black/40 p-2.5">
              <span className="font-mono text-neutral-200 break-all">URL: {generatedSecret.webhookUrl}</span>
              <button
                type="button"
                onClick={() => void copyText('url', generatedSecret.webhookUrl)}
                className="shrink-0 rounded bg-neutral-800 px-2 py-1 text-neutral-200 hover:bg-neutral-700"
              >
                {copiedKey === 'url' ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
              </button>
            </div>
            <div className="flex items-center justify-between gap-2 rounded-lg bg-black/40 p-2.5">
              <span className="font-mono text-emerald-300 break-all">X-Webhook-Secret: {generatedSecret.secret}</span>
              <button
                type="button"
                onClick={() => void copyText('secret', generatedSecret.secret)}
                className="shrink-0 rounded bg-neutral-800 px-2 py-1 text-neutral-200 hover:bg-neutral-700"
              >
                {copiedKey === 'secret' ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
              </button>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setGeneratedSecret(null)}
            className="text-xs text-emerald-300 underline"
          >
            Saya sudah menyimpan secret ini
          </button>
        </div>
      )}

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
            createMutation.mutate();
          }}
          className="rounded-xl border border-neutral-800 bg-neutral-900/60 p-5 space-y-4"
        >
          <h2 className="text-sm font-semibold text-neutral-100">
            Tambah Subscription {meta?.name ?? provider}
          </h2>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div>
              <label className="block text-xs font-medium text-neutral-300 mb-1.5">Nama Label *</label>
              <input
                type="text"
                required
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder={`Contoh: ${meta?.name ?? provider} Utama`}
                className="w-full rounded-lg border border-neutral-800 bg-neutral-950 px-3 py-2 text-sm text-neutral-100 focus:border-emerald-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-neutral-300 mb-1.5">
                {meta?.targetLabel ?? 'Sumber / Target'} *
              </label>
              <input
                type="text"
                required
                value={sourceTarget}
                onChange={(e) => setSourceTarget(e.target.value)}
                placeholder={meta?.targetPlaceholder ?? 'Masukkan target'}
                className="w-full rounded-lg border border-neutral-800 bg-neutral-950 px-3 py-2 text-sm text-neutral-100 focus:border-emerald-500 focus:outline-none"
              />
            </div>

            <ChannelField serverId={server.id} value={channelId} onChange={setChannelId} />

            <div>
              <label className="block text-xs font-medium text-neutral-300 mb-1.5">Jenis Event</label>
              <select
                value={effectiveEventType}
                onChange={(e) => setEventType(e.target.value)}
                className="w-full rounded-lg border border-neutral-800 bg-neutral-950 px-3 py-2 text-sm text-neutral-100 focus:border-emerald-500 focus:outline-none"
              >
                {(meta?.eventTypes ?? [{ value: `${provider}.event`, label: 'Default Event' }]).map((ev) => (
                  <option key={ev.value} value={ev.value}>
                    {ev.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-neutral-300 mb-1.5">Template Embed (Opsional)</label>
              <select
                value={templateId}
                onChange={(e) => setTemplateId(e.target.value)}
                className="w-full rounded-lg border border-neutral-800 bg-neutral-950 px-3 py-2 text-sm text-neutral-100 focus:border-emerald-500 focus:outline-none"
              >
                <option value="">-- Format Default --</option>
                {templates.map((tpl) => (
                  <option key={tpl.id} value={tpl.id}>
                    {tpl.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-neutral-300 mb-1.5">Cooldown (detik)</label>
              <input
                type="number"
                min={0}
                max={86400}
                value={cooldownSeconds}
                onChange={(e) => setCooldownSeconds(Number(e.target.value))}
                className="w-full rounded-lg border border-neutral-800 bg-neutral-950 px-3 py-2 text-sm text-neutral-100"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-neutral-300 mb-1.5">
                Filter Kata Kunci (pisahkan koma, opsional)
              </label>
              <input
                type="text"
                value={keywordsRaw}
                onChange={(e) => setKeywordsRaw(e.target.value)}
                placeholder="release, live, update"
                className="w-full rounded-lg border border-neutral-800 bg-neutral-950 px-3 py-2 text-sm text-neutral-100"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-neutral-300 mb-1.5">
                Role Mention ID (Snowflake, opsional)
              </label>
              <input
                type="text"
                value={roleMentionId}
                onChange={(e) => setRoleMentionId(e.target.value)}
                placeholder="123456789012345678"
                className="w-full rounded-lg border border-neutral-800 bg-neutral-950 px-3 py-2 font-mono text-sm text-neutral-100"
              />
            </div>
          </div>

          {/* Custom Embed Builder + Live Discord Preview */}
          <div className="rounded-xl border border-neutral-800 bg-neutral-950/60 p-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-neutral-100">
                <Palette className="h-4 w-4 text-emerald-400" />
                Kustomisasi Embed Discord &amp; Live Preview
              </div>
              <label className="inline-flex items-center gap-2 text-xs text-neutral-300">
                <input
                  type="checkbox"
                  checked={useCustomEmbed}
                  onChange={(e) => setUseCustomEmbed(e.target.checked)}
                  className="accent-emerald-500"
                />
                Aktifkan Custom Embed
              </label>
            </div>

            {useCustomEmbed && (
              <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
                <div className="space-y-3 xl:col-span-6">
                  <div>
                    <label className="block text-[11px] font-medium text-neutral-300 mb-1">
                      Template Judul Embed
                    </label>
                    <input
                      type="text"
                      value={embedTitle}
                      onChange={(e) => setEmbedTitle(e.target.value)}
                      placeholder="🔴 LIVE: {title}"
                      className="w-full rounded-lg border border-neutral-800 bg-neutral-950 px-3 py-2 text-xs text-neutral-100 focus:border-emerald-500 focus:outline-none"
                    />
                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                      <span className="text-[10px] text-neutral-500">Variabel:</span>
                      {EMBED_VARS.map((v) => (
                        <button
                          key={v}
                          type="button"
                          onClick={() =>
                            setEmbedTitle((prev) => `${prev}${prev.endsWith(' ') || !prev ? '' : ' '}${v}`)
                          }
                          className="rounded border border-neutral-800 bg-neutral-900 px-1.5 py-0.5 font-mono text-[10px] text-emerald-300 hover:border-emerald-500/50"
                        >
                          {v}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <label className="block text-[11px] font-medium text-neutral-300 mb-1">
                      Template Deskripsi Embed
                    </label>
                    <textarea
                      rows={3}
                      value={embedDescription}
                      onChange={(e) => setEmbedDescription(e.target.value)}
                      placeholder="**{channel}** sedang live di **{platform}**! Tonton di {url}"
                      className="w-full rounded-lg border border-neutral-800 bg-neutral-950 px-3 py-2 text-xs text-neutral-100 focus:border-emerald-500 focus:outline-none"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                    <label className="space-y-1">
                      <span className="text-[11px] text-neutral-400">Warna Embed</span>
                      <div className="flex items-center gap-2 rounded-lg border border-neutral-800 bg-neutral-950 px-2 py-1.5">
                        <input
                          type="color"
                          value={embedColor}
                          onChange={(e) => setEmbedColor(e.target.value)}
                          className="h-5 w-6 cursor-pointer rounded bg-transparent"
                        />
                        <span className="font-mono text-[11px] text-neutral-300">{embedColor}</span>
                      </div>
                    </label>

                    <label className="flex items-center gap-2 self-end rounded-lg border border-neutral-800 bg-neutral-950 px-2.5 py-2 text-[11px] text-neutral-300">
                      <input
                        type="checkbox"
                        checked={showThumbnail}
                        onChange={(e) => setShowThumbnail(e.target.checked)}
                        className="accent-emerald-500"
                      />
                      Thumbnail
                    </label>

                    <label className="flex items-center gap-2 self-end rounded-lg border border-neutral-800 bg-neutral-950 px-2.5 py-2 text-[11px] text-neutral-300">
                      <input
                        type="checkbox"
                        checked={showLink}
                        onChange={(e) => setShowLink(e.target.checked)}
                        className="accent-emerald-500"
                      />
                      Link URL
                    </label>

                    <label className="flex items-center gap-2 self-end rounded-lg border border-neutral-800 bg-neutral-950 px-2.5 py-2 text-[11px] text-neutral-300">
                      <input
                        type="checkbox"
                        checked={showTimestamp}
                        onChange={(e) => setShowTimestamp(e.target.checked)}
                        className="accent-emerald-500"
                      />
                      Timestamp
                    </label>
                  </div>
                </div>

                <div className="space-y-1.5 xl:col-span-6">
                  <div className="text-[11px] font-medium text-neutral-400">
                    Live Embed Preview (Simulasi Discord)
                  </div>
                  <DiscordEmbedPreview
                    embed={liveEmbedPreview}
                    content={roleMentionId.trim() ? `<@&${roleMentionId.trim()}>` : undefined}
                  />
                </div>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <label className="inline-flex items-center gap-2 text-xs text-neutral-300">
              <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
              Aktifkan subscription segera setelah disimpan
            </label>
            <button
              type="submit"
              disabled={createMutation.isPending}
              className="inline-flex items-center gap-2 rounded-lg bg-emerald-500 px-4 py-2 text-sm font-semibold text-neutral-950 hover:bg-emerald-400 disabled:opacity-50"
            >
              <Plus className="h-4 w-4" />
              {createMutation.isPending ? 'Menyimpan...' : 'Simpan Subscription'}
            </button>
          </div>
        </form>
      )}

      {isError && (
        <div className="flex items-center gap-2 rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-200">
          <ShieldAlert className="h-4 w-4 shrink-0" />
          {error instanceof Error ? error.message : 'Gagal memuat subscription.'}
        </div>
      )}

      {isLoading ? (
        <div className="rounded-xl border border-neutral-800 bg-neutral-900/60 p-8 text-center text-sm text-neutral-400">
          Memuat daftar subscription...
        </div>
      ) : subscriptions.length === 0 ? (
        <div className="rounded-xl border border-dashed border-neutral-800 bg-neutral-900/40 p-8 text-center">
          <Bell className="mx-auto h-8 w-8 text-neutral-600" />
          <p className="mt-3 text-sm text-neutral-300">
            Belum ada subscription {meta?.name ?? provider} untuk server {server.name}.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {subscriptions.map((sub) => (
            <div key={sub.id} className="rounded-xl border border-neutral-800 bg-neutral-900/60 p-4 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="font-semibold text-sm text-neutral-100">{sub.displayName}</div>
                  <div className="text-xs text-neutral-400 break-all">{sub.sourceTarget}</div>
                </div>
                <div className="flex items-center gap-2">
                  <span className="rounded bg-neutral-800 px-2 py-0.5 font-mono text-[11px] text-neutral-300">
                    {sub.eventType}
                  </span>
                  <button
                    type="button"
                    disabled={!canWrite || toggleMutation.isPending}
                    onClick={() => toggleMutation.mutate(sub)}
                    className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${
                      sub.enabled
                        ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-400'
                        : 'border-neutral-700 bg-neutral-800 text-neutral-400'
                    }`}
                  >
                    {sub.enabled ? 'Aktif' : 'Nonaktif'}
                  </button>
                  {canWrite && (
                    <button
                      type="button"
                      onClick={() => deleteMutation.mutate(sub.id)}
                      className="rounded p-1.5 text-neutral-400 hover:bg-red-500/15 hover:text-red-400"
                      title="Hapus subscription"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>

              {sub.webhookUrl && (
                <div className="flex items-center justify-between gap-2 rounded-lg bg-neutral-950 px-3 py-2 text-xs">
                  <span className="font-mono text-emerald-300 break-all">POST {sub.webhookUrl}</span>
                  <button
                    type="button"
                    onClick={() => void copyText(`wh-${sub.id}`, sub.webhookUrl!)}
                    className="shrink-0 rounded bg-neutral-800 px-2 py-1 text-neutral-300 hover:bg-neutral-700"
                  >
                    {copiedKey === `wh-${sub.id}` ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                  </button>
                </div>
              )}

              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-neutral-500">
                <span>Channel: <code className="text-neutral-300">{sub.destinationChannelId}</code></span>
                <span>Template: {sub.templateName ?? 'Default'}</span>
                <span>Cooldown: {sub.cooldownSeconds}s</span>
                <span>Status Integrasi: {sub.integrationStatus}</span>
                <span>Terakhir kirim: {sub.lastSentAt ? new Date(sub.lastSentAt).toLocaleString('id-ID') : 'Belum pernah'}</span>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
