import { Router } from 'express';
import {
  listActivityFeedEvents,
  listAlertConfigs,
  listWidgetConfigs,
  resolveProfileIdByOverlayToken,
} from '../../../services/stream/streamAlertsWidgetsService.js';
import { subscribeOverlayEvents } from '../../../services/stream/overlayEventBus.js';

/**
 * Public tokenized endpoints for OBS / Streamlabs Browser Sources.
 * Returns ONLY non-sensitive visual configuration & real-time overlay events.
 */
export const overlaysRouter = Router();

overlaysRouter.get('/:token/config', async (req, res, next) => {
  try {
    const profileId = await resolveProfileIdByOverlayToken(req.params.token);
    if (!profileId) {
      res.status(404).json({ error: 'INVALID_OVERLAY_TOKEN', message: 'Token overlay tidak valid atau sudah dirotasi.' });
      return;
    }

    const [alerts, widgets, recentEvents] = await Promise.all([
      listAlertConfigs(profileId),
      listWidgetConfigs(profileId),
      listActivityFeedEvents(profileId, 20),
    ]);

    res.json({
      alerts,
      widgets,
      recentEvents,
    });
  } catch (err) {
    next(err);
  }
});

overlaysRouter.get('/:token/stream', async (req, res, next) => {
  try {
    const profileId = await resolveProfileIdByOverlayToken(req.params.token);
    if (!profileId) {
      res.status(404).json({ error: 'INVALID_OVERLAY_TOKEN', message: 'Token overlay tidak valid.' });
      return;
    }

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    res.write(`event: connected\ndata: ${JSON.stringify({ ok: true, timestamp: new Date().toISOString() })}\n\n`);

    const unsubscribe = subscribeOverlayEvents(profileId, (payload) => {
      res.write(`event: ${payload.kind}\ndata: ${JSON.stringify(payload)}\n\n`);
    });

    const heartbeat = setInterval(() => {
      res.write(`: ping ${Date.now()}\n\n`);
    }, 25_000);

    req.on('close', () => {
      clearInterval(heartbeat);
      unsubscribe();
    });
  } catch (err) {
    next(err);
  }
});
