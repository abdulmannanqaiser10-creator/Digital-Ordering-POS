import NextAuth from "next-auth";
import Credentials from "next-auth/providers/credentials";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { authConfig } from "@/lib/auth.config";

const pinSchema = z.object({
  pin: z.string().min(1).max(32),
});

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) {
    // Still compare to reduce trivial timing leaks on length
    let diff = a.length ^ b.length;
    const max = Math.max(a.length, b.length);
    for (let i = 0; i < max; i++) {
      diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
    }
    return diff === 0;
  }
  let mismatch = 0;
  for (let i = 0; i < a.length; i++) {
    mismatch |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return mismatch === 0;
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

        const expected = process.env.LOGIN_PIN;
        if (!expected) {
          console.error("LOGIN_PIN environment variable is not configured");
          return null;
        }

        if (!timingSafeEqual(parsed.data.pin, expected)) {
          return null;
        }

        const user = await prisma.user.findFirst({
          where: { role: "ADMIN" },
          include: { restaurant: true },
          orderBy: { createdAt: "asc" },
        });

        if (!user) {
          const fallback = await prisma.user.findFirst({
            include: { restaurant: true },
            orderBy: { createdAt: "asc" },
          });
          if (!fallback) return null;

          return {
            id: fallback.id,
            email: fallback.email,
            name: fallback.name,
            role: fallback.role,
            restaurantId: fallback.restaurantId,
            restaurantSlug: fallback.restaurant.slug,
            restaurantName: fallback.restaurant.name,
          };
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
