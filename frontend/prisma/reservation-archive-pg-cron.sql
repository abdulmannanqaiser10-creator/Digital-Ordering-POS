-- Requires pg_cron to be enabled for this Neon database.
-- Reservation DateTime values are stored as UTC-naive TIMESTAMP values by Prisma.
-- Calculate the 12-hour cutoff in PKT, then normalize it to UTC for comparison.

CREATE EXTENSION IF NOT EXISTS pg_cron;

SELECT cron.unschedule(jobid)
FROM cron.job
WHERE jobname = 'archive-expired-reservations';

SELECT cron.schedule(
  'archive-expired-reservations',
  '*/15 * * * *',
  $job$
    UPDATE "Reservation"
    SET "movedToOrdersAt" = CURRENT_TIMESTAMP AT TIME ZONE 'UTC'
    WHERE "movedToOrdersAt" IS NULL
      AND "reservedAt" <= (
        (
          (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Karachi') - INTERVAL '12 hours'
        ) AT TIME ZONE 'Asia/Karachi'
      ) AT TIME ZONE 'UTC'
  $job$
);
