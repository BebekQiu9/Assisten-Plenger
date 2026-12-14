import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  fetchPublicDesktopChatConfig,
  type DesktopChatOverlayConfig,
} from '../lib/api';
import { sanitizeClientCss } from '../lib/overlayStyles';

interface DesktopChatItem {
  id: string;
  platform: 'youtube' | 'tiktok';
  authorName: string;
  authorRole: 'everyone' | 'member' | 'vip' | 'moderator' | 'broadcaster' | 'bot' | 'donator';
  message: string;
  amountDisplay?: string | null;
  isBot?: boolean;
  isAlert?: boolean;
  timestamp: string;
}

const DEFAULT_CONFIG: DesktopChatOverlayConfig = {
  fontFamily: 'Inter',
  fontSize: 15,
  textColor: '#FFFFFF',
  authorColor: '#00FF00',
  badgeColors: {
    owner: '#f59e0b',
    moderator: '#38bdf8',
    member: '#10b981',
    donator: '#ec4899',
  },
  backgroundColor: 'rgba(10, 10, 15, 0.45)',
  borderRadius: 8,
  maxMessages: 25,
  autoFadeSeconds: 15,
  chatDirection: 'bottom',
  showTimestamps: false,
  showAvatars: true,
  showPlatformBadge: true,
  platformFilter: 'all',
  customCss: '',
};

function resolveDesktopFont(fontFamily: DesktopChatOverlayConfig['fontFamily']): string {
  switch (fontFamily) {
    case 'JetBrains Mono':
      return '"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace';
    case 'Poppins':
      return 'Poppins, Inter, system-ui, sans-serif';
    case 'Roboto':
      return 'Roboto, Inter, system-ui, sans-serif';
    default:
      return 'Inter, system-ui, -apple-system, sans-serif';
  }
}

export function DesktopChatOverlayPage() {
  const [searchParams] = useSearchParams();
  const token = (searchParams.get('token') || '').trim();

  const [config, setConfig] = useState<DesktopChatOverlayConfig>(DEFAULT_CONFIG);
  const [messages, setMessages] = useState<DesktopChatItem[]>([]);
  const [lastActivityMs, setLastActivityMs] = useState<number>(Date.now());
  const [isFaded, setIsFaded] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Enforce true transparent html & body for Tauri WebView2 / OBS Browser Source
  useEffect(() => {
    const prevHtmlBg = document.documentElement.style.background;
    const prevBodyBg = document.body.style.background;
    const prevBodyBgColor = document.body.style.backgroundColor;
    document.documentElement.style.background = 'transparent';
    document.body.style.background = 'transparent';
    document.body.style.backgroundColor = 'transparent';
    return () => {
      document.documentElement.style.background = prevHtmlBg;
      document.body.style.background = prevBodyBg;
      document.body.style.backgroundColor = prevBodyBgColor;
    };
  }, []);

  useEffect(() => {
    if (!token) {
      setError('Parameter ?token=<OVERLAY_TOKEN> wajib disertakan.');
      return;
    }

    let alive = true;
    setError(null);

    fetchPublicDesktopChatConfig(token)
      .then((res) => {
        if (!alive) return;
        setConfig(res.config);
      })
      .catch((err) => {
        if (!alive) return;
        setError(err instanceof Error ? err.message : 'Overlay token tidak valid.');
      });

    const es = new EventSource(
      `/api/overlay/chat/stream?token=${encodeURIComponent(token)}`
    );

    es.addEventListener('chat_message', (e) => {
      try {
        const parsed = JSON.parse((e as MessageEvent).data) as { chat: DesktopChatItem };
        setMessages((prev) => [...prev.slice(-99), parsed.chat]);
        setLastActivityMs(Date.now());
        setIsFaded(false);
      } catch {
        // ignore malformed payload
      }
    });

    es.addEventListener('alert', (e) => {
      try {
        const parsed = JSON.parse((e as MessageEvent).data) as {
          event: {
            id: number;
            eventType: string;
            actorName: string;
            amountDisplay: string | null;
            message: string | null;
            renderedText: string;
            createdAt: string;
          };
        };
        const ev = parsed.event;
        const alertItem: DesktopChatItem = {
          id: `alert-${ev.id}-${Date.now()}`,
          platform: 'youtube',
          authorName: ev.actorName,
          authorRole: 'donator',
          message: ev.message || ev.renderedText,
          amountDisplay: ev.amountDisplay || ev.eventType.replace('_', ' ').toUpperCase(),
          isAlert: true,
          timestamp: ev.createdAt || new Date().toISOString(),
        };
        setMessages((prev) => [...prev.slice(-99), alertItem]);
        setLastActivityMs(Date.now());
        setIsFaded(false);
      } catch {
        // ignore
      }
    });

    es.addEventListener('overlay:config_updated', (e) => {
      try {
        const parsed = JSON.parse((e as MessageEvent).data) as {
          config: DesktopChatOverlayConfig;
        };
        if (parsed.config) {
          setConfig(parsed.config);
        }
      } catch {
        // ignore
      }
    });

    return () => {
      alive = false;
      es.close();
    };
  }, [token]);

  // Auto-fade inactivity timer
  useEffect(() => {
    if (config.autoFadeSeconds <= 0) {
      setIsFaded(false);
      return;
    }
    const timer = setInterval(() => {
      if (Date.now() - lastActivityMs >= config.autoFadeSeconds * 1000) {
        setIsFaded(true);
      }
    }, 1000);
    return () => clearInterval(timer);
  }, [config.autoFadeSeconds, lastActivityMs]);

  const safeCustomCss = useMemo(() => sanitizeClientCss(config.customCss), [config.customCss]);

  const visibleMessages = useMemo(() => {
    const filtered =
      config.platformFilter === 'all'
        ? messages
        : messages.filter((m) => m.platform === config.platformFilter);
    const sliced = filtered.slice(-config.maxMessages);
    return config.chatDirection === 'top' ? [...sliced].reverse() : sliced;
  }, [messages, config.maxMessages, config.chatDirection, config.platformFilter]);

  function resolveRoleColor(role: DesktopChatItem['authorRole']): string {
    if (role === 'broadcaster') return config.badgeColors.owner;
    if (role === 'moderator') return config.badgeColors.moderator;
    if (role === 'member') return config.badgeColors.member;
    if (role === 'donator') return config.badgeColors.donator;
    return config.authorColor;
  }

  if (error) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-transparent p-4">
        <div className="rounded-xl border border-red-500/40 bg-black/85 px-4 py-3 text-xs text-red-300 shadow-lg">
          {error}
        </div>
      </div>
    );
  }

  return (
    <div
      className={`desktop-chat-root flex min-h-screen flex-col bg-transparent p-3 transition-opacity duration-700 ${
        config.chatDirection === 'top' ? 'justify-start' : 'justify-end'
      }`}
      style={{
        fontFamily: resolveDesktopFont(config.fontFamily),
        opacity: isFaded ? 0.15 : 1,
      }}
    >
      {safeCustomCss && <style>{safeCustomCss}</style>}
      <div className="w-full space-y-1.5">
        {visibleMessages.map((msg) => {
          const roleColor = resolveRoleColor(msg.authorRole);
          const initials = (msg.authorName || '?').slice(0, 1).toUpperCase();
          const timeLabel = msg.timestamp
            ? new Date(msg.timestamp).toLocaleTimeString('id-ID', {
                hour: '2-digit',
                minute: '2-digit',
              })
            : '';

          return (
            <div
              key={msg.id}
              className="desktop-chat-item overlay-anim-slide_up px-3 py-2 shadow-sm"
              style={{
                backgroundColor: config.backgroundColor,
                borderRadius: `${config.borderRadius}px`,
                fontSize: `${config.fontSize}px`,
                color: config.textColor,
                borderLeft: msg.isAlert ? `3px solid ${config.badgeColors.donator}` : undefined,
                textShadow: '0 1px 3px rgba(0, 0, 0, 0.85)',
              }}
            >
              <div className="flex items-start gap-2">
                {config.showAvatars && (
                  <span
                    style={{
                      backgroundColor: `${roleColor}30`,
                      color: roleColor,
                    }}
                    className="mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[10px] font-bold"
                  >
                    {initials}
                  </span>
                )}
                <div className="min-w-0 flex-1 leading-snug">
                  {config.showTimestamps && timeLabel && (
                    <span className="mr-1.5 font-mono text-[11px] opacity-60">{timeLabel}</span>
                  )}
                  {config.showPlatformBadge && (
                    <span
                      className={`mr-1.5 inline-block rounded px-1 py-0.5 font-mono text-[9px] font-bold uppercase align-middle ${
                        msg.platform === 'tiktok'
                          ? 'bg-pink-500/25 text-pink-300'
                          : 'bg-red-500/25 text-red-300'
                      }`}
                    >
                      {msg.platform === 'tiktok' ? 'TT' : 'YT'}
                    </span>
                  )}
                  {msg.isAlert && msg.amountDisplay && (
                    <span
                      style={{
                        backgroundColor: `${config.badgeColors.donator}30`,
                        color: config.badgeColors.donator,
                      }}
                      className="mr-1.5 inline-block rounded px-1.5 py-0.5 text-[10px] font-bold uppercase align-middle"
                    >
                      {msg.amountDisplay}
                    </span>
                  )}
                  <span style={{ color: roleColor }} className="mr-1.5 font-bold">
                    {msg.authorName}:
                  </span>
                  <span className="break-words">{msg.message}</span>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
