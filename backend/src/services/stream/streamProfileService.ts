import type { ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { z } from 'zod';
import { dbPool } from '../../database/pool.js';
import { recordActivityLog } from '../activityLogService.js';

export type StreamPlatform = 'youtube' | 'twitch' | 'kick' | 'tiktok';

export interface StreamProfileDto {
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

interface StreamProfileRow extends RowDataPacket {
  id: number;
  user_id: number;
  active_platform: StreamPlatform;
  broadcast_language: string;
  channel_handle: string | null;
  channel_id: string | null;
  donation_link: string | null;
  is_live: number;
  live_title: string | null;
  live_category: string | null;
  live_started_at: Date | null;
  created_at: Date;
  updated_at: Date;
}

export const updateStreamProfileSchema = z.object({
  activePlatform: z.enum(['youtube', 'twitch', 'kick', 'tiktok']).optional(),
  broadcastLanguage: z.string().trim().min(2).max(16).optional(),
  channelHandle: z
    .union([z.string().trim().max(120), z.null()])
    .transform((v) => (v && v.length > 0 ? v : null))
    .optional(),
  channelId: z
    .union([z.string().trim().max(120), z.null()])
    .transform((v) => (v && v.length > 0 ? v : null))
    .optional(),
  donationLink: z
    .union([
      z
        .string()
        .trim()
        .max(500)
        .refine(
          (v) => v === '' || /^https?:\/\//i.test(v),
          'Link donasi harus diawali http:// atau https://'
        ),
      z.null(),
    ])
    .transform((v) => (v && v.length > 0 ? v : null))
    .optional(),
  isLive: z.boolean().optional(),
  liveTitle: z
    .union([z.string().trim().max(255), z.null()])
    .transform((v) => (v && v.length > 0 ? v : null))
    .optional(),
  liveCategory: z
    .union([z.string().trim().max(120), z.null()])
    .transform((v) => (v && v.length > 0 ? v : null))
    .optional(),
});

function mapRow(row: StreamProfileRow): StreamProfileDto {
  return {
    id: Number(row.id),
    userId: Number(row.user_id),
    activePlatform: row.active_platform,
    broadcastLanguage: row.broadcast_language,
    channelHandle: row.channel_handle,
    channelId: row.channel_id,
    donationLink: row.donation_link,
    isLive: Boolean(row.is_live),
    liveTitle: row.live_title,
    liveCategory: row.live_category,
    liveStartedAt: row.live_started_at ? new Date(row.live_started_at).toISOString() : null,
    createdAt: new Date(row.created_at).toISOString(),
    updatedAt: new Date(row.updated_at).toISOString(),
  };
}

export async function getOrCreateStreamProfile(userId: number): Promise<StreamProfileDto> {
  const [rows] = await dbPool.execute<StreamProfileRow[]>(
    'SELECT * FROM stream_profiles WHERE user_id = ? LIMIT 1',
    [userId]
  );

  if (rows[0]) {
    return mapRow(rows[0]);
  }

  await dbPool.execute<ResultSetHeader>(
    `INSERT IGNORE INTO stream_profiles (user_id, active_platform, broadcast_language)
     VALUES (?, 'youtube', 'id')`,
    [userId]
  );

  const [createdRows] = await dbPool.execute<StreamProfileRow[]>(
    'SELECT * FROM stream_profiles WHERE user_id = ? LIMIT 1',
    [userId]
  );
  return mapRow(createdRows[0]);
}

export async function updateStreamProfile(
  userId: number,
  input: z.infer<typeof updateStreamProfileSchema>
): Promise<StreamProfileDto> {
  const current = await getOrCreateStreamProfile(userId);

  const nextPlatform = input.activePlatform ?? current.activePlatform;
  const nextLanguage = input.broadcastLanguage ?? current.broadcastLanguage;
  const nextHandle = input.channelHandle !== undefined ? input.channelHandle : current.channelHandle;
  const nextChannelId = input.channelId !== undefined ? input.channelId : current.channelId;
  const nextDonation = input.donationLink !== undefined ? input.donationLink : current.donationLink;
  const nextIsLive = input.isLive !== undefined ? input.isLive : current.isLive;
  const nextTitle = input.liveTitle !== undefined ? input.liveTitle : current.liveTitle;
  const nextCategory = input.liveCategory !== undefined ? input.liveCategory : current.liveCategory;

  let nextStartedAt: Date | null = current.liveStartedAt ? new Date(current.liveStartedAt) : null;
  if (input.isLive === true && !current.isLive) {
    nextStartedAt = new Date();
  } else if (input.isLive === false) {
    nextStartedAt = null;
  }

  await dbPool.execute(
    `UPDATE stream_profiles
     SET active_platform = ?,
         broadcast_language = ?,
         channel_handle = ?,
         channel_id = ?,
         donation_link = ?,
         is_live = ?,
         live_title = ?,
         live_category = ?,
         live_started_at = ?
     WHERE id = ?`,
    [
      nextPlatform,
      nextLanguage,
      nextHandle,
      nextChannelId,
      nextDonation,
      nextIsLive ? 1 : 0,
      nextTitle,
      nextCategory,
      nextStartedAt,
      current.id,
    ]
  );

  await recordActivityLog({
    actorUserId: userId,
    action: 'stream.profile.updated',
    category: 'stream',
    metadata: {
      activePlatform: nextPlatform,
      isLive: nextIsLive,
      channelHandle: nextHandle,
    },
  });

  return getOrCreateStreamProfile(userId);
}
