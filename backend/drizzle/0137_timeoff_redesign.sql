ALTER TABLE "sick_leaves" DROP CONSTRAINT "sick_leaves_status_ck";--> statement-breakpoint
ALTER TABLE "tenants" ADD COLUMN "timeoff_vacation_name" text;--> statement-breakpoint
ALTER TABLE "tenants" ADD COLUMN "timeoff_unpaid_leave_name" text;--> statement-breakpoint
ALTER TABLE "sick_leave_types" ADD COLUMN "is_default" boolean DEFAULT false NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "sick_leave_types_default_uq" ON "sick_leave_types" USING btree ("tenant_id") WHERE "sick_leave_types"."is_default";--> statement-breakpoint
ALTER TABLE "tenants" ADD CONSTRAINT "tenants_timeoff_vacation_name_ck" CHECK ("tenants"."timeoff_vacation_name" is null or length(btrim("tenants"."timeoff_vacation_name")) between 1 and 100);--> statement-breakpoint
ALTER TABLE "tenants" ADD CONSTRAINT "tenants_timeoff_unpaid_leave_name_ck" CHECK ("tenants"."timeoff_unpaid_leave_name" is null or length(btrim("tenants"."timeoff_unpaid_leave_name")) between 1 and 100);--> statement-breakpoint
ALTER TABLE "sick_leaves" ADD CONSTRAINT "sick_leaves_status_ck" CHECK ("sick_leaves"."status" in ('reported', 'confirmed', 'rejected', 'cancelled'));