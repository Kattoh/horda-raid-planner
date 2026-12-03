# Raid Planner · Horda de aventura

Web para organizar las raids del clan en WoW Forever: login con Discord, personajes (con búsqueda en el Armory de Blizzard), calendario, cores, asistencia y puntaje, dashboard, avisos por WhatsApp, requisitos y reservas suaves exportables a Gargul.

- **Web publicada:** https://horda-de-aventura.netlify.app
- **Código de la web:** carpeta `raid-planner/` (HTML + CSS + JavaScript, sin compilación). Netlify la publica sola en cada cambio de la rama `main` (ver `netlify.toml`).
- **Configuración:** `raid-planner/config.js` (URL y anon key de Supabase, nombre del clan, región de Blizzard).
- **Base de datos:** `schema.sql` (instalación completa en Supabase › SQL Editor). `migracion-fase9.sql` es el registro de la última migración aplicada.
- **Función de Supabase:** `supabase/functions/armory/index.ts` (personajes e ítems desde la API de Blizzard; usa los secrets `BLIZZARD_CLIENT_ID` y `BLIZZARD_CLIENT_SECRET`).
