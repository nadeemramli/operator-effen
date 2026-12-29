-- Sort-count fingerprints become digests (follows 20261209090000).
--
-- On 2026-12-28 the live site refused saves with "This site's records are full". Two things
-- in the workspace document grew without limit: every finished batch, carton and receipt
-- stayed in it for good (the archive in 20261229100000 takes those out), and each
-- supervisor sort count kept a `fingerprint` holding the day's whole demand list for its
-- product, `[[orderId, quantity], ...]`: about 44 bytes per AWB, per product, per count.
-- At 400 AWBs a day that is roughly 18 KB a day; at 2,000 it is 90 KB.
--
-- The application now stores `sha256:` plus the SHA-256 of that list (71 characters) and
-- compares either form (`sameDemand` in apps/web/src/lib/draft.ts). This rewrites the
-- fingerprints already stored, in both workspace tables, to the same digest, so every
-- existing count keeps saying whether its orders changed afterwards.
--   * Only `sortCounts[].fingerprint` changes; every other field and record is untouched.
--   * The revision goes up by one so a save in flight reloads instead of writing the long
--     fingerprints back.
-- Apply after the application version that reads both forms is deployed: the version
-- before it compares the stored text itself and would mark every earlier count as stale.
-- Rollback: supabase/rollback/20261229090000_operator_sort_count_digest.down.sql.

update public.operator_workspaces w
set state = jsonb_set(w.state, '{sortCounts}', (
      select coalesce(jsonb_agg(
        case when jsonb_typeof(c) = 'object' and jsonb_typeof(c -> 'fingerprint') = 'string'
            and c ->> 'fingerprint' not like 'sha256:%'
          then c || jsonb_build_object('fingerprint', 'sha256:' || encode(
            extensions.digest(convert_to(c ->> 'fingerprint', 'UTF8'), 'sha256'), 'hex'))
          else c end
        order by n), '[]'::jsonb)
      from jsonb_array_elements(w.state -> 'sortCounts') with ordinality x(c, n))),
    revision = w.revision + 1,
    updated_at = now()
where jsonb_typeof(w.state -> 'sortCounts') = 'array'
  and exists (
    select 1 from jsonb_array_elements(w.state -> 'sortCounts') c
    where jsonb_typeof(c) = 'object' and jsonb_typeof(c -> 'fingerprint') = 'string'
      and c ->> 'fingerprint' not like 'sha256:%');

update public.ui_draft_workspaces w
set state = jsonb_set(w.state, '{sortCounts}', (
      select coalesce(jsonb_agg(
        case when jsonb_typeof(c) = 'object' and jsonb_typeof(c -> 'fingerprint') = 'string'
            and c ->> 'fingerprint' not like 'sha256:%'
          then c || jsonb_build_object('fingerprint', 'sha256:' || encode(
            extensions.digest(convert_to(c ->> 'fingerprint', 'UTF8'), 'sha256'), 'hex'))
          else c end
        order by n), '[]'::jsonb)
      from jsonb_array_elements(w.state -> 'sortCounts') with ordinality x(c, n))),
    revision = w.revision + 1,
    updated_at = now()
where jsonb_typeof(w.state -> 'sortCounts') = 'array'
  and exists (
    select 1 from jsonb_array_elements(w.state -> 'sortCounts') c
    where jsonb_typeof(c) = 'object' and jsonb_typeof(c -> 'fingerprint') = 'string'
      and c ->> 'fingerprint' not like 'sha256:%');
