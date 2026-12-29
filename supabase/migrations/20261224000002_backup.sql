-- Backup para a dona baixar: todas as tabelas do app num arquivo só (JSON).
-- STABLE de propósito: todas as tabelas são lidas no mesmo instante, então uma venda
-- registrada durante o backup não sai pela metade. Tabelas criadas no futuro entram sozinhas.
create function public.export_backup() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  t text;
  content jsonb;
  tables jsonb := '{}';
begin
  perform public.require_owner('baixar o backup');
  for t in
    select c.relname from pg_catalog.pg_class c
     where c.relnamespace = 'public'::regnamespace and c.relkind = 'r'
     order by 1
  loop
    execute format('select coalesce(jsonb_agg(to_jsonb(x)), ''[]'') from public.%I x', t)
      into content;
    tables := tables || jsonb_build_object(t, content);
  end loop;
  return jsonb_build_object(
    'programa', 'black-cherry-gestao',
    'formato', 1,
    'gerado_em', now(),
    'codigo_de_barras', (select last_value from public.internal_barcode_seq),
    'tabelas', tables
  );
end $$;

revoke execute on function public.export_backup() from public, anon;
grant execute on function public.export_backup() to authenticated;
