/**
 * Safe additive schema sync for Café Foodizo.
 * Creates missing tables only — does not drop data.
 *
 * Usage (from frontend/):
 *   node --env-file=.env.local scripts/ensure-schema.mjs
 *
 * Or set DATABASE_URL then:
 *   npx prisma db push
 */
import { execSync } from "node:child_process";

if (!process.env.DATABASE_URL) {
  console.error("DATABASE_URL is required");
  process.exit(1);
}

console.log("Pushing Prisma schema (additive, no reset)...");
execSync("npx prisma db push", { stdio: "inherit" });
console.log("Done. If the DB was empty, run: npm run db:seed");
