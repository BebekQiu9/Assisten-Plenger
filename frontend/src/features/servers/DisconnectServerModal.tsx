import { AlertTriangle, Loader2, X } from 'lucide-react';
import type { ServerItem } from '../../lib/api';

interface DisconnectServerModalProps {
  server: ServerItem;
  isPending: boolean;
  errorMessage: string | null;
  onCancel: () => void;
  onConfirm: () => void;
}

export function DisconnectServerModal({
  server,
  isPending,
  errorMessage,
  onCancel,
  onConfirm,
}: DisconnectServerModalProps) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="fixed inset-0 bg-black/75 backdrop-blur-xs" onClick={onCancel} />

      <div className="relative z-10 w-full max-w-md overflow-hidden rounded-2xl border border-neutral-800 bg-neutral-950 shadow-2xl">
        <div className="flex items-center justify-between border-b border-neutral-800 px-5 py-4">
          <div className="flex items-center gap-2.5 text-red-400">
            <AlertTriangle className="h-5 w-5" />
            <h2 className="text-base font-semibold text-neutral-100">Putuskan Koneksi Server</h2>
          </div>
          <button
            type="button"
            onClick={onCancel}
            disabled={isPending}
            className="rounded-lg p-1.5 text-neutral-400 hover:bg-neutral-800 hover:text-neutral-100 disabled:opacity-50"
            aria-label="Tutup modal"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-5 space-y-3 text-sm text-neutral-300">
          <p>
            Apakah Anda yakin ingin memutuskan koneksi server{' '}
            <strong className="text-neutral-100">{server.name}</strong> dari akun dashboard Anda?
          </p>
          <p className="text-xs text-neutral-400">
            Tindakan ini akan menghapus akses manajemen Anda untuk server ini dan dicatat di{' '}
            <span className="font-mono text-neutral-300">activity_logs</span>. Anda dapat
            menghubungkannya kembali nanti dengan login ulang via Discord.
          </p>

          {errorMessage && (
            <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-300">
              {errorMessage}
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-2.5 border-t border-neutral-800 px-5 py-3.5">
          <button
            type="button"
            onClick={onCancel}
            disabled={isPending}
            className="rounded-lg border border-neutral-800 bg-neutral-900 px-4 py-2 text-xs font-medium text-neutral-300 hover:bg-neutral-800 disabled:opacity-50"
          >
            Batal
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={isPending}
            className="inline-flex items-center gap-2 rounded-lg bg-red-500 px-4 py-2 text-xs font-semibold text-white hover:bg-red-400 disabled:opacity-50 transition-colors"
          >
            {isPending && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            Ya, Putuskan Koneksi
          </button>
        </div>
      </div>
    </div>
  );
}
