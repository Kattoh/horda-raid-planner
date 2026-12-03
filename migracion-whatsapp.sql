-- =====================================================================
--  Números de WhatsApp de los jugadores (2026-12-03)
--  Privados: cada jugador ve y edita el suyo; los líderes los leen
--  para pedir confirmación de asistencia uno por uno.
-- =====================================================================
create table if not exists public.contacts (
  user_id    uuid primary key references public.profiles(id) on delete cascade,
  whatsapp   text not null check (whatsapp ~ '^[0-9]{8,15}$'),  -- solo dígitos, con código de país
  updated_at timestamptz not null default now()
);
alter table public.contacts enable row level security;
drop policy if exists leer on public.contacts;
drop policy if exists propio on public.contacts;
create policy leer   on public.contacts for select to authenticated using (user_id = auth.uid() or public.is_leader());
create policy propio on public.contacts for all    to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
grant select, insert, update, delete on public.contacts to authenticated;
