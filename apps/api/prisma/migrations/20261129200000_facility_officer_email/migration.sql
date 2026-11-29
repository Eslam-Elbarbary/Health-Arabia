-- The hospital's own email becomes the login of its account. The recruitment officer's email is a separate contact
-- field (display / contact only). Until now the officer's email was the login.
ALTER TABLE "Facility" ADD COLUMN "officerEmail" TEXT;

-- 1. Keep every current login as the officer's email.
UPDATE "Facility" f
SET "officerEmail" = u."email"
FROM "User" u
WHERE u."id" = f."userId" AND f."officerEmail" IS NULL;

-- 2. Move the login to the hospital email where that is safe: a real address, used by one hospital only and
--    not already the login of any other account. Everything else keeps its current login (nothing is lost).
UPDATE "User" u
SET "email" = lower(btrim(f."hospitalEmail"))
FROM "Facility" f
WHERE f."userId" = u."id"
  AND u."role" = 'FACILITY'
  AND f."hospitalEmail" IS NOT NULL
  AND lower(btrim(f."hospitalEmail")) ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
  AND lower(btrim(f."hospitalEmail")) <> u."email"
  AND (SELECT count(*) FROM "Facility" f2 WHERE lower(btrim(f2."hospitalEmail")) = lower(btrim(f."hospitalEmail"))) = 1
  AND NOT EXISTS (SELECT 1 FROM "User" other WHERE other."email" = lower(btrim(f."hospitalEmail")) AND other."id" <> u."id");
