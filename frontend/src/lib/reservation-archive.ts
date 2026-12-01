import { prisma } from "@/lib/prisma";
import { RESERVATION_ARCHIVE_DELAY_MS } from "@/lib/timezone";

export async function moveExpiredReservations(restaurantId?: string, now: Date = new Date()) {
  const cutoff = new Date(now.getTime() - RESERVATION_ARCHIVE_DELAY_MS);
  const result = await prisma.reservation.updateMany({
    where: {
      movedToOrdersAt: null,
      reservedAt: { lte: cutoff },
      ...(restaurantId ? { restaurantId } : {}),
    },
    data: { movedToOrdersAt: now },
  });
  return result.count;
}
