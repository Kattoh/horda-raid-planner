-- Cores asociados a una raid de WoW Forever (2026-12-02). Ya aplicado en Supabase.
alter table public.cores add column if not exists instance text;
