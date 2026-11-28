-- Additive only: Waiter Management table + Order.waiterId.
-- The dashboard and the digital menu share this database, so nothing here
-- touches an existing table beyond adding a nullable column and an index.
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "waiterId" text;

CREATE TABLE IF NOT EXISTS "Waiter" (
    "id" TEXT NOT NULL,
    "restaurantId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "Waiter_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "Waiter_restaurantId_active_idx" ON "Waiter"("restaurantId", "active");
CREATE UNIQUE INDEX IF NOT EXISTS "Waiter_restaurantId_name_key" ON "Waiter"("restaurantId", "name");
CREATE INDEX IF NOT EXISTS "Order_waiterId_idx" ON "Order"("waiterId");

DO $$ BEGIN
    ALTER TABLE "Waiter" ADD CONSTRAINT "Waiter_restaurantId_fkey"
        FOREIGN KEY ("restaurantId") REFERENCES "Restaurant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- Deleting a waiter must never take its orders with it; the name lives on in Order."servedByName".
DO $$ BEGIN
    ALTER TABLE "Order" ADD CONSTRAINT "Order_waiterId_fkey"
        FOREIGN KEY ("waiterId") REFERENCES "Waiter"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
