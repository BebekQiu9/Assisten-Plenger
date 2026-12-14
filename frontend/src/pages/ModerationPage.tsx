import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Search, Shield, ShieldAlert, Trash2 } from 'lucide-react';
import {
  createModerationRule,
  deleteModerationCase,
  deleteModerationRule,
  fetchAfkUsers,
  fetchModerationCases,
  fetchModerationRules,
  updateModerationRule,
  type ModerationCaseAction,
  type ModerationRuleConfig,
  type ModerationRuleItem,
  type ModerationRuleType,
  type ServerItem,
} from '../lib/api';
import { ServerGate } from '../components/ServerGate';

const RULE_LABELS: Record<ModerationRuleType, string> = {
  anti_spam: 'Anti-Spam',
  link_filter: 'Link Filter',
  blocked_words: 'Blocked Words',
  caps_filter: 'Caps Filter',
  flood_protection: 'Flood Protection',
};

const CASE_ACTION_STYLE: Record<ModerationCaseAction, string> = {
  warn: 'border-amber-500/30 bg-amber-500/10 text-amber-300',
  timeout: 'border-orange-500/30 bg-orange-500/10 text-orange-300',
  kick: 'border-rose-500/30 bg-rose-500/10 text-rose-300',
  ban: 'border-red-500/40 bg-red-500/15 text-red-300',
  purge: 'border-sky-500/30 bg-sky-500/10 text-sky-300',
};

export function ModerationPage() {
  return (
    <ServerGate
      title="Moderation"
      description="Kelola aturan Auto-Moderation, perintah moderasi (!warn, !timeout, !kick, !ban, !purge), riwayat kasus, dan status AFK."
    >
      {(server) => <ModerationInner server={server} />}
    </ServerGate>
  );
}

function ModerationInner({ server }: { server: ServerItem }) {
  const queryClient = useQueryClient();
  const [activeTab, setActiveTab] = useState<'rules' | 'cases'>('rules');
  const [ruleType, setRuleType] = useState<ModerationRuleType>('blocked_words');
  const [action, setAction] = useState<'warn' | 'delete' | 'timeout'>('delete');
  const [timeoutSeconds, setTimeoutSeconds] = useState(300);
  const [maxMessages, setMaxMessages] = useState(5);
  const [windowSeconds, setWindowSeconds] = useState(10);
  const [maxCapsPercent, setMaxCapsPercent] = useState(75);
  const [blockedWordsRaw, setBlockedWordsRaw] = useState('');
  const [allowedDomainsRaw, setAllowedDomainsRaw] = useState('');
  const [notes, setNotes] = useState('');
  const [enabled, setEnabled] = useState(true);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  // Case History filter state
  const [caseActionFilter, setCaseActionFilter] = useState<string>('');
  const [caseSearch, setCaseSearch] = useState('');
  const [casePage, setCasePage] = useState(1);

  const canWrite = ['owner', 'administrator', 'moderator'].includes(server.role);
  const isAdmin = server.role === 'owner' || server.role === 'administrator';

  const { data, isLoading, isError, error } = useQuery({
    queryKey: ['moderation', server.id],
    queryFn: () => fetchModerationRules(server.id),
  });

  const {
    data: casesData,
    isLoading: casesLoading,
    isError: casesError,
    error: casesErrObj,
  } = useQuery({
    queryKey: ['moderation-cases', server.id, caseActionFilter, caseSearch, casePage],
    queryFn: () =>
      fetchModerationCases(server.id, {
        action: (caseActionFilter as ModerationCaseAction) || undefined,
        search: caseSearch.trim() || undefined,
        page: casePage,
        limit: 15,
      }),
    enabled: activeTab === 'cases',
  });

  const { data: afkData } = useQuery({
    queryKey: ['afk-users', server.id],
    queryFn: () => fetchAfkUsers(server.id),
    enabled: activeTab === 'cases',
  });

  const createMutation = useMutation({
    mutationFn: () => {
      const configuration: ModerationRuleConfig = {
        action,
        ...(action === 'timeout' ? { timeoutSeconds } : {}),
        ...(notes.trim() ? { notes: notes.trim() } : {}),
      };

      if (ruleType === 'anti_spam' || ruleType === 'flood_protection') {
        configuration.maxMessages = maxMessages;
        configuration.windowSeconds = windowSeconds;
      } else if (ruleType === 'caps_filter') {
        configuration.maxCapsPercent = maxCapsPercent;
        configuration.minMessageLength = 10;
      } else if (ruleType === 'blocked_words') {
        configuration.blockedWords = blockedWordsRaw
          .split(',')
          .map((w) => w.trim())
          .filter(Boolean);
      } else if (ruleType === 'link_filter') {
        configuration.allowedDomains = allowedDomainsRaw
          .split(',')
          .map((d) => d.trim())
          .filter(Boolean);
      }

      return createModerationRule(server.id, {
        platform: 'discord',
        ruleType,
        configuration,
        enabled,
      });
    },
    onSuccess: () => {
      setFeedback({ type: 'success', message: 'Aturan moderasi berhasil ditambahkan.' });
      setBlockedWordsRaw('');
      setAllowedDomainsRaw('');
      setNotes('');
      queryClient.invalidateQueries({ queryKey: ['moderation', server.id] });
    },
    onError: (err) =>
      setFeedback({ type: 'error', message: err instanceof Error ? err.message : 'Gagal menyimpan aturan moderasi.' }),
  });

  const toggleMutation = useMutation({
    mutationFn: (rule: ModerationRuleItem) =>
      updateModerationRule(server.id, rule.id, { enabled: !rule.enabled }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['moderation', server.id] }),
  });

  const deleteMutation = useMutation({
    mutationFn: (ruleId: number) => deleteModerationRule(server.id, ruleId),
    onSuccess: () => {
      setFeedback({ type: 'success', message: 'Aturan moderasi berhasil dihapus.' });
      queryClient.invalidateQueries({ queryKey: ['moderation', server.id] });
    },
  });

  const deleteCaseMutation = useMutation({
    mutationFn: (caseId: number) => deleteModerationCase(server.id, caseId),
    onSuccess: () => {
      setFeedback({ type: 'success', message: 'Riwayat kasus moderasi berhasil dihapus.' });
      queryClient.invalidateQueries({ queryKey: ['moderation-cases', server.id] });
    },
    onError: (err) =>
      setFeedback({ type: 'error', message: err instanceof Error ? err.message : 'Gagal menghapus kasus.' }),
  });

  const rules = data?.rules ?? [];
  const capabilities = data?.capabilityMatrix ?? [];
  const cases = casesData?.cases ?? [];
  const pagination = casesData?.pagination;
  const afkUsers = afkData?.afkUsers ?? [];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-neutral-100">Moderation</h1>
          <p className="mt-1 text-sm text-neutral-400">
            Server aktif: <span className="font-medium text-neutral-200">{server.name}</span> • Semua aksi moderasi diverifikasi hirarki role dan dicatat di Activity Logs.
          </p>
        </div>

        <div className="inline-flex rounded-lg border border-neutral-800 bg-neutral-900 p-1 text-xs">
          <button
            type="button"
            onClick={() => setActiveTab('rules')}
            className={`rounded-md px-3 py-1.5 font-medium transition-colors ${
              activeTab === 'rules'
                ? 'bg-emerald-500/15 text-emerald-400'
                : 'text-neutral-400 hover:text-neutral-200'
            }`}
          >
            Auto-Mod Rules ({rules.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('cases')}
            className={`rounded-md px-3 py-1.5 font-medium transition-colors ${
              activeTab === 'cases'
                ? 'bg-emerald-500/15 text-emerald-400'
                : 'text-neutral-400 hover:text-neutral-200'
            }`}
          >
            Case History &amp; Commands
          </button>
        </div>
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

      {activeTab === 'rules' ? (
        <>
          {canWrite ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                setFeedback(null);
                createMutation.mutate();
              }}
              className="rounded-xl border border-neutral-800 bg-neutral-900/60 p-5 space-y-4"
            >
              <h2 className="text-sm font-semibold text-neutral-100">Tambah Aturan Auto-Moderation (Discord)</h2>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div>
                  <label className="block text-xs font-medium text-neutral-300 mb-1">Jenis Aturan</label>
                  <select
                    value={ruleType}
                    onChange={(e) => setRuleType(e.target.value as ModerationRuleType)}
                    className="w-full rounded-lg border border-neutral-800 bg-neutral-950 px-3 py-2 text-sm text-neutral-100 focus:border-emerald-500 focus:outline-none"
                  >
                    {(Object.keys(RULE_LABELS) as ModerationRuleType[]).map((key) => (
                      <option key={key} value={key}>
                        {RULE_LABELS[key]}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-neutral-300 mb-1">Aksi Pelanggaran</label>
                  <select
                    value={action}
                    onChange={(e) => setAction(e.target.value as 'warn' | 'delete' | 'timeout')}
                    className="w-full rounded-lg border border-neutral-800 bg-neutral-950 px-3 py-2 text-sm text-neutral-100 focus:border-emerald-500 focus:outline-none"
                  >
                    <option value="warn">Warn (Peringatan)</option>
                    <option value="delete">Delete Message</option>
                    <option value="timeout">Timeout User</option>
                  </select>
                </div>

                {action === 'timeout' && (
                  <div>
                    <label className="block text-xs font-medium text-neutral-300 mb-1">Durasi Timeout (detik)</label>
                    <input
                      type="number"
                      min={10}
                      max={86400}
                      value={timeoutSeconds}
                      onChange={(e) => setTimeoutSeconds(Number(e.target.value))}
                      className="w-full rounded-lg border border-neutral-800 bg-neutral-950 px-3 py-2 text-sm text-neutral-100 focus:border-emerald-500 focus:outline-none"
                    />
                  </div>
                )}
              </div>

              {(ruleType === 'anti_spam' || ruleType === 'flood_protection') && (
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label className="block text-xs font-medium text-neutral-300 mb-1">Maksimal Pesan</label>
                    <input
                      type="number"
                      min={2}
                      max={50}
                      value={maxMessages}
                      onChange={(e) => setMaxMessages(Number(e.target.value))}
                      className="w-full rounded-lg border border-neutral-800 bg-neutral-950 px-3 py-2 text-sm text-neutral-100"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-neutral-300 mb-1">Rentang Waktu (detik)</label>
                    <input
                      type="number"
                      min={2}
                      max={120}
                      value={windowSeconds}
                      onChange={(e) => setWindowSeconds(Number(e.target.value))}
                      className="w-full rounded-lg border border-neutral-800 bg-neutral-950 px-3 py-2 text-sm text-neutral-100"
                    />
                  </div>
                </div>
              )}

              {ruleType === 'caps_filter' && (
                <div>
                  <label className="block text-xs font-medium text-neutral-300 mb-1">Batas Persentase Huruf Kapital (%)</label>
                  <input
                    type="number"
                    min={50}
                    max={100}
                    value={maxCapsPercent}
                    onChange={(e) => setMaxCapsPercent(Number(e.target.value))}
                    className="w-full max-w-xs rounded-lg border border-neutral-800 bg-neutral-950 px-3 py-2 text-sm text-neutral-100"
                  />
                </div>
              )}

              {ruleType === 'blocked_words' && (
                <div>
                  <label className="block text-xs font-medium text-neutral-300 mb-1">
                    Kata Terlarang (pisahkan dengan koma)
                  </label>
                  <input
                    type="text"
                    value={blockedWordsRaw}
                    onChange={(e) => setBlockedWordsRaw(e.target.value)}
                    placeholder="scam, judol, phishing"
                    className="w-full rounded-lg border border-neutral-800 bg-neutral-950 px-3 py-2 text-sm text-neutral-100"
                  />
                </div>
              )}

              {ruleType === 'link_filter' && (
                <div>
                  <label className="block text-xs font-medium text-neutral-300 mb-1">
                    Domain Diizinkan / Whitelist (pisahkan dengan koma, opsional)
                  </label>
                  <input
                    type="text"
                    value={allowedDomainsRaw}
                    onChange={(e) => setAllowedDomainsRaw(e.target.value)}
                    placeholder="youtube.com, twitch.tv, blankboyz.xyz"
                    className="w-full rounded-lg border border-neutral-800 bg-neutral-950 px-3 py-2 text-sm text-neutral-100"
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-neutral-300 mb-1">Catatan Aturan (opsional)</label>
                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Contoh: Filter spam link phishing di channel umum"
                  className="w-full rounded-lg border border-neutral-800 bg-neutral-950 px-3 py-2 text-sm text-neutral-100"
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3">
                <label className="inline-flex items-center gap-2 text-xs text-neutral-300">
                  <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
                  Aktifkan aturan ini
                </label>
                <button
                  type="submit"
                  disabled={createMutation.isPending}
                  className="inline-flex items-center gap-2 rounded-lg bg-emerald-500 px-4 py-2 text-sm font-semibold text-neutral-950 hover:bg-emerald-400 disabled:opacity-50"
                >
                  <Plus className="h-4 w-4" />
                  {createMutation.isPending ? 'Menyimpan...' : 'Simpan Aturan'}
                </button>
              </div>
            </form>
          ) : (
            <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-xs text-amber-200">
              Role Anda ({server.role}) hanya memiliki akses baca. Hanya Owner, Administrator, atau Moderator yang dapat mengubah aturan moderasi.
            </div>
          )}

          {isError && (
            <div className="flex items-center gap-2 rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-200">
              <ShieldAlert className="h-4 w-4 shrink-0" />
              {error instanceof Error ? error.message : 'Gagal memuat aturan moderasi.'}
            </div>
          )}

          {isLoading ? (
            <div className="rounded-xl border border-neutral-800 bg-neutral-900/60 p-8 text-center text-sm text-neutral-400">
              Memuat aturan moderasi...
            </div>
          ) : rules.length === 0 ? (
            <div className="rounded-xl border border-dashed border-neutral-800 bg-neutral-900/40 p-8 text-center">
              <Shield className="mx-auto h-8 w-8 text-neutral-600" />
              <p className="mt-3 text-sm text-neutral-300">Belum ada aturan moderasi yang dikonfigurasi.</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {rules.map((rule) => (
                <div key={rule.id} className="rounded-xl border border-neutral-800 bg-neutral-900/60 p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-sm text-neutral-100">
                        {RULE_LABELS[rule.ruleType] ?? rule.ruleType}
                      </span>
                      <span className="rounded bg-neutral-800 px-2 py-0.5 text-[11px] uppercase text-neutral-400">
                        {rule.platform}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={!canWrite || toggleMutation.isPending}
                        onClick={() => toggleMutation.mutate(rule)}
                        className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${
                          rule.enabled
                            ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-400'
                            : 'border-neutral-700 bg-neutral-800 text-neutral-400'
                        }`}
                      >
                        {rule.enabled ? 'Aktif' : 'Nonaktif'}
                      </button>
                      {canWrite && (
                        <button
                          type="button"
                          onClick={() => deleteMutation.mutate(rule.id)}
                          className="rounded p-1 text-neutral-400 hover:bg-red-500/15 hover:text-red-400"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                  <pre className="overflow-x-auto rounded-lg bg-neutral-950 p-2.5 font-mono text-[11px] text-neutral-300">
                    {JSON.stringify(rule.configuration, null, 2)}
                  </pre>
                </div>
              ))}
            </div>
          )}

          {capabilities.length > 0 && (
            <div className="rounded-xl border border-neutral-800 bg-neutral-900/60 p-5 space-y-3">
              <h3 className="text-sm font-semibold text-neutral-100">Matriks Kemampuan Moderasi per Platform (PRD 5.14)</h3>
              <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                {capabilities.map((cap) => (
                  <div key={cap.platform} className="rounded-lg border border-neutral-800 bg-neutral-950/70 p-3.5 space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold uppercase text-neutral-200">{cap.platform}</span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
                          cap.status === 'supported'
                            ? 'bg-emerald-500/15 text-emerald-400'
                            : 'bg-amber-500/15 text-amber-400'
                        }`}
                      >
                        {cap.status === 'supported' ? 'Aktif' : 'Phase 4'}
                      </span>
                    </div>
                    <p className="text-xs text-neutral-400">{cap.note}</p>
                  </div>
                ))}
              </div>
            </div>
          )}
        </>
      ) : (
        <div className="space-y-6">
          {/* Built-in Moderation & AFK Commands Cheat-Sheet */}
          <div className="rounded-xl border border-neutral-800 bg-neutral-900/60 p-5 space-y-3">
            <h2 className="text-sm font-semibold text-neutral-100">Perintah Moderasi &amp; Utilitas Discord (Aktif di Chat)</h2>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3 text-xs">
              <div className="rounded-lg border border-neutral-800 bg-neutral-950 p-3">
                <code className="text-emerald-400">!warn @user [alasan]</code>
                <p className="mt-1 text-neutral-400">Catat peringatan ke DB, kirim DM best-effort, &amp; buat Case #.</p>
              </div>
              <div className="rounded-lg border border-neutral-800 bg-neutral-950 p-3">
                <code className="text-emerald-400">!timeout @user &lt;10m/1h/1d&gt; [alasan]</code>
                <p className="mt-1 text-neutral-400">Timeout member hingga maksimal 28 hari dengan cek hirarki role.</p>
              </div>
              <div className="rounded-lg border border-neutral-800 bg-neutral-950 p-3">
                <code className="text-emerald-400">!kick @user [alasan]</code>
                <p className="mt-1 text-neutral-400">Keluarkan member dengan validasi izin &amp; hirarki role.</p>
              </div>
              <div className="rounded-lg border border-neutral-800 bg-neutral-950 p-3">
                <code className="text-emerald-400">!ban @user [alasan]</code>
                <p className="mt-1 text-neutral-400">Ban permanen member dengan validasi izin &amp; hirarki role.</p>
              </div>
              <div className="rounded-lg border border-neutral-800 bg-neutral-950 p-3">
                <code className="text-emerald-400">!purge &lt;1-100&gt;</code>
                <p className="mt-1 text-neutral-400">Hapus pesan massal (otomatis melewati pesan &gt;14 hari).</p>
              </div>
              <div className="rounded-lg border border-neutral-800 bg-neutral-950 p-3">
                <code className="text-emerald-400">!afk [alasan]</code>
                <p className="mt-1 text-neutral-400">Set status AFK; bot otomatis memberitahu saat di-mention/reply.</p>
              </div>
            </div>
          </div>

          {/* Filter & Search Cases */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="relative sm:col-span-2">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-neutral-500" />
              <input
                type="text"
                value={caseSearch}
                onChange={(e) => {
                  setCaseSearch(e.target.value);
                  setCasePage(1);
                }}
                placeholder="Cari target, moderator, atau alasan kasus..."
                className="w-full rounded-lg border border-neutral-800 bg-neutral-900 py-2 pl-9 pr-3 text-sm text-neutral-100"
              />
            </div>
            <select
              value={caseActionFilter}
              onChange={(e) => {
                setCaseActionFilter(e.target.value);
                setCasePage(1);
              }}
              className="rounded-lg border border-neutral-800 bg-neutral-900 px-3 py-2 text-sm text-neutral-100"
            >
              <option value="">Semua Aksi</option>
              <option value="warn">Warn</option>
              <option value="timeout">Timeout</option>
              <option value="kick">Kick</option>
              <option value="ban">Ban</option>
              <option value="purge">Purge</option>
            </select>
          </div>

          {casesError && (
            <div className="flex items-center gap-2 rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-200">
              <ShieldAlert className="h-4 w-4 shrink-0" />
              {casesErrObj instanceof Error ? casesErrObj.message : 'Gagal memuat riwayat kasus.'}
            </div>
          )}

          {casesLoading ? (
            <div className="rounded-xl border border-neutral-800 bg-neutral-900/60 p-8 text-center text-sm text-neutral-400">
              Memuat riwayat kasus moderasi...
            </div>
          ) : cases.length === 0 ? (
            <div className="rounded-xl border border-dashed border-neutral-800 bg-neutral-900/40 p-8 text-center text-sm text-neutral-400">
              Belum ada kasus moderasi yang tercatat pada server ini.
            </div>
          ) : (
            <div className="overflow-hidden rounded-xl border border-neutral-800 bg-neutral-900/60">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-neutral-800 bg-neutral-950/70 text-xs uppercase text-neutral-400">
                    <tr>
                      <th className="px-4 py-3">Case</th>
                      <th className="px-4 py-3">Aksi</th>
                      <th className="px-4 py-3">Target</th>
                      <th className="px-4 py-3">Moderator</th>
                      <th className="px-4 py-3">Alasan / Detail</th>
                      <th className="px-4 py-3">Waktu</th>
                      {isAdmin && <th className="px-4 py-3 text-right">Hapus</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-neutral-800/80">
                    {cases.map((c) => (
                      <tr key={c.id} className="hover:bg-neutral-900/80">
                        <td className="px-4 py-3 font-mono text-xs text-neutral-300">#{c.caseNumber}</td>
                        <td className="px-4 py-3">
                          <span
                            className={`rounded-full border px-2 py-0.5 text-[11px] font-medium uppercase ${CASE_ACTION_STYLE[c.action]}`}
                          >
                            {c.action}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-xs text-neutral-200">
                          {c.targetUsername ? (
                            <>
                              <div>{c.targetUsername}</div>
                              <div className="font-mono text-[10px] text-neutral-500">{c.targetDiscordId}</div>
                            </>
                          ) : (
                            <span className="text-neutral-500">Channel {c.channelId}</span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-xs text-neutral-300">@{c.moderatorUsername}</td>
                        <td className="max-w-xs truncate px-4 py-3 text-xs text-neutral-400">
                          {c.reason || '—'}
                          {c.durationSeconds ? ` (${c.durationSeconds}s)` : ''}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-xs text-neutral-500">
                          {new Date(c.createdAt).toLocaleString('id-ID')}
                        </td>
                        {isAdmin && (
                          <td className="px-4 py-3 text-right">
                            <button
                              type="button"
                              onClick={() => deleteCaseMutation.mutate(c.id)}
                              className="rounded p-1.5 text-neutral-400 hover:bg-red-500/15 hover:text-red-400"
                              title="Hapus kasus"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {pagination && pagination.totalPages > 1 && (
                <div className="flex items-center justify-between border-t border-neutral-800 px-4 py-3 text-xs text-neutral-400">
                  <span>
                    Halaman {pagination.page} dari {pagination.totalPages} ({pagination.total} kasus)
                  </span>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={casePage <= 1}
                      onClick={() => setCasePage((p) => Math.max(1, p - 1))}
                      className="rounded border border-neutral-700 px-2.5 py-1 hover:bg-neutral-800 disabled:opacity-40"
                    >
                      Sebelumnya
                    </button>
                    <button
                      type="button"
                      disabled={casePage >= pagination.totalPages}
                      onClick={() => setCasePage((p) => p + 1)}
                      className="rounded border border-neutral-700 px-2.5 py-1 hover:bg-neutral-800 disabled:opacity-40"
                    >
                      Berikutnya
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Active AFK Users */}
          <div className="rounded-xl border border-neutral-800 bg-neutral-900/60 p-5 space-y-2.5">
            <h3 className="text-sm font-semibold text-neutral-100">
              Member Sedang AFK ({afkUsers.length})
            </h3>
            {afkUsers.length === 0 ? (
              <p className="text-xs text-neutral-500">Tidak ada member yang sedang berstatus AFK di server ini.</p>
            ) : (
              <div className="divide-y divide-neutral-800">
                {afkUsers.map((u) => (
                  <div key={u.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-xs">
                    <div>
                      <span className="font-medium text-neutral-200">@{u.username}</span>{' '}
                      <span className="text-neutral-400">— {u.reason}</span>
                    </div>
                    <span className="text-neutral-500">Sejak {new Date(u.setAt).toLocaleString('id-ID')}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
