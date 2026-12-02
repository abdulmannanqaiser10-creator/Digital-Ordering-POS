/** Encode reservation metadata into Order.specialRequest for display/print. */
export function buildReservationSpecialRequest(input: {
  roomName: string;
  reservedAt: Date | string;
  notes?: string | null;
  roomPrice: number;
}): string {
  const reservedAt =
    typeof input.reservedAt === "string" ? input.reservedAt : input.reservedAt.toISOString();
  const lines = [
    `Reservation · ${input.roomName}`,
    `Reserved: ${reservedAt}`,
    `Room price: ${input.roomPrice}`,
  ];
  if (input.notes?.trim()) lines.push(input.notes.trim());
  return lines.join("\n").slice(0, 500);
}

export function parseReservationRoomName(specialRequest: string | null | undefined): string | null {
  if (!specialRequest) return null;
  const match = specialRequest.match(/^Reservation · (.+)$/m);
  return match?.[1]?.trim() || null;
}

export function isReservationOrder(orderType: string): boolean {
  return orderType === "RESERVATION";
}
