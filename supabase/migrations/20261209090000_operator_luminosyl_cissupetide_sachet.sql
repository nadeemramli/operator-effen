-- Luminosyl and Cissupetide move to the sachet factory (follows
-- 20261123090000_operator_luminosyl_cissupetide.sql, which placed them at the bottle
-- factory).
--
-- Owner correction 2026-12-09: both are sachet products made on the sachet route, like
-- Adypocide. `products` in apps/web/src/lib/draft.ts now gives `lum` and `cis` the sachet
-- factory and the box unit. The factory map used by the factory-scope rules
-- (operator_private.assert_factory_scope) must agree, or a sachet-scoped production
-- supervisor would be refused on their batches and a bottle-scoped one allowed.
-- tests/factory-scope.test.mjs compares this definition with the app's product list.
-- No tables or rules change.
-- Additive: no data changes.
-- Rollback: supabase/rollback/20261209090000_operator_luminosyl_cissupetide_sachet.down.sql.

create or replace function operator_private.product_factory(p_product text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when p_product in ('ady', 'lum', 'cis') then 'sachet'
    when p_product in ('cav', 'gly', 'lip', 'syn', 'nur') then 'bottle'
  end
$$;
