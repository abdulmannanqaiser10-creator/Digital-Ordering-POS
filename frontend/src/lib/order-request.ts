import { z } from "zod";

const orderItemSchema = z.object({
  menuItemId: z.string().min(1),
  quantity: z.number().int().positive().max(99),
  variant: z.string().trim().max(80).optional().nullable(),
  addOns: z.array(z.string().trim().min(1).max(80)).max(12).optional(),
  specialInstructions: z.string().trim().max(240).optional().nullable(),
});

export const customerOrderSchema = z.object({
  restaurantSlug: z.string().min(1),
  tableNumber: z.coerce.number().int().positive(),
  customerName: z.string().trim().max(100).optional().nullable(),
  customerPhone: z.string().trim().max(30).optional().nullable(),
  customerEmail: z
    .string()
    .trim()
    .max(120)
    .optional()
    .nullable()
    .refine((value) => !value || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value), {
      message: "Invalid email",
    }),
  specialRequest: z.string().trim().max(500).optional().nullable(),
  orderType: z.enum(["DINE_IN", "TAKE_AWAY"]).optional(),
  paymentMethod: z.enum(["PAY_AT_COUNTER", "CASH", "CARD", "DIGITAL"]).optional(),
  sessionId: z.string().uuid().optional().nullable(),
  /** Rewards account phone — the server matches it to a registered account. */
  rewardsPhone: z.string().trim().max(30).optional().nullable(),
  /** Admin-configured reward to apply to this order. */
  rewardId: z.string().trim().max(60).optional().nullable(),
  items: z.array(orderItemSchema).min(1).max(40),
});

export type CustomerOrderInput = z.infer<typeof customerOrderSchema>;

const PHONE_PATTERN = /^[+0-9][0-9\s()-]{6,}$/;

export function normalizeCustomerContact(input: CustomerOrderInput) {
  const phone = input.customerPhone?.trim() || null;
  if (phone && !PHONE_PATTERN.test(phone)) {
    return { error: "Enter a valid phone number or leave it blank." as const };
  }
  return {
    name: input.customerName?.trim() || "Guest",
    phone,
    email: input.customerEmail?.trim() || null,
    orderType: input.orderType ?? "DINE_IN",
    paymentMethod: input.paymentMethod ?? "PAY_AT_COUNTER",
  };
}
