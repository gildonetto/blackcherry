-- Etapa 7 — Relatórios e exportações (só a dona).
--
-- Mesmas regras do Financeiro, para os totais baterem com as telas:
--  * Datas no fuso America/Sao_Paulo. Venda conta em sold_on; troca, devolução e
--    movimentação contam no dia em que acontecem (created_at no fuso de SP).
--  * Venda cancelada não entra.
--  * O desconto da venda é repartido entre as peças e o crédito de cada troca/devolução
--    entre as peças que voltaram, pelo "maior resto": a soma das linhas dá exatamente
--    o total da venda (ou o crédito), sem sobrar nem faltar centavo. Assim
--    Σ valor líquido das linhas = faturamento do Financeiro.

-- ─── Linhas de peças vendidas (+) e que voltaram (−) num período ────────────────
-- Uso interno: só as funções report_* (que conferem a dona) chamam.
create function private.report_sale_lines(p_from date, p_to date)
returns table (
  kind text,               -- 'venda' | 'troca' | 'devolucao'
  day date,
  sale_id uuid,
  sale_number bigint,
  return_number bigint,
  channel text,
  payment_method text,
  installments smallint,
  user_id uuid,
  customer_name text,
  product_id uuid,
  product_name text,
  sku text,
  color text,
  size text,
  quantity integer,        -- negativo nas peças que voltaram
  unit_price_cents bigint,
  gross_cents bigint,      -- quantidade × preço
  discount_cents bigint,   -- parte do desconto
  net_cents bigint,        -- gross − discount
  unit_cost_cents bigint,
  cost_cents bigint
)
language sql stable set search_path = '' as $$
  with
  s as (
    select s.*
      from public.sales s
     where s.status = 'concluida' and s.sold_on between p_from and p_to
  ),
  si as (
    select s.id as sale_id, s.number, s.sold_on, s.channel, s.payment_method, s.installments,
           s.created_by, s.customer_name, s.subtotal_cents - s.discount_cents as target,
           i.id as item_id, i.product_id, i.product_name, i.sku, i.color, i.size, i.quantity,
           i.unit_price_cents, i.quantity * i.unit_price_cents as gross,
           c.unit_cost_cents,
           case when s.subtotal_cents = 0 then 0::numeric
                else (i.quantity * i.unit_price_cents)::numeric
                     * (s.subtotal_cents - s.discount_cents) / s.subtotal_cents end as exact
      from s
      join public.sale_items i on i.sale_id = s.id
      left join public.sale_item_costs c on c.sale_item_id = i.id
  ),
  sr as (
    select si.*,
           floor(exact)::bigint as base,
           target - sum(floor(exact)::bigint) over (partition by sale_id) as rest,
           row_number() over (partition by sale_id
                              order by exact - floor(exact) desc, item_id) as rk
      from si
  ),
  r as (
    select r.*
      from public.sale_returns r
     where (r.created_at at time zone 'America/Sao_Paulo')::date between p_from and p_to
  ),
  ri as (
    select r.id as return_id, r.number as return_number, r.kind,
           (r.created_at at time zone 'America/Sao_Paulo')::date as day,
           r.created_by, r.credit_cents as target, r.refund_method,
           o.id as sale_id, o.number as sale_number, o.channel, o.customer_name,
           x.id as row_id, i.product_id, i.product_name, i.sku, i.color, i.size,
           x.quantity, i.unit_price_cents, x.quantity * i.unit_price_cents as gross,
           c.unit_cost_cents,
           sum(x.quantity * i.unit_price_cents) over (partition by r.id) as weight_total
      from r
      join public.sale_return_items x on x.return_id = r.id
      join public.sale_items i on i.id = x.sale_item_id
      join public.sales o on o.id = i.sale_id
      left join public.sale_item_costs c on c.sale_item_id = i.id
  ),
  rx as (
    select ri.*,
           case when weight_total = 0 then 0::numeric
                else target::numeric * gross / weight_total end as exact
      from ri
  ),
  rr as (
    select rx.*,
           floor(exact)::bigint as base,
           target - sum(floor(exact)::bigint) over (partition by return_id) as rest,
           row_number() over (partition by return_id
                              order by exact - floor(exact) desc, row_id) as rk
      from rx
  )
  select 'venda', sold_on, sale_id, number, null::bigint, channel, payment_method, installments,
         created_by, customer_name, product_id, product_name, sku, color, size, quantity,
         unit_price_cents, gross,
         gross - (base + case when rk <= rest then 1 else 0 end),
         base + case when rk <= rest then 1 else 0 end,
         unit_cost_cents, quantity * coalesce(unit_cost_cents, 0)
    from sr
  union all
  select kind, day, sale_id, sale_number, return_number, channel, refund_method, null::smallint,
         created_by, customer_name, product_id, product_name, sku, color, size, -quantity,
         unit_price_cents, -gross,
         -(gross - (base + case when rk <= rest then 1 else 0 end)),
         -(base + case when rk <= rest then 1 else 0 end),
         unit_cost_cents, -(quantity * coalesce(unit_cost_cents, 0))
    from rr
$$;

-- ─── Vendas do período: peças, vendas e trocas/devoluções ──────────────────────
create function public.report_sales(p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  result jsonb;
begin
  perform public.require_owner('ver os relatórios');
  if p_from is null or p_to is null or p_from > p_to then
    raise exception 'Período inválido: a data inicial vem depois da final.' using errcode = 'BC400';
  end if;

  select jsonb_build_object(
    'items', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'kind', l.kind, 'day', l.day, 'sale_number', l.sale_number,
               'return_number', l.return_number, 'channel', l.channel,
               'payment_method', l.payment_method, 'installments', l.installments,
               'user_name', u.name, 'customer_name', l.customer_name,
               'product_name', l.product_name, 'category', cat.name, 'sku', l.sku,
               'color', l.color, 'size', l.size, 'quantity', l.quantity,
               'unit_price_cents', l.unit_price_cents, 'gross_cents', l.gross_cents,
               'discount_cents', l.discount_cents, 'net_cents', l.net_cents,
               'unit_cost_cents', l.unit_cost_cents, 'cost_cents', l.cost_cents,
               'profit_cents', l.net_cents - l.cost_cents)
             order by l.day, coalesce(l.return_number, 0), l.sale_number, l.product_name,
                      l.color, l.size), '[]'::jsonb)
        from private.report_sale_lines(p_from, p_to) l
        left join public.profiles u on u.id = l.user_id
        left join public.products p on p.id = l.product_id
        left join public.categories cat on cat.id = p.category_id
    ),
    'sales', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'day', s.sold_on, 'number', s.number, 'channel', s.channel,
               'payment_method', s.payment_method, 'installments', s.installments,
               'user_name', u.name, 'customer_name', s.customer_name,
               'pieces', (select coalesce(sum(i.quantity), 0) from public.sale_items i
                           where i.sale_id = s.id)::integer,
               'subtotal_cents', s.subtotal_cents, 'discount_cents', s.discount_cents,
               'credit_cents', s.credit_cents, 'total_cents', s.total_cents,
               'fee_cents', coalesce(f.fee_cents, 0),
               'cost_cents', (select coalesce(sum(i.quantity * coalesce(c.unit_cost_cents, 0)), 0)
                                from public.sale_items i
                                left join public.sale_item_costs c on c.sale_item_id = i.id
                               where i.sale_id = s.id)::bigint,
               'notes', s.notes)
             order by s.sold_on, s.number), '[]'::jsonb)
        from public.sales s
        left join public.sale_financials f on f.sale_id = s.id
        left join public.profiles u on u.id = s.created_by
       where s.status = 'concluida' and s.sold_on between p_from and p_to
    ),
    'returns', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'day', (r.created_at at time zone 'America/Sao_Paulo')::date,
               'number', r.number, 'kind', r.kind, 'sale_number', o.number,
               'new_sale_number', n.number, 'user_name', u.name,
               'pieces', (select coalesce(sum(x.quantity), 0) from public.sale_return_items x
                           where x.return_id = r.id)::integer,
               'credit_cents', r.credit_cents, 'refund_cents', r.refund_cents,
               'refund_method', r.refund_method,
               'cost_cents', (select coalesce(sum(x.quantity * coalesce(c.unit_cost_cents, 0)), 0)
                                from public.sale_return_items x
                                left join public.sale_item_costs c on c.sale_item_id = x.sale_item_id
                               where x.return_id = r.id)::bigint,
               'reason', r.reason)
             order by r.created_at, r.number), '[]'::jsonb)
        from public.sale_returns r
        join public.sales o on o.id = r.sale_id
        left join public.sales n on n.id = r.new_sale_id
        left join public.profiles u on u.id = r.created_by
       where (r.created_at at time zone 'America/Sao_Paulo')::date between p_from and p_to
    )
  ) into result;
  return result;
end $$;

-- ─── Estoque atual (cada cor/tamanho das peças não arquivadas) ─────────────────
create function public.report_stock() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform public.require_owner('ver os relatórios');
  return (
    select coalesce(jsonb_agg(jsonb_build_object(
             'product_name', p.name, 'product_sku', p.sku, 'category', c.name,
             'brand', p.brand, 'color', v.color, 'size', v.size, 'sku', v.sku,
             'barcode', v.barcode, 'quantity', v.quantity,
             'unit_cost_cents', vc.cost_cents, 'price_cents', v.price_cents)
           order by p.name, p.sku, v.position, v.created_at), '[]'::jsonb)
      from public.products p
      join public.product_variants v on v.product_id = p.id
      left join public.variant_costs vc on vc.variant_id = v.id
      left join public.categories c on c.id = p.category_id
     where not p.archived
  );
end $$;

-- ─── Movimentações do período ──────────────────────────────────────────────────
create function public.report_movements(p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform public.require_owner('ver os relatórios');
  if p_from is null or p_to is null or p_from > p_to then
    raise exception 'Período inválido: a data inicial vem depois da final.' using errcode = 'BC400';
  end if;
  return (
    select coalesce(jsonb_agg(jsonb_build_object(
             'at', to_char(m.created_at at time zone 'America/Sao_Paulo', 'YYYY-MM-DD"T"HH24:MI'),
             'type', m.type, 'product_name', m.product_name, 'sku', m.sku,
             'color', m.color, 'size', m.size, 'quantity', m.quantity,
             'balance_after', m.balance_after, 'reason', m.reason,
             'sale_number', s.number, 'user_name', u.name,
             'unit_cost_cents', mc.unit_cost_cents)
           order by m.created_at, m.id), '[]'::jsonb)
      from public.stock_movements m
      left join public.stock_movement_costs mc on mc.movement_id = m.id
      left join public.sales s on s.id = m.sale_id
      left join public.profiles u on u.id = m.created_by
     where (m.created_at at time zone 'America/Sao_Paulo')::date between p_from and p_to
  );
end $$;

-- ─── Desempenho das peças: mais vendidas e paradas ──────────────────────────────
-- Uma linha por peça não arquivada (e as arquivadas que venderam no período).
-- "Parada" segue a regra do Início: com estoque e sem vender há mais de staleDays dias.
create function public.report_performance(p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  today date := (now() at time zone 'America/Sao_Paulo')::date;
  stale_days integer := coalesce(
    (select (value #>> '{}')::integer from public.settings where key = 'staleDays'), 60);
begin
  perform public.require_owner('ver os relatórios');
  if p_from is null or p_to is null or p_from > p_to then
    raise exception 'Período inválido: a data inicial vem depois da final.' using errcode = 'BC400';
  end if;
  return (
    with
    l as (
      select product_id, sum(quantity)::integer as pieces, sum(net_cents)::bigint as revenue,
             sum(cost_cents)::bigint as cost
        from private.report_sale_lines(p_from, p_to)
       where product_id is not null
       group by product_id
    ),
    p as (
      select p.id, p.name, p.sku, p.archived, c.name as category,
             (select coalesce(sum(v.quantity), 0) from public.product_variants v
               where v.product_id = p.id)::integer as stock,
             private.last_sold_on(p.id) as last_sold,
             (p.created_at at time zone 'America/Sao_Paulo')::date as created_on
        from public.products p
        left join public.categories c on c.id = p.category_id
       where not p.archived or p.id in (select product_id from l)
    )
    select coalesce(jsonb_agg(jsonb_build_object(
             'product_name', p.name, 'sku', p.sku, 'category', p.category,
             'archived', p.archived, 'stock', p.stock,
             'pieces', coalesce(l.pieces, 0), 'revenue_cents', coalesce(l.revenue, 0),
             'cost_cents', coalesce(l.cost, 0), 'last_sold_on', p.last_sold,
             'idle_days', today - coalesce(p.last_sold, p.created_on),
             'stale', p.stock > 0 and today - coalesce(p.last_sold, p.created_on) > stale_days)
           order by coalesce(l.pieces, 0) desc, coalesce(l.revenue, 0) desc, p.name), '[]'::jsonb)
      from p
      left join l on l.product_id = p.id
  );
end $$;

-- ─── Permissões ──────────────────────────────────────────────────────────────
-- A função interna não é chamada por ninguém de fora (só pelas report_*, que rodam como dona do banco).
revoke execute on function private.report_sale_lines(date, date) from public, anon, authenticated;

revoke execute on function
  public.report_sales(date, date), public.report_stock(),
  public.report_movements(date, date), public.report_performance(date, date)
  from public, anon, authenticated;
grant execute on function
  public.report_sales(date, date), public.report_stock(),
  public.report_movements(date, date), public.report_performance(date, date)
  to authenticated;
