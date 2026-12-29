-- sale_for_return passa a informar quanto da venda já voltou como crédito
-- (credited_cents): a tela de troca mostra a diferença exata antes de confirmar,
-- com a mesma conta do register_return.
create or replace function public.sale_for_return(p_number bigint) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  s record;
begin
  perform public.require_staff();
  select * into s from public.sales where number = p_number;
  if not found then
    raise exception 'Não existe venda nº %.', p_number using errcode = 'BC400';
  end if;
  if s.status <> 'concluida' then
    raise exception 'A venda nº % foi cancelada.', p_number using errcode = 'BC400';
  end if;
  if not public.is_owner() and s.sold_on < (now() at time zone 'America/Sao_Paulo')::date - 30 then
    raise exception 'A venda nº % tem mais de 30 dias. Peça para a dona fazer a troca.', p_number
      using errcode = 'BC403';
  end if;
  return jsonb_build_object(
    'id', s.id, 'number', s.number, 'sold_on', s.sold_on, 'payment_method', s.payment_method,
    'installments', s.installments, 'customer_name', s.customer_name,
    'subtotal_cents', s.subtotal_cents, 'discount_cents', s.discount_cents,
    'credit_cents', s.credit_cents, 'total_cents', s.total_cents,
    'credited_cents', coalesce((select sum(r.credit_cents) from public.sale_returns r
                                 where r.sale_id = s.id), 0),
    'seller_name', (select name from public.profiles where id = s.created_by),
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
               'sale_item_id', si.id, 'variant_id', si.variant_id, 'product_name', si.product_name,
               'sku', si.sku, 'color', si.color, 'size', si.size, 'quantity', si.quantity,
               'returned', coalesce(ret.n, 0), 'unit_price_cents', si.unit_price_cents)
             order by si.product_name, si.color, si.size)
        from public.sale_items si
        left join lateral (select sum(ri.quantity)::integer as n from public.sale_return_items ri
                            where ri.sale_item_id = si.id) ret on true
       where si.sale_id = s.id), '[]'::jsonb));
end $$;
