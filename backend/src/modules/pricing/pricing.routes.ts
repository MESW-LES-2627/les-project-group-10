import { Router } from 'express';
import { requireAdmin } from '../../middleware/requireAdmin.js';
import { requireAuth } from '../../middleware/requireAuth.js';
import { parseBody } from '../../middleware/validate.js';
import { basisPointsToPercent } from './pricing.js';
import { getFeeBasisPoints, setFeeBasisPoints } from './pricing.queries.js';
import { updateFeeSchema } from './pricing.schemas.js';

// Mounted at /api/admin/settings. The fee setting is admin-only, for reading as well as writing.
export const pricingRouter = Router();
pricingRouter.use(requireAuth, requireAdmin);

/** GET /api/admin/settings/platform-fee */
pricingRouter.get('/platform-fee', async (_req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json({ feePercent: basisPointsToPercent(await getFeeBasisPoints()) });
});

/** PUT /api/admin/settings/platform-fee  { "feePercent": 12.5 } */
pricingRouter.put('/platform-fee', async (req, res) => {
  const { feeBasisPoints } = parseBody(updateFeeSchema, req.body);
  const saved = await setFeeBasisPoints(feeBasisPoints, res.locals.user.id);
  res.json({ feePercent: basisPointsToPercent(saved) });
});
