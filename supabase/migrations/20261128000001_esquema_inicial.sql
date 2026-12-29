-- =============================================================================
-- Black Cherry Gestão — esquema inicial no Supabase (Postgres)
--
-- Princípios:
--  * Dinheiro em centavos (bigint). Datas de calendário em `date`.
--  * Ids são uuid (identidade global: app, site e futuras integrações).
--  * Estoque SÓ muda por movimentação, dentro das funções deste arquivo
--    (security definer), que travam a linha da variação (FOR UPDATE).
--  * Permissões no banco (RLS), não só na tela:
--      dona      → vê e faz tudo
--      vendedora → vê peças, estoque e preço de venda; registra vendas.
--                  NÃO vê custo, lucro, margem nem financeiro.
--    Como RLS filtra linhas (não colunas), tudo que é custo mora em tabelas
--    separadas, legíveis só pela dona.
--  * Erros para a usuária usam SQLSTATE 'BC400' (regra) e 'BC403' (permissão),
--    com mensagem em português pronta para mostrar.
-- =============================================================================

-- ─── Perfis e papéis ──────────────────────────────────────────────────────────

create table public.profiles (
  id          uuid primary key references auth.users (id) on delete cascade,
  name        text not null check (length(trim(name)) between 1 and 80),
  role        text not null check (role in ('dona', 'vendedora')),
  active      boolean not null default true,
  created_at  timestamptz not null default now()
);

create function public.is_owner() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.profiles where id = auth.uid() and role = 'dona' and active
  )
$$;

create function public.is_staff() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and active)
$$;

create function public.require_owner(action text) returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_owner() then
    raise exception 'Só a dona pode %.', action using errcode = 'BC403';
  end if;
end $$;

create function public.require_staff() returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_staff() then
    raise exception 'Entre com seu usuário para continuar.' using errcode = 'BC403';
  end if;
end $$;

-- Todo usuário criado ganha um perfil. O PRIMEIRO vira dona; os seguintes, vendedora
-- (a dona muda o papel pelo app). O cadastro público fica desligado no Supabase.
create function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, name, role)
  values (
    new.id,
    coalesce(nullif(trim(new.raw_user_meta_data ->> 'name'), ''), split_part(new.email, '@', 1), 'Usuária'),
    case when exists (select 1 from public.profiles where role = 'dona') then 'vendedora' else 'dona' end
  );
  return new;
end $$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Usuários criados no painel ANTES desta migração também ganham perfil (mesma regra).
insert into public.profiles (id, name, role)
select u.id,
       coalesce(nullif(trim(u.raw_user_meta_data ->> 'name'), ''), split_part(u.email, '@', 1), 'Usuária'),
       case when row_number() over (order by u.created_at, u.id) = 1 then 'dona' else 'vendedora' end
  from auth.users u
 where not exists (select 1 from public.profiles p where p.id = u.id);

-- ─── Utilitários ──────────────────────────────────────────────────────────────

create function public.touch_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;

create function public.units(n integer) returns text
language sql immutable as $$
  select n || case when n = 1 then ' unidade' else ' unidades' end
$$;

-- Dígito verificador GS1 (EAN-8/12/13/14). Mesma regra de src/shared/barcode.ts.
create function public.gs1_check_digit(body text) returns integer
language plpgsql immutable as $$
declare
  total integer := 0;
  i integer;
begin
  for i in 0 .. length(body) - 1 loop
    total := total + (substr(body, length(body) - i, 1))::integer * (case when i % 2 = 0 then 3 else 1 end);
  end loop;
  return (10 - total % 10) % 10;
end $$;

create function public.is_valid_barcode(code text) returns boolean
language sql immutable as $$
  select code ~ '^\d+$'
     and length(code) in (8, 12, 13, 14)
     and public.gs1_check_digit(left(code, -1)) = right(code, 1)::integer
$$;

create sequence public.internal_barcode_seq;

-- EAN-13 interno: 2 + 11 dígitos sequenciais + verificador.
create function public.next_internal_barcode() returns text
language plpgsql security definer set search_path = public as $$
declare
  body text;
  candidate text;
begin
  loop
    body := '2' || lpad(nextval('public.internal_barcode_seq')::text, 11, '0');
    candidate := body || public.gs1_check_digit(body);
    -- Pula números já usados (ex.: alguém digitou um código interno à mão).
    exit when not exists (select 1 from public.product_variants where barcode = candidate);
  end loop;
  return candidate;
end $$;

-- ─── Configurações e categorias ───────────────────────────────────────────────

create table public.settings (
  key    text primary key,
  value  jsonb not null
);
insert into public.settings (key, value) values
  ('lowStockThreshold', '2'),
  ('staleDays', '60');

create table public.categories (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (length(trim(name)) between 1 and 60),
  position    integer not null default 0,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create unique index categories_name_ci on public.categories (lower(name));
create trigger categories_touch before update on public.categories
  for each row execute function public.touch_updated_at();

insert into public.categories (name, position) values
  ('Legging', 1), ('Top', 2), ('Conjunto', 3), ('Shorts', 4), ('Bermuda', 5),
  ('Macaquinho', 6), ('Macacão', 7), ('Camiseta', 8), ('Regata', 9),
  ('Jaqueta', 10), ('Acessório', 11);

-- ─── Peças ────────────────────────────────────────────────────────────────────

create table public.products (
  id           uuid primary key default gen_random_uuid(),
  sku          text not null check (length(sku) between 1 and 30 and sku = upper(sku)),
  name         text not null check (length(trim(name)) between 1 and 120),
  description  text not null default '' check (length(description) <= 2000),
  brand        text not null default 'Black Cherry' check (length(brand) <= 60),
  category_id  uuid references public.categories (id) on delete set null,
  archived     boolean not null default false,
  created_by   uuid references auth.users (id) on delete set null default auth.uid(),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  -- Adiada: permite trocar códigos entre peças numa mesma transação.
  constraint products_sku_unique unique (sku) deferrable initially deferred
);
create index products_category_idx on public.products (category_id);
create trigger products_touch before update on public.products
  for each row execute function public.touch_updated_at();

-- Cada combinação cor × tamanho: preço, quantidade e código de barras próprios.
-- O CUSTO fica em variant_costs (só a dona lê).
create table public.product_variants (
  id           uuid primary key default gen_random_uuid(),
  product_id   uuid not null references public.products (id) on delete cascade,
  color        text not null check (length(trim(color)) between 1 and 40),
  size         text not null check (length(trim(size)) between 1 and 12),
  sku          text not null check (sku = upper(sku)),
  barcode      text not null check (public.is_valid_barcode(barcode)),
  price_cents  bigint not null check (price_cents between 0 and 100000000),
  quantity     integer not null default 0 check (quantity >= 0),
  position     integer not null default 0,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  constraint product_variants_sku_unique unique (sku) deferrable initially deferred,
  constraint product_variants_barcode_unique unique (barcode) deferrable initially deferred
);
create unique index product_variants_combo on public.product_variants
  (product_id, lower(color), lower(size));
create trigger product_variants_touch before update on public.product_variants
  for each row execute function public.touch_updated_at();

create table public.variant_costs (
  variant_id  uuid primary key references public.product_variants (id) on delete cascade,
  cost_cents  bigint not null check (cost_cents between 0 and 100000000),
  updated_at  timestamptz not null default now()
);
create trigger variant_costs_touch before update on public.variant_costs
  for each row execute function public.touch_updated_at();

create table public.product_photos (
  id          uuid primary key default gen_random_uuid(),
  product_id  uuid not null references public.products (id) on delete cascade,
  file        text not null,   -- caminho no Storage
  thumb       text not null,
  is_primary  boolean not null default false,
  position    integer not null default 0
);
create index product_photos_product_idx on public.product_photos (product_id);
create unique index product_photos_one_primary on public.product_photos (product_id) where is_primary;

-- ─── Vendas ───────────────────────────────────────────────────────────────────

create table public.sales (
  id              uuid primary key default gen_random_uuid(),
  number          bigint generated always as identity unique,  -- "Venda nº 12"
  sold_on         date not null default (now() at time zone 'America/Sao_Paulo')::date,
  customer_name   text check (customer_name is null or length(customer_name) <= 120),
  payment_method  text not null check (payment_method in ('pix', 'dinheiro', 'credito', 'debito', 'outro')),
  channel         text not null default 'loja'
                  check (channel in ('loja', 'site', 'whatsapp', 'instagram', 'outro')),
  subtotal_cents  bigint not null check (subtotal_cents >= 0),
  discount_cents  bigint not null default 0 check (discount_cents >= 0),
  total_cents     bigint not null check (total_cents >= 0),
  notes           text check (notes is null or length(notes) <= 500),
  status          text not null default 'concluida' check (status in ('concluida', 'cancelada')),
  cancel_reason   text,
  cancelled_at    timestamptz,
  cancelled_by    uuid references auth.users (id) on delete set null,
  created_by      uuid references auth.users (id) on delete set null default auth.uid(),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  check (discount_cents <= subtotal_cents),
  check (total_cents = subtotal_cents - discount_cents)
);
create index sales_sold_on_idx on public.sales (sold_on);
create trigger sales_touch before update on public.sales
  for each row execute function public.touch_updated_at();

-- Só a dona: taxa da maquininha e custo das peças vendidas.
create table public.sale_financials (
  sale_id     uuid primary key references public.sales (id) on delete cascade,
  fee_cents   bigint not null default 0 check (fee_cents >= 0),
  cost_cents  bigint not null check (cost_cents >= 0)
);

-- Cópia fixa de nome/código/cor/tamanho/preço: o histórico não muda se o cadastro mudar.
create table public.sale_items (
  id                uuid primary key default gen_random_uuid(),
  sale_id           uuid not null references public.sales (id) on delete cascade,
  variant_id        uuid references public.product_variants (id) on delete set null,
  product_id        uuid references public.products (id) on delete set null,
  product_name      text not null,
  sku               text not null,
  color             text not null,
  size              text not null,
  quantity          integer not null check (quantity > 0),
  unit_price_cents  bigint not null check (unit_price_cents >= 0)
);
create index sale_items_sale_idx on public.sale_items (sale_id);
create index sale_items_product_idx on public.sale_items (product_id);
create index sale_items_variant_idx on public.sale_items (variant_id);

create table public.sale_item_costs (
  sale_item_id     uuid primary key references public.sale_items (id) on delete cascade,
  unit_cost_cents  bigint not null check (unit_cost_cents >= 0)
);

-- ─── Movimentações de estoque (livro-razão: só inserção) ──────────────────────

create table public.stock_movements (
  id             uuid primary key default gen_random_uuid(),
  created_at     timestamptz not null default now(),
  type           text not null check (type in ('entrada', 'reposicao', 'venda', 'devolucao',
                   'cancelamento', 'correcao', 'ajuste', 'avaria_perda')),
  quantity       integer not null check (quantity <> 0),     -- positivo entra, negativo sai
  balance_after  integer not null check (balance_after >= 0),
  reason         text,
  variant_id     uuid references public.product_variants (id) on delete set null,
  product_id     uuid references public.products (id) on delete set null,
  product_name   text not null,
  sku            text not null,
  color          text not null,
  size           text not null,
  sale_id        uuid references public.sales (id) on delete set null,
  created_by     uuid references auth.users (id) on delete set null default auth.uid()
);
create index stock_movements_created_idx on public.stock_movements (created_at);
create index stock_movements_product_idx on public.stock_movements (product_id);
create index stock_movements_variant_idx on public.stock_movements (variant_id);
create index stock_movements_sale_idx on public.stock_movements (sale_id);

create function public.forbid_movement_update() returns trigger
language plpgsql as $$
begin
  if (new.type, new.quantity, new.balance_after, new.created_at)
     is distinct from (old.type, old.quantity, old.balance_after, old.created_at) then
    raise exception 'Movimentações de estoque não podem ser alteradas.' using errcode = 'BC400';
  end if;
  return new;
end $$;
create trigger stock_movements_no_update before update on public.stock_movements
  for each row execute function public.forbid_movement_update();

create table public.stock_movement_costs (
  movement_id      uuid primary key references public.stock_movements (id) on delete cascade,
  unit_cost_cents  bigint not null check (unit_cost_cents >= 0)
);

-- ─── Despesas (financeiro, só a dona) ─────────────────────────────────────────

create table public.expenses (
  id            uuid primary key default gen_random_uuid(),
  spent_on      date not null,
  description   text not null check (length(trim(description)) between 1 and 200),
  category      text not null default 'Outros' check (length(category) <= 60),
  amount_cents  bigint not null check (amount_cents between 1 and 100000000),
  created_by    uuid references auth.users (id) on delete set null default auth.uid(),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index expenses_spent_on_idx on public.expenses (spent_on);
create trigger expenses_touch before update on public.expenses
  for each row execute function public.touch_updated_at();

-- =============================================================================
-- Funções que alteram o estoque (transação única por chamada)
-- =============================================================================

-- Único caminho para mudar quantidade. Interna: o app não pode chamar direto.
create function public.apply_stock_change(
  p_variant uuid, p_delta integer, p_type text, p_reason text default null, p_sale uuid default null
) returns integer
language plpgsql security definer set search_path = public as $$
declare
  v record;
  new_qty integer;
  mov_id uuid;
begin
  select pv.id, pv.quantity, pv.color, pv.size, pv.sku, pv.product_id, p.name as product_name,
         coalesce(c.cost_cents, 0) as cost_cents
    into v
    from public.product_variants pv
    join public.products p on p.id = pv.product_id
    left join public.variant_costs c on c.variant_id = pv.id
   where pv.id = p_variant
     for update of pv;
  if not found then
    raise exception 'Essa combinação de cor e tamanho não existe mais.' using errcode = 'BC400';
  end if;

  new_qty := v.quantity + p_delta;
  if new_qty < 0 then
    raise exception 'Estoque insuficiente de % (%, %): há % e você tentou retirar %.',
      v.product_name, v.color, v.size, public.units(v.quantity), -p_delta
      using errcode = 'BC400';
  end if;
  if p_delta = 0 then
    return v.quantity;
  end if;

  update public.product_variants set quantity = new_qty where id = p_variant;
  insert into public.stock_movements
    (type, quantity, balance_after, reason, variant_id, product_id, product_name, sku, color, size, sale_id)
  values
    (p_type, p_delta, new_qty, p_reason, v.id, v.product_id, v.product_name, v.sku, v.color, v.size, p_sale)
  returning id into mov_id;
  insert into public.stock_movement_costs (movement_id, unit_cost_cents) values (mov_id, v.cost_cents);
  return new_qty;
end $$;

-- Ajuste manual (reposição, devolução, avaria/perda, contagem). Só a dona.
create function public.adjust_stock(p_variant uuid, p_type text, p_quantity integer, p_reason text default null)
returns integer
language plpgsql security definer set search_path = public as $$
declare
  current_qty integer;
  reason text := nullif(trim(coalesce(p_reason, '')), '');
begin
  perform public.require_owner('ajustar o estoque');
  if p_quantity is null or p_quantity < 0 then
    raise exception 'Informe uma quantidade válida.' using errcode = 'BC400';
  end if;
  select quantity into current_qty from public.product_variants where id = p_variant for update;
  if not found then
    raise exception 'Essa combinação de cor e tamanho não existe mais.' using errcode = 'BC400';
  end if;

  case p_type
    when 'reposicao', 'devolucao' then
      if p_quantity = 0 then
        raise exception 'Informe quantas peças entraram.' using errcode = 'BC400';
      end if;
      return public.apply_stock_change(p_variant, p_quantity, p_type, reason);
    when 'avaria_perda' then
      if reason is null then
        raise exception 'Escreva o motivo da perda (ex.: peça manchada).' using errcode = 'BC400';
      end if;
      if p_quantity = 0 then
        raise exception 'Informe quantas peças saíram.' using errcode = 'BC400';
      end if;
      return public.apply_stock_change(p_variant, -p_quantity, p_type, reason);
    when 'ajuste' then
      -- Aqui p_quantity é o NOVO total contado.
      if reason is null then
        raise exception 'Escreva o motivo do ajuste (ex.: contagem do estoque).' using errcode = 'BC400';
      end if;
      if p_quantity = current_qty then
        raise exception 'A quantidade informada é igual à atual (%). Nada a ajustar.', current_qty
          using errcode = 'BC400';
      end if;
      return public.apply_stock_change(p_variant, p_quantity - current_qty, 'ajuste', reason);
    else
      raise exception 'Tipo de movimentação inválido.' using errcode = 'BC400';
  end case;
end $$;

-- Cadastro/edição da peça com variações, custos e fotos — tudo ou nada.
-- payload: { id?, sku, name, description, brand, category_id,
--            variants: [{ color, size, sku, quantity, cost_cents, price_cents, barcode? }],
--            photos: [{ file, thumb }] }   (primeira foto = principal)
-- Retorna { id, removed_photos: [{file, thumb}] } — o app apaga esses arquivos do Storage.
create function public.save_product(payload jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  pid uuid := (payload ->> 'id')::uuid;
  is_new boolean := pid is null;
  v jsonb;
  existing record;
  key text;
  wanted_keys text[];
  new_qty integer;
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
      if new_qty <> existing.quantity then
        perform public.apply_stock_change(vid, new_qty - existing.quantity, 'ajuste',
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

-- Duplicar: novo código, nome "(cópia)", estoque zerado. As fotos já copiadas
-- no Storage pelo app chegam em p_photos.
create function public.duplicate_product(p_id uuid, p_sku text, p_variant_skus jsonb, p_photos jsonb)
returns uuid
language plpgsql security definer set search_path = public as $$
declare
  new_id uuid;
  src record;
  new_vid uuid;
  pos integer := 0;
  photo jsonb;
begin
  perform public.require_owner('duplicar peças');
  insert into public.products (sku, name, description, brand, category_id)
  select p_sku, left(name || ' (cópia)', 120), description, brand, category_id
    from public.products where id = p_id
  returning id into new_id;
  if new_id is null then
    raise exception 'Essa peça não existe mais.' using errcode = 'BC400';
  end if;

  for src in
    select pv.*, coalesce(c.cost_cents, 0) as cost_cents
      from public.product_variants pv left join public.variant_costs c on c.variant_id = pv.id
     where pv.product_id = p_id order by pv.position, pv.created_at
  loop
    insert into public.product_variants (product_id, color, size, sku, price_cents, position, barcode)
    values (new_id, src.color, src.size, p_variant_skus ->> src.id::text, src.price_cents, src.position,
            public.next_internal_barcode())
    returning id into new_vid;
    insert into public.variant_costs (variant_id, cost_cents) values (new_vid, src.cost_cents);
  end loop;

  for photo in select * from jsonb_array_elements(coalesce(p_photos, '[]')) loop
    insert into public.product_photos (product_id, file, thumb, is_primary, position)
    values (new_id, photo ->> 'file', photo ->> 'thumb', pos = 0, pos);
    pos := pos + 1;
  end loop;
  return new_id;
end $$;

create function public.set_product_archived(p_id uuid, p_archived boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public.require_owner('arquivar peças');
  update public.products set archived = p_archived where id = p_id;
end $$;

-- Excluir só peça sem vendas (com vendas: arquivar). Devolve as fotos para apagar do Storage.
create function public.delete_product(p_id uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  photos jsonb;
begin
  perform public.require_owner('excluir peças');
  if exists (select 1 from public.sale_items where product_id = p_id) then
    raise exception 'Esta peça já tem vendas registradas e não pode ser excluída. Use “Arquivar” para tirá-la do catálogo sem perder o histórico.'
      using errcode = 'BC400';
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('file', file, 'thumb', thumb) order by position), '[]'::jsonb)
    into photos from public.product_photos where product_id = p_id;
  delete from public.stock_movements where product_id = p_id;
  delete from public.products where id = p_id;
  return photos;
end $$;

-- Registrar venda (dona ou vendedora). Trava as variações em ordem fixa (sem
-- impasse entre duas vendas), confere estoque e grava tudo numa transação.
-- payload: { sold_on?, customer_name?, payment_method, channel?, discount_cents?, fee_cents?, notes?,
--            items: [{ variant_id, quantity, unit_price_cents }] }
create function public.register_sale(payload jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  items jsonb := payload -> 'items';
  it jsonb;
  info record;
  sid uuid;
  snum bigint;
  item_id uuid;
  subtotal bigint := 0;
  discount bigint := coalesce((payload ->> 'discount_cents')::bigint, 0);
  total_cost bigint := 0;
  qty integer;
begin
  perform public.require_staff();
  if jsonb_typeof(items) <> 'array' or jsonb_array_length(items) = 0 then
    raise exception 'Adicione pelo menos uma peça à venda.' using errcode = 'BC400';
  end if;

  perform 1 from public.product_variants
   where id in (select (x ->> 'variant_id')::uuid from jsonb_array_elements(items) x)
   order by id
     for update;

  for it in select * from jsonb_array_elements(items) loop
    qty := (it ->> 'quantity')::integer;
    if qty is null or qty <= 0 then
      raise exception 'A quantidade de cada peça deve ser pelo menos 1.' using errcode = 'BC400';
    end if;
    subtotal := subtotal + qty * (it ->> 'unit_price_cents')::bigint;
  end loop;
  if discount < 0 or discount > subtotal then
    raise exception 'O desconto não pode ser maior que o valor da venda.' using errcode = 'BC400';
  end if;

  insert into public.sales (sold_on, customer_name, payment_method, channel,
                            subtotal_cents, discount_cents, total_cents, notes)
  values (coalesce((payload ->> 'sold_on')::date, (now() at time zone 'America/Sao_Paulo')::date),
          nullif(trim(coalesce(payload ->> 'customer_name', '')), ''),
          payload ->> 'payment_method', coalesce(payload ->> 'channel', 'loja'),
          subtotal, discount, subtotal - discount,
          nullif(trim(coalesce(payload ->> 'notes', '')), ''))
  returning id, number into sid, snum;

  for it in select * from jsonb_array_elements(items) loop
    qty := (it ->> 'quantity')::integer;
    select pv.id, pv.product_id, pv.sku, pv.color, pv.size, p.name, coalesce(c.cost_cents, 0) as cost_cents
      into info
      from public.product_variants pv
      join public.products p on p.id = pv.product_id
      left join public.variant_costs c on c.variant_id = pv.id
     where pv.id = (it ->> 'variant_id')::uuid;
    if not found then
      raise exception 'Uma das peças da venda não existe mais. Atualize a tela e tente de novo.'
        using errcode = 'BC400';
    end if;
    insert into public.sale_items (sale_id, variant_id, product_id, product_name, sku, color, size,
                                   quantity, unit_price_cents)
    values (sid, info.id, info.product_id, info.name, info.sku, info.color, info.size,
            qty, (it ->> 'unit_price_cents')::bigint)
    returning id into item_id;
    insert into public.sale_item_costs (sale_item_id, unit_cost_cents) values (item_id, info.cost_cents);
    total_cost := total_cost + qty * info.cost_cents;
    perform public.apply_stock_change(info.id, -qty, 'venda', 'Venda nº ' || snum, sid);
  end loop;

  insert into public.sale_financials (sale_id, fee_cents, cost_cents)
  values (sid, coalesce((payload ->> 'fee_cents')::bigint, 0), total_cost);

  return jsonb_build_object('id', sid, 'number', snum);
end $$;

-- Cancelar venda: devolve as peças ao estoque. Só a dona.
create function public.cancel_sale(p_sale uuid, p_reason text) returns void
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
  for it in select variant_id, quantity from public.sale_items
             where sale_id = p_sale and variant_id is not null order by variant_id loop
    perform public.apply_stock_change(it.variant_id, it.quantity, 'cancelamento',
      'Venda nº ' || s.number || ' cancelada', p_sale);
  end loop;
  update public.sales
     set status = 'cancelada', cancel_reason = trim(p_reason), cancelled_at = now(), cancelled_by = auth.uid()
   where id = p_sale;
end $$;

-- Mudar papel/ativar usuária. Só a dona; ela não pode tirar o próprio acesso de dona.
create function public.set_user_role(p_user uuid, p_role text, p_active boolean default true) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public.require_owner('gerenciar usuárias');
  if p_user = auth.uid() and (p_role <> 'dona' or not p_active) then
    raise exception 'Você não pode tirar o seu próprio acesso de dona.' using errcode = 'BC400';
  end if;
  update public.profiles set role = p_role, active = p_active where id = p_user;
end $$;

-- =============================================================================
-- Permissões
-- =============================================================================

alter table public.profiles             enable row level security;
alter table public.settings             enable row level security;
alter table public.categories           enable row level security;
alter table public.products             enable row level security;
alter table public.product_variants     enable row level security;
alter table public.variant_costs        enable row level security;
alter table public.product_photos       enable row level security;
alter table public.sales                enable row level security;
alter table public.sale_financials      enable row level security;
alter table public.sale_items           enable row level security;
alter table public.sale_item_costs      enable row level security;
alter table public.stock_movements      enable row level security;
alter table public.stock_movement_costs enable row level security;
alter table public.expenses             enable row level security;

-- Duas camadas: GRANT diz o que cada papel pode TENTAR; a RLS diz em QUAIS linhas.
-- O projeto não dá acesso automático a tabelas novas, então partimos do zero
-- e concedemos só o que o app usa. Visitante sem login (anon): nada.
revoke all on all tables in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;
grant usage on schema public to authenticated;

-- Leitura (a RLS abaixo ainda separa dona × vendedora).
grant select on
  public.profiles, public.settings, public.categories, public.products,
  public.product_variants, public.variant_costs, public.product_photos,
  public.sales, public.sale_financials, public.sale_items, public.sale_item_costs,
  public.stock_movements, public.stock_movement_costs, public.expenses
  to authenticated;

-- Escrita direta só onde é CRUD simples da dona; estoque, peças e vendas
-- passam obrigatoriamente pelas funções acima.
grant update (value) on public.settings to authenticated;
grant insert (name, position), update (name, position), delete on public.categories to authenticated;
grant insert (spent_on, description, category, amount_cents),
      update (spent_on, description, category, amount_cents),
      delete on public.expenses to authenticated;

-- Leitura para a equipe (dona e vendedora)
create policy "equipe lê perfis" on public.profiles for select to authenticated using (public.is_staff());
create policy "equipe lê configurações" on public.settings for select to authenticated using (public.is_staff());
create policy "equipe lê categorias" on public.categories for select to authenticated using (public.is_staff());
create policy "equipe lê peças" on public.products for select to authenticated using (public.is_staff());
create policy "equipe lê variações" on public.product_variants for select to authenticated using (public.is_staff());
create policy "equipe lê fotos" on public.product_photos for select to authenticated using (public.is_staff());
create policy "equipe lê vendas" on public.sales for select to authenticated using (public.is_staff());
create policy "equipe lê itens de venda" on public.sale_items for select to authenticated using (public.is_staff());
create policy "equipe lê movimentações" on public.stock_movements for select to authenticated using (public.is_staff());

-- Só a dona: custos, financeiro e despesas
create policy "dona lê custos" on public.variant_costs for select to authenticated using (public.is_owner());
create policy "dona lê financeiro das vendas" on public.sale_financials for select to authenticated using (public.is_owner());
create policy "dona lê custo dos itens" on public.sale_item_costs for select to authenticated using (public.is_owner());
create policy "dona lê custo das movimentações" on public.stock_movement_costs for select to authenticated using (public.is_owner());
create policy "dona gerencia despesas" on public.expenses for all to authenticated
  using (public.is_owner()) with check (public.is_owner());

-- Só a dona altera configurações e categorias
create policy "dona altera configurações" on public.settings for update to authenticated
  using (public.is_owner()) with check (public.is_owner());
create policy "dona cria categorias" on public.categories for insert to authenticated with check (public.is_owner());
create policy "dona altera categorias" on public.categories for update to authenticated
  using (public.is_owner()) with check (public.is_owner());
create policy "dona exclui categorias" on public.categories for delete to authenticated using (public.is_owner());

-- Funções: por padrão o Postgres deixa qualquer um executar. Fechamos tudo e
-- abrimos só as chamadas pelo app, para usuários logados.
revoke execute on all functions in schema public from public, anon, authenticated;
grant execute on function
  public.is_owner(), public.is_staff(),
  public.adjust_stock(uuid, text, integer, text),
  public.save_product(jsonb),
  public.duplicate_product(uuid, text, jsonb, jsonb),
  public.set_product_archived(uuid, boolean),
  public.delete_product(uuid),
  public.register_sale(jsonb),
  public.cancel_sale(uuid, text),
  public.set_user_role(uuid, text, boolean),
  public.units(integer), public.gs1_check_digit(text), public.is_valid_barcode(text)
  to authenticated;
