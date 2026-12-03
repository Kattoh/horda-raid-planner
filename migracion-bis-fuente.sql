-- =====================================================================
--  Lista BiS: cada jugador elige de qué página saca su lista (2026-12-03)
--  'wowtbc' = wowtbc.gg   ·   'wowhead' = guías de WoW: Forever en Wowhead
-- =====================================================================
alter table public.characters add column if not exists bis_source text not null default 'wowtbc';
do $$ begin
  alter table public.characters add constraint characters_bis_source_check check (bis_source in ('wowtbc','wowhead'));
exception when duplicate_object then null; end $$;
