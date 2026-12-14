import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { LogIn, RefreshCw, Server, ShieldAlert } from 'lucide-react';
import { API_BASE_URL, type ServerItem } from '../lib/api';
import { useActiveServer } from '../lib/serverContext';

export function ServerGate({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children: (server: ServerItem) => ReactNode;
}) {
  const { activeServer, isLoading, isError, isUnauthorized, error, refetch } = useActiveServer();

  if (isUnauthorized) {
    return (
      <div className="space-y-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-neutral-100">{title}</h1>
          <p className="mt-1 text-sm text-neutral-400">{description}</p>
        </div>
        <div className="rounded-xl border border-neutral-800 bg-neutral-900/60 p-8 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl border border-emerald-500/30 bg-emerald-500/10 text-emerald-400">
            <LogIn className="h-6 w-6" />
          </div>
          <h2 className="mt-4 text-base font-semibold text-neutral-100">Login Discord Diperlukan</h2>
          <p className="mx-auto mt-1.5 max-w-md text-sm text-neutral-400">
            Silakan login menggunakan akun Discord Anda untuk mengakses dan mengelola konfigurasi server pada modul ini.
          </p>
          <a
            href={`${API_BASE_URL}/auth/discord`}
            className="mt-5 inline-flex items-center gap-2 rounded-lg bg-emerald-500 px-4 py-2 text-sm font-semibold text-neutral-950 hover:bg-emerald-400 transition-colors"
          >
            <LogIn className="h-4 w-4" />
            Login with Discord
          </a>
        </div>
      </div>
    );
  }

  if (isLoading) {
    return (
      <div className="space-y-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-neutral-100">{title}</h1>
          <p className="mt-1 text-sm text-neutral-400">{description}</p>
        </div>
        <div className="rounded-xl border border-neutral-800 bg-neutral-900/60 p-8 text-center text-sm text-neutral-400">
          Memuat daftar server Discord...
        </div>
      </div>
    );
  }

  if (isError) {
    return (
      <div className="space-y-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-neutral-100">{title}</h1>
          <p className="mt-1 text-sm text-neutral-400">{description}</p>
        </div>
        <div className="flex flex-col gap-3 rounded-xl border border-red-500/30 bg-red-500/10 p-5 text-sm text-red-200 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <ShieldAlert className="h-5 w-5 shrink-0 text-red-400 mt-0.5" />
            <div>
              <div className="font-semibold">Gagal memuat daftar server</div>
              <p className="mt-0.5 text-red-200/80">
                {error?.message || 'Tidak dapat terhubung ke Backend API.'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={refetch}
            className="inline-flex items-center gap-1.5 rounded-lg border border-red-400/30 bg-red-500/15 px-3 py-1.5 text-xs font-medium text-red-100 hover:bg-red-500/25"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Coba Lagi
          </button>
        </div>
      </div>
    );
  }

  if (!activeServer) {
    return (
      <div className="space-y-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-neutral-100">{title}</h1>
          <p className="mt-1 text-sm text-neutral-400">{description}</p>
        </div>
        <div className="rounded-xl border border-dashed border-neutral-800 bg-neutral-900/40 p-8 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl border border-neutral-700 bg-neutral-800/80 text-neutral-300">
            <Server className="h-6 w-6" />
          </div>
          <h2 className="mt-4 text-base font-semibold text-neutral-100">Belum Ada Server Terhubung</h2>
          <p className="mx-auto mt-1.5 max-w-md text-sm text-neutral-400">
            Hubungkan atau undang bot ke server Discord terlebih dahulu sebelum mengatur modul ini.
          </p>
          <Link
            to="/servers"
            className="mt-5 inline-flex items-center gap-2 rounded-lg bg-emerald-500 px-4 py-2 text-sm font-semibold text-neutral-950 hover:bg-emerald-400 transition-colors"
          >
            Buka Discord Servers
          </Link>
        </div>
      </div>
    );
  }

  return <>{children(activeServer)}</>;
}
