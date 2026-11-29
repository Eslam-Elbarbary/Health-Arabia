-- Fresh-database compatibility for 20261108100000_hospital_plans.
-- That migration inserts plans priced in SAR (FK to "Currency"), but no earlier migration creates Currency rows
-- (reference seeds do), so it fails on an empty database. This migration is dated just before it so a fresh
-- database creates SAR first. Existing databases (already past hospital_plans) apply it as a no-op:
-- ON CONFLICT DO NOTHING never overwrites an admin-edited row. The applied migration is left untouched.
INSERT INTO "Currency" ("code", "nameEn", "nameAr", "symbol", "isActive", "sortOrder", "updatedAt")
VALUES ('SAR', 'Saudi Riyal', 'ريال سعودي', 'ر.س', true, 0, CURRENT_TIMESTAMP)
ON CONFLICT ("code") DO NOTHING;
