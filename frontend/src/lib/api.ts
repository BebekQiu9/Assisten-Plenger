export const API_BASE_URL =
  import.meta.env.VITE_API_URL?.replace(/\/$/, '') ||
  (import.meta.env.DEV ? 'http://localhost:4000/api/v1' : '/api/v1');

export class ApiError extends Error {
  status: number;
  code: string;
  details?: unknown;

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

async function requestJson<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE_URL}${path}`, {
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
    ...init,
  });

  const data = await res.json().catch(() => null);

  if (!res.ok) {
    throw new ApiError(
      res.status,
      data?.error ?? 'REQUEST_FAILED',
      data?.message ?? `Request failed (${res.status})`,
      data?.details
    );
  }

  return data as T;
}

// --- Core & Health ---
export interface HealthResponse {
  status: string;
  service: string;
  timestamp: string;
  uptimeSeconds: number;
  database: 'connected' | 'disconnected';
  bot: {
    status: string;
    tag: string | null;
    guilds: number;
  };
}

export interface AuthUser {
  id: number;
  discordId: string;
  username: string;
  globalName: string | null;
  avatar: string | null;
}

export interface AuthMeResponse {
  authenticated: boolean;
  user: AuthUser | null;
}

export type BotPresenceStatus = 'online' | 'offline' | 'missing_access';
export type ServerRole = 'owner' | 'administrator' | 'moderator' | 'editor' | 'viewer';

export interface ServerItem {
  id: number;
  discordGuildId: string;
  name: string;
  icon: string | null;
  iconUrl: string | null;
  ownerDiscordId: string;
  role: ServerRole;
  botPresent: boolean;
  botStatus: BotPresenceStatus;
  createdAt: string;
  updatedAt: string;
}

export interface ServersListResponse {
  servers: ServerItem[];
  total: number;
}

export interface InviteUrlResponse {
  url: string;
  guildId: string | null;
}

export interface ChannelAuditItem {
  id: string;
  name: string;
  type: 'text' | 'announcement';
  position: number;
  canView: boolean;
  canSend: boolean;
  canEmbed: boolean;
  ready: boolean;
  missingPermissions: string[];
}

export interface ChannelAuditResponse {
  serverId: number;
  discordGuildId: string;
  serverName: string;
  botStatus: BotPresenceStatus;
  workerMode: 'inline' | 'rest_fallback' | 'unavailable';
  note?: string;
  summary: {
    total: number;
    ready: number;
    needsAttention: number;
  };
  channels: ChannelAuditItem[];
}

export interface DisconnectServerResponse {
  ok: boolean;
  message: string;
  server: {
    serverId: number;
    discordGuildId: string;
    serverName: string;
  };
}

// --- Overview ---
export interface OverviewResponse {
  stats: {
    connectedServers: number;
    activeIntegrations: number;
    activeCommands: number;
    activeTimers: number;
    activeSubscriptions: number;
    notificationsSent: number;
    notificationsFailed: number;
  };
  recentLogs: {
    id: number;
    serverId: number | null;
    serverName: string | null;
    actorUsername: string | null;
    action: string;
    category: string;
    createdAt: string;
  }[];
}

// --- Activity Logs ---
export interface ActivityLogItem {
  id: number;
  serverId: number | null;
  serverName: string | null;
  actorUserId: number | null;
  actorUsername: string | null;
  action: string;
  category: string;
  metadata: Record<string, unknown> | null;
  createdAt: string;
}

export interface ActivityLogsResponse {
  logs: ActivityLogItem[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

// --- Custom Commands ---
export interface CustomCommandItem {
  id: number;
  serverId: number;
  trigger: string;
  response: string;
  permissionLevel: 'everyone' | 'moderator' | 'administrator';
  cooldownSeconds: number;
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
}

// --- Timers ---
export interface TimerItem {
  id: number;
  serverId: number;
  destinationChannelId: string;
  message: string;
  intervalSeconds: number;
  enabled: boolean;
  lastSentAt: string | null;
  createdAt: string;
  updatedAt: string;
}

// --- Moderation ---
export type ModerationRuleType =
  | 'anti_spam'
  | 'link_filter'
  | 'blocked_words'
  | 'caps_filter'
  | 'flood_protection';

export interface ModerationRuleConfig {
  action?: 'warn' | 'delete' | 'timeout';
  timeoutSeconds?: number;
  maxMessages?: number;
  windowSeconds?: number;
  maxCapsPercent?: number;
  minMessageLength?: number;
  blockedWords?: string[];
  allowedDomains?: string[];
  notes?: string;
}

export interface ModerationRuleItem {
  id: number;
  serverId: number;
  platform: string;
  ruleType: ModerationRuleType;
  configuration: ModerationRuleConfig;
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ModerationCapabilityItem {
  platform: string;
  status: string;
  capabilities: string[];
  note: string;
}

// --- Embeds & Templates ---
export interface EmbedField {
  name: string;
  value: string;
  inline: boolean;
}

export interface EmbedPayload {
  title: string;
  description: string;
  url: string;
  color: string;
  authorName: string;
  authorIconUrl: string;
  thumbnailUrl: string;
  imageUrl: string;
  footerText: string;
  timestamp: boolean;
  fields: EmbedField[];
}

export interface EmbedTemplateItem {
  id: number;
  serverId: number;
  name: string;
  template: EmbedPayload;
  createdAt: string;
  updatedAt: string;
}

// --- Notifications ---
export type NotificationProviderId =
  | 'youtube'
  | 'twitch'
  | 'tiktok'
  | 'instagram'
  | 'twitter'
  | 'reddit'
  | 'rss'
  | 'github'
  | 'webhooks';

export interface ProviderMetadata {
  id: NotificationProviderId;
  name: string;
  phase: string;
  availability: 'available' | 'requires_credentials' | 'limited_optional';
  availabilityLabel: string;
  envConfigured: boolean;
  description: string;
  targetLabel: string;
  targetPlaceholder: string;
  eventTypes: { value: string; label: string }[];
  notes: string;
}

export interface NotificationSubscriptionItem {
  id: number;
  serverId: number;
  integrationId: number;
  provider: NotificationProviderId;
  displayName: string;
  integrationStatus: 'active' | 'inactive' | 'error' | 'pending_credentials';
  sourceTarget: string;
  webhookUrl: string | null;
  destinationChannelId: string;
  eventType: string;
  templateId: number | null;
  templateName: string | null;
  filters: {
    keywords?: string[];
    roleMentionId?: string;
    pollIntervalMinutes?: number;
    flair?: string;
  };
  cooldownSeconds: number;
  enabled: boolean;
  lastCheckedAt: string | null;
  lastSentAt: string | null;
  createdAt: string;
  updatedAt: string;
}

// --- System ---
export interface IntegrationItem {
  id: number;
  serverId: number;
  provider: string;
  displayName: string;
  status: 'active' | 'inactive' | 'error' | 'pending_credentials';
  settings: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
}

export interface IntegrationsResponse {
  integrations: IntegrationItem[];
  providers: ProviderMetadata[];
  runtime: {
    discordOAuthConfigured: boolean;
    discordBotTokenConfigured: boolean;
    inlineBotEnabled: boolean;
    youtubeApiKeyConfigured: boolean;
    twitchConfigured: boolean;
  };
}

export interface ApiKeyItem {
  id: number;
  serverId: number;
  name: string;
  lastUsedAt: string | null;
  expiresAt: string | null;
  createdAt: string;
}

export interface ServerMemberItem {
  id: number;
  userId: number;
  discordId: string;
  username: string;
  globalName: string | null;
  avatar: string | null;
  role: ServerRole;
  createdAt: string;
  updatedAt: string;
}

export interface ServerSettingsData {
  language: 'id' | 'en';
  timezone: string;
  commandPrefix: string;
  botNickname: string | null;
  managerRoleIds: string[];
  updatesChannelId: string | null;
  disableModuleWarnings: boolean;
  logRetentionDays: number;
  defaultCooldownSeconds: number;
  allowRoleMentions: boolean;
}

// --- API Functions ---
export function fetchHealth(): Promise<HealthResponse> {
  return requestJson<HealthResponse>('/health');
}

export async function fetchAuthMe(): Promise<AuthMeResponse> {
  try {
    return await requestJson<AuthMeResponse>('/auth/me');
  } catch (err) {
    if (err instanceof ApiError && err.status === 401) {
      return { authenticated: false, user: null };
    }
    throw err;
  }
}

export function logoutUser(): Promise<{ ok: boolean }> {
  return requestJson<{ ok: boolean }>('/auth/logout', { method: 'POST' });
}

export function fetchOverview(): Promise<OverviewResponse> {
  return requestJson<OverviewResponse>('/overview');
}

export function fetchServers(): Promise<ServersListResponse> {
  return requestJson<ServersListResponse>('/servers');
}

export function fetchBotInviteUrl(guildId?: string): Promise<InviteUrlResponse> {
  const query = guildId ? `?guildId=${encodeURIComponent(guildId)}` : '';
  return requestJson<InviteUrlResponse>(`/servers/invite-url${query}`);
}

export function fetchServerChannels(serverId: number): Promise<ChannelAuditResponse> {
  return requestJson<ChannelAuditResponse>(`/servers/${serverId}/channels`);
}

export function disconnectServer(serverId: number): Promise<DisconnectServerResponse> {
  return requestJson<DisconnectServerResponse>(`/servers/${serverId}`, {
    method: 'DELETE',
  });
}

// Activity Logs
export function fetchActivityLogs(params: {
  serverId?: number;
  category?: string;
  search?: string;
  page?: number;
  limit?: number;
}): Promise<ActivityLogsResponse> {
  const qs = new URLSearchParams();
  if (params.serverId) qs.set('serverId', String(params.serverId));
  if (params.category) qs.set('category', params.category);
  if (params.search) qs.set('search', params.search);
  if (params.page) qs.set('page', String(params.page));
  if (params.limit) qs.set('limit', String(params.limit));
  const query = qs.toString();
  return requestJson<ActivityLogsResponse>(`/logs${query ? `?${query}` : ''}`);
}

// Custom Commands
export function fetchCommands(serverId: number): Promise<{ commands: CustomCommandItem[]; total: number }> {
  return requestJson(`/servers/${serverId}/commands`);
}

export function createCommand(
  serverId: number,
  body: {
    trigger: string;
    response: string;
    permissionLevel: 'everyone' | 'moderator' | 'administrator';
    cooldownSeconds: number;
    enabled: boolean;
  }
): Promise<{ command: CustomCommandItem }> {
  return requestJson(`/servers/${serverId}/commands`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export function updateCommand(
  serverId: number,
  commandId: number,
  body: Partial<{
    trigger: string;
    response: string;
    permissionLevel: 'everyone' | 'moderator' | 'administrator';
    cooldownSeconds: number;
    enabled: boolean;
  }>
): Promise<{ command: CustomCommandItem }> {
  return requestJson(`/servers/${serverId}/commands/${commandId}`, {
    method: 'PATCH',
    body: JSON.stringify(body),
  });
}

export function deleteCommand(serverId: number, commandId: number): Promise<{ ok: boolean }> {
  return requestJson(`/servers/${serverId}/commands/${commandId}`, { method: 'DELETE' });
}

// Timers
export function fetchTimers(serverId: number): Promise<{ timers: TimerItem[]; total: number }> {
  return requestJson(`/servers/${serverId}/timers`);
}

export function createTimer(
  serverId: number,
  body: {
    destinationChannelId: string;
    message: string;
    intervalSeconds: number;
    enabled: boolean;
  }
): Promise<{ timer: TimerItem }> {
  return requestJson(`/servers/${serverId}/timers`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export function updateTimer(
  serverId: number,
  timerId: number,
  body: Partial<{
    destinationChannelId: string;
    message: string;
    intervalSeconds: number;
    enabled: boolean;
  }>
): Promise<{ timer: TimerItem }> {
  return requestJson(`/servers/${serverId}/timers/${timerId}`, {
    method: 'PATCH',
    body: JSON.stringify(body),
  });
}

export function deleteTimer(serverId: number, timerId: number): Promise<{ ok: boolean }> {
  return requestJson(`/servers/${serverId}/timers/${timerId}`, { method: 'DELETE' });
}

// Moderation
export function fetchModerationRules(serverId: number): Promise<{
  rules: ModerationRuleItem[];
  total: number;
  capabilityMatrix: ModerationCapabilityItem[];
}> {
  return requestJson(`/servers/${serverId}/moderation`);
}

export function createModerationRule(
  serverId: number,
  body: {
    platform: 'discord';
    ruleType: ModerationRuleType;
    configuration: ModerationRuleConfig;
    enabled: boolean;
  }
): Promise<{ rule: ModerationRuleItem }> {
  return requestJson(`/servers/${serverId}/moderation`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export function updateModerationRule(
  serverId: number,
  ruleId: number,
  body: Partial<{
    ruleType: ModerationRuleType;
    configuration: ModerationRuleConfig;
    enabled: boolean;
  }>
): Promise<{ rule: ModerationRuleItem }> {
  return requestJson(`/servers/${serverId}/moderation/${ruleId}`, {
    method: 'PATCH',
    body: JSON.stringify(body),
  });
}

export function deleteModerationRule(serverId: number, ruleId: number): Promise<{ ok: boolean }> {
  return requestJson(`/servers/${serverId}/moderation/${ruleId}`, { method: 'DELETE' });
}

// Templates
export function fetchTemplates(serverId: number): Promise<{ templates: EmbedTemplateItem[]; total: number }> {
  return requestJson(`/servers/${serverId}/templates`);
}

export function createTemplate(
  serverId: number,
  body: { name: string; template: EmbedPayload }
): Promise<{ template: EmbedTemplateItem }> {
  return requestJson(`/servers/${serverId}/templates`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export function updateTemplate(
  serverId: number,
  templateId: number,
  body: Partial<{ name: string; template: EmbedPayload }>
): Promise<{ template: EmbedTemplateItem }> {
  return requestJson(`/servers/${serverId}/templates/${templateId}`, {
    method: 'PATCH',
    body: JSON.stringify(body),
  });
}

export function deleteTemplate(serverId: number, templateId: number): Promise<{ ok: boolean }> {
  return requestJson(`/servers/${serverId}/templates/${templateId}`, { method: 'DELETE' });
}

// Notifications
export function fetchNotificationProviders(): Promise<{ providers: ProviderMetadata[] }> {
  return requestJson('/notifications/providers');
}

export function fetchNotificationSubscriptions(
  serverId: number,
  provider?: NotificationProviderId
): Promise<{ subscriptions: NotificationSubscriptionItem[]; total: number }> {
  const query = provider ? `?provider=${encodeURIComponent(provider)}` : '';
  return requestJson(`/servers/${serverId}/notifications${query}`);
}

export function createNotificationSubscription(
  serverId: number,
  body: {
    provider: NotificationProviderId;
    displayName: string;
    sourceTarget: string;
    destinationChannelId: string;
    eventType: string;
    templateId?: number | null;
    filters?: {
      keywords?: string[];
      roleMentionId?: string;
      pollIntervalMinutes?: number;
      flair?: string;
      customEmbed?: {
        enabled?: boolean;
        title?: string;
        description?: string;
        color?: string;
        showThumbnail?: boolean;
        showLink?: boolean;
        showTimestamp?: boolean;
      };
    };
    cooldownSeconds: number;
    enabled: boolean;
  }
): Promise<{ subscription: NotificationSubscriptionItem; generatedSecret?: string }> {
  return requestJson(`/servers/${serverId}/notifications`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export function updateNotificationSubscription(
  serverId: number,
  subscriptionId: number,
  body: Partial<{
    displayName: string;
    sourceTarget: string;
    destinationChannelId: string;
    eventType: string;
    templateId: number | null;
    filters: Record<string, unknown>;
    cooldownSeconds: number;
    enabled: boolean;
  }>
): Promise<{ subscription: NotificationSubscriptionItem }> {
  return requestJson(`/servers/${serverId}/notifications/${subscriptionId}`, {
    method: 'PATCH',
    body: JSON.stringify(body),
  });
}

export function deleteNotificationSubscription(
  serverId: number,
  subscriptionId: number
): Promise<{ ok: boolean }> {
  return requestJson(`/servers/${serverId}/notifications/${subscriptionId}`, { method: 'DELETE' });
}

// Tools
export function sendTestNotification(
  serverId: number,
  body: {
    channelId: string;
    content?: string;
    templateId?: number | null;
    embed?: EmbedPayload;
  }
): Promise<{ ok: boolean; message: string; channelId: string; mode: string; messageId: string }> {
  return requestJson(`/servers/${serverId}/tools/test-notification`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

// System
export function fetchServerIntegrations(serverId: number): Promise<IntegrationsResponse> {
  return requestJson(`/servers/${serverId}/integrations`);
}

export function updateServerIntegration(
  serverId: number,
  integrationId: number,
  body: { displayName?: string; status?: 'active' | 'inactive' }
): Promise<{ ok: boolean }> {
  return requestJson(`/servers/${serverId}/integrations/${integrationId}`, {
    method: 'PATCH',
    body: JSON.stringify(body),
  });
}

export function deleteServerIntegration(serverId: number, integrationId: number): Promise<{ ok: boolean }> {
  return requestJson(`/servers/${serverId}/integrations/${integrationId}`, { method: 'DELETE' });
}

export function fetchApiKeys(serverId: number): Promise<{ apiKeys: ApiKeyItem[] }> {
  return requestJson(`/servers/${serverId}/api-keys`);
}

export function createApiKey(
  serverId: number,
  body: { name: string; expiresInDays?: number | null }
): Promise<{ apiKey: ApiKeyItem; plainTextKey: string }> {
  return requestJson(`/servers/${serverId}/api-keys`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export function revokeApiKey(serverId: number, keyId: number): Promise<{ ok: boolean }> {
  return requestJson(`/servers/${serverId}/api-keys/${keyId}`, { method: 'DELETE' });
}

export function fetchServerMembers(serverId: number): Promise<{ members: ServerMemberItem[] }> {
  return requestJson(`/servers/${serverId}/members`);
}

export function updateServerMemberRole(
  serverId: number,
  membershipId: number,
  role: ServerRole
): Promise<{ ok: boolean; role: ServerRole }> {
  return requestJson(`/servers/${serverId}/members/${membershipId}`, {
    method: 'PATCH',
    body: JSON.stringify({ role }),
  });
}

export function removeServerMember(serverId: number, membershipId: number): Promise<{ ok: boolean }> {
  return requestJson(`/servers/${serverId}/members/${membershipId}`, { method: 'DELETE' });
}

export function fetchServerSettings(serverId: number): Promise<{
  settings: ServerSettingsData;
  environment: { nodeEnv: string; inlineBotEnabled: boolean };
}> {
  return requestJson(`/servers/${serverId}/settings`);
}

export function updateServerSettings(
  serverId: number,
  body: Partial<ServerSettingsData>
): Promise<{
  ok: boolean;
  settings: ServerSettingsData;
  nicknameSyncStatus?: 'synced' | 'skipped' | 'failed';
}> {
  return requestJson(`/servers/${serverId}/settings`, {
    method: 'PATCH',
    body: JSON.stringify(body),
  });
}

// --- Phase 2: Discord Modules, Guild Info & Server Stats ---
export interface DiscordModuleItem {
  key: string;
  name: string;
  category: 'moderation' | 'members' | 'automation' | 'integrations';
  description: string;
  settingsPath: string;
  defaultEnabled: boolean;
  enabled: boolean;
  status: 'active' | 'disabled';
  updatedAt: string | null;
}

export interface ServerGuildInfoResponse {
  serverId: number;
  discordGuildId: string;
  name: string;
  iconUrl: string | null;
  botOnline: boolean;
  stats: {
    members: number;
    online: number;
    categories: number;
    textChannels: number;
    voiceChannels: number;
    roles: number;
  };
  roles: { id: string; name: string; color: string; managed: boolean }[];
}

export type StatsRange = 'today' | '7d' | '30d' | '90d';

export interface DailyStatPoint {
  date: string;
  memberCount: number;
  onlineCount: number;
  joins: number;
  leaves: number;
  netGrowth: number;
  messages: number;
  activeChatters: number;
  automodActions: number;
  modActions: number;
}

export interface ServerStatsResponse {
  serverId: number;
  range: StatsRange;
  timezone: string;
  trackingSince: string | null;
  excludesBots: true;
  compare: boolean;
  metrics: {
    members: { value: number; online: number; changePercent: number | null };
    joined: { value: number; changePercent: number | null };
    left: { value: number; changePercent: number | null };
    netGrowth: { value: number; changePercent: number | null };
    messages: { value: number; changePercent: number | null };
    avgDailyActiveChatters: { value: number; changePercent: number | null };
    automodActions: { value: number; changePercent: number | null };
    modActions: { value: number; changePercent: number | null };
  };
  series: DailyStatPoint[];
}

export function fetchServerModules(serverId: number): Promise<{
  serverId: number;
  canManage: boolean;
  modules: DiscordModuleItem[];
}> {
  return requestJson(`/servers/${serverId}/modules`);
}

export function toggleServerModule(
  serverId: number,
  moduleKey: string,
  enabled: boolean
): Promise<{ ok: boolean; module: DiscordModuleItem }> {
  return requestJson(`/servers/${serverId}/modules/${encodeURIComponent(moduleKey)}`, {
    method: 'PATCH',
    body: JSON.stringify({ enabled }),
  });
}

export function fetchServerGuildInfo(serverId: number): Promise<ServerGuildInfoResponse> {
  return requestJson(`/servers/${serverId}/info`);
}

export function fetchServerStats(
  serverId: number,
  range: StatsRange,
  compare: boolean
): Promise<ServerStatsResponse> {
  return requestJson(`/servers/${serverId}/stats?range=${range}&compare=${compare ? 'true' : 'false'}`);
}

export function getServerStatsCsvUrl(serverId: number, range: StatsRange): string {
  return `${API_BASE_URL}/servers/${serverId}/stats/export.csv?range=${range}`;
}

// --- Dyno-Style Server Management (Welcome, Server Logging, Cases, AFK) ---
export interface WelcomeConfig {
  welcomeEnabled: boolean;
  welcomeChannelId: string | null;
  welcomeMessage: string;
  welcomeUseEmbed: boolean;
  welcomeEmbedColor: string;
  autoRoleId: string | null;
  goodbyeEnabled: boolean;
  goodbyeChannelId: string | null;
  goodbyeMessage: string;
  goodbyeUseEmbed: boolean;
  goodbyeEmbedColor: string;
  updatedAt: string | null;
}

export interface GuildRoleOption {
  id: string;
  name: string;
  position: number;
  managed: boolean;
  assignableByBot: boolean;
}

export interface ServerLoggingConfig {
  enabled: boolean;
  logChannelId: string | null;
  events: {
    messageDelete: boolean;
    messageEdit: boolean;
    memberJoin: boolean;
    memberLeave: boolean;
    memberBan: boolean;
    memberUnban: boolean;
  };
  updatedAt: string | null;
}

export type ModerationCaseAction = 'warn' | 'timeout' | 'kick' | 'ban' | 'purge';

export interface ModerationCaseItem {
  id: number;
  serverId: number;
  caseNumber: number;
  action: ModerationCaseAction;
  targetDiscordId: string | null;
  targetUsername: string | null;
  moderatorDiscordId: string;
  moderatorUsername: string;
  reason: string | null;
  durationSeconds: number | null;
  channelId: string | null;
  metadata: Record<string, unknown>;
  createdAt: string;
}

export interface ModerationCasesResponse {
  cases: ModerationCaseItem[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

export interface AfkUserItem {
  id: number;
  userDiscordId: string;
  username: string;
  reason: string;
  setAt: string;
}

export function fetchWelcomeConfig(
  serverId: number
): Promise<{ config: WelcomeConfig; roles: GuildRoleOption[] }> {
  return requestJson(`/servers/${serverId}/welcome`);
}

export function updateWelcomeConfig(
  serverId: number,
  body: Partial<WelcomeConfig>
): Promise<{ ok: boolean; config: WelcomeConfig }> {
  return requestJson(`/servers/${serverId}/welcome`, {
    method: 'PATCH',
    body: JSON.stringify(body),
  });
}

export function fetchServerLoggingConfig(
  serverId: number
): Promise<{ config: ServerLoggingConfig }> {
  return requestJson(`/servers/${serverId}/logging`);
}

export function updateServerLoggingConfig(
  serverId: number,
  body: {
    enabled?: boolean;
    logChannelId?: string | null;
    events?: Partial<ServerLoggingConfig['events']>;
  }
): Promise<{ ok: boolean; config: ServerLoggingConfig }> {
  return requestJson(`/servers/${serverId}/logging`, {
    method: 'PATCH',
    body: JSON.stringify(body),
  });
}

export function fetchModerationCases(
  serverId: number,
  params: { action?: ModerationCaseAction; search?: string; page?: number; limit?: number } = {}
): Promise<ModerationCasesResponse> {
  const qs = new URLSearchParams();
  if (params.action) qs.set('action', params.action);
  if (params.search) qs.set('search', params.search);
  if (params.page) qs.set('page', String(params.page));
  if (params.limit) qs.set('limit', String(params.limit));
  const query = qs.toString();
  return requestJson(`/servers/${serverId}/moderation/cases${query ? `?${query}` : ''}`);
}

export function deleteModerationCase(serverId: number, caseId: number): Promise<{ ok: boolean }> {
  return requestJson(`/servers/${serverId}/moderation/cases/${caseId}`, { method: 'DELETE' });
}

export function fetchAfkUsers(serverId: number): Promise<{ afkUsers: AfkUserItem[] }> {
  return requestJson(`/servers/${serverId}/moderation/afk`);
}

// --- Phase 3: Live Stream Panel (BotRix Reference — Strictly Separated from Discord) ---
export type StreamPlatform = 'youtube' | 'twitch' | 'kick' | 'tiktok';
export type StreamCommandPermission = 'everyone' | 'member' | 'vip' | 'moderator' | 'broadcaster';

export interface StreamProfileData {
  id: number;
  userId: number;
  activePlatform: StreamPlatform;
  broadcastLanguage: string;
  channelHandle: string | null;
  channelId: string | null;
  donationLink: string | null;
  isLive: boolean;
  liveTitle: string | null;
  liveCategory: string | null;
  liveStartedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface StreamProfileResponse {
  profile: StreamProfileData;
  discordAccount: {
    discordId: string;
    username: string;
    globalName: string | null;
  };
  platformStatus: {
    youtubeApiConfigured: boolean;
    twitchApiConfigured: boolean;
    kickAvailable: boolean;
    tiktokAvailable: boolean;
  };
}

export interface StreamModerationConfig {
  capsEnabled: boolean;
  capsMaxPercent: number;
  capsMinLength: number;
  linksEnabled: boolean;
  linksAllowList: string[];
  emotesEnabled: boolean;
  emotesMaxCount: number;
  symbolsEnabled: boolean;
  symbolsMaxPercent: number;
  badWordsEnabled: boolean;
  badWordsList: string[];
  updatedAt: string | null;
}

export interface StreamCommandItem {
  id: number;
  streamProfileId: number;
  trigger: string;
  response: string;
  permissionLevel: StreamCommandPermission;
  cooldownSeconds: number;
  onlyWhenLive: boolean;
  usageCount: number;
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface StreamTimerItem {
  id: number;
  streamProfileId: number;
  name: string;
  message: string;
  intervalSeconds: number;
  minChatLines: number;
  onlyWhenLive: boolean;
  enabled: boolean;
  lastSentAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface StreamSimulateResponse {
  profileIsLive: boolean;
  platform: StreamPlatform;
  moderation: {
    blocked: boolean;
    reason: string | null;
    rule: 'caps' | 'links' | 'emotes' | 'symbols' | 'bad_words' | null;
  };
  commandReply: string | null;
  triggeredTimers: { timerId: number; name: string; message: string }[];
  chatLinesCounter: number;
}

export function fetchStreamProfile(): Promise<StreamProfileResponse> {
  return requestJson('/stream/profile');
}

export function updateStreamProfile(
  body: Partial<{
    activePlatform: StreamPlatform;
    broadcastLanguage: string;
    channelHandle: string | null;
    channelId: string | null;
    donationLink: string | null;
    isLive: boolean;
    liveTitle: string | null;
    liveCategory: string | null;
  }>
): Promise<{ ok: boolean; profile: StreamProfileData }> {
  return requestJson('/stream/profile', {
    method: 'PATCH',
    body: JSON.stringify(body),
  });
}

export function fetchStreamModeration(): Promise<{ config: StreamModerationConfig }> {
  return requestJson('/stream/bot/moderation');
}

export function updateStreamModeration(
  body: Partial<StreamModerationConfig>
): Promise<{ ok: boolean; config: StreamModerationConfig }> {
  return requestJson('/stream/bot/moderation', {
    method: 'PATCH',
    body: JSON.stringify(body),
  });
}

export function fetchStreamCommands(): Promise<{ commands: StreamCommandItem[]; total: number }> {
  return requestJson('/stream/bot/commands');
}

export function createStreamCommand(body: {
  trigger: string;
  response: string;
  permissionLevel: StreamCommandPermission;
  cooldownSeconds: number;
  onlyWhenLive: boolean;
  enabled: boolean;
}): Promise<{ command: StreamCommandItem }> {
  return requestJson('/stream/bot/commands', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export function updateStreamCommand(
  commandId: number,
  body: Partial<{
    trigger: string;
    response: string;
    permissionLevel: StreamCommandPermission;
    cooldownSeconds: number;
    onlyWhenLive: boolean;
    enabled: boolean;
  }>
): Promise<{ command: StreamCommandItem }> {
  return requestJson(`/stream/bot/commands/${commandId}`, {
    method: 'PATCH',
    body: JSON.stringify(body),
  });
}

export function deleteStreamCommand(commandId: number): Promise<{ ok: boolean }> {
  return requestJson(`/stream/bot/commands/${commandId}`, { method: 'DELETE' });
}

export function fetchStreamTimers(): Promise<{ timers: StreamTimerItem[]; total: number }> {
  return requestJson('/stream/bot/timers');
}

export function createStreamTimer(body: {
  name: string;
  message: string;
  intervalSeconds: number;
  minChatLines: number;
  onlyWhenLive: boolean;
  enabled: boolean;
}): Promise<{ timer: StreamTimerItem }> {
  return requestJson('/stream/bot/timers', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export function updateStreamTimer(
  timerId: number,
  body: Partial<{
    name: string;
    message: string;
    intervalSeconds: number;
    minChatLines: number;
    onlyWhenLive: boolean;
    enabled: boolean;
  }>
): Promise<{ timer: StreamTimerItem }> {
  return requestJson(`/stream/bot/timers/${timerId}`, {
    method: 'PATCH',
    body: JSON.stringify(body),
  });
}

export function deleteStreamTimer(timerId: number): Promise<{ ok: boolean }> {
  return requestJson(`/stream/bot/timers/${timerId}`, { method: 'DELETE' });
}

export function simulateStreamChat(body: {
  authorName: string;
  authorRole: StreamCommandPermission;
  message: string;
}): Promise<StreamSimulateResponse> {
  return requestJson('/stream/bot/simulate', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

// --- Phase 4: Stream Alerts, Widgets & OBS Overlays ---
export type StreamAlertEventType =
  | 'subscription'
  | 'super_chat'
  | 'tip'
  | 'member'
  | 'gifted_member'
  | 'jewels'
  | 'follow';

export type StreamWidgetType =
  | 'activity_feed'
  | 'chat_overlay'
  | 'donation_goal'
  | 'emote_combo'
  | 'end_credits'
  | 'cloud_tts';

export interface StreamAlertConfigItem {
  eventType: StreamAlertEventType;
  label: string;
  enabled: boolean;
  style: 'compact' | 'banner' | 'card';
  durationMs: number;
  templateText: string;
  settings: Record<string, unknown>;
  updatedAt: string | null;
}

export interface StreamAlertEventItem {
  id: number;
  eventType: StreamAlertEventType;
  actorName: string;
  amountDisplay: string | null;
  message: string | null;
  isTest: boolean;
  status: 'queued' | 'played' | 'skipped';
  createdAt: string;
}

export interface StreamWidgetItem {
  widgetType: StreamWidgetType;
  name: string;
  description: string;
  enabled: boolean;
  settings: Record<string, unknown>;
  updatedAt: string | null;
}

export function fetchStreamAlerts(): Promise<{
  overlayToken: string;
  tokenRotatedAt: string;
  configs: StreamAlertConfigItem[];
}> {
  return requestJson('/stream/alerts');
}

export function updateStreamAlertConfig(
  eventType: StreamAlertEventType,
  body: Partial<{
    enabled: boolean;
    style: 'compact' | 'banner' | 'card';
    durationMs: number;
    templateText: string;
    settings: Record<string, unknown>;
  }>
): Promise<{ ok: boolean; config: StreamAlertConfigItem }> {
  return requestJson(`/stream/alerts/${eventType}`, {
    method: 'PATCH',
    body: JSON.stringify(body),
  });
}

export function triggerStreamTestAlert(body: {
  eventType: StreamAlertEventType;
  actorName?: string;
  amountDisplay?: string | null;
  message?: string | null;
}): Promise<{ ok: boolean; event: StreamAlertEventItem & { renderedText: string } }> {
  return requestJson('/stream/alerts/test', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export function rotateStreamOverlayToken(): Promise<{
  ok: boolean;
  overlayToken: string;
  tokenRotatedAt: string;
}> {
  return requestJson('/stream/alerts/token/rotate', { method: 'POST' });
}

export function fetchStreamWidgets(): Promise<{
  overlayToken: string;
  widgets: StreamWidgetItem[];
}> {
  return requestJson('/stream/widgets');
}

export function updateStreamWidget(
  widgetType: StreamWidgetType,
  body: Partial<{ enabled: boolean; settings: Record<string, unknown> }>
): Promise<{ ok: boolean; widget: StreamWidgetItem }> {
  return requestJson(`/stream/widgets/${widgetType}`, {
    method: 'PATCH',
    body: JSON.stringify(body),
  });
}

export function fetchStreamActivityFeed(): Promise<{ events: StreamAlertEventItem[] }> {
  return requestJson('/stream/widgets/activity-feed');
}

export function replayStreamAlert(eventId: number): Promise<{ ok: boolean; eventId: number }> {
  return requestJson(`/stream/widgets/activity-feed/${eventId}/replay`, { method: 'POST' });
}

export function sendStreamOverlayControl(
  action: 'mute' | 'unmute' | 'pause' | 'resume' | 'skip'
): Promise<{ ok: boolean; action: string }> {
  return requestJson('/stream/widgets/activity-feed/control', {
    method: 'POST',
    body: JSON.stringify({ action }),
  });
}

export function fetchPublicOverlayConfig(token: string): Promise<{
  alerts: StreamAlertConfigItem[];
  widgets: StreamWidgetItem[];
  recentEvents: StreamAlertEventItem[];
}> {
  return requestJson(`/overlays/${encodeURIComponent(token)}/config`);
}

// --- Phase 5: Discord Tickets & Forms + Stream Loyalty & Mini-Games ---
export interface DiscordTicketItem {
  id: number;
  serverId: number;
  ticketNumber: number;
  title: string;
  openerDiscordId: string;
  openerUsername: string;
  channelId: string | null;
  status: 'open' | 'closed';
  assignedStaffUsername: string | null;
  transcriptText: string | null;
  createdAt: string;
  closedAt: string | null;
}

export interface DiscordFormItem {
  id: number;
  serverId: number;
  title: string;
  description: string | null;
  destinationChannelId: string | null;
  questions: string[];
  enabled: boolean;
  submissionCount: number;
  createdAt: string;
}

export interface StreamLoyaltyConfig {
  enabled: boolean;
  currencyName: string;
  pointsPerMinute: number;
  pointsPerChat: number;
  subMultiplier: number;
}

export interface StreamLoyaltyEntry {
  viewerName: string;
  points: number;
  updatedAt: string;
}

export interface StreamMinigameItem {
  gameKey: 'roulette' | 'duel' | 'slots' | 'heist';
  name: string;
  description: string;
  enabled: boolean;
  minBet: number;
  maxBet: number;
  cooldownSeconds: number;
  winChancePercent: number;
}

export function fetchDiscordTickets(serverId: number): Promise<{ tickets: DiscordTicketItem[] }> {
  return requestJson(`/servers/${serverId}/tickets`);
}

export function createDiscordTicket(
  serverId: number,
  body: { title: string; channelId?: string | null }
): Promise<{ ok: boolean; id: number; ticketNumber: number }> {
  return requestJson(`/servers/${serverId}/tickets`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export function updateDiscordTicket(
  serverId: number,
  ticketId: number,
  body: Partial<{ status: 'open' | 'closed'; assignedStaffUsername: string | null; transcriptText: string | null }>
): Promise<{ ok: boolean }> {
  return requestJson(`/servers/${serverId}/tickets/${ticketId}`, {
    method: 'PATCH',
    body: JSON.stringify(body),
  });
}

export function fetchDiscordForms(serverId: number): Promise<{ forms: DiscordFormItem[] }> {
  return requestJson(`/servers/${serverId}/forms`);
}

export function createDiscordForm(
  serverId: number,
  body: { title: string; description?: string | null; destinationChannelId?: string | null; questions: string[] }
): Promise<{ ok: boolean; id: number }> {
  return requestJson(`/servers/${serverId}/forms`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export function deleteDiscordForm(serverId: number, formId: number): Promise<{ ok: boolean }> {
  return requestJson(`/servers/${serverId}/forms/${formId}`, { method: 'DELETE' });
}

export function submitDiscordForm(
  serverId: number,
  formId: number,
  body: { answers: string[] }
): Promise<{ ok: boolean; submissionId: number; forwardedToDiscord: boolean }> {
  return requestJson(`/servers/${serverId}/forms/${formId}/submit`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export function fetchStreamLoyalty(): Promise<{
  config: StreamLoyaltyConfig;
  leaderboard: StreamLoyaltyEntry[];
}> {
  return requestJson('/stream/loyalty');
}

export function updateStreamLoyalty(config: StreamLoyaltyConfig): Promise<{ ok: boolean; config: StreamLoyaltyConfig }> {
  return requestJson('/stream/loyalty', {
    method: 'PATCH',
    body: JSON.stringify(config),
  });
}

export function adjustStreamLoyalty(body: {
  viewerName: string;
  delta: number;
}): Promise<{ ok: boolean; viewerName: string; points: number }> {
  return requestJson('/stream/loyalty/adjust', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export function fetchStreamMinigames(): Promise<{ minigames: StreamMinigameItem[] }> {
  return requestJson('/stream/minigames');
}

export function updateStreamMinigame(
  gameKey: StreamMinigameItem['gameKey'],
  body: Partial<Pick<StreamMinigameItem, 'enabled' | 'minBet' | 'maxBet' | 'cooldownSeconds' | 'winChancePercent'>>
): Promise<{ ok: boolean }> {
  return requestJson(`/stream/minigames/${gameKey}`, {
    method: 'PATCH',
    body: JSON.stringify(body),
  });
}

export function playStreamMinigame(body: {
  gameKey: StreamMinigameItem['gameKey'];
  viewerName: string;
  bet: number;
}): Promise<{ ok: boolean; won: boolean; delta: number; newBalance: number }> {
  return requestJson('/stream/minigames/play', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

// --- Sprint 2 & Sprint 3: YouTube Live Connection & OAuth 2.0 Nightbot ---
export interface YouTubeLiveStatusResponse {
  status: 'connected' | 'disconnected' | 'error';
  mode: 'oauth_nightbot' | 'read_only_api_key';
  apiKeyConfigured: boolean;
  oauthConnected: boolean;
  botTokenSource?: 'global_bot' | 'streamer_fallback' | 'none';
  writeActionsSent: number;
  writeQuotaBlocked: boolean;
  discordAnnouncementStatus?: 'sent' | 'skipped_duplicate' | 'no_channel_configured' | 'failed' | null;
  discordAnnouncementsSent?: number;
  newSubscribersDetected?: number;
  subscriberQuotaBlocked?: boolean;
  videoId: string | null;
  liveChatId: string | null;
  liveTitle: string | null;
  messagesProcessed: number;
  alertsTriggered: number;
  pollingIntervalMs: number;
  connectedAt: string | null;
  lastPolledAt: string | null;
  lastError: string | null;
}

export interface YouTubeOAuthStatusResponse {
  configured: boolean;
  connected: boolean;
  channelId: string | null;
  channelTitle: string | null;
  scopes: string | null;
  expiresAt: string | null;
  botConfigured: boolean;
  botChannelTitle: string | null;
  botTokenSource: 'global_bot' | 'streamer_fallback' | 'none';
  mode: 'oauth_nightbot' | 'read_only_api_key';
}

export function fetchYouTubeLiveStatus(): Promise<YouTubeLiveStatusResponse> {
  return requestJson('/stream/live/status');
}

export function connectYouTubeLive(body: {
  videoUrl?: string;
  videoId?: string;
}): Promise<{ ok: boolean; live: YouTubeLiveStatusResponse }> {
  return requestJson('/stream/live/connect', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export function disconnectYouTubeLive(): Promise<{ ok: boolean; live: YouTubeLiveStatusResponse }> {
  return requestJson('/stream/live/disconnect', { method: 'POST' });
}

export function fetchYouTubeOAuthStatus(): Promise<YouTubeOAuthStatusResponse> {
  return requestJson('/stream/auth/google/status');
}

export function disconnectYouTubeOAuth(): Promise<{ ok: boolean }> {
  return requestJson('/stream/auth/google/disconnect', { method: 'POST' });
}

export function triggerStreamTestChat(body: {
  authorName?: string;
  authorRole?: 'everyone' | 'member' | 'vip' | 'moderator' | 'broadcaster' | 'bot';
  platform?: 'youtube' | 'tiktok';
  message?: string;
}): Promise<{
  ok: boolean;
  chat: {
    id: string;
    platform: 'youtube' | 'tiktok';
    authorName: string;
    authorRole: 'everyone' | 'member' | 'vip' | 'moderator' | 'broadcaster' | 'bot';
    message: string;
    isBot?: boolean;
    timestamp: string;
  };
}> {
  return requestJson('/stream/widgets/test-chat', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

// --- Desktop Transparent Live Chat Overlay (Restream-Style) ---
export interface DesktopChatOverlayConfig {
  fontFamily: 'Inter' | 'JetBrains Mono' | 'Roboto' | 'Poppins';
  fontSize: number;
  textColor: string;
  authorColor: string;
  badgeColors: {
    owner: string;
    moderator: string;
    member: string;
    donator: string;
  };
  backgroundColor: string;
  borderRadius: number;
  maxMessages: number;
  autoFadeSeconds: number;
  chatDirection: 'bottom' | 'top';
  showTimestamps: boolean;
  showAvatars: boolean;
  showPlatformBadge: boolean;
  platformFilter: 'all' | 'youtube' | 'tiktok';
  customCss: string;
}

export function fetchDesktopChatManage(): Promise<{
  ok: boolean;
  overlayToken: string;
  tokenRotatedAt: string;
  config: DesktopChatOverlayConfig;
  downloadInfo?: {
    available: boolean;
    mode: 'external_url' | 'local_file' | 'not_built_yet';
    fileName: string | null;
    downloadUrl: string;
  };
}> {
  return requestJson('/overlay/chat/manage');
}

export function regenerateDesktopOverlayToken(): Promise<{
  ok: boolean;
  overlayToken: string;
  tokenRotatedAt: string;
}> {
  return requestJson('/overlay/chat/token/regenerate', {
    method: 'POST',
  });
}

export function saveDesktopChatConfig(
  body: Partial<DesktopChatOverlayConfig> & { regenerateToken?: boolean }
): Promise<{
  ok: boolean;
  config: DesktopChatOverlayConfig;
  overlayToken: string;
  tokenRotatedAt: string;
}> {
  return requestJson('/overlay/chat/config', {
    method: 'PUT',
    body: JSON.stringify(body),
  });
}

export async function fetchPublicDesktopChatConfig(
  token: string
): Promise<{ ok: boolean; config: DesktopChatOverlayConfig }> {
  const res = await fetch(
    `/api/overlay/chat/config?token=${encodeURIComponent(token)}`,
    { credentials: 'omit' }
  );
  if (!res.ok) {
    const errBody = await res.json().catch(() => null);
    throw new Error(errBody?.message || `Overlay token tidak valid (HTTP ${res.status})`);
  }
  return res.json();
}

// --- TikTok Live Reader & Safe Bot Sender ---
export interface TikTokLiveStatusResponse {
  tiktokEnabled: boolean;
  tiktokUsername: string;
  tiktokBotEnabled: boolean;
  hasBotSession: boolean;
  overlayPlatformMode: 'all' | 'youtube' | 'tiktok';
  status: 'connected' | 'connecting' | 'room_offline' | 'disconnected' | 'error';
  botStatus: 'ready' | 'unconfigured' | 'session_expired' | 'rate_limited';
  roomId: string | null;
  messagesProcessed: number;
  giftsProcessed: number;
  botMessagesSent: number;
  connectedAt: string | null;
  lastError: string | null;
}

export function fetchTikTokLiveStatus(): Promise<TikTokLiveStatusResponse> {
  return requestJson('/stream/tiktok/status');
}

export function updateTikTokLiveConfig(body: {
  tiktokEnabled?: boolean;
  tiktokUsername?: string;
  tiktokBotEnabled?: boolean;
  botSessionId?: string;
  clearBotSession?: boolean;
  overlayPlatformMode?: 'all' | 'youtube' | 'tiktok';
}): Promise<{ ok: boolean; tiktok: TikTokLiveStatusResponse }> {
  return requestJson('/stream/tiktok/config', {
    method: 'PUT',
    body: JSON.stringify(body),
  });
}

export function connectTikTokLive(): Promise<{ ok: boolean; tiktok: TikTokLiveStatusResponse }> {
  return requestJson('/stream/tiktok/connect', { method: 'POST' });
}

export function disconnectTikTokLive(): Promise<{ ok: boolean; tiktok: TikTokLiveStatusResponse }> {
  return requestJson('/stream/tiktok/disconnect', { method: 'POST' });
}
