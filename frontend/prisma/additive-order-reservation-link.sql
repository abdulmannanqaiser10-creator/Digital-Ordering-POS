-- Link banquet reservations to POS Order rows — ADDITIVE ONLY.
-- Safe to apply repeatedly. Does not delete data.
-- Apply with:
-- npx prisma db execute --file prisma/additive-order-reservation-link.sql --schema prisma/schema.prisma

ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "reservationId" TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS "Order_reservationId_key" ON "Order"("reservationId");
