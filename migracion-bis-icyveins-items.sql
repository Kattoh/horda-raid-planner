-- Permite guardar piezas BiS que vienen de Icy Veins
alter table public.bis_items drop constraint if exists bis_items_source_check;
alter table public.bis_items add constraint bis_items_source_check check (source in ('wowhead','wowtbc','icyveins'));
