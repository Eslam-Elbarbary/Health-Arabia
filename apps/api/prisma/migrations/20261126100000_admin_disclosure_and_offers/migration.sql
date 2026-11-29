-- Hiring workflow correction:
-- 1. Identity disclosure is the platform admin's decision. The doctor is no longer asked for consent,
--    so the database stops requiring doctorConsentStatus = 'GRANTED' (columns stay for old rows).
-- 2. A hospital can make an employment offer; only the candidate accepts or declines it.

-- 1. Admin-only identity disclosure -------------------------------------------------------------
ALTER TABLE "IdentityRelease" DROP CONSTRAINT IF EXISTS "IdentityRelease_approval_requires_consent";

-- Group chat requires an approved identity release (admin decision).
CREATE OR REPLACE FUNCTION "conversation_requires_released_identity"() RETURNS trigger AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM "IdentityRelease"
    WHERE "id" = NEW."identityReleaseId"
      AND "status"::text = 'APPROVED'
  ) THEN
    RAISE EXCEPTION 'Conversation requires an approved identity release'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- New messages require an active conversation with an approved identity release, and a participant sender.
CREATE OR REPLACE FUNCTION "message_requires_active_released_conversation"() RETURNS trigger AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM "Conversation" c
    JOIN "IdentityRelease" r ON r."id" = c."identityReleaseId"
    WHERE c."id" = NEW."conversationId"
      AND c."status"::text = 'ACTIVE'
      AND r."status"::text = 'APPROVED'
  ) THEN
    RAISE EXCEPTION 'Messages require an active conversation with an approved identity release'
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

-- 2. Employment offers --------------------------------------------------------------------------
CREATE TYPE "OfferStatus" AS ENUM ('PENDING', 'ACCEPTED', 'DECLINED', 'WITHDRAWN');

ALTER TYPE "NotificationType" ADD VALUE 'EMPLOYMENT_OFFER';

ALTER TABLE "HireRequestItem" ADD COLUMN     "offerNote" TEXT,
ADD COLUMN     "offerRespondedAt" TIMESTAMP(3),
ADD COLUMN     "offerResponseNote" TEXT,
ADD COLUMN     "offerStatus" "OfferStatus",
ADD COLUMN     "offeredAt" TIMESTAMP(3);

-- An offer always records when it was made, and an answer always records when it was given.
ALTER TABLE "HireRequestItem" ADD CONSTRAINT "HireRequestItem_offer_timestamp"
  CHECK (("offerStatus" IS NULL) = ("offeredAt" IS NULL));
ALTER TABLE "HireRequestItem" ADD CONSTRAINT "HireRequestItem_offer_response_timestamp"
  CHECK (("offerStatus"::text IN ('ACCEPTED', 'DECLINED')) = ("offerRespondedAt" IS NOT NULL));

-- An answered offer is final (a new offer needs a new hire request item).
CREATE FUNCTION "hire_request_item_offer_answer_is_final"() RETURNS trigger AS $$
BEGIN
  IF OLD."offerStatus"::text IN ('ACCEPTED', 'DECLINED')
     AND NEW."offerStatus" IS DISTINCT FROM OLD."offerStatus" THEN
    RAISE EXCEPTION 'An answered employment offer cannot be changed'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "HireRequestItem_offer_answer_is_final"
  BEFORE UPDATE OF "offerStatus" ON "HireRequestItem"
  FOR EACH ROW EXECUTE FUNCTION "hire_request_item_offer_answer_is_final"();
