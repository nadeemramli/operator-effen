-- Finished records leave the workspace document (follows
-- 20261229090000_operator_sort_count_digest.sql).
--
-- The document held every batch, carton, receipt, count, trip and sort count a site ever
-- recorded, so it could only grow: about 4 KB per finished batch, for good. The application
-- stopped that growth with fixed ceilings (200 batches, 500 cartons, ...) and, on
-- 2026-12-28, the live site reached them and refused saves. The ceilings are gone from the
-- application; this keeps the document the size of the work in hand instead.
--
--   * public.operator_archive: one row per archived record.
--       kind 'batch'      a batch with everything recorded against it, in `doc`:
--                         {batch, cartons, receipts, adjustments, counts, boxing, returns}
--       kind 'trip'       a driver trip
--       kind 'sortCount'  a supervisor sort count
--     `ref` is the batch number / driver / product, `day` the work date, `ids` every record
--     identifier inside (batch, cartons, receipts, counts), so a record is found by any of
--     them. Members of the site read it; nobody writes it directly.
--   * public.operator_archive_records(workspace, force): moves what is finished and quiet.
--       A batch is finished when it was cancelled, or when it has stock cartons, none of
--       them holds stock (received - issued - boxed + adjustments + returns = 0), no receipt
--       is still awaiting its box count, and nothing made is still unsent or unreceived
--       (sent <= received into cartons, finished <= sent). It
--       is quiet when the newest time anywhere in its records, its stock movements and its
--       stock issues is older than the window. Trips and sort counts go by their work date.
--       The window is 30 days. When the document is still above 1,500,000 bytes it shortens
--       to 14 and then 7 days, so the document is bounded by the work in hand, not by time.
--     Runs once per Malaysia day per site (the API asks on the first load of the day), or at
--     once with `force` (the API asks when a save would not fit). Any active member may
--     call it: the rules are fixed here, so a caller cannot choose what is archived.
--   * public.operator_restore_records(workspace, ids): puts archived records back, whole, when
--     one of their identifiers is named. The API calls it when a command names a record
--     that is in the archive, so an archived batch can still be corrected, recounted or
--     take a return; it is archived again once it has been quiet for the window.
--   * The document carries `archive`: the day of the last run and how many records the
--     archive holds. Commands carry it through unchanged.
-- Stock issues and audit entries stay in their own tables under the same identifiers, so
-- the trace of an archived batch reads as before. Open stock is never archived: a carton
-- with a balance keeps its batch in the document.
-- Additive: no rule or signature changes; operator_commit_workspace is untouched.
-- Assignments use `v := (select ...)`, never `select ... into` (see 20261015090000).
-- Rollback: supabase/rollback/20261229100000_operator_archive.down.sql.

create table public.operator_archive (
  workspace_id uuid not null references public.operator_workspaces(id) on delete cascade,
  kind text not null check (kind in ('batch', 'trip', 'sortCount')),
  id text not null check (char_length(id) between 1 and 200),
  ref text not null default '',
  day date,
  ids text[] not null default '{}',
  doc jsonb not null check (jsonb_typeof(doc) = 'object' and octet_length(doc::text) <= 1000000),
  archived_at timestamptz not null default now(),
  primary key (workspace_id, kind, id)
);
create index operator_archive_day on public.operator_archive (workspace_id, kind, day desc);
create index operator_archive_ids on public.operator_archive using gin (ids);

alter table public.operator_archive enable row level security;
revoke all on public.operator_archive from anon, authenticated;
grant select on public.operator_archive to authenticated;
create policy "active members read their archived records" on public.operator_archive
for select to authenticated using (public.operator_active_role(workspace_id) is not null);
-- No insert/update/delete policies: only the two functions below write this table.

create function operator_private.archive_day(p text) returns date
language plpgsql immutable set search_path = '' as $$
begin
  if p is null or p !~ '^\d{4}-\d{2}-\d{2}$' then
    return null;
  end if;
  return p::date;
exception when others then
  return null;
end
$$;

create function operator_private.archive_number(p jsonb) returns numeric
language sql immutable set search_path = '' as $$
  select case when jsonb_typeof(p) = 'number' then (p #>> '{}')::numeric end
$$;

-- The newest timestamp written anywhere inside a record (ISO text, as the application
-- writes every time), or null when it holds none.
create function operator_private.latest_time(p jsonb) returns timestamptz
language sql immutable set search_path = '' as $$
  select max(operator_private.iso_time(v #>> '{}'))
  from jsonb_path_query(p,
    '$.** ? (@.type() == "string" && @ like_regex "^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}")') v
$$;

-- The elements of a list whose field is (or is not) one of the given values, in order.
create function operator_private.pick(p_list jsonb, p_field text, p_values text[], p_match boolean)
returns jsonb
language sql immutable set search_path = '' as $$
  select coalesce(jsonb_agg(e order by n), '[]'::jsonb)
  from jsonb_array_elements(case when jsonb_typeof(p_list) = 'array' then p_list else '[]'::jsonb end)
    with ordinality x(e, n)
  where (coalesce(e ->> p_field, '') = any(p_values)) = p_match
$$;

-- A document without the elements of one list whose field is one of the given values. A
-- list the document does not have stays absent.
create function operator_private.without(p_state jsonb, p_key text, p_field text, p_values text[])
returns jsonb
language sql immutable set search_path = '' as $$
  select case when jsonb_typeof(p_state -> p_key) = 'array' and cardinality(p_values) > 0
    then jsonb_set(p_state, array[p_key], operator_private.pick(p_state -> p_key, p_field, p_values, false))
    else p_state end
$$;

-- A document with records put back at the end of one list (the lists are newest first).
-- Records whose identifier the list already holds are left out.
create function operator_private.put_back(p_state jsonb, p_key text, p_records jsonb)
returns jsonb
language sql immutable set search_path = '' as $$
  select case when coalesce(jsonb_array_length(p_records), 0) = 0 then p_state
    else jsonb_set(p_state, array[p_key],
      (case when jsonb_typeof(p_state -> p_key) = 'array' then p_state -> p_key else '[]'::jsonb end)
      || operator_private.pick(p_records, 'id', array(
          select coalesce(e ->> 'id', '')
          from jsonb_array_elements(case when jsonb_typeof(p_state -> p_key) = 'array'
            then p_state -> p_key else '[]'::jsonb end) e), false), true) end
$$;

create function operator_private.archive_stamp(p_workspace uuid, p_day text) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object('checkedOn', p_day,
    'batches', count(*) filter (where a.kind = 'batch'),
    'trips', count(*) filter (where a.kind = 'trip'),
    'sortCounts', count(*) filter (where a.kind = 'sortCount'))
  from public.operator_archive a where a.workspace_id = p_workspace
$$;

-- One pass with one window: archives what is finished and quiet for p_days and takes it out
-- of the document. The caller holds the workspace row lock, bumps the revision and stamps.
create function operator_private.archive_pass(p_workspace uuid, p_days integer)
returns integer
language plpgsql
set search_path = ''
as $$
declare
  v_state jsonb := (select w.state from public.operator_workspaces w where w.id = p_workspace);
  v_cut timestamptz := now() - make_interval(days => p_days);
  v_cut_day date := (now() at time zone 'Asia/Kuala_Lumpur')::date - p_days;
  v_batches text[];
  v_cartons text[];
  v_trips text[];
  v_sorts text[];
begin
  v_batches := (
    with cartons as (
      select c ->> 'id' as id, c ->> 'batchId' as batch, c as doc
      from jsonb_array_elements(case when jsonb_typeof(v_state -> 'cartons') = 'array'
        then v_state -> 'cartons' else '[]'::jsonb end) c),
    -- Everything that moves a carton's balance, with the newest time it happened.
    moves as (
      select x.id, sum(x.qty) as qty, max(x.at) as at, bool_or(x.qty is null) as unreadable
      from (
        select a ->> 'cartonId' as id, operator_private.archive_number(a -> 'delta') as qty,
          operator_private.latest_time(a) as at
        from jsonb_array_elements(case when jsonb_typeof(v_state -> 'adjustments') = 'array'
          then v_state -> 'adjustments' else '[]'::jsonb end) a
        union all
        select r ->> 'cartonId', operator_private.archive_number(r -> 'qty'), operator_private.latest_time(r)
        from jsonb_array_elements(case when jsonb_typeof(v_state -> 'returns') = 'array'
          then v_state -> 'returns' else '[]'::jsonb end) r
        union all
        select b ->> 'sourceId', -(operator_private.archive_number(b -> 'boxes')
            * operator_private.archive_number(b -> 'ratio') + operator_private.archive_number(b -> 'loss')),
          operator_private.latest_time(b)
        from jsonb_array_elements(case when jsonb_typeof(v_state -> 'boxing') = 'array'
          then v_state -> 'boxing' else '[]'::jsonb end) b
        union all
        select k ->> 'cartonId', 0, operator_private.latest_time(k)
        from jsonb_array_elements(case when jsonb_typeof(v_state -> 'counts') = 'array'
          then v_state -> 'counts' else '[]'::jsonb end) k
        union all
        -- Stock issues still in the document (before 20261018090000) and in their table.
        select i ->> 'cartonId', -operator_private.archive_number(i -> 'qty'), operator_private.latest_time(i)
        from jsonb_array_elements(case when jsonb_typeof(v_state -> 'issues') = 'array'
          then v_state -> 'issues' else '[]'::jsonb end) i
        union all
        select i.carton_id, -sum(i.qty)::numeric, max(i.recorded_at)
        from public.operator_issues i where i.workspace_id = p_workspace group by i.carton_id
      ) x group by x.id),
    stock as (
      select c.batch,
        bool_and(operator_private.archive_number(c.doc -> 'qty') + coalesce(m.qty, 0) = 0
          and coalesce(m.unreadable, false) is false) as empty,
        sum(operator_private.archive_number(c.doc -> 'qty')) as received,
        max(greatest(operator_private.latest_time(c.doc), m.at)) as at
      from cartons c left join moves m on m.id = c.id
      group by c.batch),
    receipts as (
      select r ->> 'batchId' as batch, bool_or(coalesce(r ->> 'stockedAt', '') = '') as awaiting,
        max(operator_private.latest_time(r)) as at
      from jsonb_array_elements(case when jsonb_typeof(v_state -> 'adypocideReceipts') = 'array'
        then v_state -> 'adypocideReceipts' else '[]'::jsonb end) r
      group by 1),
    -- Boxing recorded before 2026-11 could move stock from one batch's carton into
    -- another's: both batches then stay in the document, so neither loses the link.
    crossing as (
      select unnest(array[s.batch, d.batch]) as batch
      from jsonb_array_elements(case when jsonb_typeof(v_state -> 'boxing') = 'array'
        then v_state -> 'boxing' else '[]'::jsonb end) x
      join cartons s on s.id = x ->> 'sourceId'
      join cartons d on d.id = x ->> 'cartonId'
      where s.batch <> d.batch)
    select coalesce(array_agg(b ->> 'id'), '{}')
    from jsonb_array_elements(case when jsonb_typeof(v_state -> 'batches') = 'array'
      then v_state -> 'batches' else '[]'::jsonb end) b
    left join stock s on s.batch = b ->> 'id'
    left join receipts r on r.batch = b ->> 'id'
    where jsonb_typeof(b) = 'object' and coalesce(b ->> 'id', '') <> ''
      and coalesce(r.awaiting, false) is false
      and not exists (select 1 from crossing x where x.batch = b ->> 'id')
      and (
        -- Cancelled before anything reached the warehouse.
        (jsonb_typeof(b -> 'cancelled') = 'object' and s.batch is null and r.batch is null)
        -- Stocked in, nothing left on the racks, nothing still on its way.
        or (s.empty is true
          and coalesce(operator_private.archive_number(b -> 'sent'), 0) <= s.received
          and coalesce(operator_private.archive_number(b -> 'actual'), 0)
            <= coalesce(operator_private.archive_number(b -> 'sent'), 0)))
      and greatest(operator_private.latest_time(b), s.at, r.at,
        operator_private.archive_day(b ->> 'date')::timestamptz) < v_cut);
  v_cartons := (
    select coalesce(array_agg(c ->> 'id'), '{}')
    from jsonb_array_elements(case when jsonb_typeof(v_state -> 'cartons') = 'array'
      then v_state -> 'cartons' else '[]'::jsonb end) c
    where c ->> 'batchId' = any(v_batches) and coalesce(c ->> 'id', '') <> '');
  v_trips := (
    select coalesce(array_agg(t ->> 'id'), '{}')
    from jsonb_array_elements(case when jsonb_typeof(v_state -> 'trips') = 'array'
      then v_state -> 'trips' else '[]'::jsonb end) t
    where jsonb_typeof(t) = 'object' and coalesce(t ->> 'id', '') <> ''
      and operator_private.archive_day(t ->> 'date') < v_cut_day);
  v_sorts := (
    select coalesce(array_agg(c ->> 'id'), '{}')
    from jsonb_array_elements(case when jsonb_typeof(v_state -> 'sortCounts') = 'array'
      then v_state -> 'sortCounts' else '[]'::jsonb end) c
    where jsonb_typeof(c) = 'object' and coalesce(c ->> 'id', '') <> ''
      and operator_private.archive_day(c ->> 'date') < v_cut_day);
  if cardinality(v_batches) + cardinality(v_trips) + cardinality(v_sorts) = 0 then
    return 0;
  end if;

  insert into public.operator_archive as t (workspace_id, kind, id, ref, day, ids, doc)
  select p_workspace, 'batch', b ->> 'id', coalesce(b ->> 'code', ''),
    operator_private.archive_day(b ->> 'date'),
    array[b ->> 'id'] || ci.ids
      || array(select e ->> 'id' from jsonb_array_elements(r.receipts) e where coalesce(e ->> 'id', '') <> '')
      || array(select e ->> 'id' from jsonb_array_elements(k.counts) e where coalesce(e ->> 'id', '') <> ''),
    jsonb_build_object('batch', b, 'cartons', c.cartons, 'receipts', r.receipts,
      'adjustments', operator_private.pick(v_state -> 'adjustments', 'cartonId', ci.ids, true),
      'counts', k.counts,
      'boxing', operator_private.pick(v_state -> 'boxing', 'sourceId', ci.ids, true),
      'returns', operator_private.pick(v_state -> 'returns', 'cartonId', ci.ids, true))
  from jsonb_array_elements(v_state -> 'batches') b
  cross join lateral (
    select operator_private.pick(v_state -> 'cartons', 'batchId', array[b ->> 'id'], true) as cartons) c
  cross join lateral (
    select array(select e ->> 'id' from jsonb_array_elements(c.cartons) e
      where coalesce(e ->> 'id', '') <> '') as ids) ci
  cross join lateral (
    select operator_private.pick(v_state -> 'adypocideReceipts', 'batchId', array[b ->> 'id'], true) as receipts) r
  cross join lateral (
    select operator_private.pick(v_state -> 'counts', 'cartonId', ci.ids, true) as counts) k
  where b ->> 'id' = any(v_batches)
  on conflict (workspace_id, kind, id) do update
    set ref = excluded.ref, day = excluded.day, ids = excluded.ids, doc = excluded.doc, archived_at = now();

  insert into public.operator_archive as t (workspace_id, kind, id, ref, day, ids, doc)
  select p_workspace, 'trip', e ->> 'id', coalesce(e ->> 'driver', ''),
    operator_private.archive_day(e ->> 'date'), array[e ->> 'id'], e
  from jsonb_array_elements(operator_private.pick(v_state -> 'trips', 'id', v_trips, true)) e
  on conflict (workspace_id, kind, id) do update
    set ref = excluded.ref, day = excluded.day, ids = excluded.ids, doc = excluded.doc, archived_at = now();

  insert into public.operator_archive as t (workspace_id, kind, id, ref, day, ids, doc)
  select p_workspace, 'sortCount', e ->> 'id', coalesce(e ->> 'product', ''),
    operator_private.archive_day(e ->> 'date'), array[e ->> 'id'], e
  from jsonb_array_elements(operator_private.pick(v_state -> 'sortCounts', 'id', v_sorts, true)) e
  on conflict (workspace_id, kind, id) do update
    set ref = excluded.ref, day = excluded.day, ids = excluded.ids, doc = excluded.doc, archived_at = now();

  v_state := operator_private.without(v_state, 'batches', 'id', v_batches);
  v_state := operator_private.without(v_state, 'adypocideReceipts', 'batchId', v_batches);
  v_state := operator_private.without(v_state, 'cartons', 'id', v_cartons);
  v_state := operator_private.without(v_state, 'adjustments', 'cartonId', v_cartons);
  v_state := operator_private.without(v_state, 'counts', 'cartonId', v_cartons);
  v_state := operator_private.without(v_state, 'boxing', 'sourceId', v_cartons);
  v_state := operator_private.without(v_state, 'returns', 'cartonId', v_cartons);
  v_state := operator_private.without(v_state, 'trips', 'id', v_trips);
  v_state := operator_private.without(v_state, 'sortCounts', 'id', v_sorts);
  update public.operator_workspaces w set state = v_state where w.id = p_workspace;
  return cardinality(v_batches) + cardinality(v_trips) + cardinality(v_sorts);
end
$$;

create function public.operator_archive_records(p_workspace uuid, p_force boolean default false)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_today text := ((now() at time zone 'Asia/Kuala_Lumpur')::date)::text;
  v_state jsonb;
  v_stamp jsonb;
  v_days integer;
  v_last integer := 0;
  v_moved integer := 0;
  v_event text := gen_random_uuid()::text;
begin
  if v_uid is null then
    raise exception 'Sign in again.' using errcode = '28000';
  end if;
  if public.operator_active_role(p_workspace) is null then
    raise exception 'No active membership for this site.' using errcode = '42501';
  end if;
  perform 1 from public.operator_workspaces w where w.id = p_workspace for update;
  v_state := (select w.state from public.operator_workspaces w where w.id = p_workspace);
  if v_state is null then
    return 0;
  end if;
  if coalesce(p_force, false) is false and v_state -> 'archive' ->> 'checkedOn' = v_today then
    return 0;
  end if;
  foreach v_days in array array[30, 14, 7] loop
    v_moved := v_moved + operator_private.archive_pass(p_workspace, v_days);
    v_last := v_days;
    exit when (select octet_length(w.state::text) from public.operator_workspaces w
      where w.id = p_workspace) <= 1500000;
  end loop;
  v_stamp := operator_private.archive_stamp(p_workspace, v_today);
  if v_moved = 0 and v_state -> 'archive' is not distinct from v_stamp then
    return 0;
  end if;
  update public.operator_workspaces w
  set state = w.state || jsonb_build_object('archive', v_stamp),
    revision = w.revision + 1, updated_at = now()
  where w.id = p_workspace;
  if v_moved > 0 then
    insert into public.operator_events (workspace_id, id, entity, body)
    values (p_workspace, v_event, p_workspace::text, jsonb_build_object(
      'id', v_event, 'entity', p_workspace::text, 'action', 'Records archived',
      'detail', v_moved || ' finished records with no activity for ' || v_last
        || ' days moved to the archive',
      'actor', 'Operator', 'at', to_char(now() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
      'recorder', jsonb_build_object('userId', v_uid::text)));
  end if;
  return v_moved;
end
$$;

create function public.operator_restore_records(p_workspace uuid, p_ids text[])
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_today text := ((now() at time zone 'Asia/Kuala_Lumpur')::date)::text;
  v_state jsonb;
  v_rows integer;
  v_refs text;
  v_event text := gen_random_uuid()::text;
begin
  if v_uid is null then
    raise exception 'Sign in again.' using errcode = '28000';
  end if;
  if public.operator_active_role(p_workspace) is null then
    raise exception 'No active membership for this site.' using errcode = '42501';
  end if;
  if p_ids is null or cardinality(p_ids) not between 1 and 100 then
    raise exception 'Name between 1 and 100 records.' using errcode = '22023';
  end if;
  perform 1 from public.operator_workspaces w where w.id = p_workspace for update;
  v_state := (select w.state from public.operator_workspaces w where w.id = p_workspace);
  v_rows := (select count(*) from public.operator_archive a
    where a.workspace_id = p_workspace and a.ids && p_ids);
  if v_state is null or v_rows = 0 then
    return 0;
  end if;
  v_refs := (select string_agg(x.ref, ', ') from (
    select a.ref from public.operator_archive a
    where a.workspace_id = p_workspace and a.ids && p_ids and a.kind = 'batch'
    order by a.ref limit 10) x);
  v_state := operator_private.put_back(v_state, 'batches', (
    select jsonb_agg(a.doc -> 'batch' order by a.day desc nulls last, a.id)
    from public.operator_archive a
    where a.workspace_id = p_workspace and a.ids && p_ids and a.kind = 'batch'));
  v_state := operator_private.put_back(v_state, 'cartons', (
    select jsonb_agg(e order by a.day desc nulls last, a.id, n)
    from public.operator_archive a, jsonb_array_elements(a.doc -> 'cartons') with ordinality x(e, n)
    where a.workspace_id = p_workspace and a.ids && p_ids and a.kind = 'batch'));
  v_state := operator_private.put_back(v_state, 'adypocideReceipts', (
    select jsonb_agg(e order by a.day desc nulls last, a.id, n)
    from public.operator_archive a, jsonb_array_elements(a.doc -> 'receipts') with ordinality x(e, n)
    where a.workspace_id = p_workspace and a.ids && p_ids and a.kind = 'batch'));
  v_state := operator_private.put_back(v_state, 'adjustments', (
    select jsonb_agg(e order by a.day desc nulls last, a.id, n)
    from public.operator_archive a, jsonb_array_elements(a.doc -> 'adjustments') with ordinality x(e, n)
    where a.workspace_id = p_workspace and a.ids && p_ids and a.kind = 'batch'));
  v_state := operator_private.put_back(v_state, 'counts', (
    select jsonb_agg(e order by a.day desc nulls last, a.id, n)
    from public.operator_archive a, jsonb_array_elements(a.doc -> 'counts') with ordinality x(e, n)
    where a.workspace_id = p_workspace and a.ids && p_ids and a.kind = 'batch'));
  v_state := operator_private.put_back(v_state, 'boxing', (
    select jsonb_agg(e order by a.day desc nulls last, a.id, n)
    from public.operator_archive a, jsonb_array_elements(a.doc -> 'boxing') with ordinality x(e, n)
    where a.workspace_id = p_workspace and a.ids && p_ids and a.kind = 'batch'));
  v_state := operator_private.put_back(v_state, 'returns', (
    select jsonb_agg(e order by a.day desc nulls last, a.id, n)
    from public.operator_archive a, jsonb_array_elements(a.doc -> 'returns') with ordinality x(e, n)
    where a.workspace_id = p_workspace and a.ids && p_ids and a.kind = 'batch'));
  v_state := operator_private.put_back(v_state, 'trips', (
    select jsonb_agg(a.doc order by a.day desc nulls last, a.id)
    from public.operator_archive a
    where a.workspace_id = p_workspace and a.ids && p_ids and a.kind = 'trip'));
  v_state := operator_private.put_back(v_state, 'sortCounts', (
    select jsonb_agg(a.doc order by a.day desc nulls last, a.doc ->> 'at' desc, a.id)
    from public.operator_archive a
    where a.workspace_id = p_workspace and a.ids && p_ids and a.kind = 'sortCount'));
  delete from public.operator_archive a where a.workspace_id = p_workspace and a.ids && p_ids;
  -- The stamp keeps its day: a restore is not a run of the archive.
  update public.operator_workspaces w
  set state = v_state || jsonb_build_object('archive', operator_private.archive_stamp(
      p_workspace, coalesce(v_state -> 'archive' ->> 'checkedOn', v_today))),
    revision = w.revision + 1, updated_at = now()
  where w.id = p_workspace;
  insert into public.operator_events (workspace_id, id, entity, body)
  values (p_workspace, v_event, p_workspace::text, jsonb_build_object(
    'id', v_event, 'entity', p_workspace::text, 'action', 'Records restored from the archive',
    'detail', v_rows || ' archived records put back' || coalesce(' · ' || v_refs, ''),
    'actor', 'Operator', 'at', to_char(now() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
    'recorder', jsonb_build_object('userId', v_uid::text)));
  return v_rows;
end
$$;

revoke all on function operator_private.archive_day(text), operator_private.archive_number(jsonb),
  operator_private.latest_time(jsonb), operator_private.pick(jsonb, text, text[], boolean),
  operator_private.without(jsonb, text, text, text[]), operator_private.put_back(jsonb, text, jsonb),
  operator_private.archive_stamp(uuid, text), operator_private.archive_pass(uuid, integer) from public;
revoke all on function public.operator_archive_records(uuid, boolean),
  public.operator_restore_records(uuid, text[]) from public, anon;
grant execute on function public.operator_archive_records(uuid, boolean),
  public.operator_restore_records(uuid, text[]) to authenticated;
