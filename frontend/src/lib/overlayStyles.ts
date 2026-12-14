import type { CSSProperties } from 'react';

export type AlertCardStyle = 'glass' | 'solid' | 'neon' | 'minimal';
export type AlertFontFamily = 'Inter' | 'Poppins' | 'JetBrains Mono' | 'Montserrat' | 'Comic Neue';
export type AlertAnimationIn = 'pop' | 'fade' | 'slide_up' | 'slide_left' | 'bounce';
export type AlertAnimationOut = 'fade' | 'slide_down' | 'scale';

export interface AlertVisualSettings {
  accentColor: string;
  textColor: string;
  backgroundColor: string;
  cardStyle: AlertCardStyle;
  fontFamily: AlertFontFamily;
  fontSize: number;
  animationIn: AlertAnimationIn;
  animationOut: AlertAnimationOut;
  imageUrl: string;
  soundUrl: string;
  soundVolume: number;
  defaultMessage: string;
  customCss: string;
}

export const DEFAULT_ALERT_VISUAL_SETTINGS: AlertVisualSettings = {
  accentColor: '#10b981',
  textColor: '#ffffff',
  backgroundColor: '#09090b',
  cardStyle: 'glass',
  fontFamily: 'Inter',
  fontSize: 20,
  animationIn: 'pop',
  animationOut: 'fade',
  imageUrl: '',
  soundUrl: '',
  soundVolume: 70,
  defaultMessage: '',
  customCss: '',
};

export type ChatThemePreset = 'transparent_clean' | 'dark_terminal' | 'glass_card' | 'compact_bubble';
export type ChatDirection = 'bottom_up' | 'top_down';

export interface ChatOverlaySettings {
  themePreset: ChatThemePreset;
  fontSize: number;
  usernameColor: string;
  direction: ChatDirection;
  maxMessages: number;
  hideAfterSeconds: number;
  showAvatar: boolean;
  showPlatformBadge: boolean;
  customCss: string;
}

export const DEFAULT_CHAT_OVERLAY_SETTINGS: ChatOverlaySettings = {
  themePreset: 'glass_card',
  fontSize: 15,
  usernameColor: '#34d399',
  direction: 'bottom_up',
  maxMessages: 15,
  hideAfterSeconds: 30,
  showAvatar: true,
  showPlatformBadge: true,
  customCss: '',
};

export function parseAlertVisualSettings(raw?: Record<string, unknown>): AlertVisualSettings {
  const r = raw ?? {};
  return {
    accentColor: typeof r.accentColor === 'string' && r.accentColor ? r.accentColor : DEFAULT_ALERT_VISUAL_SETTINGS.accentColor,
    textColor: typeof r.textColor === 'string' && r.textColor ? r.textColor : DEFAULT_ALERT_VISUAL_SETTINGS.textColor,
    backgroundColor: typeof r.backgroundColor === 'string' && r.backgroundColor ? r.backgroundColor : DEFAULT_ALERT_VISUAL_SETTINGS.backgroundColor,
    cardStyle: (['glass', 'solid', 'neon', 'minimal'].includes(String(r.cardStyle))
      ? r.cardStyle
      : DEFAULT_ALERT_VISUAL_SETTINGS.cardStyle) as AlertCardStyle,
    fontFamily: (['Inter', 'Poppins', 'JetBrains Mono', 'Montserrat', 'Comic Neue'].includes(String(r.fontFamily))
      ? r.fontFamily
      : DEFAULT_ALERT_VISUAL_SETTINGS.fontFamily) as AlertFontFamily,
    fontSize: Number.isFinite(Number(r.fontSize)) ? Math.min(Math.max(Number(r.fontSize), 12), 40) : 20,
    animationIn: (['pop', 'fade', 'slide_up', 'slide_left', 'bounce'].includes(String(r.animationIn))
      ? r.animationIn
      : DEFAULT_ALERT_VISUAL_SETTINGS.animationIn) as AlertAnimationIn,
    animationOut: (['fade', 'slide_down', 'scale'].includes(String(r.animationOut))
      ? r.animationOut
      : DEFAULT_ALERT_VISUAL_SETTINGS.animationOut) as AlertAnimationOut,
    imageUrl: typeof r.imageUrl === 'string' ? r.imageUrl : '',
    soundUrl: typeof r.soundUrl === 'string' ? r.soundUrl : '',
    soundVolume: Number.isFinite(Number(r.soundVolume)) ? Math.min(Math.max(Number(r.soundVolume), 0), 100) : 70,
    defaultMessage: typeof r.defaultMessage === 'string' ? r.defaultMessage : '',
    customCss: typeof r.customCss === 'string' ? r.customCss : '',
  };
}

export function parseChatOverlaySettings(raw?: Record<string, unknown>): ChatOverlaySettings {
  const r = raw ?? {};
  return {
    themePreset: (['transparent_clean', 'dark_terminal', 'glass_card', 'compact_bubble'].includes(String(r.themePreset))
      ? r.themePreset
      : DEFAULT_CHAT_OVERLAY_SETTINGS.themePreset) as ChatThemePreset,
    fontSize: Number.isFinite(Number(r.fontSize)) ? Math.min(Math.max(Number(r.fontSize), 11), 28) : 15,
    usernameColor: typeof r.usernameColor === 'string' && r.usernameColor ? r.usernameColor : '#34d399',
    direction: r.direction === 'top_down' ? 'top_down' : 'bottom_up',
    maxMessages: Number.isFinite(Number(r.maxMessages)) ? Math.min(Math.max(Number(r.maxMessages), 3), 50) : 15,
    hideAfterSeconds: Number.isFinite(Number(r.hideAfterSeconds)) ? Math.min(Math.max(Number(r.hideAfterSeconds), 0), 300) : 30,
    showAvatar: typeof r.showAvatar === 'boolean' ? r.showAvatar : true,
    showPlatformBadge: typeof r.showPlatformBadge === 'boolean' ? r.showPlatformBadge : true,
    customCss: typeof r.customCss === 'string' ? r.customCss : '',
  };
}

export function sanitizeClientCss(raw: string): string {
  if (!raw) return '';
  return raw
    .slice(0, 4000)
    .replace(/<\/?[^>]*>/gi, '')
    .replace(/[<>]/g, '')
    .replace(/@import\b[^;]*;?/gi, '')
    .replace(/expression\s*\([^)]*\)/gi, '')
    .replace(/javascript\s*:/gi, '')
    .replace(/vbscript\s*:/gi, '')
    .replace(/behavior\s*:[^;]*;?/gi, '')
    .replace(/-moz-binding\s*:[^;]*;?/gi, '');
}

export function resolveFontStack(fontFamily: AlertFontFamily): string {
  switch (fontFamily) {
    case 'JetBrains Mono':
      return '"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace';
    case 'Poppins':
      return 'Poppins, Inter, system-ui, sans-serif';
    case 'Montserrat':
      return 'Montserrat, Inter, system-ui, sans-serif';
    case 'Comic Neue':
      return '"Comic Neue", "Comic Sans MS", cursive, sans-serif';
    default:
      return 'Inter, system-ui, -apple-system, sans-serif';
  }
}

export function getAlertCardInlineStyle(settings: AlertVisualSettings): CSSProperties {
  const base: CSSProperties = {
    fontFamily: resolveFontStack(settings.fontFamily),
    color: settings.textColor,
  };

  if (settings.cardStyle === 'minimal') {
    return {
      ...base,
      backgroundColor: 'transparent',
      border: 'none',
      textShadow: '0 2px 12px rgba(0,0,0,0.9)',
    };
  }

  if (settings.cardStyle === 'neon') {
    return {
      ...base,
      backgroundColor: `${settings.backgroundColor}eb`,
      border: `2px solid ${settings.accentColor}`,
      boxShadow: `0 0 24px ${settings.accentColor}66, inset 0 0 12px ${settings.accentColor}26`,
    };
  }

  if (settings.cardStyle === 'solid') {
    return {
      ...base,
      backgroundColor: settings.backgroundColor,
      border: `2px solid ${settings.accentColor}`,
      boxShadow: '0 18px 40px rgba(0,0,0,0.65)',
    };
  }

  // glass (default)
  return {
    ...base,
    backgroundColor: `${settings.backgroundColor}cc`,
    border: `1.5px solid ${settings.accentColor}88`,
    backdropFilter: 'blur(12px)',
    boxShadow: `0 16px 36px rgba(0,0,0,0.55), 0 0 0 1px ${settings.accentColor}22`,
  };
}

export function renderPreviewAlertText(
  template: string,
  params: { user: string; amount: string; message: string; tier: string; platform: string; event: string }
): string {
  return template
    .replaceAll('{user}', params.user)
    .replaceAll('{actor}', params.user)
    .replaceAll('{amount}', params.amount)
    .replaceAll('{message}', params.message)
    .replaceAll('{tier}', params.tier)
    .replaceAll('{platform}', params.platform)
    .replaceAll('{event}', params.event);
}

export function getChatBubbleClassName(preset: ChatThemePreset, isBot?: boolean): string {
  if (preset === 'transparent_clean') {
    return isBot
      ? 'px-2 py-1 text-emerald-200 [text-shadow:0_1px_4px_rgba(0,0,0,0.95)]'
      : 'px-2 py-1 text-white [text-shadow:0_1px_4px_rgba(0,0,0,0.95)]';
  }
  if (preset === 'dark_terminal') {
    return isBot
      ? 'rounded border-l-2 border-emerald-400 bg-black/90 px-3 py-1.5 font-mono text-emerald-200 shadow-md'
      : 'rounded border-l-2 border-neutral-600 bg-black/88 px-3 py-1.5 font-mono text-neutral-100 shadow-md';
  }
  if (preset === 'compact_bubble') {
    return isBot
      ? 'inline-block rounded-full border border-emerald-500/40 bg-emerald-950/90 px-3.5 py-1 text-emerald-100 shadow'
      : 'inline-block rounded-full border border-neutral-700/80 bg-neutral-900/90 px-3.5 py-1 text-neutral-100 shadow';
  }
  // glass_card
  return isBot
    ? 'rounded-xl border border-emerald-500/40 bg-emerald-950/80 px-3 py-2 text-emerald-100 shadow-lg backdrop-blur-md'
    : 'rounded-xl border border-white/15 bg-neutral-950/75 px-3 py-2 text-neutral-100 shadow-lg backdrop-blur-md';
}
