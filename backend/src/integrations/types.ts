export interface NormalizedNotificationItem {
  providerEventId: string;
  title: string;
  description: string;
  url: string;
  author?: string;
  thumbnailUrl?: string;
  imageUrl?: string;
  category?: string;
  publishedAt: string;
  rawPayload: Record<string, unknown>;
}
