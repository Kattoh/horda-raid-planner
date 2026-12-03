-- Íconos de los ítems (2026-12-03). Ya aplicado.
alter table public.bis_items add column if not exists item_icon text;
alter table public.loot      add column if not exists item_icon text;
