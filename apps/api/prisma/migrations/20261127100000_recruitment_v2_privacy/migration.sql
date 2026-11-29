-- Recruitment V2: reversible, admin-controlled privacy permissions + public job privacy.
-- PREPARED FOR REVIEW. Apply to a throwaway copy first (backup -> restore -> migrate deploy), then production.
--
-- Design
--   * Privacy is independent from the recruitment lifecycle. Three reversible permissions per hire-request item
--     live on "IdentityRelease": doctorIdentityVisible, hospitalIdentityVisible, communicationEnabled.
--   * The legacy terminal statuses are kept and not overloaded: status = 'APPROVED' now only records that the
--     doctor's identity was granted at least once (needed by existing triggers); REVOKED stays final and is used
--     only when a case is closed. Suspending a permission never sets REVOKED and never closes the item.
--   * Closing a case (item REJECTED / WITHDRAWN / CANCELLED) clears every permission.
--   * Messages require communicationEnabled; a conversation can only be created while it is enabled.
--
-- Conservative backfill (existing rows) - never expands legacy permissions
--   * OPEN case (item.closedAt IS NULL) with status = 'APPROVED' -> doctorIdentityVisible = true
--     (the admin explicitly disclosed the doctor before; this keeps exactly that access).
--   * COMPLETED case (item.closedAt IS NOT NULL: HIRED / REJECTED / WITHDRAWN / CANCELLED) -> all permissions
--     false. Completed cases are archived: outcome visible to both parties, full history for admins, no new
--     permissions, messages or offers, historical private information restricted.
--   * hospitalIdentityVisible and communicationEnabled are false for every row (never granted as separate
--     permissions before). Conversations and messages are kept unchanged; nothing is deleted.
--   * One AuditLog row per release.
--
-- Lifecycle rules enforced by triggers
--   * Completing a case (any closedAt, including HIRED) clears all three permissions.
--   * No permission can be granted on a completed case (archived; cannot be reopened through privacy).
--
-- Rollback (manual, NOT lossless): drop the new columns/constraints/trigger and restore the previous function
--   bodies (see migration 20261126100000_admin_disclosure_and_offers and 20261025133044_stage2_closure).
--   Permission changes recorded after this migration are lost (their AuditLog rows remain).

-- 1. Columns -------------------------------------------------------------------------------------
ALTER TABLE "IdentityRelease"
  ADD COLUMN "doctorIdentityVisible"     BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "doctorIdentityChangedAt"   TIMESTAMP(3),
  ADD COLUMN "hospitalIdentityVisible"   BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "hospitalIdentityChangedAt" TIMESTAMP(3),
  ADD COLUMN "communicationEnabled"      BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "communicationChangedAt"    TIMESTAMP(3),
  ADD COLUMN "permissionsChangedById"    UUID;

ALTER TABLE "Job"
  ADD COLUMN "hideCity"             BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "identityReviewedAt"   TIMESTAMP(3),
  ADD COLUMN "identityReviewedById" UUID,
  ADD COLUMN "identityReviewNote"   TEXT;

-- 2. Conservative backfill -----------------------------------------------------------------------
UPDATE "IdentityRelease" r
   SET "doctorIdentityVisible" = true,
       "doctorIdentityChangedAt" = COALESCE(r."decidedAt", r."updatedAt"),
       "permissionsChangedById" = r."decidedById"
  FROM "HireRequestItem" i
 WHERE i."id" = r."hireRequestItemId"
   AND i."closedAt" IS NULL
   AND r."status"::text = 'APPROVED';

INSERT INTO "AuditLog" ("id", "actorId", "action", "entityType", "entityId", "metadata", "createdAt")
SELECT gen_random_uuid(), NULL, 'RECRUITMENT_PERMISSIONS_BACKFILLED', 'IdentityRelease', r."id"::text,
       jsonb_build_object(
         'legacyStatus', r."status"::text,
         'caseCompleted', (i."closedAt" IS NOT NULL),
         'itemStatus', i."status"::text,
         'doctorIdentityVisible', r."doctorIdentityVisible",
         'hospitalIdentityVisible', false,
         'communicationEnabled', false,
         'migration', '20261127100000_recruitment_v2_privacy'
       ),
       CURRENT_TIMESTAMP
  FROM "IdentityRelease" r
  JOIN "HireRequestItem" i ON i."id" = r."hireRequestItemId";

-- 3. Integrity constraints -----------------------------------------------------------------------
-- Direct communication can never bypass both identity permissions.
ALTER TABLE "IdentityRelease" ADD CONSTRAINT "IdentityRelease_communication_requires_identities"
  CHECK (NOT "communicationEnabled" OR ("doctorIdentityVisible" AND "hospitalIdentityVisible"));

-- The doctor's identity is visible only on a release the admin approved at least once.
ALTER TABLE "IdentityRelease" ADD CONSTRAINT "IdentityRelease_doctor_identity_requires_approval"
  CHECK (NOT "doctorIdentityVisible" OR "status"::text = 'APPROVED');

-- A revoked (terminated) release grants nothing.
ALTER TABLE "IdentityRelease" ADD CONSTRAINT "IdentityRelease_revoked_grants_nothing"
  CHECK ("status"::text <> 'REVOKED' OR NOT ("doctorIdentityVisible" OR "hospitalIdentityVisible" OR "communicationEnabled"));

-- 4. Triggers ------------------------------------------------------------------------------------
-- Cancelling an item revokes its approved release (unchanged behaviour) and now also clears every permission,
-- which the new CHECK requires.
CREATE OR REPLACE FUNCTION "revoke_release_on_item_cancelled"() RETURNS trigger AS $$
BEGIN
  IF NEW."status"::text = 'CANCELLED' AND OLD."status"::text <> 'CANCELLED' THEN
    UPDATE "IdentityRelease"
      SET "status" = 'REVOKED', "revokedAt" = now(),
          "revocationReason" = 'HIRE_REQUEST_CANCELLED',
          "doctorIdentityVisible" = false, "hospitalIdentityVisible" = false, "communicationEnabled" = false,
          "updatedAt" = now()
      WHERE "hireRequestItemId" = NEW."id" AND "status"::text = 'APPROVED';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- Completing a case (hire or closure) archives it: every permission is cleared.
CREATE FUNCTION "clear_permissions_on_item_closed"() RETURNS trigger AS $$
BEGIN
  IF NEW."closedAt" IS NOT NULL AND OLD."closedAt" IS NULL THEN
    UPDATE "IdentityRelease"
      SET "doctorIdentityVisible" = false, "hospitalIdentityVisible" = false, "communicationEnabled" = false,
          "updatedAt" = now()
      WHERE "hireRequestItemId" = NEW."id"
        AND ("doctorIdentityVisible" OR "hospitalIdentityVisible" OR "communicationEnabled");
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "HireRequestItem_clear_permissions_on_closed"
  AFTER UPDATE OF "status", "closedAt" ON "HireRequestItem"
  FOR EACH ROW EXECUTE FUNCTION "clear_permissions_on_item_closed"();

-- Permissions can be granted only while the case is open. Revoking is always allowed.
CREATE FUNCTION "identity_release_grant_requires_open_item"() RETURNS trigger AS $$
BEGIN
  IF ((NEW."doctorIdentityVisible" AND NOT OLD."doctorIdentityVisible")
      OR (NEW."hospitalIdentityVisible" AND NOT OLD."hospitalIdentityVisible")
      OR (NEW."communicationEnabled" AND NOT OLD."communicationEnabled"))
     AND EXISTS (
       SELECT 1 FROM "HireRequestItem"
       WHERE "id" = NEW."hireRequestItemId" AND "closedAt" IS NOT NULL
     ) THEN
    RAISE EXCEPTION 'Permissions cannot be granted on a completed (archived) recruitment case'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "IdentityRelease_grant_requires_open_item"
  BEFORE UPDATE OF "doctorIdentityVisible", "hospitalIdentityVisible", "communicationEnabled" ON "IdentityRelease"
  FOR EACH ROW EXECUTE FUNCTION "identity_release_grant_requires_open_item"();

-- A conversation can be created only while communication is enabled.
CREATE OR REPLACE FUNCTION "conversation_requires_released_identity"() RETURNS trigger AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM "IdentityRelease"
    WHERE "id" = NEW."identityReleaseId"
      AND "status"::text = 'APPROVED'
      AND "communicationEnabled"
  ) THEN
    RAISE EXCEPTION 'Conversation requires communication enabled by the platform'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- New messages require an active conversation with communication enabled (reversible pause), and a participant.
CREATE OR REPLACE FUNCTION "message_requires_active_released_conversation"() RETURNS trigger AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM "Conversation" c
    JOIN "IdentityRelease" r ON r."id" = c."identityReleaseId"
    WHERE c."id" = NEW."conversationId"
      AND c."status"::text = 'ACTIVE'
      AND r."status"::text = 'APPROVED'
      AND r."communicationEnabled"
  ) THEN
    RAISE EXCEPTION 'Messages require an active conversation with communication enabled'
      USING ERRCODE = 'check_violation';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM "ConversationParticipant"
    WHERE "conversationId" = NEW."conversationId" AND "userId" = NEW."senderId"
  ) THEN
    RAISE EXCEPTION 'Message sender must be a conversation participant'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
