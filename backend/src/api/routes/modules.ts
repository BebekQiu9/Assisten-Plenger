import { Router } from 'express';
import { z } from 'zod';
import { requireAuth } from '../middleware/auth.js';
import { serverIdParamSchema } from '../validators/serversValidator.js';
import { requireUserServerAccess, type ServerRole } from '../../services/discordServerService.js';
import { listServerModules, setServerModuleEnabled } from '../../services/discordModuleService.js';

const ADMIN_ROLES: ServerRole[] = ['owner', 'administrator'];

const moduleKeyParamSchema = serverIdParamSchema.extend({
  moduleKey: z.string().trim().min(1).max(48),
});

const toggleModuleSchema = z.object({
  enabled: z.boolean(),
});

export const modulesRouter = Router({ mergeParams: true });
modulesRouter.use(requireAuth);

modulesRouter.get('/', async (req, res, next) => {
  try {
    const { serverId } = serverIdParamSchema.parse(req.params);
    const access = await requireUserServerAccess(req.user!.id, serverId);
    const modules = await listServerModules(serverId);

    res.json({
      serverId,
      canManage: ADMIN_ROLES.includes(access.role),
      modules,
    });
  } catch (err) {
    next(err);
  }
});

modulesRouter.patch('/:moduleKey', async (req, res, next) => {
  try {
    const { serverId, moduleKey } = moduleKeyParamSchema.parse(req.params);
    await requireUserServerAccess(req.user!.id, serverId, ADMIN_ROLES);
    const { enabled } = toggleModuleSchema.parse(req.body);

    const updated = await setServerModuleEnabled(serverId, moduleKey, enabled, req.user!.id);
    res.json({ ok: true, module: updated });
  } catch (err) {
    next(err);
  }
});
