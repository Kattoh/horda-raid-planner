-- =====================================================================
--  Lista BiS: Icy Veins como tercera fuente (solo guía de consulta) (2026-12-08)
--  'icyveins' = guías de WoW Forever en Icy Veins
-- =====================================================================
alter table public.characters drop constraint if exists characters_bis_source_check;
alter table public.characters add constraint characters_bis_source_check check (bis_source in ('wowtbc','wowhead','icyveins'));
