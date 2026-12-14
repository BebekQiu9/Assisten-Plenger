import type { EmbedPayload } from '../lib/api';

function isSafeHttpUrl(raw?: string | null): boolean {
  if (!raw) return false;
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function DiscordEmbedPreview({
  embed,
  content,
}: {
  embed: EmbedPayload;
  content?: string;
}) {
  const accentColor = /^#[0-9a-fA-F]{6}$/.test(embed.color) ? embed.color : '#10b981';

  return (
    <div className="rounded-xl border border-neutral-800 bg-[#313338] p-4 text-sm text-neutral-100">
      <div className="flex items-start gap-3">
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-emerald-500/20 text-xs font-bold text-emerald-300 border border-emerald-500/40">
          AP
        </div>
        <div className="min-w-0 flex-1 space-y-1.5">
          <div className="flex items-center gap-2">
            <span className="font-semibold text-neutral-100">ASSISTEN PLENGER</span>
            <span className="rounded bg-[#5865F2] px-1.5 py-0.5 text-[10px] font-semibold uppercase text-white">
              APP
            </span>
            <span className="text-[11px] text-neutral-400">Hari ini</span>
          </div>

          {content && (
            <p className="whitespace-pre-wrap break-words text-sm text-neutral-200">{content}</p>
          )}

          <div
            className="mt-1 rounded-r-md bg-[#2B2D31] p-3.5 border-l-4 max-w-lg"
            style={{ borderLeftColor: accentColor }}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0 flex-1 space-y-1.5">
                {embed.authorName && (
                  <div className="flex items-center gap-2 text-xs font-semibold text-neutral-200">
                    {embed.authorIconUrl && (
                      <img
                        src={embed.authorIconUrl}
                        alt=""
                        className="h-5 w-5 rounded-full object-cover"
                      />
                    )}
                    <span>{embed.authorName}</span>
                  </div>
                )}

                {embed.title && (
                  <div className="font-semibold text-neutral-100">
                    {isSafeHttpUrl(embed.url) ? (
                      <a
                        href={embed.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-sky-400 hover:underline"
                      >
                        {embed.title}
                      </a>
                    ) : (
                      embed.title
                    )}
                  </div>
                )}

                {embed.description && (
                  <p className="whitespace-pre-wrap break-words text-xs leading-relaxed text-neutral-300">
                    {embed.description}
                  </p>
                )}

                {embed.fields.length > 0 && (
                  <div className="grid grid-cols-12 gap-2 pt-1">
                    {embed.fields.map((field, idx) => (
                      <div
                        key={idx}
                        className={field.inline ? 'col-span-4 min-w-0' : 'col-span-12 min-w-0'}
                      >
                        <div className="text-xs font-semibold text-neutral-200 break-words">
                          {field.name || 'Field'}
                        </div>
                        <div className="text-xs text-neutral-300 whitespace-pre-wrap break-words">
                          {field.value || '—'}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {embed.thumbnailUrl && (
                <img
                  src={embed.thumbnailUrl}
                  alt="Thumbnail"
                  className="h-16 w-16 shrink-0 rounded object-cover"
                />
              )}
            </div>

            {embed.imageUrl && (
              <img
                src={embed.imageUrl}
                alt="Embed"
                className="mt-3 max-h-56 w-full rounded object-cover"
              />
            )}

            {(embed.footerText || embed.timestamp) && (
              <div className="mt-2.5 flex items-center gap-1.5 text-[11px] text-neutral-400">
                {embed.footerText && <span>{embed.footerText}</span>}
                {embed.footerText && embed.timestamp && <span>•</span>}
                {embed.timestamp && <span>{new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })}</span>}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
