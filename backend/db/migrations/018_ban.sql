-- Bans (issue #37). A user is banned while they have a ban row with unbanned_at IS NULL.
-- The ban table is the source of truth. "user".is_banned stays as a copy kept in sync by a
-- trigger, so the release deployed before this one (which reads the bare column) keeps working
-- while this migration runs ahead of the new code, and after a rollback.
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

-- Recompute the user's flag from the ban table on every change (ban, unban, re-ban, a row
-- deleted by hand) instead of setting true or false, so the copy cannot drift from the source.
-- On INSERT OLD is NULL and on DELETE NEW is NULL, so the IN list covers every case, including
-- a row moved to another user (both users are recomputed).
CREATE FUNCTION sync_user_is_banned() RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  UPDATE "user" u
  SET is_banned = EXISTS (SELECT 1 FROM ban b WHERE b.user_id = u.id AND b.unbanned_at IS NULL)
  WHERE u.id IN (OLD.user_id, NEW.user_id);
  RETURN NULL;
END;
$$;

CREATE TRIGGER ban_sync_user_is_banned
AFTER INSERT OR UPDATE OF unbanned_at, user_id OR DELETE ON ban
FOR EACH ROW EXECUTE FUNCTION sync_user_is_banned();

-- Later (its own issue): once no release we could roll back to reads the bare column, a new
-- migration drops this trigger and the column and replaces them with a function
-- is_banned(u "user"), so u.is_banned keeps working through functional notation.
