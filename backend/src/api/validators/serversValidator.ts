import { z } from 'zod';

export const inviteUrlQuerySchema = z.object({
  guildId: z
    .string()
    .regex(/^\d{17,20}$/, 'guildId must be a valid Discord snowflake ID')
    .optional(),
});

export const serverIdParamSchema = z.object({
  serverId: z.coerce
    .number()
    .int('serverId must be an integer')
    .positive('serverId must be a positive integer'),
});
