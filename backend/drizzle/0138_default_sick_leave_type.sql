-- The default "Sick leave" type (CD-584, CD-577): every workspace gets one sick leave type marked
-- `is_default`, used when a record is confirmed without a type. Names are unique per workspace
-- regardless of case (`sick_leave_types_name_uq` on lower(name), matched here the same way, so
-- at most one row per workspace): a workspace that already has "Sick leave" gets that one marked (and active,
-- since the default can't be off); the others get a new "Sick leave" first in the list. Nothing
-- else changes: confirmed records keep their types. Safe to run again.
UPDATE "sick_leave_types" s
SET "is_default" = true, "active" = true
WHERE lower(s."name") = 'sick leave'
  AND NOT EXISTS (SELECT 1 FROM "sick_leave_types" d WHERE d."tenant_id" = s."tenant_id" AND d."is_default");--> statement-breakpoint

INSERT INTO "sick_leave_types" ("tenant_id", "name", "payer_note", "position", "active", "is_default")
SELECT t."id", 'Sick leave', '65%. Employer for the first 30 days, then RFZO.', 0, true, true
FROM "tenants" t
WHERE NOT EXISTS (SELECT 1 FROM "sick_leave_types" d WHERE d."tenant_id" = t."id" AND d."is_default")
ON CONFLICT DO NOTHING;--> statement-breakpoint

-- The unpaid "Other" reason becomes "Other unpaid absence" (Aleksandar, 8 Dec), so it isn't mixed up
-- with the paid "Other, by company rules". Only where it is still named exactly "Other" (a name a
-- workspace chose itself is kept) and the new name isn't taken. The row stays the same, so requests
-- already made keep pointing at it. Safe to run again.
UPDATE "timeoff_reasons" r
SET "name" = 'Other unpaid absence'
WHERE r."kind" = 'other_absence'
  AND r."name" = 'Other'
  AND NOT EXISTS (SELECT 1 FROM "timeoff_reasons" x WHERE x."tenant_id" = r."tenant_id" AND x."kind" = 'other_absence' AND lower(btrim(x."name")) = 'other unpaid absence');
