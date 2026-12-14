import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CheckCircle2,
  Clock,
  MessageSquareCode,
  Play,
  Plus,
  Save,
  Shield,
  ShieldAlert,
  Trash2,
} from 'lucide-react';
import {
  createStreamCommand,
  createStreamTimer,
  deleteStreamCommand,
  deleteStreamTimer,
  fetchStreamCommands,
  fetchStreamModeration,
  fetchStreamTimers,
  simulateStreamChat,
  updateStreamCommand,
  updateStreamModeration,
  updateStreamTimer,
  type StreamCommandPermission,
  type StreamModerationConfig,
  type StreamSimulateResponse,
} from '../lib/api';

type BotTab = 'moderation' | 'commands' | 'timers' | 'simulator';

export function StreamChatBotPage() {
  const [tab, setTab] = useState<BotTab>('moderation');

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-neutral-100">Stream Chat Bot</h1>
        <p className="mt-1 text-sm text-neutral-400">
          Proteksi live chat, Stream Custom Commands (teks polos), dan Stream Timers khusus saat live — terpisah dari Discord.
        </p>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-neutral-800 pb-3">
        {[
          { id: 'moderation' as const, label: 'Moderation', icon: Shield },
          { id: 'commands' as const, label: 'Stream Commands', icon: MessageSquareCode },
          { id: 'timers' as const, label: 'Stream Timers', icon: Clock },
          { id: 'simulator' as const, label: 'Chat Simulator', icon: Play },
        ].map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-medium transition-colors ${
                tab === t.id
                  ? 'bg-emerald-500 text-neutral-950'
                  : 'border border-neutral-800 bg-neutral-900 text-neutral-300 hover:bg-neutral-800'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {t.label}
            </button>
          );
        })}
      </div>

      {tab === 'moderation' && <StreamModerationTab />}
      {tab === 'commands' && <StreamCommandsTab />}
      {tab === 'timers' && <StreamTimersTab />}
      {tab === 'simulator' && <StreamSimulatorTab />}
    </div>
  );
}

function StreamModerationTab() {
  const queryClient = useQueryClient();
  const { data } = useQuery({ queryKey: ['stream-moderation'], queryFn: fetchStreamModeration });

  const [cfg, setCfg] = useState<StreamModerationConfig>({
    capsEnabled: false,
    capsMaxPercent: 75,
    capsMinLength: 10,
    linksEnabled: false,
    linksAllowList: [],
    emotesEnabled: false,
    emotesMaxCount: 8,
    symbolsEnabled: false,
    symbolsMaxPercent: 60,
    badWordsEnabled: false,
    badWordsList: [],
    updatedAt: null,
  });
  const [allowLinksText, setAllowLinksText] = useState('');
  const [badWordsText, setBadWordsText] = useState('');
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  useEffect(() => {
    if (data?.config) {
      setCfg(data.config);
      setAllowLinksText(data.config.linksAllowList.join(', '));
      setBadWordsText(data.config.badWordsList.join(', '));
    }
  }, [data]);

  const saveMutation = useMutation({
    mutationFn: () =>
      updateStreamModeration({
        ...cfg,
        linksAllowList: allowLinksText
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
        badWordsList: badWordsText
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
      }),
    onSuccess: () => {
      setFeedback({ type: 'success', message: 'Proteksi Stream Chat Bot berhasil disimpan.' });
      queryClient.invalidateQueries({ queryKey: ['stream-moderation'] });
    },
    onError: (err) =>
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Gagal menyimpan moderasi stream.',
      }),
  });

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        setFeedback(null);
        saveMutation.mutate();
      }}
      className="space-y-4"
    >
      {feedback && (
        <div
          className={`rounded-xl border p-3 text-xs ${
            feedback.type === 'success'
              ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
              : 'border-red-500/30 bg-red-500/10 text-red-300'
          }`}
        >
          {feedback.message}
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {/* Caps */}
        <div className="rounded-xl border border-neutral-800 bg-neutral-900/60 p-4 space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <div className="text-sm font-semibold text-neutral-100">Caps Protection</div>
              <div className="text-xs text-neutral-400">Membatasi spam huruf kapital berlebihan.</div>
            </div>
            <input
              type="checkbox"
              checked={cfg.capsEnabled}
              onChange={(e) => setCfg({ ...cfg, capsEnabled: e.target.checked })}
            />
          </div>
          <div className="grid grid-cols-2 gap-2 text-xs">
            <label className="space-y-1 text-neutral-400">
              <span>Max Caps (%)</span>
              <input
                type="number"
                min={30}
                max={100}
                value={cfg.capsMaxPercent}
                onChange={(e) => setCfg({ ...cfg, capsMaxPercent: Number(e.target.value) })}
                className="w-full rounded-lg border border-neutral-800 bg-neutral-950 px-2.5 py-1.5 text-neutral-100"
              />
            </label>
            <label className="space-y-1 text-neutral-400">
              <span>Min Huruf</span>
              <input
                type="number"
                min={4}
                max={100}
                value={cfg.capsMinLength}
                onChange={(e) => setCfg({ ...cfg, capsMinLength: Number(e.target.value) })}
                className="w-full rounded-lg border border-neutral-800 bg-neutral-950 px-2.5 py-1.5 text-neutral-100"
              />
            </label>
          </div>
        </div>

        {/* Links */}
        <div className="rounded-xl border border-neutral-800 bg-neutral-900/60 p-4 space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <div className="text-sm font-semibold text-neutral-100">Link Protection</div>
              <div className="text-xs text-neutral-400">Menghapus pesan chat yang mengandung tautan.</div>
            </div>
            <input
              type="checkbox"
              checked={cfg.linksEnabled}
              onChange={(e) => setCfg({ ...cfg, linksEnabled: e.target.checked })}
            />
          </div>
          <label className="block space-y-1 text-xs text-neutral-400">
            <span>Domain Diizinkan (pisahkan koma)</span>
            <input
              type="text"
              value={allowLinksText}
              onChange={(e) => setAllowLinksText(e.target.value)}
              placeholder="youtube.com, blankboyz.xyz"
              className="w-full rounded-lg border border-neutral-800 bg-neutral-950 px-2.5 py-1.5 text-neutral-100"
            />
          </label>
        </div>

        {/* Emotes */}
        <div className="rounded-xl border border-neutral-800 bg-neutral-900/60 p-4 space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <div className="text-sm font-semibold text-neutral-100">Emote Protection</div>
              <div className="text-xs text-neutral-400">Membatasi jumlah emote/emoji per pesan.</div>
            </div>
            <input
              type="checkbox"
              checked={cfg.emotesEnabled}
              onChange={(e) => setCfg({ ...cfg, emotesEnabled: e.target.checked })}
            />
          </div>
          <label className="block space-y-1 text-xs text-neutral-400">
            <span>Maksimal Emote per Pesan</span>
            <input
              type="number"
              min={2}
              max={50}
              value={cfg.emotesMaxCount}
              onChange={(e) => setCfg({ ...cfg, emotesMaxCount: Number(e.target.value) })}
              className="w-full rounded-lg border border-neutral-800 bg-neutral-950 px-2.5 py-1.5 text-neutral-100"
            />
          </label>
        </div>

        {/* Symbols */}
        <div className="rounded-xl border border-neutral-800 bg-neutral-900/60 p-4 space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <div className="text-sm font-semibold text-neutral-100">Symbol Protection</div>
              <div className="text-xs text-neutral-400">Menyaring spam simbol berlebihan di chat.</div>
            </div>
            <input
              type="checkbox"
              checked={cfg.symbolsEnabled}
              onChange={(e) => setCfg({ ...cfg, symbolsEnabled: e.target.checked })}
            />
          </div>
          <label className="block space-y-1 text-xs text-neutral-400">
            <span>Maksimal Simbol (%)</span>
            <input
              type="number"
              min={20}
              max={100}
              value={cfg.symbolsMaxPercent}
              onChange={(e) => setCfg({ ...cfg, symbolsMaxPercent: Number(e.target.value) })}
              className="w-full rounded-lg border border-neutral-800 bg-neutral-950 px-2.5 py-1.5 text-neutral-100"
            />
          </label>
        </div>

        {/* Bad Words */}
        <div className="rounded-xl border border-neutral-800 bg-neutral-900/60 p-4 space-y-3 md:col-span-2">
          <div className="flex items-center justify-between">
            <div>
              <div className="text-sm font-semibold text-neutral-100">Bad Words Protection</div>
              <div className="text-xs text-neutral-400">Melarang kata-kata tertentu di live chat.</div>
            </div>
            <input
              type="checkbox"
              checked={cfg.badWordsEnabled}
              onChange={(e) => setCfg({ ...cfg, badWordsEnabled: e.target.checked })}
            />
          </div>
          <label className="block space-y-1 text-xs text-neutral-400">
            <span>Daftar Kata Terlarang (pisahkan koma)</span>
            <input
              type="text"
              value={badWordsText}
              onChange={(e) => setBadWordsText(e.target.value)}
              placeholder="kata1, kata2, spamword"
              className="w-full rounded-lg border border-neutral-800 bg-neutral-950 px-2.5 py-1.5 text-neutral-100"
            />
          </label>
        </div>
      </div>

      <button
        type="submit"
        disabled={saveMutation.isPending}
        className="inline-flex items-center gap-2 rounded-lg bg-emerald-500 px-4 py-2 text-sm font-semibold text-neutral-950 hover:bg-emerald-400 disabled:opacity-50"
      >
        <Save className="h-4 w-4" />
        {saveMutation.isPending ? 'Menyimpan...' : 'Simpan Proteksi Chat'}
      </button>
    </form>
  );
}

function StreamCommandsTab() {
  const queryClient = useQueryClient();
  const { data } = useQuery({ queryKey: ['stream-commands'], queryFn: fetchStreamCommands });

  const [trigger, setTrigger] = useState('');
  const [response, setResponse] = useState('');
  const [permissionLevel, setPermissionLevel] = useState<StreamCommandPermission>('everyone');
  const [cooldownSeconds, setCooldownSeconds] = useState(10);
  const [onlyWhenLive, setOnlyWhenLive] = useState(true);
  const [feedback, setFeedback] = useState<string | null>(null);

  const createMutation = useMutation({
    mutationFn: () =>
      createStreamCommand({
        trigger,
        response,
        permissionLevel,
        cooldownSeconds,
        onlyWhenLive,
        enabled: true,
      }),
    onSuccess: () => {
      setTrigger('');
      setResponse('');
      setFeedback('Stream command berhasil ditambahkan.');
      queryClient.invalidateQueries({ queryKey: ['stream-commands'] });
    },
    onError: (err) => setFeedback(err instanceof Error ? err.message : 'Gagal menambah command.'),
  });

  const toggleMutation = useMutation({
    mutationFn: ({ id, enabled }: { id: number; enabled: boolean }) =>
      updateStreamCommand(id, { enabled }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['stream-commands'] }),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: number) => deleteStreamCommand(id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['stream-commands'] }),
  });

  return (
    <div className="space-y-5">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          setFeedback(null);
          createMutation.mutate();
        }}
        className="rounded-xl border border-neutral-800 bg-neutral-900/60 p-5 space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-neutral-100">Tambah Stream Custom Command</h2>
          <span className="text-[11px] text-neutral-500">
            Variabel: <code>{'{user}'}</code>, <code>{'{channel}'}</code>, <code>{'{uptime}'}</code>, <code>{'{game}'}</code>, <code>{'{count}'}</code>
          </span>
        </div>

        {feedback && <div className="text-xs text-emerald-300">{feedback}</div>}

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <input
            type="text"
            required
            value={trigger}
            onChange={(e) => setTrigger(e.target.value)}
            placeholder="!specs"
            className="rounded-lg border border-neutral-800 bg-neutral-950 px-3 py-2 font-mono text-sm text-neutral-100"
          />
          <select
            value={permissionLevel}
            onChange={(e) => setPermissionLevel(e.target.value as StreamCommandPermission)}
            className="rounded-lg border border-neutral-800 bg-neutral-950 px-3 py-2 text-sm text-neutral-100"
          >
            <option value="everyone">Everyone</option>
            <option value="member">Member / Sub</option>
            <option value="vip">VIP</option>
            <option value="moderator">Moderator</option>
            <option value="broadcaster">Broadcaster</option>
          </select>
          <input
            type="number"
            min={3}
            max={3600}
            value={cooldownSeconds}
            onChange={(e) => setCooldownSeconds(Number(e.target.value))}
            placeholder="Cooldown (detik)"
            className="rounded-lg border border-neutral-800 bg-neutral-950 px-3 py-2 text-sm text-neutral-100"
          />
        </div>

        <input
          type="text"
          required
          maxLength={500}
          value={response}
          onChange={(e) => setResponse(e.target.value)}
          placeholder="Halo {user}, sedang main {game} (uptime {uptime})!"
          className="w-full rounded-lg border border-neutral-800 bg-neutral-950 px-3 py-2 text-sm text-neutral-100"
        />

        <div className="flex flex-wrap items-center justify-between gap-3">
          <label className="inline-flex items-center gap-2 text-xs text-neutral-300">
            <input
              type="checkbox"
              checked={onlyWhenLive}
              onChange={(e) => setOnlyWhenLive(e.target.checked)}
            />
            Hanya aktif saat stream sedang LIVE
          </label>
          <button
            type="submit"
            disabled={createMutation.isPending}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-4 py-2 text-xs font-semibold text-neutral-950 hover:bg-emerald-400"
          >
            <Plus className="h-3.5 w-3.5" />
            Tambah Command
          </button>
        </div>
      </form>

      <div className="divide-y divide-neutral-800 rounded-xl border border-neutral-800 bg-neutral-900/60">
        {(data?.commands ?? []).length === 0 ? (
          <div className="p-6 text-center text-xs text-neutral-500">
            Belum ada Stream Custom Command. Buat command seperti <code>!discord</code> atau <code>!specs</code> di atas.
          </div>
        ) : (
          (data?.commands ?? []).map((cmd) => (
            <div key={cmd.id} className="flex flex-col gap-2 p-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0 space-y-0.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-sm font-semibold text-emerald-400">{cmd.trigger}</span>
                  <span className="rounded bg-neutral-800 px-1.5 py-0.5 text-[10px] uppercase text-neutral-300">
                    {cmd.permissionLevel}
                  </span>
                  <span className="text-[11px] text-neutral-500">
                    CD {cmd.cooldownSeconds}s · {cmd.usageCount}x dipakai
                    {cmd.onlyWhenLive ? ' · Live Only' : ''}
                  </span>
                </div>
                <p className="text-xs text-neutral-300 break-words">{cmd.response}</p>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => toggleMutation.mutate({ id: cmd.id, enabled: !cmd.enabled })}
                  className={`rounded-lg border px-2.5 py-1 text-xs font-medium ${
                    cmd.enabled
                      ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                      : 'border-neutral-700 bg-neutral-800 text-neutral-400'
                  }`}
                >
                  {cmd.enabled ? 'Aktif' : 'Nonaktif'}
                </button>
                <button
                  type="button"
                  onClick={() => deleteMutation.mutate(cmd.id)}
                  className="rounded-lg border border-red-500/30 bg-red-500/10 p-1.5 text-red-300 hover:bg-red-500/20"
                  aria-label="Hapus stream command"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}

function StreamTimersTab() {
  const queryClient = useQueryClient();
  const { data } = useQuery({ queryKey: ['stream-timers'], queryFn: fetchStreamTimers });

  const [name, setName] = useState('');
  const [message, setMessage] = useState('');
  const [intervalSeconds, setIntervalSeconds] = useState(900);
  const [minChatLines, setMinChatLines] = useState(5);
  const [onlyWhenLive, setOnlyWhenLive] = useState(true);
  const [feedback, setFeedback] = useState<string | null>(null);

  const createMutation = useMutation({
    mutationFn: () =>
      createStreamTimer({
        name,
        message,
        intervalSeconds,
        minChatLines,
        onlyWhenLive,
        enabled: true,
      }),
    onSuccess: () => {
      setName('');
      setMessage('');
      setFeedback('Stream timer berhasil ditambahkan.');
      queryClient.invalidateQueries({ queryKey: ['stream-timers'] });
    },
    onError: (err) => setFeedback(err instanceof Error ? err.message : 'Gagal menambah timer.'),
  });

  const toggleMutation = useMutation({
    mutationFn: ({ id, enabled }: { id: number; enabled: boolean }) =>
      updateStreamTimer(id, { enabled }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['stream-timers'] }),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: number) => deleteStreamTimer(id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['stream-timers'] }),
  });

  return (
    <div className="space-y-5">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          setFeedback(null);
          createMutation.mutate();
        }}
        className="rounded-xl border border-neutral-800 bg-neutral-900/60 p-5 space-y-4"
      >
        <h2 className="text-sm font-semibold text-neutral-100">Tambah Stream Timer (Live Chat)</h2>
        {feedback && <div className="text-xs text-emerald-300">{feedback}</div>}

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <input
            type="text"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Promo Discord"
            className="rounded-lg border border-neutral-800 bg-neutral-950 px-3 py-2 text-sm text-neutral-100"
          />
          <input
            type="number"
            min={120}
            max={86400}
            value={intervalSeconds}
            onChange={(e) => setIntervalSeconds(Number(e.target.value))}
            placeholder="Interval (detik, min 120)"
            className="rounded-lg border border-neutral-800 bg-neutral-950 px-3 py-2 text-sm text-neutral-100"
          />
          <input
            type="number"
            min={0}
            max={500}
            value={minChatLines}
            onChange={(e) => setMinChatLines(Number(e.target.value))}
            placeholder="Min baris chat"
            className="rounded-lg border border-neutral-800 bg-neutral-950 px-3 py-2 text-sm text-neutral-100"
          />
        </div>

        <input
          type="text"
          required
          maxLength={500}
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          placeholder="Jangan lupa join Discord kami dan subscribe!"
          className="w-full rounded-lg border border-neutral-800 bg-neutral-950 px-3 py-2 text-sm text-neutral-100"
        />

        <div className="flex flex-wrap items-center justify-between gap-3">
          <label className="inline-flex items-center gap-2 text-xs text-neutral-300">
            <input
              type="checkbox"
              checked={onlyWhenLive}
              onChange={(e) => setOnlyWhenLive(e.target.checked)}
            />
            Hanya kirim saat stream sedang LIVE &amp; chat aktif
          </label>
          <button
            type="submit"
            disabled={createMutation.isPending}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-4 py-2 text-xs font-semibold text-neutral-950 hover:bg-emerald-400"
          >
            <Plus className="h-3.5 w-3.5" />
            Tambah Stream Timer
          </button>
        </div>
      </form>

      <div className="divide-y divide-neutral-800 rounded-xl border border-neutral-800 bg-neutral-900/60">
        {(data?.timers ?? []).length === 0 ? (
          <div className="p-6 text-center text-xs text-neutral-500">
            Belum ada Stream Timer. Tambahkan timer live chat di atas.
          </div>
        ) : (
          (data?.timers ?? []).map((t) => (
            <div key={t.id} className="flex flex-col gap-2 p-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0 space-y-0.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-semibold text-neutral-100">{t.name}</span>
                  <span className="text-[11px] text-neutral-500">
                    Tiap {Math.round(t.intervalSeconds / 60)}m · Min {t.minChatLines} chat
                    {t.onlyWhenLive ? ' · Live Only' : ''}
                  </span>
                </div>
                <p className="text-xs text-neutral-300 break-words">{t.message}</p>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => toggleMutation.mutate({ id: t.id, enabled: !t.enabled })}
                  className={`rounded-lg border px-2.5 py-1 text-xs font-medium ${
                    t.enabled
                      ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                      : 'border-neutral-700 bg-neutral-800 text-neutral-400'
                  }`}
                >
                  {t.enabled ? 'Aktif' : 'Nonaktif'}
                </button>
                <button
                  type="button"
                  onClick={() => deleteMutation.mutate(t.id)}
                  className="rounded-lg border border-red-500/30 bg-red-500/10 p-1.5 text-red-300 hover:bg-red-500/20"
                  aria-label="Hapus stream timer"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}

function StreamSimulatorTab() {
  const [authorName, setAuthorName] = useState('ViewerDemo');
  const [authorRole, setAuthorRole] = useState<StreamCommandPermission>('everyone');
  const [message, setMessage] = useState('');
  const [lastResult, setLastResult] = useState<StreamSimulateResponse | null>(null);

  const simMutation = useMutation({
    mutationFn: () => simulateStreamChat({ authorName, authorRole, message }),
    onSuccess: (res) => {
      setLastResult(res);
      setMessage('');
    },
  });

  return (
    <div className="rounded-xl border border-neutral-800 bg-neutral-900/60 p-5 space-y-4">
      <div>
        <h2 className="text-sm font-semibold text-neutral-100">Localhost Live Chat Simulator</h2>
        <p className="mt-0.5 text-xs text-neutral-400">
          Uji aturan Stream Moderation, Stream Custom Commands, dan Stream Timers secara langsung tanpa perlu live sungguhan.
        </p>
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (message.trim()) simMutation.mutate();
        }}
        className="grid grid-cols-1 gap-3 sm:grid-cols-4"
      >
        <input
          type="text"
          value={authorName}
          onChange={(e) => setAuthorName(e.target.value)}
          placeholder="Nama viewer"
          className="rounded-lg border border-neutral-800 bg-neutral-950 px-3 py-2 text-sm text-neutral-100"
        />
        <select
          value={authorRole}
          onChange={(e) => setAuthorRole(e.target.value as StreamCommandPermission)}
          className="rounded-lg border border-neutral-800 bg-neutral-950 px-3 py-2 text-sm text-neutral-100"
        >
          <option value="everyone">Everyone</option>
          <option value="member">Member</option>
          <option value="vip">VIP</option>
          <option value="moderator">Moderator</option>
          <option value="broadcaster">Broadcaster</option>
        </select>
        <input
          type="text"
          required
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          placeholder="Ketik pesan chat atau !command..."
          className="rounded-lg border border-neutral-800 bg-neutral-950 px-3 py-2 text-sm text-neutral-100 sm:col-span-2"
        />
        <button
          type="submit"
          disabled={simMutation.isPending}
          className="inline-flex items-center justify-center gap-2 rounded-lg bg-emerald-500 px-4 py-2 text-xs font-semibold text-neutral-950 hover:bg-emerald-400 sm:col-span-4"
        >
          <Play className="h-3.5 w-3.5" />
          {simMutation.isPending ? 'Memproses...' : 'Kirim Simulasi Chat'}
        </button>
      </form>

      {lastResult && (
        <div className="rounded-xl border border-neutral-800 bg-neutral-950 p-4 space-y-2 text-xs">
          <div className="flex flex-wrap items-center gap-2 text-neutral-400">
            <span>Platform: <strong className="uppercase text-neutral-200">{lastResult.platform}</strong></span>
            <span>·</span>
            <span>Status: <strong className={lastResult.profileIsLive ? 'text-red-400' : 'text-neutral-300'}>{lastResult.profileIsLive ? 'LIVE' : 'OFFLINE'}</strong></span>
            <span>·</span>
            <span>Chat lines counter: <strong className="text-neutral-200">{lastResult.chatLinesCounter}</strong></span>
          </div>

          {lastResult.moderation.blocked ? (
            <div className="flex items-center gap-2 text-red-300">
              <ShieldAlert className="h-4 w-4 shrink-0" />
              <span>
                <strong>Diblokir ({lastResult.moderation.rule}):</strong> {lastResult.moderation.reason}
              </span>
            </div>
          ) : (
            <div className="flex items-center gap-2 text-emerald-400">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>Lolos moderasi chat.</span>
            </div>
          )}

          {lastResult.commandReply && (
            <div className="rounded-lg border border-emerald-500/25 bg-emerald-500/10 px-3 py-2 text-emerald-200">
              <strong>Bot Command Reply:</strong> {lastResult.commandReply}
            </div>
          )}

          {lastResult.triggeredTimers.map((t) => (
            <div
              key={t.timerId}
              className="rounded-lg border border-sky-500/25 bg-sky-500/10 px-3 py-2 text-sky-200"
            >
              <strong>Stream Timer ({t.name}):</strong> {t.message}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
