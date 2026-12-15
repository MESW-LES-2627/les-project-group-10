-- Bans (issue #37). A user is banned while they have a ban row with unbanned_at IS NULL.
-- The ban table replaces the "user".is_banned flag, so there is one source of truth.
-- Unbanning closes the row (sets unbanned_at) instead of deleting it, so past bans and their
-- reasons are kept.
CREATE TABLE ban (
  id          UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     UUID        NOT NULL REFERENCES "user" (id) ON DELETE CASCADE,
  reason      TEXT        NOT NULL CHECK (length(btrim(reason)) BETWEEN 1 AND 500),
  banned_by   UUID        REFERENCES "user" (id) ON DELETE SET NULL, -- NULL: banned before 018
  banned_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  unbanned_at TIMESTAMPTZ,
  CONSTRAINT ban_unban_after_ban CHECK (unbanned_at IS NULL OR unbanned_at >= banned_at)
);

-- At most one active ban per user. Two admins banning the same user at the same moment get a
-- unique violation instead of two active bans.
CREATE UNIQUE INDEX ban_one_active_per_user ON ban (user_id) WHERE unbanned_at IS NULL;

-- Keep the bans that already exist.
INSERT INTO ban (user_id, reason)
SELECT id, 'Banned before ban reasons were recorded'
FROM "user"
WHERE is_banned;

ALTER TABLE "user" DROP COLUMN is_banned;

-- is_banned takes a whole "user" row. PostgreSQL lets a function with one row-type argument be
-- called like a column ("functional notation"): u.is_banned means is_banned(u). So the queries
-- that filtered on the old column (NOT u.is_banned) keep working unchanged.
-- The table name or alias must be written: a bare is_banned is not resolved this way.
CREATE FUNCTION is_banned(u "user") RETURNS boolean
LANGUAGE sql
STABLE
AS $$
  SELECT EXISTS (SELECT 1 FROM ban b WHERE b.user_id = u.id AND b.unbanned_at IS NULL)
$$;
