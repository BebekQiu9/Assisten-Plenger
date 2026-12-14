export function PlaceholderPage({
  title,
  phase,
  description,
}: {
  title: string;
  phase: string;
  description: string;
}) {
  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3">
        <h1 className="text-2xl font-bold tracking-tight text-neutral-100">{title}</h1>
        <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 text-xs font-medium text-emerald-400">
          {phase}
        </span>
      </div>
      <div className="rounded-xl border border-dashed border-neutral-800 bg-neutral-900/40 p-8 text-center">
        <p className="text-sm text-neutral-300">{description}</p>
        <p className="mt-2 text-xs text-neutral-500">
          Modul ini sudah terdaftar pada navigasi dan siap diimplementasikan sesuai roadmap PRD.
        </p>
      </div>
    </div>
  );
}
