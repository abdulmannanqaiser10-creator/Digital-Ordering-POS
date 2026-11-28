import NextAuth from "next-auth";
import Credentials from "next-auth/providers/credentials";
import { createHmac, timingSafeEqual } from "crypto";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { authConfig } from "@/lib/auth.config";

const pinSchema = z.object({
  pin: z.string().min(1).max(32),
});

function expectedLoginPin() {
  return (process.env.LOGIN_PIN || "").trim();
}

/** Constant-time PIN compare; never log or return the expected PIN. */
function pinMatches(input: string, expected: string) {
  if (!expected) return false;
  const left = Buffer.from(input);
  const right = Buffer.from(expected);
  if (left.length !== right.length) {
    // Still run a dummy compare to reduce timing leaks on length mismatch.
    const dig = createHmac("sha256", "login-pin").update(input).digest();
    timingSafeEqual(dig, dig);
    return false;
  }
  return timingSafeEqual(left, right);
}

export const { handlers, auth, signIn, signOut } = NextAuth({
  ...authConfig,
  providers: [
    Credentials({
      credentials: {
        pin: { label: "PIN", type: "password" },
      },
      async authorize(credentials) {
        const parsed = pinSchema.safeParse(credentials);
        if (!parsed.success) return null;

        const expected = expectedLoginPin();
        if (!expected) {
          console.error("[auth] LOGIN_PIN is not configured");
          return null;
        }

        if (!pinMatches(parsed.data.pin.trim(), expected)) {
          return null;
        }

        // PIN is valid — open a session as the primary admin (or first staff user).
        const user =
          (await prisma.user.findFirst({
            where: { role: "ADMIN" },
            include: { restaurant: true },
            orderBy: { createdAt: "asc" },
          })) ??
          (await prisma.user.findFirst({
            include: { restaurant: true },
            orderBy: { createdAt: "asc" },
          }));

        if (!user) {
          console.error("[auth] LOGIN_PIN matched but no staff user exists in the database");
          return null;
        }

        return {
          id: user.id,
          email: user.email,
          name: user.name,
          role: user.role,
          restaurantId: user.restaurantId,
          restaurantSlug: user.restaurant.slug,
          restaurantName: user.restaurant.name,
        };
      },
    }),
  ],
  callbacks: {
    async jwt({ token, user }) {
      if (user) {
        token.id = user.id!;
        token.role = user.role;
        token.restaurantId = user.restaurantId;
        token.restaurantSlug = user.restaurantSlug;
        token.restaurantName = user.restaurantName;
      }
      return token;
    },
    async session({ session, token }) {
      if (session.user) {
        session.user.id = token.id as string;
        session.user.role = token.role as string;
        session.user.restaurantId = token.restaurantId as string;
        session.user.restaurantSlug = token.restaurantSlug as string;
        session.user.restaurantName = token.restaurantName as string;
      }
      return session;
    },
  },
});
