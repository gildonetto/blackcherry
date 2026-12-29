-- Etapa 8 — Clientes.
--
-- Decisões (29/11/2026):
--  * Dados (LGPD): só nome, WhatsApp, aniversário (dia/mês; ano opcional), Instagram,
--    observação e "aceita receber novidades". Sem CPF, sem gênero.
--  * WhatsApp guardado só com números e DDD (11987654321): um número = uma cliente.
--  * Vendedora: busca (3+ letras, até 8 resultados) e cadastra; vê nome e WhatsApp
--    MASCARADO — (11) 9••••-4321 —, nunca total gasto, ranking ou painel.
--  * Editar e apagar: só a dona. Apagar = anonimizar: as vendas ficam, os dados somem.
--  * Valores seguem o Financeiro (fuso de SP, sem canceladas, trocas descontadas).
--  * Aniversário em 29/02 aparece em 28/02 nos anos não bissextos.

-- ─── Funções auxiliares (esquema private: fora da API) ──────────────────────────

/** Só números, com DDD; tira +55 e zeros da frente; celular antigo de 8 dígitos ganha o 9. */
create function private.normalize_whatsapp(p_text text) returns text
language plpgsql immutable set search_path = '' as $$
declare
  d text := regexp_replace(coalesce(p_text, ''), '\D', '', 'g');
begin
  d := ltrim(d, '0');                                   -- 011…, 0xx11…
  if length(d) in (12, 13) and left(d, 2) = '55' then
    d := substr(d, 3);                                  -- +55
  end if;
  if length(d) = 10 and substr(d, 3, 1) between '6' and '9' then
    d := left(d, 2) || '9' || substr(d, 3);             -- celular sem o 9
  end if;
  if d ~ '^[1-9][1-9](9[0-9]{8}|[2-5][0-9]{7})$' then
    return d;
  end if;
  return null;
end $$;

/** (11) 9••••-4321 — o que a vendedora vê. */
create function private.mask_whatsapp(p_phone text) returns text
language sql immutable set search_path = '' as $$
  select case
    when p_phone is null then null
    when length(p_phone) = 11 then
      '(' || left(p_phone, 2) || ') ' || substr(p_phone, 3, 1) || '••••-' || right(p_phone, 4)
    else '(' || left(p_phone, 2) || ') ••••-' || right(p_phone, 4)
  end
$$;

/** Minúsculas e sem acento, para a busca por nome. */
create function private.fold(p_text text) returns text
language sql immutable set search_path = '' as $$
  select translate(lower(coalesce(p_text, '')),
                   'áàâãäåéèêëíìîïóòôõöúùûüçñý', 'aaaaaaeeeeiiiiooooouuuucny')
$$;

/** Data do aniversário num ano (29/02 vira 28/02 se o ano não for bissexto). */
create function private.birthday_on(p_year integer, p_month integer, p_day integer) returns date
language sql immutable set search_path = '' as $$
  select case
    when p_month = 2 and p_day = 29
         and not (p_year % 4 = 0 and (p_year % 100 <> 0 or p_year % 400 = 0))
      then make_date(p_year, 2, 28)
    else make_date(p_year, p_month, p_day)
  end
$$;

-- ─── Tabela ──────────────────────────────────────────────────────────────────
create table public.customers (
  id                 uuid primary key default gen_random_uuid(),
  name               text not null check (length(trim(name)) between 2 and 80),
  whatsapp           text check (whatsapp ~ '^[1-9][1-9](9[0-9]{8}|[2-5][0-9]{7})$'),
  birth_day          smallint check (birth_day between 1 and 31),
  birth_month        smallint check (birth_month between 1 and 12),
  birth_year         smallint check (birth_year between 1900 and 2100),
  instagram          text check (instagram ~ '^[a-z0-9._]{1,30}$'),
  notes              text check (notes is null or length(notes) <= 500),
  accepts_marketing  boolean not null default false,
  anonymized_at      timestamptz,
  created_by         uuid references auth.users (id) on delete set null default auth.uid(),
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  -- Dia e mês andam juntos; o ano só com eles. O dia tem que existir no mês (29/02 vale).
  check ((birth_day is null) = (birth_month is null)),
  check (birth_year is null or birth_day is not null),
  check (birth_day is null
         or birth_day <= extract(day from (make_date(coalesce(birth_year, 2000), birth_month, 1)
                                           + interval '1 month - 1 day'))::integer),
  -- Cliente apagada não guarda dado pessoal nenhum.
  check (anonymized_at is null
         or (whatsapp is null and birth_day is null and instagram is null and notes is null
             and not accepts_marketing)),
  check (anonymized_at is not null or whatsapp is not null)
);
create unique index customers_whatsapp_unique on public.customers (whatsapp) where whatsapp is not null;
create trigger customers_touch before update on public.customers
  for each row execute function public.touch_updated_at();

-- Ninguém lê nem grava a tabela direto: só pelas funções abaixo.
alter table public.customers enable row level security;
revoke all on public.customers from public, anon, authenticated;

alter table public.sales add column customer_id uuid references public.customers (id) on delete restrict;
create index sales_customer_idx on public.sales (customer_id) where customer_id is not null;

-- ─── Validação do cadastro ─────────────────────────────────────────────────────
-- Devolve os campos limpos ou recusa com uma mensagem clara.
create function private.clean_customer(payload jsonb) returns jsonb
language plpgsql stable set search_path = '' as $$
declare
  nm text := regexp_replace(trim(coalesce(payload ->> 'name', '')), '\s+', ' ', 'g');
  phone text := private.normalize_whatsapp(payload ->> 'whatsapp');
  d integer := nullif(payload ->> 'birth_day', '')::integer;
  m integer := nullif(payload ->> 'birth_month', '')::integer;
  y integer := nullif(payload ->> 'birth_year', '')::integer;
  ig text := lower(trim(coalesce(payload ->> 'instagram', '')));
  note text := nullif(trim(coalesce(payload ->> 'notes', '')), '');
  this_year integer := extract(year from (now() at time zone 'America/Sao_Paulo'))::integer;
begin
  if length(nm) < 2 then
    raise exception 'Informe o nome da cliente.' using errcode = 'BC400';
  end if;
  if length(nm) > 80 then
    raise exception 'O nome pode ter até 80 letras.' using errcode = 'BC400';
  end if;
  if phone is null then
    raise exception 'WhatsApp inválido: informe o número com DDD, por exemplo (11) 98765-4321.'
      using errcode = 'BC400';
  end if;
  if (d is null) <> (m is null) then
    raise exception 'No aniversário, informe o dia e o mês.' using errcode = 'BC400';
  end if;
  if y is not null and d is null then
    raise exception 'Para informar o ano, informe também o dia e o mês.' using errcode = 'BC400';
  end if;
  if d is not null then
    if m not between 1 and 12 or d < 1 then
      raise exception 'Data de aniversário inválida.' using errcode = 'BC400';
    end if;
    -- Sem ano, vale 29/02 (2000 é bissexto).
    if d > extract(day from (make_date(coalesce(y, 2000), m, 1) + interval '1 month - 1 day')) then
      raise exception 'Data de aniversário inválida.' using errcode = 'BC400';
    end if;
    if y is not null and (y < 1900 or y > this_year) then
      raise exception 'Ano de nascimento inválido.' using errcode = 'BC400';
    end if;
  end if;
  ig := regexp_replace(ig, '^(https?://)?(www\.)?instagram\.com/', '');
  ig := nullif(regexp_replace(ltrim(ig, '@'), '/.*$', ''), '');
  if ig is not null and ig !~ '^[a-z0-9._]{1,30}$' then
    raise exception 'Instagram inválido: use só o @ da cliente, por exemplo @ana.souza.'
      using errcode = 'BC400';
  end if;
  if length(note) > 500 then
    raise exception 'A observação pode ter até 500 letras.' using errcode = 'BC400';
  end if;
  return jsonb_build_object(
    'name', nm, 'whatsapp', phone, 'birth_day', d, 'birth_month', m, 'birth_year', y,
    'instagram', ig, 'notes', note,
    'accepts_marketing', coalesce((payload ->> 'accepts_marketing')::boolean, false));
end $$;

/** O que aparece numa busca ou numa venda. A vendedora vê o WhatsApp mascarado. */
create function private.customer_card(p_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
           'id', c.id, 'name', c.name,
           'whatsapp', case when public.is_owner() then c.whatsapp
                            else private.mask_whatsapp(c.whatsapp) end,
           'masked', not public.is_owner(),
           'anonymized', c.anonymized_at is not null)
    from public.customers c
   where c.id = p_id
$$;

-- ─── Buscar e cadastrar (dona e vendedora) ───────────────────────────────────
create function public.search_customers(p_query text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  q text := trim(coalesce(p_query, ''));
  digits text := regexp_replace(q, '\D', '', 'g');
  pattern text;
begin
  perform public.require_staff();
  -- Proteção da carteira: nada de listar todo mundo.
  if length(q) < 3 then
    return '[]'::jsonb;
  end if;
  if q ~ '^[0-9\s()+.\-]+$' then
    if length(digits) < 3 then
      return '[]'::jsonb;
    end if;
    digits := ltrim(digits, '0');
    if length(digits) >= 12 and left(digits, 2) = '55' then
      digits := substr(digits, 3);
    end if;
    return (
      select coalesce(jsonb_agg(private.customer_card(x.id) order by x.name), '[]'::jsonb)
        from (select c.id, c.name from public.customers c
               where c.anonymized_at is null and c.whatsapp like '%' || digits || '%'
               order by c.name limit 8) x
    );
  end if;
  pattern := replace(replace(replace(private.fold(q), '\', '\\'), '%', '\%'), '_', '\_');
  return (
    select coalesce(jsonb_agg(private.customer_card(x.id) order by x.starts desc, x.name),
                    '[]'::jsonb)
      from (select c.id, c.name, private.fold(c.name) like pattern || '%' as starts
              from public.customers c
             where c.anonymized_at is null
               and private.fold(c.name) like '%' || pattern || '%'
             order by 3 desc, c.name
             limit 8) x
  );
end $$;

-- Cadastro rápido. Se o WhatsApp já existe, não duplica: devolve a cliente que já existe.
create function public.create_customer(payload jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v jsonb;
  found_id uuid;
  new_id uuid;
begin
  perform public.require_staff();
  v := private.clean_customer(payload);
  select id into found_id from public.customers where whatsapp = v ->> 'whatsapp';
  if found_id is not null then
    return jsonb_build_object('status', 'exists', 'customer', private.customer_card(found_id));
  end if;
  insert into public.customers (name, whatsapp, birth_day, birth_month, birth_year, instagram,
                                notes, accepts_marketing)
  values (v ->> 'name', v ->> 'whatsapp', (v ->> 'birth_day')::smallint,
          (v ->> 'birth_month')::smallint, (v ->> 'birth_year')::smallint, v ->> 'instagram',
          v ->> 'notes', (v ->> 'accepts_marketing')::boolean)
  returning id into new_id;
  return jsonb_build_object('status', 'created', 'customer', private.customer_card(new_id));
end $$;

-- ─── Editar e apagar (só a dona) ─────────────────────────────────────────────
create function public.update_customer(p_id uuid, payload jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v jsonb;
  other text;
begin
  perform public.require_owner('editar clientes');
  if not exists (select 1 from public.customers where id = p_id and anonymized_at is null) then
    raise exception 'Cliente não encontrada.' using errcode = 'BC400';
  end if;
  v := private.clean_customer(payload);
  select name into other from public.customers
   where whatsapp = v ->> 'whatsapp' and id <> p_id;
  if other is not null then
    raise exception 'Esse WhatsApp já é de outra cliente: %.', other using errcode = 'BC409';
  end if;
  update public.customers
     set name = v ->> 'name', whatsapp = v ->> 'whatsapp',
         birth_day = (v ->> 'birth_day')::smallint, birth_month = (v ->> 'birth_month')::smallint,
         birth_year = (v ->> 'birth_year')::smallint, instagram = v ->> 'instagram',
         notes = v ->> 'notes', accepts_marketing = (v ->> 'accepts_marketing')::boolean
   where id = p_id;
  -- O nome guardado nas vendas acompanha a correção.
  update public.sales set customer_name = v ->> 'name' where customer_id = p_id;
  return private.customer_card(p_id);
end $$;

-- LGPD: a cliente some, as vendas ficam (sem o nome dela).
create function public.anonymize_customer(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public.require_owner('apagar clientes');
  update public.customers
     set name = 'Cliente apagada', whatsapp = null, birth_day = null, birth_month = null,
         birth_year = null, instagram = null, notes = null, accepts_marketing = false,
         anonymized_at = now()
   where id = p_id and anonymized_at is null;
  if not found then
    raise exception 'Cliente não encontrada ou já apagada.' using errcode = 'BC400';
  end if;
  update public.sales set customer_name = null where customer_id = p_id;
end $$;

-- ─── Venda com cliente ───────────────────────────────────────────────────────
-- payload ganha customer_id (opcional). O nome da venda vem do cadastro.
create or replace function public.register_sale(payload jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  cid uuid := nullif(payload ->> 'customer_id', '')::uuid;
  cname text;
  result jsonb;
begin
  perform public.require_staff();
  if cid is not null then
    select name into cname from public.customers where id = cid and anonymized_at is null;
    if cname is null then
      raise exception 'Cliente não encontrada. Busque de novo.' using errcode = 'BC400';
    end if;
    payload := payload || jsonb_build_object('customer_name', cname);
  end if;
  result := public.insert_sale(payload - 'customer_id', 0, null);
  if cid is not null then
    update public.sales set customer_id = cid where id = (result ->> 'id')::uuid;
  end if;
  return result;
end $$;

-- Troca: a venda nova herda a cliente da venda original.
create function private.exchange_inherits_customer() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.new_sale_id is not null and old.new_sale_id is null then
    update public.sales n
       set customer_id = o.customer_id
      from public.sales o
     where o.id = new.sale_id and n.id = new.new_sale_id and o.customer_id is not null;
  end if;
  return new;
end $$;
create trigger sale_returns_customer after update of new_sale_id on public.sale_returns
  for each row execute function private.exchange_inherits_customer();

-- Cliente de uma venda que a pessoa pode ver (RLS das vendas vale aqui: SECURITY INVOKER).
create function public.sale_customer(p_sale uuid) returns jsonb
language sql stable set search_path = public as $$
  select private.customer_card(s.customer_id)
    from public.sales s
   where s.id = p_sale and s.customer_id is not null
$$;

-- ─── Números por cliente (uso interno: painel, ficha e relatório) ───────────────
-- "Compra" = venda concluída que não nasceu de uma troca. Valores = linhas do Financeiro.
create function private.customer_stats(p_from date, p_to date)
returns table (
  customer_id uuid,
  revenue_cents bigint,       -- no período
  purchases integer,          -- no período
  pieces integer,             -- no período (líquido de trocas)
  total_cents bigint,         -- desde sempre
  purchases_all integer,
  first_purchase date,
  last_purchase date,
  abc text                    -- A/B/C no período (null se não comprou)
)
language sql stable set search_path = '' as $$
  with
  today as (select (now() at time zone 'America/Sao_Paulo')::date as d),
  buys as (
    select s.customer_id, s.sold_on
      from public.sales s
     where s.status = 'concluida' and s.customer_id is not null
       and not exists (select 1 from public.sale_returns r where r.new_sale_id = s.id)
  ),
  per as (
    select s.customer_id, sum(l.net_cents)::bigint as revenue, sum(l.quantity)::integer as pieces
      from private.report_sale_lines(p_from, p_to) l
      join public.sales s on s.id = l.sale_id
     where s.customer_id is not null
     group by 1
  ),
  alltime as (
    select s.customer_id, sum(l.net_cents)::bigint as total
      from private.report_sale_lines('1900-01-01', (select d from today)) l
      join public.sales s on s.id = l.sale_id
     where s.customer_id is not null
     group by 1
  ),
  b as (
    select customer_id,
           count(*) filter (where sold_on between p_from and p_to)::integer as purchases,
           count(*)::integer as purchases_all,
           min(sold_on) as first_purchase, max(sold_on) as last_purchase
      from buys group by 1
  ),
  joined as (
    select c.id as customer_id, coalesce(per.revenue, 0) as revenue,
           coalesce(b.purchases, 0) as purchases, coalesce(per.pieces, 0) as pieces,
           coalesce(alltime.total, 0) as total, coalesce(b.purchases_all, 0) as purchases_all,
           b.first_purchase, b.last_purchase
      from public.customers c
      left join per on per.customer_id = c.id
      left join alltime on alltime.customer_id = c.id
      left join b on b.customer_id = c.id
  ),
  ranked as (
    select j.*,
           sum(case when revenue > 0 then revenue else 0 end) over () as grand,
           coalesce(sum(revenue) filter (where revenue > 0) over (
             order by revenue desc, customer_id rows between unbounded preceding and 1 preceding), 0)
             as before
      from joined j
  )
  select customer_id, revenue, purchases, pieces, total, purchases_all, first_purchase,
         last_purchase,
         case when revenue <= 0 then null
              when before < 0.80 * grand then 'A'
              when before < 0.95 * grand then 'B'
              else 'C' end
    from ranked
$$;

-- ─── Painel (só a dona) ──────────────────────────────────────────────────────
create function public.customers_panel(p_from date, p_to date, p_idle_days integer default 60)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  today date := (now() at time zone 'America/Sao_Paulo')::date;
  y integer := extract(year from today)::integer;
  result jsonb;
begin
  perform public.require_owner('ver os dados das clientes');
  if p_from is null or p_to is null or p_from > p_to then
    raise exception 'Período inválido: a data inicial vem depois da final.' using errcode = 'BC400';
  end if;
  if p_idle_days is null or p_idle_days < 1 then
    raise exception 'Informe há quantos dias sem comprar.' using errcode = 'BC400';
  end if;

  with
  st as (select * from private.customer_stats(p_from, p_to)),
  c as (
    select c.*, st.revenue_cents, st.purchases, st.pieces, st.total_cents, st.purchases_all,
           st.first_purchase, st.last_purchase, st.abc,
           case when c.birth_day is null then null
                when private.birthday_on(y, c.birth_month, c.birth_day) >= today
                  then private.birthday_on(y, c.birth_month, c.birth_day)
                else private.birthday_on(y + 1, c.birth_month, c.birth_day) end as next_birthday,
           case when c.birth_year is null then null
                else y - c.birth_year
                     - case when private.birthday_on(y, c.birth_month, c.birth_day) > today
                            then 1 else 0 end end as age
      from public.customers c
      join st on st.customer_id = c.id
     where c.anonymized_at is null
  ),
  lines as (
    select s.customer_id, l.net_cents
      from private.report_sale_lines(p_from, p_to) l
      join public.sales s on s.id = l.sale_id
  )
  select jsonb_build_object(
    'from', p_from, 'to', p_to, 'today', today, 'idle_days', p_idle_days,
    'customers_total', (select count(*) from c)::integer,
    'totals', jsonb_build_object(
      'revenue_cents', (select coalesce(sum(net_cents), 0) from lines)::bigint,
      'with_customer_cents',
        (select coalesce(sum(net_cents), 0) from lines where customer_id is not null)::bigint,
      'buyers', (select count(*) from c where purchases > 0)::integer,
      'new_count', (select count(*) from c where first_purchase between p_from and p_to)::integer,
      'new_cents', (select coalesce(sum(revenue_cents), 0) from c
                     where first_purchase between p_from and p_to)::bigint,
      'returning_count', (select count(*) from c
                           where purchases > 0 and first_purchase < p_from)::integer,
      'returning_cents', (select coalesce(sum(revenue_cents), 0) from c
                           where purchases > 0 and first_purchase < p_from)::bigint
    ),
    'ranking', (select coalesce(jsonb_agg(jsonb_build_object(
                  'id', id, 'name', name, 'revenue_cents', revenue_cents, 'purchases', purchases,
                  'pieces', pieces, 'abc', abc) order by revenue_cents desc, name), '[]'::jsonb)
                  from c where revenue_cents > 0),
    'abc', (select coalesce(jsonb_agg(jsonb_build_object(
              'class', abc, 'customers', n, 'revenue_cents', rev) order by abc), '[]'::jsonb)
              from (select abc, count(*)::integer as n, sum(revenue_cents)::bigint as rev
                      from c where abc is not null group by abc) x),
    'birthdays_week', (select coalesce(jsonb_agg(jsonb_build_object(
                         'id', id, 'name', name, 'whatsapp', whatsapp,
                         'accepts_marketing', accepts_marketing, 'date', next_birthday,
                         'turning', case when birth_year is not null
                                         then extract(year from next_birthday)::integer - birth_year end)
                         order by next_birthday, name), '[]'::jsonb)
                         from c where next_birthday between today and today + 6),
    'birthdays_month', (select coalesce(jsonb_agg(jsonb_build_object(
                          'id', id, 'name', name, 'whatsapp', whatsapp,
                          'accepts_marketing', accepts_marketing,
                          'date', private.birthday_on(y, birth_month, birth_day),
                          'turning', case when birth_year is not null then y - birth_year end)
                          order by private.birthday_on(y, birth_month, birth_day), name), '[]'::jsonb)
                          from c
                         where birth_month is not null
                           and extract(month from private.birthday_on(y, birth_month, birth_day))
                               = extract(month from today)),
    'idle_count', (select count(*) from c
                    where last_purchase is not null and today - last_purchase > p_idle_days)::integer,
    'idle', (select coalesce(jsonb_agg(jsonb_build_object(
               'id', id, 'name', name, 'whatsapp', whatsapp, 'accepts_marketing', accepts_marketing,
               'last_purchase', last_purchase, 'idle_days', today - last_purchase,
               'total_cents', total_cents, 'purchases', purchases_all)
               order by total_cents desc, name), '[]'::jsonb)
               from (select * from c
                      where last_purchase is not null and today - last_purchase > p_idle_days
                      order by total_cents desc, name limit 100) x),
    'incomplete_count', (select count(*) from c
                          where birth_day is null or instagram is null)::integer,
    'incomplete', (select coalesce(jsonb_agg(jsonb_build_object(
                     'id', id, 'name', name,
                     'missing', to_jsonb(array_remove(array[
                       case when birth_day is null then 'aniversario' end,
                       case when instagram is null then 'instagram' end], null)))
                     order by name), '[]'::jsonb)
                     from (select * from c where birth_day is null or instagram is null
                            order by name limit 100) x),
    'ages', (select jsonb_agg(jsonb_build_object('band', b.band, 'customers',
               (select count(*) from c where case
                  when age is null then 'sem_ano'
                  when age < 18 then 'menos_18'
                  when age <= 24 then '18_24'
                  when age <= 34 then '25_34'
                  when age <= 44 then '35_44'
                  when age <= 54 then '45_54'
                  else '55_mais' end = b.band)::integer) order by b.pos)
               from (values (1, 'menos_18'), (2, '18_24'), (3, '25_34'), (4, '35_44'),
                            (5, '45_54'), (6, '55_mais'), (7, 'sem_ano')) b(pos, band))
  ) into result;
  return result;
end $$;

-- ─── Ficha da cliente (só a dona) ────────────────────────────────────────────
create function public.customer_detail(p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  today date := (now() at time zone 'America/Sao_Paulo')::date;
  result jsonb;
begin
  perform public.require_owner('ver os dados das clientes');
  if not exists (select 1 from public.customers where id = p_id) then
    raise exception 'Cliente não encontrada.' using errcode = 'BC400';
  end if;

  with
  st as (select * from private.customer_stats('1900-01-01', today) where customer_id = p_id),
  mine as (select * from public.sales where customer_id = p_id),
  sizes as (
    select i.size, sum(i.quantity)::integer
             - coalesce((select sum(x.quantity) from public.sale_return_items x
                          join public.sale_items si on si.id = x.sale_item_id
                          join mine m2 on m2.id = si.sale_id
                         where si.size = i.size), 0)::integer as pieces
      from mine m
      join public.sale_items i on i.sale_id = m.id
     where m.status = 'concluida'
     group by i.size
  )
  select jsonb_build_object(
    'customer', (
      select jsonb_build_object(
        'id', c.id, 'name', c.name, 'whatsapp', c.whatsapp, 'birth_day', c.birth_day,
        'birth_month', c.birth_month, 'birth_year', c.birth_year, 'instagram', c.instagram,
        'notes', c.notes, 'accepts_marketing', c.accepts_marketing,
        'anonymized', c.anonymized_at is not null, 'created_at', c.created_at,
        'created_by_name', u.name)
        from public.customers c
        left join public.profiles u on u.id = c.created_by
       where c.id = p_id),
    'stats', (
      select jsonb_build_object(
        'total_cents', st.total_cents, 'purchases', st.purchases_all,
        'ticket_cents', case when st.purchases_all > 0
                             then round(st.total_cents::numeric / st.purchases_all)::bigint end,
        'first_purchase', st.first_purchase, 'last_purchase', st.last_purchase,
        'idle_days', today - st.last_purchase)
        from st),
    'sizes', (select coalesce(jsonb_agg(jsonb_build_object('size', size, 'pieces', pieces)
                order by pieces desc, size), '[]'::jsonb) from sizes where pieces > 0),
    'sales', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'id', m.id, 'number', m.number, 'day', m.sold_on, 'status', m.status,
               'channel', m.channel, 'payment_method', m.payment_method,
               'value_cents', m.subtotal_cents - m.discount_cents, 'total_cents', m.total_cents,
               'from_exchange', exists (select 1 from public.sale_returns r where r.new_sale_id = m.id),
               'items', (select jsonb_agg(jsonb_build_object(
                           'name', i.product_name, 'color', i.color, 'size', i.size,
                           'quantity', i.quantity) order by i.product_name, i.color, i.size)
                           from public.sale_items i where i.sale_id = m.id))
             order by m.sold_on desc, m.number desc), '[]'::jsonb)
        from mine m),
    'returns', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'number', r.number, 'kind', r.kind,
               'day', (r.created_at at time zone 'America/Sao_Paulo')::date,
               'sale_number', m.number, 'credit_cents', r.credit_cents,
               'refund_cents', r.refund_cents, 'reason', r.reason,
               'pieces', (select sum(x.quantity) from public.sale_return_items x
                           where x.return_id = r.id))
             order by r.created_at desc), '[]'::jsonb)
        from public.sale_returns r
        join mine m on m.id = r.sale_id)
  ) into result;
  return result;
end $$;

-- ─── Relatório Clientes (só a dona) ──────────────────────────────────────────
create function public.report_customers(p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform public.require_owner('ver os relatórios');
  if p_from is null or p_to is null or p_from > p_to then
    raise exception 'Período inválido: a data inicial vem depois da final.' using errcode = 'BC400';
  end if;
  return (
    select coalesce(jsonb_agg(jsonb_build_object(
             'name', c.name, 'whatsapp', c.whatsapp, 'birth_day', c.birth_day,
             'birth_month', c.birth_month, 'birth_year', c.birth_year, 'instagram', c.instagram,
             'accepts_marketing', c.accepts_marketing, 'notes', c.notes,
             'created_on', (c.created_at at time zone 'America/Sao_Paulo')::date,
             'first_purchase', st.first_purchase, 'last_purchase', st.last_purchase,
             'purchases', st.purchases, 'revenue_cents', st.revenue_cents, 'abc', st.abc,
             'purchases_all', st.purchases_all, 'total_cents', st.total_cents)
           order by st.revenue_cents desc, st.total_cents desc, c.name), '[]'::jsonb)
      from public.customers c
      join private.customer_stats(p_from, p_to) st on st.customer_id = c.id
     where c.anonymized_at is null
  );
end $$;

-- ─── Permissões ──────────────────────────────────────────────────────────────
revoke execute on function
  private.normalize_whatsapp(text), private.mask_whatsapp(text), private.fold(text),
  private.birthday_on(integer, integer, integer), private.clean_customer(jsonb),
  private.customer_stats(date, date), private.exchange_inherits_customer()
  from public, anon, authenticated;
-- Usada por sale_customer, que roda como quem chama (para valer a RLS das vendas).
revoke execute on function private.customer_card(uuid) from public, anon;
grant execute on function private.customer_card(uuid) to authenticated;

revoke execute on function
  public.search_customers(text), public.create_customer(jsonb),
  public.update_customer(uuid, jsonb), public.anonymize_customer(uuid),
  public.sale_customer(uuid), public.customers_panel(date, date, integer),
  public.customer_detail(uuid), public.report_customers(date, date)
  from public, anon, authenticated;
grant execute on function
  public.search_customers(text), public.create_customer(jsonb),
  public.update_customer(uuid, jsonb), public.anonymize_customer(uuid),
  public.sale_customer(uuid), public.customers_panel(date, date, integer),
  public.customer_detail(uuid), public.report_customers(date, date)
  to authenticated;
-- register_sale foi recriada: mantém só a equipe logada.
revoke execute on function public.register_sale(jsonb) from public, anon;
grant execute on function public.register_sale(jsonb) to authenticated;
