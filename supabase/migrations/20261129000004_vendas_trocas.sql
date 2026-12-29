-- =============================================================================
-- Etapa 5 — Vendas, trocas e devoluções
--
-- • Preço vem do cadastro (só a dona muda o preço na venda); data da venda só a
--   dona escolhe; desconto livre até o total, registrado com quem vendeu (created_by).
-- • Taxa da maquininha calculada AQUI, pela tabela payment_fees (só a dona vê),
--   já pronta para crédito parcelado (taxa por número de parcelas).
-- • Vendedora vê só as vendas dela dos últimos 30 dias.
-- • Troca (devolve e leva outra, acertando a diferença) e devolução (só a dona).
-- • Resumo de vendas por vendedora e forma de pagamento (caixa do dia, descontos).
-- =============================================================================

-- ─── Taxas por forma de pagamento (só a dona) ────────────────────────────────
-- rate_bp em centésimos de por cento: 349 = 3,49%. Crédito pode ter uma linha
-- por número de parcelas; sem a linha exata, vale a de 1x. Sem linha nenhuma: 0%.
create table public.payment_fees (
  payment_method  text not null check (payment_method in ('pix', 'dinheiro', 'credito', 'debito', 'outro')),
  installments    smallint not null default 1 check (installments between 1 and 24),
  rate_bp         integer not null check (rate_bp between 0 and 10000),
  primary key (payment_method, installments),
  check (payment_method = 'credito' or installments = 1)
);
alter table public.payment_fees enable row level security;
grant select, insert (payment_method, installments, rate_bp), update (rate_bp), delete
  on public.payment_fees to authenticated;
create policy "dona gerencia taxas" on public.payment_fees for all to authenticated
  using (public.is_owner()) with check (public.is_owner());

create function public.fee_for(p_method text, p_installments smallint, p_amount bigint) returns bigint
language sql stable security definer set search_path = public as $$
  select coalesce(round(p_amount * (
           select f.rate_bp from public.payment_fees f
            where f.payment_method = p_method and f.installments in (p_installments, 1)
            order by f.installments desc limit 1) / 10000.0)::bigint, 0)
$$;

-- ─── Vendas: parcelas e crédito de troca ─────────────────────────────────────
alter table public.sales
  add column installments smallint not null default 1 check (installments between 1 and 24),
  add column credit_cents bigint not null default 0 check (credit_cents >= 0);
alter table public.sales add constraint sales_installments_only_credit
  check (payment_method = 'credito' or installments = 1);

-- total = subtotal − desconto − crédito da troca (o que a cliente pagou agora).
do $$
declare c record;
begin
  for c in select conname from pg_constraint
            where conrelid = 'public.sales'::regclass and contype = 'c'
              and pg_get_constraintdef(oid) like '%total_cents = (subtotal_cents - discount_cents)%' loop
    execute format('alter table public.sales drop constraint %I', c.conname);
  end loop;
end $$;
alter table public.sales add constraint sales_total_math
  check (total_cents = subtotal_cents - discount_cents - credit_cents);
alter table public.sales add constraint sales_credit_max
  check (credit_cents <= subtotal_cents - discount_cents);

create index sales_created_by_idx on public.sales (created_by, sold_on);

-- ─── Trocas e devoluções ─────────────────────────────────────────────────────
create table public.sale_returns (
  id             uuid primary key default gen_random_uuid(),
  number         bigint generated always as identity unique,   -- "Troca nº 3"
  sale_id        uuid not null references public.sales (id) on delete restrict,
  kind           text not null check (kind in ('devolucao', 'troca')),
  -- Valor das peças devolvidas, com a parte proporcional do desconto da venda.
  credit_cents   bigint not null check (credit_cents >= 0),
  -- Dinheiro devolvido à cliente (devolução, ou troca por peça mais barata).
  refund_cents   bigint not null default 0 check (refund_cents >= 0),
  refund_method  text check (refund_method in ('pix', 'dinheiro', 'credito', 'debito', 'outro')),
  new_sale_id    uuid unique references public.sales (id) on delete restrict,
  reason         text check (reason is null or length(reason) <= 500),
  created_by     uuid references auth.users (id) on delete set null default auth.uid(),
  created_at     timestamptz not null default now(),
  check (refund_cents <= credit_cents),
  check (refund_cents = 0 or refund_method is not null)
);
create index sale_returns_sale_idx on public.sale_returns (sale_id);
create index sale_returns_created_idx on public.sale_returns (created_at);

create table public.sale_return_items (
  id            uuid primary key default gen_random_uuid(),
  return_id     uuid not null references public.sale_returns (id) on delete cascade,
  sale_item_id  uuid not null references public.sale_items (id) on delete restrict,
  quantity      integer not null check (quantity > 0)
);
create index sale_return_items_return_idx on public.sale_return_items (return_id);
create index sale_return_items_item_idx on public.sale_return_items (sale_item_id);

alter table public.sale_returns      enable row level security;
alter table public.sale_return_items enable row level security;
grant select on public.sale_returns, public.sale_return_items to authenticated;

-- ─── Quem vê quais vendas ────────────────────────────────────────────────────
drop policy "equipe lê vendas" on public.sales;
create policy "dona lê vendas; vendedora, as dela de 30 dias" on public.sales
  for select to authenticated
  using (public.is_owner()
         or (public.is_staff() and created_by = auth.uid()
             and sold_on >= (now() at time zone 'America/Sao_Paulo')::date - 30));

drop policy "equipe lê itens de venda" on public.sale_items;
create policy "itens das vendas visíveis" on public.sale_items for select to authenticated
  using (exists (select 1 from public.sales s where s.id = sale_id));

create policy "dona lê trocas; vendedora, as dela de 30 dias" on public.sale_returns
  for select to authenticated
  using (public.is_owner()
         or (public.is_staff() and created_by = auth.uid() and created_at >= now() - interval '30 days'));
create policy "itens das trocas visíveis" on public.sale_return_items for select to authenticated
  using (exists (select 1 from public.sale_returns r where r.id = return_id));

-- "Parada" usa a última venda da peça, de QUALQUER vendedora. Como a vendedora
-- não lê as vendas das outras, a data vem desta função, num esquema que a API
-- não expõe (só devolve uma data, nada da venda).
create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to authenticated;

create function private.last_sold_on(p_product uuid) returns date
language sql stable security definer set search_path = '' as $$
  select max(s.sold_on) from public.sale_items si
    join public.sales s on s.id = si.sale_id
   where si.product_id = p_product and s.status = 'concluida'
$$;
revoke execute on function private.last_sold_on(uuid) from public, anon;
grant execute on function private.last_sold_on(uuid) to authenticated;

create or replace view public.product_list with (security_invoker = true) as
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
  case when count(vc.variant_id) = count(v.id) and count(v.id) > 0
       then sum(v.quantity * vc.cost_cents)::bigint end as stock_cost_cents,
  coalesce(sum(v.quantity * v.price_cents), 0)::bigint as stock_value_cents,
  private.last_sold_on(p.id) as last_sold_on,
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

-- ─── Gravar uma venda (interna: usada por register_sale e pela troca) ────────
-- payload: { sold_on?, customer_name?, payment_method, installments?, channel?,
--            discount_cents?, notes?, items: [{ variant_id, quantity, unit_price_cents? }] }
-- p_credit: crédito de troca disponível; p_note: complemento do motivo no estoque.
create function public.insert_sale(payload jsonb, p_credit bigint default 0, p_note text default null)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  owner boolean := public.is_owner();
  today date := (now() at time zone 'America/Sao_Paulo')::date;
  items jsonb := payload -> 'items';
  resolved jsonb := '[]'::jsonb;
  it jsonb;
  r jsonb;
  info record;
  qty integer;
  price bigint;
  sent bigint;
  subtotal bigint := 0;
  discount bigint := coalesce((payload ->> 'discount_cents')::bigint, 0);
  credit bigint;
  total bigint;
  total_cost bigint := 0;
  parcels smallint := coalesce((payload ->> 'installments')::smallint, 1);
  day date := coalesce((payload ->> 'sold_on')::date, today);
  sid uuid;
  snum bigint;
  item_id uuid;
begin
  if jsonb_typeof(items) is distinct from 'array' or jsonb_array_length(items) = 0 then
    raise exception 'Adicione pelo menos uma peça à venda.' using errcode = 'BC400';
  end if;
  if day <> today and not owner then
    raise exception 'Só a dona registra venda com outra data.' using errcode = 'BC403';
  end if;
  if day > today then
    raise exception 'A data da venda não pode ser no futuro.' using errcode = 'BC400';
  end if;

  -- Trava as variações em ordem fixa: duas vendas ao mesmo tempo não se travam.
  perform 1 from public.product_variants
   where id in (select (x ->> 'variant_id')::uuid from jsonb_array_elements(items) x)
   order by id
     for update;

  for it in select * from jsonb_array_elements(items) loop
    qty := (it ->> 'quantity')::integer;
    if qty is null or qty <= 0 then
      raise exception 'A quantidade de cada peça deve ser pelo menos 1.' using errcode = 'BC400';
    end if;
    select pv.id, pv.product_id, pv.sku, pv.color, pv.size, pv.price_cents, p.name,
           coalesce(c.cost_cents, 0) as cost_cents
      into info
      from public.product_variants pv
      join public.products p on p.id = pv.product_id
      left join public.variant_costs c on c.variant_id = pv.id
     where pv.id = (it ->> 'variant_id')::uuid;
    if not found then
      raise exception 'Uma das peças da venda não existe mais. Atualize a tela e tente de novo.'
        using errcode = 'BC400';
    end if;
    sent := (it ->> 'unit_price_cents')::bigint;
    if owner and sent is not null then
      if sent < 0 then
        raise exception 'O preço não pode ser negativo.' using errcode = 'BC400';
      end if;
      price := sent;                       -- a dona pode vender por outro preço
    elsif sent is not null and sent <> info.price_cents then
      raise exception 'O preço de % (%, %) mudou. Atualize a tela e confira o valor.',
        info.name, info.color, info.size using errcode = 'BC400';
    else
      price := info.price_cents;           -- vendedora: sempre o preço do cadastro
    end if;
    subtotal := subtotal + qty * price;
    total_cost := total_cost + qty * info.cost_cents;
    resolved := resolved || jsonb_build_object(
      'variant_id', info.id, 'product_id', info.product_id, 'name', info.name, 'sku', info.sku,
      'color', info.color, 'size', info.size, 'quantity', qty, 'price', price, 'cost', info.cost_cents);
  end loop;

  if discount < 0 or discount > subtotal then
    raise exception 'O desconto não pode ser maior que o valor da venda.' using errcode = 'BC400';
  end if;
  credit := least(greatest(coalesce(p_credit, 0), 0), subtotal - discount);
  total := subtotal - discount - credit;
  if parcels > 1 and payload ->> 'payment_method' is distinct from 'credito' then
    raise exception 'Parcelamento só no cartão de crédito.' using errcode = 'BC400';
  end if;

  insert into public.sales (sold_on, customer_name, payment_method, installments, channel,
                            subtotal_cents, discount_cents, credit_cents, total_cents, notes)
  values (day,
          nullif(trim(coalesce(payload ->> 'customer_name', '')), ''),
          payload ->> 'payment_method', parcels, coalesce(payload ->> 'channel', 'loja'),
          subtotal, discount, credit, total,
          nullif(trim(coalesce(payload ->> 'notes', '')), ''))
  returning id, number into sid, snum;

  for r in select * from jsonb_array_elements(resolved) loop
    insert into public.sale_items (sale_id, variant_id, product_id, product_name, sku, color, size,
                                   quantity, unit_price_cents)
    values (sid, (r ->> 'variant_id')::uuid, (r ->> 'product_id')::uuid, r ->> 'name', r ->> 'sku',
            r ->> 'color', r ->> 'size', (r ->> 'quantity')::integer, (r ->> 'price')::bigint)
    returning id into item_id;
    insert into public.sale_item_costs (sale_item_id, unit_cost_cents)
    values (item_id, (r ->> 'cost')::bigint);
    perform public.apply_stock_change((r ->> 'variant_id')::uuid, -(r ->> 'quantity')::integer, 'venda',
      'Venda nº ' || snum || coalesce(' (' || p_note || ')', ''), sid);
  end loop;

  -- Taxa sobre o que passou na maquininha agora (o total), nunca enviada pela tela.
  insert into public.sale_financials (sale_id, fee_cents, cost_cents)
  values (sid, public.fee_for(payload ->> 'payment_method', parcels, total), total_cost);

  return jsonb_build_object('id', sid, 'number', snum, 'subtotal_cents', subtotal,
    'discount_cents', discount, 'credit_cents', credit, 'total_cents', total);
end $$;

-- Registrar venda (dona ou vendedora). Taxa enviada pela tela é ignorada.
create or replace function public.register_sale(payload jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  perform public.require_staff();
  return public.insert_sale(payload, 0, null);
end $$;

-- ─── Consultar uma venda para troca/devolução ────────────────────────────────
-- A vendedora encontra qualquer venda concluída dos últimos 30 dias (a cliente
-- pode ter comprado com outra pessoa). Só preços pagos — nada de custo ou taxa.
create function public.sale_for_return(p_number bigint) returns jsonb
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

-- ─── Troca e devolução ───────────────────────────────────────────────────────
-- payload: { sale_id, items: [{ sale_item_id, quantity }],          peças que voltam
--            new_items?: [{ variant_id, quantity, unit_price_cents? }], troca: peças que saem
--            payment_method?, installments?, discount_cents?,         da diferença a pagar
--            refund_method?, reason? }
-- Sem new_items é DEVOLUÇÃO (só a dona, motivo obrigatório). Com new_items é TROCA
-- (dona ou vendedora): o valor devolvido vira crédito na venda nova; se a peça nova
-- for mais barata, a diferença volta para a cliente (refund_cents).
create function public.register_return(payload jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  owner boolean := public.is_owner();
  new_items jsonb := coalesce(payload -> 'new_items', '[]'::jsonb);
  is_exchange boolean;
  reason text := nullif(trim(coalesce(payload ->> 'reason', '')), '');
  s record;
  it record;
  goods bigint;
  gross bigint := 0;
  credited bigint;
  credit bigint;
  all_back boolean;
  rid uuid;
  rnum bigint;
  label text;
  new_sale jsonb;
  refund bigint;
begin
  perform public.require_staff();
  if jsonb_typeof(payload -> 'items') is distinct from 'array'
     or jsonb_array_length(payload -> 'items') = 0 then
    raise exception 'Escolha as peças que a cliente está devolvendo.' using errcode = 'BC400';
  end if;
  if jsonb_typeof(new_items) <> 'array' then
    raise exception 'Peças novas da troca inválidas.' using errcode = 'BC400';
  end if;
  is_exchange := jsonb_array_length(new_items) > 0;
  if not is_exchange then
    perform public.require_owner('registrar devolução com dinheiro de volta');
    if reason is null then
      raise exception 'Escreva o motivo da devolução.' using errcode = 'BC400';
    end if;
  end if;

  select * into s from public.sales where id = (payload ->> 'sale_id')::uuid for update;
  if not found then
    raise exception 'Essa venda não existe.' using errcode = 'BC400';
  end if;
  if s.status <> 'concluida' then
    raise exception 'A venda nº % foi cancelada.', s.number using errcode = 'BC400';
  end if;
  if not owner and s.sold_on < (now() at time zone 'America/Sao_Paulo')::date - 30 then
    raise exception 'A venda nº % tem mais de 30 dias. Peça para a dona fazer a troca.', s.number
      using errcode = 'BC403';
  end if;

  -- Trava, em ordem fixa, todas as variações que entram e saem.
  perform 1 from public.product_variants
   where id in (select si.variant_id from public.sale_items si
                 where si.id in (select (x ->> 'sale_item_id')::uuid from jsonb_array_elements(payload -> 'items') x)
                union
                select (x ->> 'variant_id')::uuid from jsonb_array_elements(new_items) x)
   order by id
     for update;

  -- Confere cada peça devolvida (pedidos repetidos da mesma peça são somados).
  for it in
    select si.id, si.variant_id, si.product_name, si.color, si.size, si.quantity as sold,
           si.unit_price_cents, req.qty,
           coalesce((select sum(ri.quantity) from public.sale_return_items ri
                      where ri.sale_item_id = si.id), 0)::integer as returned
      from (select (x ->> 'sale_item_id')::uuid as sale_item_id, sum((x ->> 'quantity')::integer) as qty
              from jsonb_array_elements(payload -> 'items') x group by 1) req
      left join public.sale_items si on si.id = req.sale_item_id and si.sale_id = s.id
  loop
    if it.id is null then
      raise exception 'Uma das peças não é desta venda.' using errcode = 'BC400';
    end if;
    if it.qty is null or it.qty <= 0 then
      raise exception 'A quantidade devolvida deve ser pelo menos 1.' using errcode = 'BC400';
    end if;
    if it.qty > it.sold - it.returned then
      raise exception 'De % (%, %) foram vendidas % e já voltaram %: não dá para devolver %.',
        it.product_name, it.color, it.size, it.sold, it.returned, it.qty using errcode = 'BC400';
    end if;
    gross := gross + it.qty * it.unit_price_cents;
  end loop;

  -- Crédito = valor das peças com a parte proporcional do desconto (e do crédito
  -- de troca anterior, que também pagou estas peças). Se voltou tudo, o crédito
  -- fecha exatamente o valor da venda, sem sobra de arredondamento.
  goods := s.subtotal_cents - s.discount_cents;
  credited := coalesce((select sum(r.credit_cents) from public.sale_returns r where r.sale_id = s.id), 0);
  select coalesce(sum(si.quantity), 0) = coalesce(sum(prev.n), 0)
                                      + (select sum((x ->> 'quantity')::integer)
                                           from jsonb_array_elements(payload -> 'items') x)
    into all_back
    from public.sale_items si
    left join lateral (select sum(ri.quantity) as n from public.sale_return_items ri
                        where ri.sale_item_id = si.id) prev on true
   where si.sale_id = s.id;
  if all_back then
    credit := goods - credited;
  else
    credit := least(case when s.subtotal_cents = 0 then 0
                         else round(gross * goods / s.subtotal_cents::numeric)::bigint end,
                    goods - credited);
  end if;

  insert into public.sale_returns (sale_id, kind, credit_cents, reason)
  values (s.id, case when is_exchange then 'troca' else 'devolucao' end, credit, reason)
  returning id, number into rid, rnum;
  label := case when is_exchange then 'Troca nº ' else 'Devolução nº ' end || rnum;

  for it in
    select (x ->> 'sale_item_id')::uuid as sale_item_id, (x ->> 'quantity')::integer as qty
      from jsonb_array_elements(payload -> 'items') x
  loop
    insert into public.sale_return_items (return_id, sale_item_id, quantity)
    values (rid, it.sale_item_id, it.qty);
    -- Peça que volta entra no estoque (se a combinação ainda existir no cadastro).
    perform public.apply_stock_change(si.variant_id, it.qty, 'devolucao',
              label || ' (venda nº ' || s.number || ')', s.id)
       from public.sale_items si
      where si.id = it.sale_item_id and si.variant_id is not null;
  end loop;

  if is_exchange then
    new_sale := public.insert_sale(
      jsonb_build_object(
        'payment_method', coalesce(payload ->> 'payment_method', s.payment_method),
        'installments', coalesce((payload ->> 'installments')::smallint, 1),
        'channel', s.channel,
        'customer_name', s.customer_name,
        'discount_cents', coalesce((payload ->> 'discount_cents')::bigint, 0),
        'notes', label || ' da venda nº ' || s.number,
        'items', new_items),
      credit, lower(label));
    refund := credit - (new_sale ->> 'credit_cents')::bigint;
  else
    refund := credit;
  end if;

  update public.sale_returns
     set new_sale_id = (new_sale ->> 'id')::uuid,
         refund_cents = refund,
         refund_method = case when refund > 0
                              then coalesce(payload ->> 'refund_method', s.payment_method) end
   where id = rid;

  return jsonb_build_object('id', rid, 'number', rnum, 'kind',
    case when is_exchange then 'troca' else 'devolucao' end,
    'credit_cents', credit, 'refund_cents', refund, 'new_sale', new_sale);
end $$;

-- Cancelar: agora recusa venda que já teve troca/devolução ou que nasceu de uma troca
-- (desfazer só metade deixaria o caixa errado). Nesses casos, use a devolução.
create or replace function public.cancel_sale(p_sale uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare
  s record;
  it record;
begin
  perform public.require_owner('cancelar vendas');
  if nullif(trim(coalesce(p_reason, '')), '') is null then
    raise exception 'Escreva o motivo do cancelamento.' using errcode = 'BC400';
  end if;
  select id, number, status into s from public.sales where id = p_sale for update;
  if not found then
    raise exception 'Essa venda não existe.' using errcode = 'BC400';
  end if;
  if s.status = 'cancelada' then
    raise exception 'Esta venda já foi cancelada.' using errcode = 'BC400';
  end if;
  if exists (select 1 from public.sale_returns r where r.sale_id = p_sale or r.new_sale_id = p_sale) then
    raise exception 'A venda nº % tem troca ou devolução e não pode ser cancelada. Use “Devolver peças”.',
      s.number using errcode = 'BC400';
  end if;
  for it in select variant_id, quantity from public.sale_items
             where sale_id = p_sale and variant_id is not null order by variant_id loop
    perform public.apply_stock_change(it.variant_id, it.quantity, 'cancelamento',
      'Venda nº ' || s.number || ' cancelada', p_sale);
  end loop;
  update public.sales
     set status = 'cancelada', cancel_reason = trim(p_reason), cancelled_at = now(), cancelled_by = auth.uid()
   where id = p_sale;
end $$;

-- ─── Resumo de vendas (caixa do dia, descontos por vendedora) ────────────────
-- Uma linha por vendedora × forma de pagamento. Dona: todas, com taxa.
-- Vendedora: só ela, no máximo 30 dias para trás, sem taxa (fee_cents null).
-- Caixa = total_cents − refund_cents (dinheiro que entrou menos o que voltou).
create function public.sales_summary(p_from date, p_to date)
returns table (seller_id uuid, seller_name text, payment_method text, sales_count integer,
               subtotal_cents bigint, discount_cents bigint, credit_cents bigint,
               total_cents bigint, refund_cents bigint, fee_cents bigint)
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
declare
  owner boolean := public.is_owner();
  d_from date := p_from;
begin
  perform public.require_staff();
  if not owner then
    d_from := greatest(p_from, (now() at time zone 'America/Sao_Paulo')::date - 30);
  end if;
  return query
  with sold as (
    select s.created_by as uid, s.payment_method as method, count(*)::integer as n,
           sum(s.subtotal_cents)::bigint as sub, sum(s.discount_cents)::bigint as disc,
           sum(s.credit_cents)::bigint as cred, sum(s.total_cents)::bigint as tot,
           sum(f.fee_cents)::bigint as fee
      from public.sales s
      left join public.sale_financials f on f.sale_id = s.id
     where s.status = 'concluida' and s.sold_on between d_from and p_to
       and (owner or s.created_by = auth.uid())
     group by 1, 2
  ), back as (
    select r.created_by as uid, r.refund_method as method, sum(r.refund_cents)::bigint as ref
      from public.sale_returns r
     where r.refund_cents > 0
       and (r.created_at at time zone 'America/Sao_Paulo')::date between d_from and p_to
       and (owner or r.created_by = auth.uid())
     group by 1, 2
  )
  select coalesce(sold.uid, back.uid), pr.name, coalesce(sold.method, back.method),
         coalesce(sold.n, 0), coalesce(sold.sub, 0::bigint), coalesce(sold.disc, 0::bigint),
         coalesce(sold.cred, 0::bigint), coalesce(sold.tot, 0::bigint), coalesce(back.ref, 0::bigint),
         case when owner then coalesce(sold.fee, 0::bigint) end
    from sold
    full join back on back.uid = sold.uid and back.method = sold.method
    left join public.profiles pr on pr.id = coalesce(sold.uid, back.uid)
   order by 2, 3;
end $$;

-- ─── Permissões das funções ──────────────────────────────────────────────────
revoke execute on function
  public.fee_for(text, smallint, bigint),
  public.insert_sale(jsonb, bigint, text),
  public.register_sale(jsonb),
  public.sale_for_return(bigint),
  public.register_return(jsonb),
  public.cancel_sale(uuid, text),
  public.sales_summary(date, date)
  from public, anon, authenticated;
grant execute on function
  public.register_sale(jsonb),
  public.sale_for_return(bigint),
  public.register_return(jsonb),
  public.cancel_sale(uuid, text),
  public.sales_summary(date, date)
  to authenticated;
