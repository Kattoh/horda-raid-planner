-- =====================================================================
--  Actualización automática desde el Armory (2026-12-03). Ya aplicado.
--  La función "armory" ({"sync": true}) actualiza nivel, nivel de objeto,
--  raza y hermandad de los personajes vinculados. Se ejecuta cada 6 horas.
-- =====================================================================

-- La función usa la cuenta interna del servidor (service_role)
grant usage on schema public to service_role;
grant select, update on public.characters to service_role;

-- Tareas programadas
create extension if not exists pg_cron;
create extension if not exists pg_net;

select cron.unschedule(jobid) from cron.job where jobname = 'armory-sync';
select cron.schedule('armory-sync', '0 */6 * * *', $job$
  select net.http_post(
    url := 'https://ewseozbdzurcqyeqnodx.supabase.co/functions/v1/armory',
    headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer <ANON_KEY de config.js>'),
    body := '{"sync": true}'::jsonb,
    timeout_milliseconds := 120000
  );
$job$);
