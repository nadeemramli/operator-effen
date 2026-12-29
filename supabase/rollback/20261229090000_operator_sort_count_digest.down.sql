-- Rollback for 20261229090000_operator_sort_count_digest.sql: nothing to undo in the database.
--
-- The migration replaced each supervisor sort count's stored list of the day's orders with
-- its SHA-256 digest. A digest cannot be turned back into the list, and nothing reads the
-- list itself: it was only ever compared for equality with the day's current demand.
--
-- The application from 2026-12-29 reads both forms. An application version older than that
-- compares the stored value with the full list, so after this migration it would show every
-- existing sort count as "changed since counted" and ask the supervisor to count again
-- before assigning packers or issuing stock for that day. That is the only effect; no
-- record is lost. Prefer keeping the application version that reads digests.

select 1;
