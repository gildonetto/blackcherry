-- Etapa 6 — Início (dashboard) e Financeiro.
--
-- Regras do resultado (decididas com a dona em 29/11/2026):
--  * Venda conta na data da venda (sold_on); troca e devolução contam no dia em que
--    ACONTECEM (created_at), sem reescrever o mês da venda original.
--  * Receita líquida = peças a preço de etiqueta − descontos − peças que voltaram
--    (o crédito de cada troca/devolução já tem a parte proporcional do desconto).
--    Isso bate com o caixa: Σ pago nas vendas − Σ devolvido às clientes.
--  * Custo das peças = custo congelado no momento da venda (sale_item_costs);
--    peças que voltaram devolvem o custo delas.
--  * Perdas = avaria/perda e acertos de contagem, a custo (stock_movement_costs);
--    contagem que ACHA peças reduz a perda.
--  * Compra de estoque (entrada/reposição) não é despesa: o custo só entra quando a peça vende.
--  * Venda cancelada não conta (cancelamento é para corrigir lançamento errado).

-- ─── Resultado de um período (só a dona) ─────────────────────────────────────
create function public.finance_summary(p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  result jsonb;
begin
  perform public.require_owner('ver o financeiro');
  if p_from is null or p_to is null or p_from > p_to then
    raise exception 'Período inválido: a data inicial vem depois da final.' using errcode = 'BC400';
  end if;

  with
  s as (
    select s.*, coalesce(f.fee_cents, 0) as fee
      from public.sales s
      left join public.sale_financials f on f.sale_id = s.id
     where s.status = 'concluida' and s.sold_on between p_from and p_to
  ),
  r as (
    select r.*
      from public.sale_returns r
     where (r.created_at at time zone 'America/Sao_Paulo')::date between p_from and p_to
  ),
  -- Cada linha de peça vendida (+) ou devolvida (−), com o valor já descontado
  -- proporcionalmente e o custo congelado.
  lines as (
    select i.product_id, i.product_name, i.quantity as pieces,
           i.quantity * i.unit_price_cents * (s.subtotal_cents - s.discount_cents)::numeric
             / nullif(s.subtotal_cents, 0) as goods,
           i.quantity * coalesce(c.unit_cost_cents, 0) as cost
      from s
      join public.sale_items i on i.sale_id = s.id
      left join public.sale_item_costs c on c.sale_item_id = i.id
    union all
    select i.product_id, i.product_name, -ri.quantity,
           -(ri.quantity * i.unit_price_cents * (o.subtotal_cents - o.discount_cents)::numeric
             / nullif(o.subtotal_cents, 0)),
           -(ri.quantity * coalesce(c.unit_cost_cents, 0))
      from r
      join public.sale_return_items ri on ri.return_id = r.id
      join public.sale_items i on i.id = ri.sale_item_id
      join public.sales o on o.id = i.sale_id
      left join public.sale_item_costs c on c.sale_item_id = i.id
  ),
  t as (
    select
      (select coalesce(sum(subtotal_cents), 0) from s)::bigint as gross,
      (select coalesce(sum(discount_cents), 0) from s)::bigint as discount,
      (select coalesce(sum(credit_cents), 0) from r)::bigint as returned,
      (select coalesce(sum(total_cents), 0) from s)::bigint as received,
      (select coalesce(sum(refund_cents), 0) from r)::bigint as refunds,
      (select coalesce(sum(fee), 0) from s)::bigint as fees,
      (select count(*) from s)::integer as sales_count,
      (select count(*) from r)::integer as returns_count,
      (select coalesce(sum(cost), 0) from lines where pieces > 0)::bigint as cost_sold,
      (select coalesce(-sum(cost), 0) from lines where pieces < 0)::bigint as cost_returned,
      (select coalesce(sum(pieces), 0) from lines where pieces > 0)::integer as pieces_sold,
      (select coalesce(-sum(pieces), 0) from lines where pieces < 0)::integer as pieces_returned,
      (select coalesce(-sum(m.quantity * mc.unit_cost_cents), 0)
         from public.stock_movements m
         join public.stock_movement_costs mc on mc.movement_id = m.id
        where m.type in ('avaria_perda', 'ajuste')
          and (m.created_at at time zone 'America/Sao_Paulo')::date between p_from and p_to
      )::bigint as losses,
      (select coalesce(sum(amount_cents), 0) from public.expenses
        where spent_on between p_from and p_to)::bigint as expenses
  )
  select jsonb_build_object(
    'from', p_from,
    'to', p_to,
    'gross_cents', t.gross,
    'discount_cents', t.discount,
    'returned_cents', t.returned,
    'net_revenue_cents', t.gross - t.discount - t.returned,
    'cost_sold_cents', t.cost_sold,
    'cost_returned_cents', t.cost_returned,
    'cogs_cents', t.cost_sold - t.cost_returned,
    'gross_profit_cents', t.gross - t.discount - t.returned - (t.cost_sold - t.cost_returned),
    'fee_cents', t.fees,
    'loss_cents', t.losses,
    'expense_cents', t.expenses,
    'net_profit_cents', t.gross - t.discount - t.returned - (t.cost_sold - t.cost_returned)
                        - t.fees - t.losses - t.expenses,
    'received_cents', t.received,
    'refund_cents', t.refunds,
    'sales_count', t.sales_count,
    'returns_count', t.returns_count,
    'pieces_sold', t.pieces_sold,
    'pieces_returned', t.pieces_returned,
    'by_method', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'method', coalesce(a.method, b.method),
               'sales_count', coalesce(a.n, 0),
               'received_cents', coalesce(a.received, 0),
               'refund_cents', coalesce(b.refunds, 0),
               'fee_cents', coalesce(a.fees, 0))
             order by coalesce(a.received, 0) desc, coalesce(a.method, b.method)), '[]'::jsonb)
        from (select payment_method as method, count(*)::integer as n,
                     sum(total_cents)::bigint as received, sum(fee)::bigint as fees
                from s group by 1) a
        full join (select refund_method as method, sum(refund_cents)::bigint as refunds
                     from r where refund_cents > 0 group by 1) b on b.method = a.method
    ),
    'by_category', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'category_id', x.category_id,
               'name', coalesce(c.name, 'Sem categoria'),
               'pieces', x.pieces,
               'revenue_cents', x.revenue,
               'cost_cents', x.cost)
             order by x.revenue desc, coalesce(c.name, 'Sem categoria')), '[]'::jsonb)
        from (select p.category_id, sum(l.pieces)::integer as pieces,
                     round(sum(l.goods))::bigint as revenue, sum(l.cost)::bigint as cost
                from lines l
                left join public.products p on p.id = l.product_id
               group by 1) x
        left join public.categories c on c.id = x.category_id
    ),
    'top_products', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'product_id', x.product_id, 'name', x.name,
               'pieces', x.pieces, 'revenue_cents', x.revenue)
             order by x.pieces desc, x.revenue desc, x.name), '[]'::jsonb)
        from (select l.product_id, coalesce(max(p.name), max(l.product_name)) as name,
                     sum(l.pieces)::integer as pieces, round(sum(l.goods))::bigint as revenue
                from lines l
                left join public.products p on p.id = l.product_id
               group by l.product_id
              having sum(l.pieces) > 0
               order by 3 desc, 4 desc, 2
               limit 10) x
    ),
    'expenses_by_category', (
      select coalesce(jsonb_agg(jsonb_build_object('category', e.category, 'amount_cents', e.total)
             order by e.total desc, e.category), '[]'::jsonb)
        from (select category, sum(amount_cents)::bigint as total
                from public.expenses where spent_on between p_from and p_to group by 1) e
    )
  )
  into result
  from t;
  return result;
end $$;

-- ─── Início ──────────────────────────────────────────────────────────────────
-- Para todas: hoje (a vendedora vê só as dela) e o que está acabando.
-- Só para a dona ("owner"): estoque a custo e a preço (POTENCIAL), contagens,
-- resultado do mês e do mesmo trecho do mês passado (REALIZADO), vendas por dia,
-- mais vendidas e peças paradas.
create function public.dashboard() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  owner boolean := public.is_owner();
  me uuid := auth.uid();
  today date := (now() at time zone 'America/Sao_Paulo')::date;
  threshold integer := coalesce(
    (select (value #>> '{}')::integer from public.settings where key = 'lowStockThreshold'), 2);
  stale_days integer := coalesce(
    (select (value #>> '{}')::integer from public.settings where key = 'staleDays'), 60);
  month_start date := date_trunc('month', today)::date;
  prev_start date := (date_trunc('month', today) - interval '1 month')::date;
  prev_end date;
  base jsonb;
  extra jsonb;
begin
  perform public.require_staff();
  -- Mesmo trecho do mês passado (dia 1 até o mesmo dia; para no último dia do mês).
  prev_end := least(prev_start + (today - month_start), month_start - 1);

  with
  sold as (
    select payment_method as method, count(*)::integer as n, sum(total_cents)::bigint as total
      from public.sales
     where status = 'concluida' and sold_on = today and (owner or created_by = me)
     group by 1
  ),
  back as (
    select refund_method as method, sum(refund_cents)::bigint as refunds
      from public.sale_returns
     where refund_cents > 0
       and (created_at at time zone 'America/Sao_Paulo')::date = today
       and (owner or created_by = me)
     group by 1
  ),
  methods as (
    select coalesce(sold.method, back.method) as method,
           coalesce(sold.total, 0) - coalesce(back.refunds, 0) as net,
           coalesce(sold.n, 0) as n
      from sold full join back on back.method = sold.method
  ),
  low as (
    select p.id, p.name,
           (select ph.thumb from public.product_photos ph where ph.product_id = p.id
             order by ph.is_primary desc, ph.position limit 1) as thumb,
           min(v.quantity) as lowest,
           jsonb_agg(jsonb_build_object('color', v.color, 'size', v.size, 'quantity', v.quantity)
                     order by v.position, v.created_at) filter (where v.quantity <= threshold) as variants
      from public.products p
      join public.product_variants v on v.product_id = p.id
     where not p.archived
     group by p.id
    having min(v.quantity) <= threshold and sum(v.quantity) > 0
     order by min(v.quantity), p.name
     limit 30
  )
  select jsonb_build_object(
    'today', today,
    'low_stock_threshold', threshold,
    'today_sales', jsonb_build_object(
      'sales_count', (select coalesce(sum(n), 0) from methods)::integer,
      'net_cents', (select coalesce(sum(net), 0) from methods)::bigint,
      'by_method', (select coalesce(jsonb_agg(jsonb_build_object('method', method, 'net_cents', net)
                                              order by net desc, method), '[]'::jsonb) from methods)
    ),
    'low_stock', (select coalesce(jsonb_agg(jsonb_build_object(
                     'product_id', id, 'name', name, 'thumb', thumb, 'variants', variants)
                     order by lowest, name), '[]'::jsonb) from low)
  ) into base;

  if not owner then
    return base || jsonb_build_object('owner', null);
  end if;

  with
  v as (
    select pv.product_id, pv.quantity, pv.price_cents, vc.cost_cents
      from public.product_variants pv
      join public.products p on p.id = pv.product_id and not p.archived
      left join public.variant_costs vc on vc.variant_id = pv.id
  ),
  prod as (
    select p.id, p.name, p.created_at,
           coalesce(sum(pv.quantity), 0)::integer as qty,
           min(pv.quantity) as lowest,
           private.last_sold_on(p.id) as last_sold
      from public.products p
      left join public.product_variants pv on pv.product_id = p.id
     where not p.archived
     group by p.id
  ),
  stale as (
    select id, name, qty, last_sold,
           today - coalesce(last_sold, (created_at at time zone 'America/Sao_Paulo')::date) as idle
      from prod
     where qty > 0
       and today - coalesce(last_sold, (created_at at time zone 'America/Sao_Paulo')::date) > stale_days
  ),
  days as (
    select d::date as day from generate_series(today - 29, today, interval '1 day') d
  )
  select jsonb_build_object(
    'stock', (
      select jsonb_build_object(
        'pieces', coalesce(sum(quantity), 0)::integer,
        'cost_cents', coalesce(sum(quantity * coalesce(cost_cents, 0)), 0)::bigint,
        'value_cents', coalesce(sum(quantity * price_cents), 0)::bigint,
        'profit_cents', coalesce(sum(quantity * (price_cents - coalesce(cost_cents, 0))), 0)::bigint,
        -- Combinações com estoque e sem custo cadastrado: o lucro potencial fica inflado.
        'without_cost', count(*) filter (where quantity > 0 and cost_cents is null)::integer)
      from v
    ),
    'counts', jsonb_build_object(
      'low_products', (select count(*) from prod where qty > 0 and lowest <= threshold)::integer,
      'soldout_products', (select count(*) from prod where qty = 0)::integer,
      'low_variants', (select count(*) from v where quantity between 1 and threshold)::integer,
      'soldout_variants', (select count(*) from v where quantity = 0)::integer,
      'stale_products', (select count(*) from stale)::integer
    ),
    'month', public.finance_summary(month_start, today),
    'prev_month', public.finance_summary(prev_start, prev_end),
    'daily', (
      select jsonb_agg(jsonb_build_object('day', d.day, 'net_cents',
               coalesce((select sum(total_cents) from public.sales
                          where status = 'concluida' and sold_on = d.day), 0)
             - coalesce((select sum(refund_cents) from public.sale_returns
                          where (created_at at time zone 'America/Sao_Paulo')::date = d.day), 0))
             order by d.day)
        from days d
    ),
    'stale', (select coalesce(jsonb_agg(jsonb_build_object(
                'product_id', id, 'name', name, 'quantity', qty,
                'last_sold_on', last_sold, 'idle_days', idle) order by idle desc, name), '[]'::jsonb)
                from (select * from stale order by idle desc, name limit 5) x)
  ) into extra;

  return base || jsonb_build_object('owner', extra);
end $$;

-- ─── Permissões ──────────────────────────────────────────────────────────────
revoke execute on function public.finance_summary(date, date), public.dashboard()
  from public, anon, authenticated;
grant execute on function public.finance_summary(date, date), public.dashboard() to authenticated;
