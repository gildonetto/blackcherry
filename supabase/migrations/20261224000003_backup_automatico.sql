-- Backup automático: um script na conta Google da loja busca os dados todo dia.
-- O script não tem login: ele se identifica com uma chave aleatória. Aqui fica só o hash dela.
-- A tabela está em private: fora da API e fora do próprio backup.
create table private.auto_backup (
  only_one      boolean primary key default true check (only_one),
  token_hash    bytea not null,
  enabled_at    timestamptz not null default now(),
  last_saved_at timestamptz
);
alter table private.auto_backup enable row level security;
revoke all on private.auto_backup from public, anon, authenticated;

-- O conteúdo do backup, sem conferir quem pede (cada porta de entrada confere do seu jeito).
-- STABLE: todas as tabelas são lidas no mesmo instante.
create function private.backup_data() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  t text;
  content jsonb;
  tables jsonb := '{}';
begin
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

create or replace function public.export_backup() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform public.require_owner('baixar o backup');
  return private.backup_data();
end $$;

create function private.require_backup_token(p_token text) returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if not exists (
    select 1 from private.auto_backup
     where token_hash = sha256(convert_to(coalesce(p_token, ''), 'UTF8'))
  ) then
    raise exception 'Backup automático desligado ou script antigo. Gere outro em Configurações.'
      using errcode = 'BC403';
  end if;
end $$;

-- Liga (ou troca a chave, e o script antigo para de funcionar); null desliga.
create function public.set_auto_backup(p_token text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.require_owner('mudar o backup automático');
  if p_token is null then
    delete from private.auto_backup where only_one;
    return;
  end if;
  if p_token !~ '^[0-9a-f]{64}$' then
    raise exception 'Chave de backup inválida.' using errcode = 'BC400';
  end if;
  insert into private.auto_backup (token_hash) values (sha256(convert_to(p_token, 'UTF8')))
  on conflict (only_one) do update
    set token_hash = excluded.token_hash, enabled_at = now(), last_saved_at = null;
end $$;

create function public.auto_backup_status() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.require_owner('ver o backup automático');
  return coalesce(
    (select jsonb_build_object('enabledAt', enabled_at, 'lastSavedAt', last_saved_at)
       from private.auto_backup),
    'null'::jsonb);
end $$;

-- As duas únicas funções abertas sem login: só respondem a quem tem a chave de 256 bits.
create function public.auto_backup_data(p_token text) returns jsonb
language plpgsql stable security definer set search_path = '' set statement_timeout = '60s' as $$
begin
  perform private.require_backup_token(p_token);
  return private.backup_data();
end $$;

-- O script avisa depois de gravar no Drive: a data na tela é a do arquivo salvo de verdade.
create function public.auto_backup_saved(p_token text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_backup_token(p_token);
  update private.auto_backup set last_saved_at = now() where only_one;
end $$;

revoke execute on function
  private.backup_data(), private.require_backup_token(text), public.set_auto_backup(text),
  public.auto_backup_status(), public.auto_backup_data(text), public.auto_backup_saved(text)
  from public, anon, authenticated;
grant execute on function public.set_auto_backup(text), public.auto_backup_status() to authenticated;
grant execute on function public.auto_backup_data(text), public.auto_backup_saved(text) to anon;
