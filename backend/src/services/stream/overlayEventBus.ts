import { EventEmitter } from 'node:events';

export interface OverlayAlertBroadcast {
  kind: 'alert';
  event: {
    id: number;
    eventType: string;
    actorName: string;
    amountDisplay: string | null;
    message: string | null;
    isTest: boolean;
    style: string;
    durationMs: number;
    renderedText: string;
    settings?: Record<string, unknown>;
    createdAt: string;
  };
}

export interface OverlayControlBroadcast {
  kind: 'control';
  action: 'mute' | 'unmute' | 'pause' | 'resume' | 'skip';
  timestamp: string;
}

export interface OverlayWidgetUpdateBroadcast {
  kind: 'widget_update';
  widgetType: string;
  enabled: boolean;
  settings: Record<string, unknown>;
}

export interface OverlayChatMessageBroadcast {
  kind: 'chat_message';
  chat: {
    id: string;
    platform: 'youtube' | 'tiktok';
    authorName: string;
    authorRole: 'everyone' | 'member' | 'vip' | 'moderator' | 'broadcaster' | 'bot';
    message: string;
    isBot?: boolean;
    timestamp: string;
  };
}

export interface OverlayEmoteComboBroadcast {
  kind: 'emote_combo';
  emote: string;
  count: number;
  timestamp: string;
}

export interface OverlayConfigUpdatedBroadcast {
  kind: 'overlay:config_updated';
  config: Record<string, unknown>;
  timestamp: string;
}

export type OverlayBroadcastPayload =
  | OverlayAlertBroadcast
  | OverlayControlBroadcast
  | OverlayWidgetUpdateBroadcast
  | OverlayChatMessageBroadcast
  | OverlayEmoteComboBroadcast
  | OverlayConfigUpdatedBroadcast;

const emitter = new EventEmitter();
emitter.setMaxListeners(200);

function channelName(streamProfileId: number): string {
  return `overlay:${streamProfileId}`;
}

export function publishOverlayEvent(
  streamProfileId: number,
  payload: OverlayBroadcastPayload
): void {
  emitter.emit(channelName(streamProfileId), payload);
}

export function subscribeOverlayEvents(
  streamProfileId: number,
  listener: (payload: OverlayBroadcastPayload) => void
): () => void {
  const ch = channelName(streamProfileId);
  emitter.on(ch, listener);
  return () => {
    emitter.off(ch, listener);
  };
}
