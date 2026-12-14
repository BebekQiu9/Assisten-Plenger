import { Link } from 'react-router-dom';
import { Compass } from 'lucide-react';

export function NotFoundPage() {
  return (
    <div className="rounded-xl border border-dashed border-neutral-800 bg-neutral-900/40 p-10 text-center space-y-3">
      <Compass className="mx-auto h-10 w-10 text-neutral-600" />
      <h1 className="text-xl font-bold text-neutral-100">Halaman Tidak Ditemukan (404)</h1>
      <p className="mx-auto max-w-md text-sm text-neutral-400">
        Rute yang Anda buka tidak tersedia di dashboard ASSISTEN PLENGER. Gunakan menu sidebar atau kembali ke Overview.
      </p>
      <div>
        <Link
          to="/"
          className="mt-2 inline-flex items-center rounded-lg bg-emerald-500 px-4 py-2 text-sm font-semibold text-neutral-950 hover:bg-emerald-400"
        >
          Kembali ke Overview
        </Link>
      </div>
    </div>
  );
}
