import { requireRole } from './requireRole.js';

// Authorization, not authentication: must run after requireAuth, which sets res.locals.user
// and already rejects logged-out, deleted and banned accounts.
export const requireAdmin = requireRole('admin');
