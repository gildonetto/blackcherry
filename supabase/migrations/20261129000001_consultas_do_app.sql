-- =============================================================================
-- Consultas prontas para o app (lista de peças e opções do formulário).
-- security_invoker: a visão respeita a RLS de quem consulta — para a vendedora,
-- o custo do estoque vem vazio (null), porque ela não lê variant_costs.
-- =============================================================================

create view public.product_list with (security_invoker = true) as
select
  p.id,
  p.sku,
  p.name,
  p.category_id,
  c.name as category_name,
  p.archived,
  p.created_at,
  (select ph.thumb from public.product_photos ph
    where ph.product_id = p.id
    order by ph.is_primary desc, ph.position
    limit 1) as thumb,
  coalesce(sum(v.quantity), 0)::integer as total_quantity,
  coalesce(min(v.price_cents), 0) as min_price_cents,
  coalesce(max(v.price_cents), 0) as max_price_cents,
  -- null quando quem consulta não pode ver custos
  case when count(vc.variant_id) = count(v.id) and count(v.id) > 0
       then sum(v.quantity * vc.cost_cents)::bigint end as stock_cost_cents,
  coalesce(sum(v.quantity * v.price_cents), 0)::bigint as stock_value_cents,
  (select max(s.sold_on) from public.sale_items si
     join public.sales s on s.id = si.sale_id
    where si.product_id = p.id and s.status = 'concluida') as last_sold_on,
  coalesce(
    jsonb_agg(jsonb_build_object('color', v.color, 'size', v.size, 'sku', v.sku, 'quantity', v.quantity)
              order by v.position, v.created_at)
      filter (where v.id is not null),
    '[]'::jsonb) as variants
from public.products p
left join public.categories c on c.id = p.category_id
left join public.product_variants v on v.product_id = p.id
left join public.variant_costs vc on vc.variant_id = v.id
group by p.id, c.name;

grant select on public.product_list to authenticated;

-- Sugestões do formulário de cadastro: códigos já usados (para o próximo BC0000),
-- cores mais usadas primeiro e tamanhos já usados.
create function public.product_form_options() returns jsonb
language sql stable security invoker set search_path = public as $$
  select jsonb_build_object(
    'skus', coalesce((select jsonb_agg(sku) from public.products where sku ~ '^BC\d+$'), '[]'::jsonb),
    'colors', coalesce((
      select jsonb_agg(color order by n desc, color)
        from (select min(color) as color, count(*) as n
                from public.product_variants group by lower(color)) t
    ), '[]'::jsonb),
    'sizes', coalesce((select jsonb_agg(distinct upper(size)) from public.product_variants), '[]'::jsonb)
  )
$$;

revoke execute on function public.product_form_options() from public, anon;
grant execute on function public.product_form_options() to authenticated;
