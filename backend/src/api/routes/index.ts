import { Router } from 'express';
import { healthRouter } from './health.js';
import { authRouter } from './auth.js';
import { serversRouter } from './servers.js';
import { overviewRouter } from './overview.js';
import { logsRouter } from './logs.js';
import { commandsRouter } from './commands.js';
import { timersRouter } from './timers.js';
import { moderationRouter } from './moderation.js';
import { templatesRouter } from './templates.js';
import {
  incomingWebhookRouter,
  notificationsGlobalRouter,
  serverNotificationsRouter,
} from './notifications.js';
import { toolsRouter } from './tools.js';
import { systemRouter } from './system.js';
import { welcomeRouter } from './welcome.js';
import { serverLoggingRouter } from './logging.js';
import { modulesRouter } from './modules.js';
import { statsRouter } from './stats.js';
import { engagementRouter } from './engagement.js';
import { streamRouter } from './stream/index.js';
import { overlaysRouter } from './stream/overlays.js';

export const apiV1Router = Router();

apiV1Router.use('/health', healthRouter);
apiV1Router.use('/auth', authRouter);
apiV1Router.use('/overview', overviewRouter);
apiV1Router.use('/logs', logsRouter);
apiV1Router.use('/notifications', notificationsGlobalRouter);
apiV1Router.use('/webhooks/incoming', incomingWebhookRouter);
apiV1Router.use('/stream', streamRouter);
apiV1Router.use('/overlays', overlaysRouter);

apiV1Router.use('/servers', serversRouter);
apiV1Router.use('/servers/:serverId/commands', commandsRouter);
apiV1Router.use('/servers/:serverId/timers', timersRouter);
apiV1Router.use('/servers/:serverId/moderation', moderationRouter);
apiV1Router.use('/servers/:serverId/welcome', welcomeRouter);
apiV1Router.use('/servers/:serverId/logging', serverLoggingRouter);
apiV1Router.use('/servers/:serverId/templates', templatesRouter);
apiV1Router.use('/servers/:serverId/notifications', serverNotificationsRouter);
apiV1Router.use('/servers/:serverId/tools', toolsRouter);
apiV1Router.use('/servers/:serverId/modules', modulesRouter);
apiV1Router.use('/servers/:serverId', statsRouter);
apiV1Router.use('/servers/:serverId', engagementRouter);
apiV1Router.use('/servers/:serverId', systemRouter);
