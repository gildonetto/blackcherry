-- Etapa 6, parte C — compras de mercadoria no financeiro.
--
-- 1) "Compras de mercadoria no período": entradas de estoque a custo (cadastro,
--    nova combinação, reposição e aumento de quantidade pelo cadastro). Aparecem
--    SEPARADAS e FORA do lucro: compra não é despesa (o custo só entra quando a
--    peça vende), mas é dinheiro que saiu do caixa.
-- 2) Correção: a migração 7 tratava toda movimentação "ajuste" como perda/contagem,
--    inclusive a quantidade alterada no cadastro da peça. Agora isso conta como
--    compra (ou correção de compra) e não mexe no lucro; perdas são só
--    "Perda ou avaria" e "Contagem" da tela Movimentações.

create or replace function public.finance_summary(p_from date, p_to date) returns jsonb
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
  -- Movimentações do período, a custo, separadas em compra (entra mercadoria) e
  -- perda (avaria/perda e contagem). Mexer na quantidade pelo cadastro da peça é
  -- compra (ou correção de compra): nunca mexe no lucro.
  mov as (
    select m.quantity, mc.unit_cost_cents as unit_cost,
           case
             when m.type in ('entrada', 'reposicao') then 'compra'
             when m.type = 'ajuste' and m.reason in ('Quantidade alterada no cadastro da peça',
                                                     'Combinação removida do cadastro da peça') then 'compra'
             when m.type in ('avaria_perda', 'ajuste') then 'perda'
           end as kind
      from public.stock_movements m
      join public.stock_movement_costs mc on mc.movement_id = m.id
     where (m.created_at at time zone 'America/Sao_Paulo')::date between p_from and p_to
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
      (select coalesce(-sum(m.quantity * m.unit_cost), 0) from mov m where m.kind = 'perda')::bigint as losses,
      (select coalesce(sum(m.quantity * m.unit_cost), 0) from mov m where m.kind = 'compra')::bigint as purchases,
      (select coalesce(sum(m.quantity), 0) from mov m where m.kind = 'compra')::integer as purchase_pieces,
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
    -- Fora do lucro: dinheiro que saiu para comprar mercadoria (vira estoque).
    'purchase_cents', t.purchases,
    'purchase_pieces', t.purchase_pieces,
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

revoke execute on function public.finance_summary(date, date) from public, anon;
grant execute on function public.finance_summary(date, date) to authenticated;
