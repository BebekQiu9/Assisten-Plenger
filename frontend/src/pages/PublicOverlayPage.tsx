import { useEffect, useMemo, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import {
  API_BASE_URL,
  fetchPublicOverlayConfig,
  type StreamAlertEventItem,
  type StreamWidgetItem,
} from '../lib/api';
import {
  getAlertCardInlineStyle,
  getChatBubbleClassName,
  parseAlertVisualSettings,
  parseChatOverlaySettings,
  sanitizeClientCss,
} from '../lib/overlayStyles';

interface ActiveAlertPayload {
  id: number;
  eventType: string;
  actorName: string;
  amountDisplay: string | null;
  message: string | null;
  style: string;
  durationMs: number;
  renderedText: string;
  settings?: Record<string, unknown>;
}

interface OverlayChatItem {
  id: string;
  platform: 'youtube' | 'tiktok';
  authorName: string;
  authorRole: 'everyone' | 'member' | 'vip' | 'moderator' | 'broadcaster' | 'bot';
  message: string;
  isBot?: boolean;
  timestamp: string;
  receivedAtMs?: number;
}

interface EmoteComboState {
  emote: string;
  count: number;
}

export function PublicOverlayPage() {
  const { widgetType = 'alerts', token = '' } = useParams();
  const [widgets, setWidgets] = useState<StreamWidgetItem[]>([]);
  const [recentEvents, setRecentEvents] = useState<StreamAlertEventItem[]>([]);
  const [activeAlert, setActiveAlert] = useState<ActiveAlertPayload | null>(null);
  const [chatMessages, setChatMessages] = useState<OverlayChatItem[]>([]);
  const [emoteCombo, setEmoteCombo] = useState<EmoteComboState | null>(null);
  const [paused, setPaused] = useState(false);
  const [muted, setMuted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const mutedRef = useRef(false);

  useEffect(() => {
    mutedRef.current = muted;
  }, [muted]);

  const chatWidget = useMemo(
    () => widgets.find((w) => w.widgetType === 'chat_overlay'),
    [widgets]
  );
  const chatSettings = useMemo(
    () => parseChatOverlaySettings(chatWidget?.settings),
    [chatWidget]
  );
  const activeWidget = useMemo(
    () => widgets.find((w) => w.widgetType === widgetType),
    [widgets, widgetType]
  );

  useEffect(() => {
    if (!token) return;
    let alive = true;

    fetchPublicOverlayConfig(token)
      .then((res) => {
        if (!alive) return;
        setWidgets(res.widgets);
        setRecentEvents(res.recentEvents);
      })
      .catch((err) => {
        if (!alive) return;
        setError(err instanceof Error ? err.message : 'Token overlay tidak valid.');
      });

    const es = new EventSource(`${API_BASE_URL}/overlays/${encodeURIComponent(token)}/stream`);

    es.addEventListener('alert', (e) => {
      try {
        const parsed = JSON.parse((e as MessageEvent).data) as { event: ActiveAlertPayload };
        setActiveAlert(parsed.event);
        setRecentEvents((prev) => [
          {
            id: parsed.event.id,
            eventType: parsed.event.eventType as StreamAlertEventItem['eventType'],
            actorName: parsed.event.actorName,
            amountDisplay: parsed.event.amountDisplay,
            message: parsed.event.message,
            isTest: false,
            status: 'played',
            createdAt: new Date().toISOString(),
          },
          ...prev.slice(0, 19),
        ]);

        // Play custom audio SFX if configured and not muted
        const visual = parseAlertVisualSettings(parsed.event.settings);
        if (visual.soundUrl && !mutedRef.current) {
          try {
            const audio = new Audio(visual.soundUrl);
            audio.volume = Math.min(Math.max(visual.soundVolume / 100, 0), 1);
            void audio.play().catch(() => {});
          } catch {
            // ignore autoplay restriction or invalid audio
          }
        }
      } catch {
        // ignore malformed event
      }
    });

    es.addEventListener('chat_message', (e) => {
      try {
        const parsed = JSON.parse((e as MessageEvent).data) as { chat: OverlayChatItem };
        const stamped: OverlayChatItem = { ...parsed.chat, receivedAtMs: Date.now() };
        setChatMessages((prev) => [...prev.slice(-49), stamped]);
      } catch {
        // ignore
      }
    });

    es.addEventListener('widget_update', (e) => {
      try {
        const parsed = JSON.parse((e as MessageEvent).data) as {
          widgetType: string;
          enabled: boolean;
          settings: Record<string, unknown>;
        };
        setWidgets((prev) =>
          prev.map((w) =>
            w.widgetType === parsed.widgetType
              ? { ...w, enabled: parsed.enabled, settings: parsed.settings }
              : w
          )
        );
      } catch {
        // ignore
      }
    });

    es.addEventListener('emote_combo', (e) => {
      try {
        const parsed = JSON.parse((e as MessageEvent).data) as EmoteComboState;
        setEmoteCombo({ emote: parsed.emote, count: parsed.count });
      } catch {
        // ignore
      }
    });

    es.addEventListener('control', (e) => {
      try {
        const parsed = JSON.parse((e as MessageEvent).data) as { action: string };
        if (parsed.action === 'skip') setActiveAlert(null);
        if (parsed.action === 'pause') setPaused(true);
        if (parsed.action === 'resume') setPaused(false);
        if (parsed.action === 'mute') setMuted(true);
        if (parsed.action === 'unmute') setMuted(false);
      } catch {
        // ignore
      }
    });

    return () => {
      alive = false;
      es.close();
    };
  }, [token]);

  useEffect(() => {
    if (!activeAlert || paused) return;
    const t = setTimeout(() => setActiveAlert(null), activeAlert.durationMs || 5000);
    return () => clearTimeout(t);
  }, [activeAlert, paused]);

  useEffect(() => {
    if (!emoteCombo) return;
    const t = setTimeout(() => setEmoteCombo(null), 5000);
    return () => clearTimeout(t);
  }, [emoteCombo]);

  // Auto-hide expired chat messages when hideAfterSeconds > 0
  useEffect(() => {
    if (widgetType !== 'chat_overlay' || chatSettings.hideAfterSeconds <= 0) return;
    const interval = setInterval(() => {
      const cutoff = Date.now() - chatSettings.hideAfterSeconds * 1000;
      setChatMessages((prev) => prev.filter((m) => (m.receivedAtMs ?? Date.now()) > cutoff));
    }, 1000);
    return () => clearInterval(interval);
  }, [widgetType, chatSettings.hideAfterSeconds]);

  const widgetCustomCss = useMemo(() => {
    const raw = typeof activeWidget?.settings?.customCss === 'string' ? activeWidget.settings.customCss : '';
    return sanitizeClientCss(raw);
  }, [activeWidget]);

  if (error) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-transparent p-6">
        <div className="rounded-xl border border-red-500/40 bg-neutral-950/90 px-5 py-3 text-xs text-red-300">
          {error}
        </div>
      </div>
    );
  }

  if (widgetType === 'chat_overlay') {
    const visible = chatMessages.slice(-chatSettings.maxMessages);
    const ordered = chatSettings.direction === 'top_down' ? [...visible].reverse() : visible;
    const bubbleClass = getChatBubbleClassName(chatSettings.themePreset);
    const botBubbleClass = getChatBubbleClassName(chatSettings.themePreset, true);

    return (
      <div
        className={`overlay-chat-root flex min-h-screen flex-col bg-transparent p-4 ${
          chatSettings.direction === 'top_down' ? 'justify-start' : 'justify-end'
        }`}
      >
        {widgetCustomCss && <style>{widgetCustomCss}</style>}
        <div className="w-full max-w-md space-y-1.5">
          {ordered.map((msg) => {
            const initials = (msg.authorName || '?').slice(0, 1).toUpperCase();
            return (
              <div
                key={msg.id}
                style={{ fontSize: `${chatSettings.fontSize}px` }}
                className={`overlay-chat-item overlay-anim-slide_up ${
                  msg.isBot ? botBubbleClass : bubbleClass
                }`}
              >
                <div className="flex items-start gap-2">
                  {chatSettings.showAvatar && (
                    <span
                      style={{ backgroundColor: `${chatSettings.usernameColor}28`, color: chatSettings.usernameColor }}
                      className="mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[10px] font-bold"
                    >
                      {initials}
                    </span>
                  )}
                  <div className="min-w-0 flex-1 leading-snug">
                    {chatSettings.showPlatformBadge && (
                      <span
                        className={`mr-1.5 inline-block rounded px-1 py-0.5 text-[9px] font-bold uppercase align-middle ${
                          msg.platform === 'tiktok'
                            ? 'bg-pink-500/20 text-pink-300'
                            : 'bg-red-500/20 text-red-300'
                        }`}
                      >
                        {msg.platform === 'tiktok' ? 'TT' : 'YT'}
                      </span>
                    )}
                    <span
                      style={
                        msg.authorRole === 'everyone' || msg.authorRole === 'member'
                          ? { color: chatSettings.usernameColor }
                          : undefined
                      }
                      className={`mr-1.5 font-bold ${
                        msg.authorRole === 'broadcaster'
                          ? 'text-amber-400'
                          : msg.authorRole === 'moderator'
                            ? 'text-sky-400'
                            : msg.isBot
                              ? 'text-emerald-300'
                              : ''
                      }`}
                    >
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

  if (widgetType === 'emote_combo') {
    return (
      <div className="flex min-h-screen items-center justify-center bg-transparent p-6">
        {widgetCustomCss && <style>{widgetCustomCss}</style>}
        {emoteCombo ? (
          <div className="overlay-anim-bounce rounded-2xl border-2 border-emerald-400/70 bg-neutral-950/90 px-6 py-4 text-center shadow-2xl">
            <div className="text-4xl">{emoteCombo.emote}</div>
            <div className="mt-1 text-lg font-extrabold text-emerald-400">
              x{emoteCombo.count} COMBO!
            </div>
          </div>
        ) : null}
      </div>
    );
  }

  if (widgetType === 'donation_goal') {
    const goalWidget = widgets.find((w) => w.widgetType === 'donation_goal');
    const title = String(goalWidget?.settings.title ?? 'Donation Goal');
    const current = Number(goalWidget?.settings.currentAmount ?? 0);
    const target = Math.max(1, Number(goalWidget?.settings.targetAmount ?? 1000000));
    const currency = String(goalWidget?.settings.currency ?? 'Rp');
    const pct = Math.min(100, Math.round((current / target) * 100));

    return (
      <div className="min-h-screen bg-transparent p-6 flex items-end justify-center">
        {widgetCustomCss && <style>{widgetCustomCss}</style>}
        <div className="w-full max-w-md rounded-2xl border border-emerald-500/40 bg-neutral-950/90 p-4 shadow-2xl">
          <div className="flex items-center justify-between text-sm font-bold text-neutral-100">
            <span>{title}</span>
            <span className="text-emerald-400">{pct}%</span>
          </div>
          <div className="mt-2 h-3 w-full overflow-hidden rounded-full bg-neutral-800">
            <div style={{ width: `${pct}%` }} className="h-full bg-emerald-500 transition-all duration-500" />
          </div>
          <div className="mt-1.5 flex justify-between text-xs text-neutral-400">
            <span>{currency} {current.toLocaleString('id-ID')}</span>
            <span>Target: {currency} {target.toLocaleString('id-ID')}</span>
          </div>
        </div>
      </div>
    );
  }

  if (widgetType === 'activity_feed' || widgetType === 'end_credits') {
    return (
      <div className="min-h-screen bg-transparent p-6">
        {widgetCustomCss && <style>{widgetCustomCss}</style>}
        <div className="max-w-sm rounded-2xl border border-neutral-800 bg-neutral-950/85 p-4 space-y-2 shadow-2xl">
          <div className="text-xs font-bold uppercase tracking-wider text-emerald-400">
            {widgetType === 'end_credits' ? 'End Credits' : 'Activity Feed'}
          </div>
          {recentEvents.slice(0, 8).map((ev) => (
            <div key={ev.id} className="rounded-lg bg-neutral-900/80 px-3 py-2 text-xs text-neutral-100">
              <span className="font-semibold text-emerald-300">{ev.actorName}</span>{' '}
              <span className="text-neutral-400">({ev.eventType})</span>
              {ev.amountDisplay && <span className="ml-1.5 font-semibold text-amber-300">{ev.amountDisplay}</span>}
            </div>
          ))}
        </div>
      </div>
    );
  }

  // Default: Real-Time Alerts Overlay
  const visual = parseAlertVisualSettings(activeAlert?.settings);
  const alertCustomCss = sanitizeClientCss(visual.customCss);
  const animClass = `overlay-anim-${visual.animationIn}`;

  return (
    <div className="overlay-alert-root flex min-h-screen items-center justify-center bg-transparent p-6">
      {alertCustomCss && <style>{alertCustomCss}</style>}
      {activeAlert && !paused ? (
        <div
          key={activeAlert.id}
          style={getAlertCardInlineStyle(visual)}
          className={`overlay-alert-card w-full max-w-lg rounded-2xl p-6 text-center ${animClass}`}
        >
          {visual.imageUrl && (
            <img
              src={visual.imageUrl}
              alt="Alert visual"
              className="mx-auto mb-3 max-h-36 rounded-xl object-contain"
            />
          )}
          <div
            style={{
              backgroundColor: `${visual.accentColor}26`,
              color: visual.accentColor,
            }}
            className="inline-block rounded-full px-3 py-0.5 text-[11px] font-bold uppercase tracking-wider"
          >
            {activeAlert.eventType.replace('_', ' ')}
          </div>
          <div
            style={{ fontSize: `${visual.fontSize}px`, color: visual.textColor }}
            className="mt-2 font-extrabold leading-snug"
          >
            {activeAlert.renderedText}
          </div>
          {activeAlert.message && !activeAlert.renderedText.includes(activeAlert.message) && (
            <p
              style={{ color: `${visual.textColor}cc` }}
              className="mt-2 text-sm leading-relaxed"
            >
              {activeAlert.message}
            </p>
          )}
        </div>
      ) : null}
    </div>
  );
}
