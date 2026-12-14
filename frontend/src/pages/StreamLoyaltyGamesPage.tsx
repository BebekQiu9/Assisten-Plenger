import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Coins, Dices, Play, Save, Trophy } from 'lucide-react';
import {
  adjustStreamLoyalty,
  fetchStreamLoyalty,
  fetchStreamMinigames,
  playStreamMinigame,
  updateStreamLoyalty,
  updateStreamMinigame,
  type StreamLoyaltyConfig,
  type StreamMinigameItem,
} from '../lib/api';

export function StreamLoyaltyGamesPage() {
  const [tab, setTab] = useState<'loyalty' | 'minigames'>('loyalty');

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-neutral-100">Loyalty &amp; Mini-Games</h1>
        <p className="mt-1 text-sm text-neutral-400">
          Sistem poin penonton live stream, leaderboard, serta mini-game interaktif chat (Roulette, Duel, Slots, Heist).
        </p>
      </div>

      <div className="flex gap-2 border-b border-neutral-800 pb-3">
        <button
          type="button"
          onClick={() => setTab('loyalty')}
          className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-medium ${
            tab === 'loyalty'
              ? 'bg-emerald-500 text-neutral-950'
              : 'border border-neutral-800 bg-neutral-900 text-neutral-300 hover:bg-neutral-800'
          }`}
        >
          <Coins className="h-3.5 w-3.5" />
          Loyalty &amp; Leaderboard
        </button>
        <button
          type="button"
          onClick={() => setTab('minigames')}
          className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-medium ${
            tab === 'minigames'
              ? 'bg-emerald-500 text-neutral-950'
              : 'border border-neutral-800 bg-neutral-900 text-neutral-300 hover:bg-neutral-800'
          }`}
        >
          <Dices className="h-3.5 w-3.5" />
          Mini-Games
        </button>
      </div>

      {tab === 'loyalty' ? <LoyaltyTab /> : <MinigamesTab />}
    </div>
  );
}

function LoyaltyTab() {
  const queryClient = useQueryClient();
  const { data } = useQuery({ queryKey: ['stream-loyalty'], queryFn: fetchStreamLoyalty });

  const [cfg, setCfg] = useState<StreamLoyaltyConfig>({
    enabled: true,
    currencyName: 'PlengerCoins',
    pointsPerMinute: 10,
    pointsPerChat: 5,
    subMultiplier: 2,
  });
  const [viewerName, setViewerName] = useState('');
  const [delta, setDelta] = useState(100);
  const [note, setNote] = useState<string | null>(null);

  useEffect(() => {
    if (data?.config) setCfg(data.config);
  }, [data]);

  const saveMutation = useMutation({
    mutationFn: () => updateStreamLoyalty(cfg),
    onSuccess: () => {
      setNote('Pengaturan Loyalty disimpan.');
      queryClient.invalidateQueries({ queryKey: ['stream-loyalty'] });
    },
  });

  const adjustMutation = useMutation({
    mutationFn: () => adjustStreamLoyalty({ viewerName, delta }),
    onSuccess: (res) => {
      setViewerName('');
      setNote(`Saldo ${res.viewerName} sekarang: ${res.points} ${cfg.currencyName}.`);
      queryClient.invalidateQueries({ queryKey: ['stream-loyalty'] });
    },
  });

  return (
    <div className="space-y-6">
      {note && (
        <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-xs text-emerald-300">
          {note}
        </div>
      )}

      <form
        onSubmit={(e) => {
          e.preventDefault();
          saveMutation.mutate();
        }}
        className="rounded-xl border border-neutral-800 bg-neutral-900/60 p-5 space-y-4"
      >
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-neutral-100">Pengaturan Mata Uang Loyalty</h2>
          <label className="inline-flex items-center gap-2 text-xs text-neutral-300">
            <input
              type="checkbox"
              checked={cfg.enabled}
              onChange={(e) => setCfg({ ...cfg, enabled: e.target.checked })}
            />
            Aktif
          </label>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
          <label className="space-y-1 text-xs text-neutral-400">
            <span>Nama Poin</span>
            <input
              type="text"
              value={cfg.currencyName}
              onChange={(e) => setCfg({ ...cfg, currencyName: e.target.value })}
              className="w-full rounded-lg border border-neutral-800 bg-neutral-950 px-3 py-2 text-sm text-neutral-100"
            />
          </label>
          <label className="space-y-1 text-xs text-neutral-400">
            <span>Poin / Menit</span>
            <input
              type="number"
              min={0}
              value={cfg.pointsPerMinute}
              onChange={(e) => setCfg({ ...cfg, pointsPerMinute: Number(e.target.value) })}
              className="w-full rounded-lg border border-neutral-800 bg-neutral-950 px-3 py-2 text-sm text-neutral-100"
            />
          </label>
          <label className="space-y-1 text-xs text-neutral-400">
            <span>Poin / Chat</span>
            <input
              type="number"
              min={0}
              value={cfg.pointsPerChat}
              onChange={(e) => setCfg({ ...cfg, pointsPerChat: Number(e.target.value) })}
              className="w-full rounded-lg border border-neutral-800 bg-neutral-950 px-3 py-2 text-sm text-neutral-100"
            />
          </label>
          <label className="space-y-1 text-xs text-neutral-400">
            <span>Sub Multiplier</span>
            <input
              type="number"
              min={1}
              max={10}
              value={cfg.subMultiplier}
              onChange={(e) => setCfg({ ...cfg, subMultiplier: Number(e.target.value) })}
              className="w-full rounded-lg border border-neutral-800 bg-neutral-950 px-3 py-2 text-sm text-neutral-100"
            />
          </label>
        </div>

        <button
          type="submit"
          className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-4 py-2 text-xs font-semibold text-neutral-950 hover:bg-emerald-400"
        >
          <Save className="h-3.5 w-3.5" />
          Simpan Loyalty
        </button>
      </form>

      {/* Adjust Points & Leaderboard */}
      <div className="rounded-xl border border-neutral-800 bg-neutral-900/60 p-5 space-y-4">
        <div className="flex items-center gap-2 text-sm font-semibold text-neutral-100">
          <Trophy className="h-4 w-4 text-amber-400" />
          Leaderboard &amp; Penyesuaian Poin Viewer
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (viewerName.trim()) adjustMutation.mutate();
          }}
          className="flex flex-wrap gap-2"
        >
          <input
            type="text"
            required
            value={viewerName}
            onChange={(e) => setViewerName(e.target.value)}
            placeholder="Username viewer"
            className="flex-1 min-w-[160px] rounded-lg border border-neutral-800 bg-neutral-950 px-3 py-2 text-xs text-neutral-100"
          />
          <input
            type="number"
            value={delta}
            onChange={(e) => setDelta(Number(e.target.value))}
            className="w-28 rounded-lg border border-neutral-800 bg-neutral-950 px-3 py-2 text-xs text-neutral-100"
          />
          <button
            type="submit"
            className="rounded-lg bg-emerald-500 px-3.5 py-2 text-xs font-semibold text-neutral-950 hover:bg-emerald-400"
          >
            Tambah / Kurangi Poin
          </button>
        </form>

        <div className="divide-y divide-neutral-800 rounded-lg border border-neutral-800 bg-neutral-950/60">
          {(data?.leaderboard ?? []).length === 0 ? (
            <div className="p-5 text-center text-xs text-neutral-500">Belum ada data poin viewer.</div>
          ) : (
            (data?.leaderboard ?? []).map((entry, idx) => (
              <div key={entry.viewerName} className="flex items-center justify-between px-4 py-2.5 text-xs">
                <div className="flex items-center gap-2.5">
                  <span className="font-mono text-neutral-500">#{idx + 1}</span>
                  <span className="font-semibold text-neutral-100">{entry.viewerName}</span>
                </div>
                <span className="font-mono font-semibold text-emerald-400">
                  {entry.points.toLocaleString('id-ID')} {cfg.currencyName}
                </span>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}

function MinigamesTab() {
  const queryClient = useQueryClient();
  const { data } = useQuery({ queryKey: ['stream-minigames'], queryFn: fetchStreamMinigames });
  const [playResult, setPlayResult] = useState<string | null>(null);

  const toggleMutation = useMutation({
    mutationFn: ({ gameKey, enabled }: { gameKey: StreamMinigameItem['gameKey']; enabled: boolean }) =>
      updateStreamMinigame(gameKey, { enabled }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['stream-minigames'] }),
  });

  const playMutation = useMutation({
    mutationFn: (gameKey: StreamMinigameItem['gameKey']) =>
      playStreamMinigame({ gameKey, viewerName: 'ViewerDemo', bet: 50 }),
    onSuccess: (res) => {
      setPlayResult(
        `ViewerDemo ${res.won ? 'MENANG' : 'KALAH'} (${res.delta >= 0 ? '+' : ''}${res.delta} poin). Saldo baru: ${res.newBalance}.`
      );
      queryClient.invalidateQueries({ queryKey: ['stream-loyalty'] });
    },
  });

  return (
    <div className="space-y-4">
      {playResult && (
        <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-xs text-emerald-300">
          {playResult}
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {(data?.minigames ?? []).map((g) => (
          <div key={g.gameKey} className="rounded-xl border border-neutral-800 bg-neutral-900/60 p-5 space-y-3">
            <div className="flex items-start justify-between">
              <div>
                <h3 className="text-sm font-semibold text-neutral-100">{g.name}</h3>
                <p className="mt-0.5 text-xs text-neutral-400">{g.description}</p>
              </div>
              <input
                type="checkbox"
                checked={g.enabled}
                onChange={(e) => toggleMutation.mutate({ gameKey: g.gameKey, enabled: e.target.checked })}
              />
            </div>

            <div className="flex items-center justify-between border-t border-neutral-800/80 pt-3 text-xs text-neutral-400">
              <span>
                Bet {g.minBet}–{g.maxBet} · Win {g.winChancePercent}% · CD {g.cooldownSeconds}s
              </span>
              <button
                type="button"
                disabled={!g.enabled || playMutation.isPending}
                onClick={() => playMutation.mutate(g.gameKey)}
                className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-xs font-medium text-emerald-300 hover:bg-emerald-500/20 disabled:opacity-50"
              >
                <Play className="h-3 w-3" />
                Uji Main
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
