-- Internal meetings (CD-540): a meeting of the team alone has no company and no opportunity.
-- Expand only: the old code reads meetings through an inner join with companies, so during a
-- rollback it simply doesn't list internal meetings.
-- Was 0133 on the branch; renumbered after CD-539's 0133_product_archive. The constraint steps
-- use IF EXISTS so a database that already ran the old 0133 (the shared dev database) runs this too.
ALTER TABLE "meetings" ALTER COLUMN "company_id" DROP NOT NULL;--> statement-breakpoint

-- A meeting with a company still needs an opportunity (CD-213); an internal one has neither.
-- NOT VALID as before: meetings saved without a deal before CD-213 stay readable.
ALTER TABLE "meetings" DROP CONSTRAINT IF EXISTS "meetings_deal_with_company";--> statement-breakpoint
ALTER TABLE "meetings" ADD CONSTRAINT "meetings_deal_with_company" CHECK (("company_id" IS NULL AND "deal_id" IS NULL) OR ("company_id" IS NOT NULL AND "deal_id" IS NOT NULL)) NOT VALID;--> statement-breakpoint
ALTER TABLE "meetings" DROP CONSTRAINT IF EXISTS "meetings_deal_required";
