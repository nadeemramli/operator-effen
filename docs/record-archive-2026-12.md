# "This site's records are full" (28 December 2026) and the record archive

Status: application deployed 2026-12-29 (PR #48); both migrations applied to the hosted
project on 2027-01-01. See "Applied on 2027-01-01" for the measured figures.

## What happened

On 2026-12-28 staff were refused saves with "This site's records are full. This change has
not been saved. Tell the office admin." on the sachet box count (stock-in) and on "Save
batch plan" (production).

Each site keeps its records in use in one document (`operator_workspaces.state`). Orders,
stock issues, audit entries and PDF uploads moved to their own tables in October
([order-volume plan](order-volume-plan-2026-10.md)); batches, cartons, sachet receipts,
counts, adjustments, returns, driver trips and supervisor sort counts stayed. Two guards
answered with that one message:

1. **Fixed ceilings per list**, checked after every command: 200 batches, 500 cartons, 500
   sachet receipts, 1,000 sort counts, 500 trips, 2,000 returns, 200 notes, 300 machines.
   They counted every record ever made, finished or not, so a site was certain to reach
   them: about 200 batches is three months of production.
2. **The size of a save** (3,600,000 bytes; the table refuses 4,000,000). The October work
   left one thing in the document that still grew with AWB volume: each supervisor sort
   count stored `fingerprint`, the day's whole order list for its product
   (`[[orderId, quantity], ...]`, about 44 bytes per AWB, per product, per count). At 2,000
   AWBs a day that is about 90 KB a day. A site at this limit is refused every save, on
   every screen.

The live site reached the first. Measured on 2027-01-01, before the migrations: 223 batches
and 546 cartons, over the ceilings of 200 and 500, so every new batch and every new carton
was refused. The second was close behind: the document was 2,921,235 bytes (81% of the
limit), and 1,912,640 of them were the fingerprints of 284 sort counts. The change removes
both.

## What changed

| Change | Where | Needs a migration |
|---|---|---|
| No per-list ceilings. Only the size of the document limits a site. | `applyCommand` in `apps/web/src/lib/draft.ts` | No |
| A sort count stores `sha256:` plus the SHA-256 of the day's list (71 characters). Older counts, which hold the list, still compare correctly (`sameDemand`). | `draft.ts`, `sha256.ts` | No |
| Stored sort counts are rewritten to the digest, freeing their bytes. | `20261229090000_operator_sort_count_digest.sql` | Yes (after the app) |
| Finished records leave the document: `public.operator_archive`, `operator_archive_records`, `operator_restore_records`. | `20261229100000_operator_archive.sql` | Yes |
| The API asks for the archive on the first load of the day, puts an archived record back when a command names it, keeps archived batch numbers taken, and, when a save does not fit, archives at once and saves again. | `apps/web/src/app/api/draft/route.ts`, `workspace-store.ts` | Uses the functions when present |
| Screens read older records when they show an old work date, search a batch number, or open a record the document no longer holds. | `draft-app.tsx` (`withHistory`) | — |
| Reports → Record storage shows how full the site is and what fills it. A notice appears above every screen from 60% (supervisors, office admin, management) and 85% (everyone). | `record-storage.tsx` | — |

### What is archived, and when

- **A batch, whole**: the batch, its cartons, sachet receipts, counts, adjustments, boxing
  and returns move together, so nothing in the document ever points at a missing record. A
  batch goes when it was cancelled before reaching the warehouse, or when all of these hold:
  every carton's balance is zero (received − issued − boxed + adjustments + returns), no
  sachet receipt is still awaiting its box count, nothing made is unsent or unreceived, and
  the newest time anywhere in its records and stock issues is more than 30 days old.
- **Driver trips and supervisor sort counts** by work date, after 30 days.
- **Never**: a batch with stock on a rack, however old. Leftover stock is issued or
  recounted to zero first; Reports → Record storage says so.
- When the document is still above 1,500,000 bytes after that, the window shortens to 14
  and then 7 days in the same run. The document is therefore bounded by the work in hand,
  not by how long the site has been running.
- The rules are fixed in the database function. Any active member's first load of the day
  starts it (once per Malaysia day per site); a caller cannot choose what moves. Each move
  and each restore writes an audit entry.

Stock issues and audit entries stay in their own tables under the same identifiers, so the
trace of an archived batch reads as before. A command that names an archived batch, carton,
receipt or trip (a late return, a recount, a correction) gets the whole record back in the
document first, then runs; it is archived again after 30 quiet days.

## Rollout

1. Merge and let Vercel deploy the application. It works against the database as it is.
2. Check the selected Supabase project (AGENTS.md), then run the query under "Check before
   and after" and keep the output.
3. Apply `20261229090000_operator_sort_count_digest.sql`. It only rewrites
   `sortCounts[].fingerprint`; every other field and record is untouched.
4. Apply `20261229100000_operator_archive.sql`. Additive: one table, helper functions, two
   RPCs; `operator_commit_workspace` and its rules are not changed.
5. Open the site once. The first load archives finished records. Run the query again:
   `bytes` drops and `archived` shows the rows.

If saves are still refused after step 1, the size limit was the cause: steps 3 to 5 free the
space. Rollback files are in `supabase/rollback/` under the same names.

## Applied on 2027-01-01

Hosted project `operator-effen`, one site, application at PR #48.

| Step | Revision | Document | Notes |
|---|---|---|---|
| Before | 2681 | 2,921,235 bytes | 223 batches, 546 cartons, 242 sachet receipts, 306 trips, 284 sort counts |
| After `operator_sort_count_digest` | 2682 | 1,085,758 bytes | 284 fingerprints rewritten, each equal to the SHA-256 of the text it replaced; every other key identical to the copy taken before |
| After `operator_archive` | 2682 | 1,085,758 bytes | table, functions, policy and grants in place; nothing moves until the first load |

Between the deployment and the migrations the site saved 23 new batches and 5 sachet box
counts; the last refusals of those two commands were on 2026-12-29 before the deployment.

The archive was rehearsed on the live document inside a transaction that was rolled back.
The first run moves 379 records: 14 batches (10 with no stock left, 4 cancelled; all from
October) with their 22 cartons, 175 driver trips and 190 sort counts, and leaves 817,872
bytes. No archived carton holds stock, nothing left in the document points at an archived
record, and restoring every row gives back every record of every list. The real run
happens on the first load by a member of the site and is recorded under that member.

Why only 14 of 223 batches: 155 had activity in the last 30 days, and 54 batches from
October and November have had none for 30 days but still show stock on their racks
(49,940 units over 128 cartons). Those stay in use until the stock is issued or recounted.

Two things to know about the hosted project:

- The hosted migration history records these two as `20270101070516` and `20270101070712`
  (the time they were applied through the Supabase connector), not under the file names'
  versions. `20261123090000` and `20261209090000` are in effect (the product-to-factory
  function matches) but are not in the hosted history at all; they were run from the SQL
  editor.
- `operator_private.operator_workspaces_backup_20270101` is a copy of the site's row taken
  before the first migration. No role but the owner can read it. Drop it once the archive
  has run and the site looks right:
  `drop table operator_private.operator_workspaces_backup_20270101;`

## Check before and after

Read-only. `bytes` is what the table's 4,000,000 check measures; the API's 3,600,000 limit
is on the compact form, roughly 7% smaller.

```sql
select w.site_id, w.revision, octet_length(w.state::text) as bytes,
  jsonb_array_length(w.state -> 'batches') as batches,
  jsonb_array_length(w.state -> 'cartons') as cartons,
  jsonb_array_length(coalesce(w.state -> 'adypocideReceipts', '[]')) as receipts,
  jsonb_array_length(coalesce(w.state -> 'trips', '[]')) as trips,
  jsonb_array_length(coalesce(w.state -> 'sortCounts', '[]')) as sort_counts,
  octet_length(coalesce(w.state -> 'sortCounts', '[]')::text) as sort_count_bytes,
  w.state -> 'archive' as archive
from public.operator_workspaces w order by w.site_id;
```

After step 4, the archive per site:

```sql
select w.site_id, a.kind, count(*) as archived, min(a.day) as oldest, max(a.day) as newest
from public.operator_archive a join public.operator_workspaces w on w.id = a.workspace_id
group by 1, 2 order by 1, 2;
```

The API also logs `operator: save refused, workspace document full` with the command and the
sizes whenever it refuses a save for size (Vercel runtime logs).

## Verification (2026-12-29, synthetic data only)

- `pnpm test`: unit tests, including `tests/record-archive.test.mjs` (digest equals the
  platform SHA-256, old and new fingerprints compare, no ceilings past the old limits,
  history merge, restore lookups).
- `scripts/verify-migrations-local.sh`: every migration, the access tests (section 16:
  what moves and what stays, the shorter windows, restore, who may call and read), the
  rollback rehearsal and the re-apply.
- `tests/integration/run-real-stack.sh` (GoTrue, PostgREST, Storage API, production build,
  Chromium), objective D: archive on the first load, lookups by record, number and date,
  an archived batch number stays taken, a return into an archived carton brings its batch
  back, the screens find older records, and a save into a document over the limit archives
  and then saves.

## Limits that remain

- The 3,600,000-byte save limit and the table's 4,000,000 check stay as the last line of
  defence. A site reaches them only if open work itself is that large: thousands of batches
  with stock still on racks.
- Review notes, closed days, machines, team profiles and package SKUs are not archived.
  They are small (a closed day is 13 bytes) and are listed in Reports → Record storage.
- The fictional preview sandbox keeps the one-document shape and has no archive.
- Reports count the records in use and the orders on screen, as before; archived batches
  are not in "Processes recorded".
