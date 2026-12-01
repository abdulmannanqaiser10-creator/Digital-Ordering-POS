-- Additive Café Foodizo reservation rooms schema (safe / idempotent).

CREATE TABLE IF NOT EXISTS "PrivateRoom" (
  "id" TEXT NOT NULL,
  "restaurantId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "price" DOUBLE PRECISION NOT NULL,
  "sortOrder" INTEGER NOT NULL DEFAULT 0,
  "active" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "PrivateRoom_pkey" PRIMARY KEY ("id")
);

DO $$ BEGIN
  ALTER TABLE "PrivateRoom"
    ADD CONSTRAINT "PrivateRoom_restaurantId_fkey"
    FOREIGN KEY ("restaurantId") REFERENCES "Restaurant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS "PrivateRoom_restaurantId_name_key" ON "PrivateRoom"("restaurantId", "name");
CREATE INDEX IF NOT EXISTS "PrivateRoom_restaurantId_sortOrder_idx" ON "PrivateRoom"("restaurantId", "sortOrder");

ALTER TABLE "Reservation" ADD COLUMN IF NOT EXISTS "orderNumber" TEXT;
ALTER TABLE "Reservation" ADD COLUMN IF NOT EXISTS "foodTotal" DOUBLE PRECISION NOT NULL DEFAULT 0;
ALTER TABLE "Reservation" ADD COLUMN IF NOT EXISTS "roomId" TEXT;
ALTER TABLE "Reservation" ADD COLUMN IF NOT EXISTS "roomName" TEXT;
ALTER TABLE "Reservation" ADD COLUMN IF NOT EXISTS "roomPrice" DOUBLE PRECISION NOT NULL DEFAULT 0;
ALTER TABLE "Reservation" ADD COLUMN IF NOT EXISTS "guestCount" INTEGER;
ALTER TABLE "Reservation" ADD COLUMN IF NOT EXISTS "notes" TEXT;
ALTER TABLE "Reservation" ADD COLUMN IF NOT EXISTS "paymentHistory" TEXT;

DO $$ BEGIN
  ALTER TABLE "Reservation"
    ADD CONSTRAINT "Reservation_roomId_fkey"
    FOREIGN KEY ("roomId") REFERENCES "PrivateRoom"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS "Reservation_restaurantId_orderNumber_key" ON "Reservation"("restaurantId", "orderNumber");
CREATE INDEX IF NOT EXISTS "Reservation_restaurantId_roomId_reservedAt_idx" ON "Reservation"("restaurantId", "roomId", "reservedAt");

ALTER TABLE "Payment" ADD COLUMN IF NOT EXISTS "reservationId" TEXT;
CREATE INDEX IF NOT EXISTS "Payment_reservationId_idx" ON "Payment"("reservationId");
