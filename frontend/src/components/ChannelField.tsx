import { useQuery } from '@tanstack/react-query';
import { fetchServerChannels } from '../lib/api';

export function ChannelField({
  serverId,
  value,
  onChange,
  label = 'Channel Discord Tujuan',
  required = true,
  disabled = false,
}: {
  serverId: number;
  value: string;
  onChange: (channelId: string) => void;
  label?: string;
  required?: boolean;
  disabled?: boolean;
}) {
  const { data, isLoading } = useQuery({
    queryKey: ['server-channels', serverId],
    queryFn: () => fetchServerChannels(serverId),
    staleTime: 60_000,
    retry: false,
  });

  const channels = data?.channels ?? [];

  return (
    <div className="space-y-1.5">
      <label className="block text-xs font-medium text-neutral-300">
        {label} {required && <span className="text-red-400">*</span>}
      </label>
      {channels.length > 0 ? (
        <div className="space-y-1.5">
          <select
            disabled={disabled}
            value={channels.some((c) => c.id === value) ? value : ''}
            onChange={(e) => {
              onChange(e.target.value);
            }}
            className="w-full rounded-lg border border-neutral-800 bg-neutral-950 px-3 py-2 text-sm text-neutral-100 focus:border-emerald-500 focus:outline-none disabled:opacity-60"
          >
            <option value="">-- Pilih channel dari server --</option>
            {channels.map((ch) => (
              <option key={ch.id} value={ch.id}>
                #{ch.name} {ch.ready ? '(Siap)' : `(Kurang izin: ${ch.missingPermissions.join(', ')})`}
              </option>
            ))}
          </select>
          <input
            type="text"
            disabled={disabled}
            required={required}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            placeholder="Atau masukkan Discord Channel ID (17-20 digit)"
            className="w-full rounded-lg border border-neutral-800 bg-neutral-950 px-3 py-1.5 font-mono text-xs text-neutral-300 focus:border-emerald-500 focus:outline-none disabled:opacity-60"
          />
        </div>
      ) : (
        <div className="space-y-1">
          <input
            type="text"
            disabled={disabled}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            placeholder="Masukkan Discord Channel ID (contoh: 123456789012345678)"
            required={required}
            className="w-full rounded-lg border border-neutral-800 bg-neutral-950 px-3 py-2 font-mono text-sm text-neutral-100 focus:border-emerald-500 focus:outline-none disabled:opacity-60"
          />
          <p className="text-[11px] text-neutral-500">
            {isLoading
              ? 'Memeriksa daftar channel server...'
              : data?.note || 'Daftar channel belum tersedia; Anda tetap dapat mengisi Channel ID Discord secara manual.'}
          </p>
        </div>
      )}
    </div>
  );
}
