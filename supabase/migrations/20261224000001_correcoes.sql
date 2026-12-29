-- Correções da revisão geral (versão 2.20).
--
--  * Editar a peça não desfaz venda feita enquanto o cadastro estava aberto.
--  * Venda e troca enviadas duas vezes (internet caiu na resposta) gravam uma vez só.
--  * Peça arquivada não entra em venda nem em troca.
--  * Busca de clientes: zeros à esquerda não contam nos 3 números mínimos.
--  * Apagar cliente (LGPD) limpa também observações e motivos das vendas dela.
--  * Arquivar peça e mudar papel avisam quando o id não existe.
--
-- Nenhuma assinatura mudou: o app antigo continua funcionando com este banco, e o
-- app novo só manda chaves a mais dentro do pacote (base_quantity e request_id).

-- ─── Envio repetido ──────────────────────────────────────────────────────────
-- A tela cria uma chave por venda. Se a gravação deu certo mas a resposta se perdeu,
-- ela manda de novo com a mesma chave e recebe a venda que já existe.
create table private.requests (
  id            uuid primary key,
  user_id       uuid not null references auth.users (id) on delete cascade,
  kind          text not null check (kind in ('venda', 'troca')),
  payload_hash  text not null,
  result        jsonb,
  created_at    timestamptz not null default now()
);
create index requests_created_idx on private.requests (created_at);
alter table private.requests enable row level security;
revoke all on private.requests from public, anon, authenticated;

/** Chave nova: devolve null e segue. Chave repetida: devolve o que já foi gravado. */
create function private.begin_request(p_id uuid, p_kind text, p_payload jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  hash text := md5(p_payload::text);
  r record;
begin
  -- Com duas iguais ao mesmo tempo, a segunda espera a primeira terminar aqui.
  insert into private.requests (id, user_id, kind, payload_hash)
  values (p_id, auth.uid(), p_kind, hash)
  on conflict (id) do nothing;
  if found then
    delete from private.requests where created_at < now() - interval '30 days';
    return null;
  end if;
  select * into r from private.requests where id = p_id;
  if r.user_id is distinct from auth.uid() or r.kind <> p_kind then
    raise exception 'Não foi possível registrar. Limpe a tela e comece de novo.' using errcode = 'BC409';
  end if;
  if r.payload_hash <> hash then
    if p_kind = 'venda' then
      raise exception 'Esta venda já foi registrada: é a nº %. Confira em Vendas e clique em “Limpar” antes de fazer outra.',
        r.result ->> 'number' using errcode = 'BC409';
    end if;
    raise exception '% já foi registrada: é a nº %. Abra a venda de novo antes de fazer outra.',
      case when r.result ->> 'kind' = 'devolucao' then 'Esta devolução' else 'Esta troca' end,
      r.result ->> 'number' using errcode = 'BC409';
  end if;
  return r.result;
end $$;

create function private.finish_request(p_id uuid, p_result jsonb) returns void
language sql security definer set search_path = '' as $$
  update private.requests set result = p_result where id = p_id
$$;

-- ─── Peça arquivada não vende ────────────────────────────────────────────────
create function private.refuse_archived(p_items jsonb) returns void
language plpgsql stable security definer set search_path = '' as $$
declare
  archived_name text;
begin
  if jsonb_typeof(p_items) is distinct from 'array' then
    return; -- quem confere o formato é a função da venda
  end if;
  select p.name into archived_name
    from jsonb_array_elements(p_items) x
    join public.product_variants pv on pv.id = (x ->> 'variant_id')::uuid
    join public.products p on p.id = pv.product_id
   where p.archived
   limit 1;
  if found then
    raise exception 'A peça % está arquivada e não existe mais na tela de venda. A dona pode reativar no Estoque.',
      archived_name using errcode = 'BC400';
  end if;
end $$;

-- ─── Venda ───────────────────────────────────────────────────────────────────
create or replace function public.register_sale(payload jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  request uuid := nullif(payload ->> 'request_id', '')::uuid;
  cid uuid := nullif(payload ->> 'customer_id', '')::uuid;
  cname text;
  result jsonb;
begin
  perform public.require_staff();
  payload := payload - 'request_id';
  if request is not null then
    result := private.begin_request(request, 'venda', payload);
    if result is not null then
      return result;
    end if;
  end if;
  perform private.refuse_archived(payload -> 'items');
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
  if request is not null then
    perform private.finish_request(request, result);
  end if;
  return result;
end $$;

-- ─── Troca e devolução ───────────────────────────────────────────────────────
-- A conta continua na mesma função, agora interna; a pública cuida da chave.
alter function public.register_return(jsonb) set schema private;
revoke execute on function private.register_return(jsonb) from public, anon, authenticated;

create function public.register_return(payload jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  request uuid := nullif(payload ->> 'request_id', '')::uuid;
  result jsonb;
begin
  perform public.require_staff();
  payload := payload - 'request_id';
  if request is not null then
    result := private.begin_request(request, 'troca', payload);
    if result is not null then
      return result;
    end if;
  end if;
  perform private.refuse_archived(payload -> 'new_items');
  result := private.register_return(payload);
  if request is not null then
    perform private.finish_request(request, result);
  end if;
  return result;
end $$;

-- ─── Cadastro da peça ────────────────────────────────────────────────────────
-- Igual à versão anterior, menos a quantidade: a tela manda também quanto havia quando
-- ela abriu (base_quantity) e só a DIFERENÇA entra no estoque de agora.
create or replace function public.save_product(payload jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  pid uuid := (payload ->> 'id')::uuid;
  is_new boolean := pid is null;
  v jsonb;
  existing record;
  key text;
  wanted_keys text[];
  new_qty integer;
  delta integer;
  vid uuid;
  code text;
  pos integer := 0;
  removed jsonb;
  photo jsonb;
begin
  perform public.require_owner('cadastrar e editar peças');
  if jsonb_typeof(payload -> 'variants') <> 'array' or jsonb_array_length(payload -> 'variants') = 0 then
    raise exception 'Adicione pelo menos uma cor e um tamanho, com a quantidade.' using errcode = 'BC400';
  end if;

  if is_new then
    insert into public.products (sku, name, description, brand, category_id)
    values (payload ->> 'sku', payload ->> 'name', coalesce(payload ->> 'description', ''),
            coalesce(payload ->> 'brand', 'Black Cherry'), (payload ->> 'category_id')::uuid)
    returning id into pid;
  else
    update public.products
       set sku = payload ->> 'sku', name = payload ->> 'name',
           description = coalesce(payload ->> 'description', ''),
           brand = coalesce(payload ->> 'brand', 'Black Cherry'),
           category_id = (payload ->> 'category_id')::uuid,
           updated_at = now()
     where id = pid;
    if not found then
      raise exception 'Essa peça não existe mais.' using errcode = 'BC400';
    end if;
  end if;

  select array_agg(lower(x ->> 'color') || '|' || lower(x ->> 'size'))
    into wanted_keys
    from jsonb_array_elements(payload -> 'variants') x;

  -- 1) Combinações que saíram do cadastro.
  for existing in
    select pv.id, pv.color, pv.size, pv.quantity
      from public.product_variants pv
     where pv.product_id = pid
       and not (lower(pv.color) || '|' || lower(pv.size) = any (wanted_keys))
     for update
  loop
    if exists (select 1 from public.sale_items where variant_id = existing.id) then
      raise exception 'A combinação % / % já foi vendida e não pode ser removida. Deixe a quantidade em 0 para ela aparecer como esgotada.',
        existing.color, existing.size using errcode = 'BC400';
    end if;
    if existing.quantity > 0 then
      perform public.apply_stock_change(existing.id, -existing.quantity, 'ajuste',
        'Combinação removida do cadastro da peça');
    end if;
    delete from public.product_variants where id = existing.id;
  end loop;

  -- 2) Atualiza as que continuam e cria as novas.
  for v in select * from jsonb_array_elements(payload -> 'variants') loop
    pos := pos + 1;
    key := lower(v ->> 'color') || '|' || lower(v ->> 'size');
    new_qty := (v ->> 'quantity')::integer;
    code := nullif(regexp_replace(coalesce(v ->> 'barcode', ''), '[\s-]', '', 'g'), '');
    if code is not null and not public.is_valid_barcode(code) then
      raise exception 'O código de barras % (% / %) não confere. Leia ou digite de novo.',
        code, v ->> 'color', v ->> 'size' using errcode = 'BC400';
    end if;

    select pv.id, pv.quantity, pv.barcode into existing
      from public.product_variants pv
     where pv.product_id = pid and lower(pv.color) || '|' || lower(pv.size) = key
     for update;

    if found then
      vid := existing.id;
      update public.product_variants
         set color = v ->> 'color', size = v ->> 'size', sku = v ->> 'sku',
             price_cents = (v ->> 'price_cents')::bigint, position = pos,
             barcode = coalesce(code, existing.barcode)
       where id = vid;
      insert into public.variant_costs (variant_id, cost_cents)
      values (vid, (v ->> 'cost_cents')::bigint)
      on conflict (variant_id) do update set cost_cents = excluded.cost_cents;
      -- Sem base_quantity (app antigo), vale o total enviado.
      delta := new_qty - coalesce((v ->> 'base_quantity')::integer, existing.quantity);
      if existing.quantity + delta < 0 then
        raise exception 'O estoque de % / % mudou enquanto você editava: agora há %. Abra a peça de novo e confira.',
          v ->> 'color', v ->> 'size', public.units(existing.quantity) using errcode = 'BC409';
      end if;
      if delta <> 0 then
        perform public.apply_stock_change(vid, delta, 'ajuste',
          'Quantidade alterada no cadastro da peça');
      end if;
    else
      insert into public.product_variants (product_id, color, size, sku, price_cents, position, barcode)
      values (pid, v ->> 'color', v ->> 'size', v ->> 'sku', (v ->> 'price_cents')::bigint, pos,
              coalesce(code, public.next_internal_barcode()))
      returning id into vid;
      insert into public.variant_costs (variant_id, cost_cents) values (vid, (v ->> 'cost_cents')::bigint);
      if new_qty > 0 then
        perform public.apply_stock_change(vid, new_qty, 'entrada',
          case when is_new then 'Cadastro da peça' else 'Nova combinação no cadastro da peça' end);
      end if;
    end if;
  end loop;

  -- 3) Fotos: substitui a lista; devolve as que deixaram de ser usadas.
  select coalesce(jsonb_agg(jsonb_build_object('file', ph.file, 'thumb', ph.thumb)), '[]'::jsonb)
    into removed
    from public.product_photos ph
   where ph.product_id = pid
     and not exists (
       select 1 from jsonb_array_elements(coalesce(payload -> 'photos', '[]')) n
        where n ->> 'file' = ph.file
     );
  delete from public.product_photos where product_id = pid;
  pos := 0;
  for photo in select * from jsonb_array_elements(coalesce(payload -> 'photos', '[]')) loop
    insert into public.product_photos (product_id, file, thumb, is_primary, position)
    values (pid, photo ->> 'file', photo ->> 'thumb', pos = 0, pos);
    pos := pos + 1;
  end loop;

  return jsonb_build_object('id', pid, 'removed_photos', removed);
end $$;

-- ─── Clientes ────────────────────────────────────────────────────────────────
create or replace function public.search_customers(p_query text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  q text := trim(coalesce(p_query, ''));
  digits text;
  pattern text;
begin
  perform public.require_staff();
  -- Proteção da carteira: nada de listar todo mundo.
  if length(q) < 3 then
    return '[]'::jsonb;
  end if;
  if q ~ '^[0-9\s()+.\-]+$' then
    -- Conta os números DEPOIS de tirar os zeros da frente: "000" viraria uma busca vazia.
    digits := ltrim(regexp_replace(q, '\D', '', 'g'), '0');
    if length(digits) >= 12 and left(digits, 2) = '55' then
      digits := substr(digits, 3);
    end if;
    if length(digits) < 3 then
      return '[]'::jsonb;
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

create or replace function public.anonymize_customer(p_id uuid) returns void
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
  -- Textos livres podem ter dados dela. A observação que o sistema escreve na troca fica.
  update public.sales
     set customer_name = null,
         notes = case when notes ~ '^Troca nº \d+ da venda nº \d+$' then notes end,
         cancel_reason = null
   where customer_id = p_id;
  update public.sale_returns r
     set reason = null
    from public.sales s
   where s.id = r.sale_id and s.customer_id = p_id and r.reason is not null;
end $$;

-- ─── Avisar quando não há o que mudar ────────────────────────────────────────
create or replace function public.set_product_archived(p_id uuid, p_archived boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public.require_owner('arquivar peças');
  update public.products set archived = p_archived where id = p_id;
  if not found then
    raise exception 'Essa peça não existe mais.' using errcode = 'BC400';
  end if;
end $$;

create or replace function public.set_user_role(p_user uuid, p_role text, p_active boolean default true)
returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public.require_owner('gerenciar usuárias');
  if p_user = auth.uid() and (p_role <> 'dona' or not p_active) then
    raise exception 'Você não pode tirar o seu próprio acesso de dona.' using errcode = 'BC400';
  end if;
  update public.profiles set role = p_role, active = p_active where id = p_user;
  if not found then
    raise exception 'Essa usuária não existe mais.' using errcode = 'BC400';
  end if;
end $$;

-- ─── Permissões ──────────────────────────────────────────────────────────────
revoke execute on function
  private.begin_request(uuid, text, jsonb),
  private.finish_request(uuid, jsonb),
  private.refuse_archived(jsonb)
  from public, anon, authenticated;
revoke execute on function public.register_return(jsonb) from public, anon;
grant execute on function public.register_return(jsonb) to authenticated;
