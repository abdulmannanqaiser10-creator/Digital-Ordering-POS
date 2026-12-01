-- Reservation archival marker — ADDITIVE ONLY.
-- Safe to apply repeatedly. Reservation rows and their payment/item data remain intact.
-- Apply with:
-- npx prisma db execute --file prisma/additive-reservation-archive.sql --schema prisma/schema.prisma

ALTER TABLE "Reservation" ADD COLUMN IF NOT EXISTS "movedToOrdersAt" TIMESTAMP(3);
CREATE INDEX IF NOT EXISTS "Reservation_restaurantId_movedToOrdersAt_idx"
  ON "Reservation" ("restaurantId", "movedToOrdersAt");
