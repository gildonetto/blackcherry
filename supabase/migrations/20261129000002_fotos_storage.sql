-- ════════════════════════════════════════════════════════════════════════════
-- Fotos das peças no Supabase Storage (bucket "fotos").
--
-- Leitura pública pelo link (nomes são uuid aleatórios; o site da loja vai
-- mostrar as mesmas fotos). Enviar, copiar e apagar: só a dona.
-- Caminhos: grandes/<uuid>.webp|jpg (até 2000px) e miniaturas/<uuid>.webp|jpg (640px).
-- ════════════════════════════════════════════════════════════════════════════

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('fotos', 'fotos', true, 5242880, array['image/webp', 'image/jpeg'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- A API do Storage consulta o objeto antes de copiar ou apagar: a equipe pode ver a lista.
create policy "fotos: equipe vê" on storage.objects
  for select to authenticated
  using (bucket_id = 'fotos' and public.is_staff());

create policy "fotos: dona envia" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'fotos'
    and public.is_owner()
    and name ~ '^(grandes|miniaturas)/[0-9a-f-]{36}\.(webp|jpg)$'
  );

create policy "fotos: dona apaga" on storage.objects
  for delete to authenticated
  using (bucket_id = 'fotos' and public.is_owner());

-- Fotos enviadas e nunca usadas (cadastro abandonado) há mais de p_days dias.
-- O app da dona apaga essas fotos em segundo plano.
create function public.orphan_photos(p_days integer default 30)
returns setof text
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_owner() then
    return;
  end if;
  return query
    select o.name
      from storage.objects o
     where o.bucket_id = 'fotos'
       and o.created_at < now() - make_interval(days => greatest(p_days, 1))
       and not exists (
         select 1 from public.product_photos ph where ph.file = o.name or ph.thumb = o.name
       )
     order by o.name
     limit 200;
end $$;

revoke execute on function public.orphan_photos(integer) from public, anon, authenticated;
grant execute on function public.orphan_photos(integer) to authenticated;
