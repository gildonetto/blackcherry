-- Security Advisor: "Function Search Path Mutable".
-- Estas cinco funções não tinham search_path fixo. Nenhuma lê tabela sem o
-- esquema escrito (só usam funções do pg_catalog, que é sempre consultado),
-- então o caminho vazio é o mais seguro: ninguém consegue "trocar" um objeto
-- por outro com o mesmo nome em outro esquema.
-- As demais funções já foram criadas com `set search_path = public`.
-- O teste "toda função tem search_path fixo" (tests/pg) garante isso para as próximas.

alter function public.touch_updated_at()        set search_path = '';
alter function public.forbid_movement_update()  set search_path = '';
alter function public.units(integer)            set search_path = '';
alter function public.gs1_check_digit(text)     set search_path = '';
alter function public.is_valid_barcode(text)    set search_path = '';
