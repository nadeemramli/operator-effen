-- Rollback for 20261229100000_operator_archive.sql: puts every archived record back at the
-- end of its list in the site's document (the lists are newest first), removes the `archive`
-- stamp, then drops the functions and the table.
-- Deploy the application version without the archive first, or leave the current one: it
-- works without these functions (finished records then simply stay in the document).
-- The document check (4,000,000 bytes) refuses the move if a site's records no longer fit;
-- then keep the archive. Records already in the document are not duplicated.

do $$
declare
  w record;
  v_state jsonb;
  v_key text;
begin
  for w in select id, state from public.operator_workspaces
      where state ? 'archive'
        or exists (select 1 from public.operator_archive a where a.workspace_id = operator_workspaces.id)
  loop
    v_state := w.state;
    v_state := operator_private.put_back(v_state, 'batches', (
      select jsonb_agg(a.doc -> 'batch' order by a.day desc nulls last, a.id)
      from public.operator_archive a where a.workspace_id = w.id and a.kind = 'batch'));
    for v_key in select unnest(array['cartons', 'receipts', 'adjustments', 'counts', 'boxing', 'returns']) loop
      v_state := operator_private.put_back(v_state,
        case when v_key = 'receipts' then 'adypocideReceipts' else v_key end, (
        select jsonb_agg(e order by a.day desc nulls last, a.id, n)
        from public.operator_archive a, jsonb_array_elements(a.doc -> v_key) with ordinality x(e, n)
        where a.workspace_id = w.id and a.kind = 'batch'));
    end loop;
    v_state := operator_private.put_back(v_state, 'trips', (
      select jsonb_agg(a.doc order by a.day desc nulls last, a.id)
      from public.operator_archive a where a.workspace_id = w.id and a.kind = 'trip'));
    v_state := operator_private.put_back(v_state, 'sortCounts', (
      select jsonb_agg(a.doc order by a.day desc nulls last, a.doc ->> 'at' desc, a.id)
      from public.operator_archive a where a.workspace_id = w.id and a.kind = 'sortCount'));
    update public.operator_workspaces
    set state = v_state - 'archive', revision = revision + 1, updated_at = now()
    where id = w.id;
  end loop;
end $$;

drop function public.operator_restore_records(uuid, text[]);
drop function public.operator_archive_records(uuid, boolean);
drop function operator_private.archive_pass(uuid, integer);
drop function operator_private.archive_stamp(uuid, text);
drop function operator_private.put_back(jsonb, text, jsonb);
drop function operator_private.without(jsonb, text, text, text[]);
drop function operator_private.pick(jsonb, text, text[], boolean);
drop function operator_private.latest_time(jsonb);
drop function operator_private.archive_number(jsonb);
drop function operator_private.archive_day(text);
drop table public.operator_archive;
