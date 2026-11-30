import { Router } from 'express';
import { withTransaction } from '../../db/transaction.js';
import { requireAuth } from '../../middleware/requireAuth.js';
import { parseBody } from '../../middleware/validate.js';
import { createReview } from './reviews.queries.js';
import { createReviewSchema } from './reviews.schemas.js';

export const reviewsRouter = Router();

// The signed-in student reviews one of their own completed, paid sessions.
reviewsRouter.post('/', requireAuth, async (req, res) => {
  res.set('Cache-Control', 'no-store');
  const input = parseBody(createReviewSchema, req.body);
  const review = await withTransaction((client) => createReview(client, res.locals.user.id, input));
  res.status(201).json({ review });
});
