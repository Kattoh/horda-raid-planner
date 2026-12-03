// =====================================================================
//  Función "armory" de Supabase (Edge Function)
//  Busca un personaje de WoW Forever en la API oficial de Blizzard.
//  La clave secreta de Blizzard vive en los "Secrets" de Supabase,
//  nunca en la web: BLIZZARD_CLIENT_ID y BLIZZARD_CLIENT_SECRET.
//  Uso (desde la web): POST { name, surname, region? }  (region: "us" | "eu")
// =====================================================================

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

let cachedToken = "";
let tokenExpires = 0;

async function getToken(): Promise<string> {
  if (cachedToken && Date.now() < tokenExpires) return cachedToken;
  const id = Deno.env.get("BLIZZARD_CLIENT_ID");
  const secret = Deno.env.get("BLIZZARD_CLIENT_SECRET");
  if (!id || !secret) throw new Error("Faltan BLIZZARD_CLIENT_ID o BLIZZARD_CLIENT_SECRET en los Secrets de Supabase");
  const r = await fetch("https://oauth.battle.net/token", {
    method: "POST",
    headers: {
      Authorization: "Basic " + btoa(`${id}:${secret}`),
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: "grant_type=client_credentials",
  });
  if (!r.ok) throw new Error(`Blizzard rechazó las credenciales (${r.status})`);
  const t = await r.json();
  cachedToken = t.access_token;
  tokenExpires = Date.now() + (t.expires_in - 300) * 1000;
  return cachedToken;
}

async function getJson(url: string, token: string) {
  const r = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
  if (!r.ok) return { _status: r.status };
  return await r.json();
}

// Devuelve el nombre de un campo que puede venir como texto o como { name }
const nm = (x: any): string | null => (x == null ? null : typeof x === "string" ? x : x.name ?? null);

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const { name, surname, region: reg, itemId } = await req.json();
    const region = reg === "eu" ? "eu" : "us";

    // Búsqueda de un ítem por su ID (para las reservas suaves)
    if (itemId) {
      const id = parseInt(String(itemId), 10);
      if (!(id > 0)) return json({ error: "ID de ítem inválido." }, 400);
      const token = await getToken();
      const item = await getJson(`https://${region}.api.blizzard.com/data/wow/item/${id}?namespace=static-forever-${region}&locale=es_MX`, token);
      if (item._status) return json({ error: `Blizzard no encontró el ítem ${id} (${item._status}).`, status: item._status }, 200);
      return json({ id, name: item.name ?? null, quality: item.quality?.type ?? null });
    }

    if (!name || !surname) return json({ error: "Escribe el nombre y el apellido del personaje." }, 400);

    const slug = encodeURIComponent(`${String(name).trim()}-${String(surname).trim()}`.toLowerCase());
    const base = `https://${region}.api.blizzard.com/profile/wow/character/${slug}`;
    const qs = `?namespace=profile-forever-${region}&locale=es_MX`;
    const token = await getToken();

    const profile = await getJson(base + qs, token);
    if (profile._status) {
      const msg = profile._status === 404
        ? "No se encontró el personaje. Revisa el nombre y el apellido, y que su dueño tenga activado en Battle.net: Privacidad › Datos de juego y perfil › Sitios y apps de la comunidad."
        : `Blizzard respondió con un error (${profile._status}). Inténtalo más tarde.`;
      return json({ error: msg, status: profile._status }, 200);
    }

    const [specs, profs] = await Promise.all([
      getJson(base + "/specializations" + qs, token),
      getJson(base + "/professions" + qs, token),
    ]);

    // Especialización: la activa si viene; si no, el árbol con más puntos (estilo Classic)
    let spec: string | null = nm(profile.active_spec) ?? nm(specs.active_specialization);
    if (!spec && Array.isArray(specs.specialization_groups)) {
      const group = specs.specialization_groups.find((g: any) => g.is_active) ?? specs.specialization_groups[0];
      const trees = (group?.specializations ?? []).slice().sort((a: any, b: any) => (b.spent_points ?? 0) - (a.spent_points ?? 0));
      if (trees[0] && (trees[0].spent_points ?? 0) > 0) spec = trees[0].specialization_name ?? nm(trees[0].specialization);
    }

    const professions = [...(profs.primaries ?? []), ...(profs.secondaries ?? [])]
      .map((p: any) => nm(p.profession))
      .filter(Boolean);

    return json({
      name: profile.name ?? name,
      surname: profile.surname ?? surname,
      level: profile.level ?? null,
      class: nm(profile.character_class),
      race: nm(profile.race),
      spec,
      item_level: profile.equipped_item_level ?? profile.average_item_level ?? null,
      professions,
      guild: nm(profile.guild),
    });
  } catch (e) {
    return json({ error: (e as Error).message }, 500);
  }
});
