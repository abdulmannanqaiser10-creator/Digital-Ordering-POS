# 4AM — Restaurant Kitchen Dashboard

Staff dashboard for the **4AM** brand. Customer home + digital menu live in a
separate project (`restaurantorder`); this app is the kitchen/staff side and
talks to the same PostgreSQL database so menu orders land on the dashboard.

## Stack

- **Next.js 16** (App Router) — UI + API routes, no separate backend
- **Auth.js v5** — credentials login with JWT sessions
- **Prisma 6** + **Neon PostgreSQL**
- **Tailwind CSS v4**

## Run locally

```bash
npm install
cp frontend/.env.example frontend/.env      # set DATABASE_URL
npm run dev                                 # http://localhost:3001
```

Database setup:

```bash
npm run db:push     # sync schema
npm run db:seed     # demo restaurant, admin user, tables, menu
```

## Rewards & Loyalty

The dashboard uses the existing `RewardAccount` and `RewardTransaction`
tables for member balances and the auditable points ledger. It adds nullable
customer links to existing accounts and keeps historical ledger rows in place.
Program settings, reward definitions, and offers use additive tables. This
repository synchronizes its schema with `prisma db push` and does not maintain
a Prisma migration history. Review the schema diff and back up the database
before running `npm run db:push` from `frontend/`; do not use `db:reset` on a
database containing customer or order data.

Points are earned on future transitions to `COMPLETED` for orders linked to a
known customer with a phone number; guest and `REPORTED` orders do not earn
points. Refunds on a completed order reverse the available points from that
order once. If some earned points have already been spent, the balance is not
allowed to become negative and the ledger records the partial reversal.
Pre-existing accounts are linked to customers only when their restaurant-scoped
phone number matches uniquely after punctuation is removed; unmatched or
ambiguous accounts remain intact and unlinked. Tiers use the current ledger
balance and points do not expire
in this implementation. Dashboard totals are all-time unless a leaderboard
period is selected. Birthday offers are not automated, and offer eligibility is
stored as staff-facing text rather than automatically enforced.

## Admin login

| Email              | Password      |
| ------------------ | ------------- |
| `admin@4am.com`    | `password123` |

Production: **https://4amnfcsoftware.vercel.app**

## Environment

`frontend/.env` holds `DATABASE_URL` so both the Prisma CLI and Next.js resolve
the same value. `frontend/.env.local` holds the rest.

| Variable              | Purpose                                              |
| --------------------- | ---------------------------------------------------- |
| `DATABASE_URL`        | Neon PostgreSQL connection string                     |
| `AUTH_SECRET`         | Session JWT signing secret (`npx auth secret`)        |
| `AUTH_URL`            | Canonical app URL (Vercel sets this automatically)    |
| `AUTH_TRUST_HOST`     | Trust `X-Forwarded-Host` behind Vercel                |
| `REPORTS_PIN`         | PIN guarding the Reports page                         |
| `NEXT_PUBLIC_APP_URL` | Public URL of this app                                |
| `NEXT_PUBLIC_SITE_URL`| Deployed Digital Menu URL                              |
| `CRON_SECRET`         | Secret for authenticated manual archive endpoint calls |

## Reservation archive and Recent Orders

Reservations remain in the database with their payment and item history. Once a
reservation date/time is 12 hours old (Asia/Karachi), it leaves **All
Reservations** and appears in **Recent Orders** with a Reservation badge. Rows
are never deleted — the job only sets `movedToOrdersAt`.

### How archiving stays reliable (Hobby-safe)

1. **On-request archive** — `GET /api/dashboard/reservations` and
   `GET /api/dashboard/recent-orders` call `moveExpiredReservations` (idempotent).
2. **Client safety filter** — All Reservations never shows rows older than 12h
   (Asia/Karachi), even before any job runs.
3. **Vercel Cron (daily backup)** — Hobby plans only allow **one cron run per
   day**. `vercel.json` schedules `GET /api/cron/archive-reservations` at
   `0 2 * * *` (02:00 UTC). On **Pro**, you can change this to `*/15 * * * *`.
4. **Neon pg_cron (recommended for 15-minute cadence on Hobby)** — run the SQL
   below so the DB archives every 15 minutes without needing Vercel Pro.

Add this env var in **Vercel → foodizo-pos → Settings → Environment Variables**
(Production + Preview):

| Variable       | Value |
| -------------- | ----- |
| `CRON_SECRET`  | A long random secret (Vercel cron sends `Authorization: Bearer …`) |

Manual trigger:

```bash
curl -H "Authorization: Bearer $CRON_SECRET" https://foodizo-pos.vercel.app/api/cron/archive-reservations
```

The job is idempotent (`movedToOrdersAt IS NULL` only). The first run also
archives any existing reservations already older than 12 hours.

### Schema (additive, safe to re-run)

From `Digital-Ordering-POS/frontend/`:

```bash
npx prisma db execute --file prisma/additive-reservation-archive.sql --schema prisma/schema.prisma
```

`scripts/bootstrap-lexcore.ts` also ensures `movedToOrdersAt` on each Vercel
build. No destructive migrations.

### Neon pg_cron (15-minute schedule)

```bash
npx prisma db execute --file prisma/reservation-archive-pg-cron.sql --schema prisma/schema.prisma
```

See [Neon's pg_cron setup](https://neon.com/docs/extensions/pg_cron). Note:
`pg_cron` does not run while Neon compute is suspended.

## Notes

- `DATABASE_URL` omits `channel_binding=require` — Prisma's Postgres connector
  does not implement channel binding and fails with `P1001`.
- `connect_timeout` / `pool_timeout` are raised above Prisma's 10s defaults
  because the TLS handshake through the Neon pooler regularly exceeds it.
- `src/lib/prisma.ts` retries transient connection errors
  (`P1001`, `P1002`, `P1008`, `P1017`, `P2024`, `P2028`) and
  `src/instrumentation.ts` opens the pool at boot, so serverless cold starts do
  not fail the first request.

## Desktop

`desktop/` packages the dashboard as a Windows Electron app.
`npm run build` in `desktop/` regenerates the Windows icons from `image.png`.
