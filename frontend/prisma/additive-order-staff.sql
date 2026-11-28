-- Staff (waiter) assignment on orders — ADDITIVE ONLY.
-- The dashboard and the customer menu share this database, so this file never drops or
-- rewrites anything: new nullable columns, one index, one optional-on-delete FK.
-- Apply with:  npx prisma db execute --file prisma/additive-order-staff.sql --schema prisma/schema.prisma
-- Re-running is safe (every statement is guarded).

ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "servedByStaffId" text;
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "servedByName" text;

DO $$ BEGIN
  ALTER TABLE "Order" ADD CONSTRAINT "Order_servedByStaffId_fkey"
    FOREIGN KEY ("servedByStaffId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE INDEX IF NOT EXISTS "Order_servedByStaffId_idx" ON "Order" ("servedByStaffId");
