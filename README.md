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
reservation time is 12 hours old, a 15-minute Neon `pg_cron` job marks it as
moved; the Recent Orders feed then displays it alongside regular orders. The
schema migration is additive and safe to re-run. Apply it from
`Digital-Ordering-POS/frontend/` before deploying the code:

```bash
npx prisma db execute --file prisma/additive-reservation-archive.sql --schema prisma/schema.prisma
```

Neon requires `pg_cron` to be enabled for the database before installing the
extension. Set the endpoint's `cron.database_name` parameter to the database
name in Neon, restart the compute, then run
`frontend/prisma/reservation-archive-pg-cron.sql` against that database. See
[Neon's pg_cron setup](https://neon.com/docs/extensions/pg_cron) for the API
steps. From `Digital-Ordering-POS/frontend/`, run:

```bash
npx prisma db execute --file prisma/reservation-archive-pg-cron.sql --schema prisma/schema.prisma
```

The script replaces any prior job with the same name and schedules one job
every 15 minutes. Keep the Neon compute active: `pg_cron` does not run while
the compute is suspended or scaled to zero, which may incur compute charges.

The archive API route remains available for manual use and requires
`CRON_SECRET` in the existing `foodizo-pos` Vercel project; send it as
`Authorization: Bearer <CRON_SECRET>`. The database job uses the database
owner's PostgreSQL permissions instead of an HTTP secret. Its first run also
marks all pre-existing reservations older than 12 hours; no rows or payment
records are deleted.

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
