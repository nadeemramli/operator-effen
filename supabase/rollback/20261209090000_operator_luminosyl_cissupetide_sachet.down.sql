-- Rollback for 20261209090000_operator_luminosyl_cissupetide_sachet.sql: restores the
-- factory map from 20261123090000_operator_luminosyl_cissupetide.sql (Luminosyl and
-- Cissupetide batches then belong to the bottle factory again).
create or replace function operator_private.product_factory(p_product text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when p_product = 'ady' then 'sachet'
    when p_product in ('cav', 'gly', 'lip', 'syn', 'nur', 'lum', 'cis') then 'bottle'
  end
$$;
