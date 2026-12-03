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

// ---------------------------------------------------------------------
//  Sincronización: actualiza nivel, nivel de objeto, raza y hermandad de
//  todos los personajes vinculados al Armory. La llama Supabase cada 6 h
//  (pg_cron) y el botón "Actualizar niveles". Solo toca personajes que no
//  se actualizaron en la última hora, así no se abusa de la API de Blizzard.
// ---------------------------------------------------------------------
async function syncAll(region: string) {
  const url = Deno.env.get("SUPABASE_URL");
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !key) throw new Error("Faltan SUPABASE_URL o SUPABASE_SERVICE_ROLE_KEY");
  const h = { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json" };
  const cutoff = new Date(Date.now() - 60 * 60 * 1000).toISOString();
  const listRes = await fetch(`${url}/rest/v1/characters?select=id,name,surname,level,item_level,race,guild` +
    `&armory_synced_at=lt.${encodeURIComponent(cutoff)}&surname=not.is.null&order=armory_synced_at.asc&limit=150`, { headers: h });
  if (!listRes.ok) throw new Error(`No se pudo leer la lista de personajes (${listRes.status})`);
  const chars: any[] = await listRes.json();
  const token = await getToken();
  const qs = `?namespace=profile-forever-${region}&locale=es_MX`;
  let updated = 0, unchanged = 0, failed = 0;
  const queue = [...chars];
  await Promise.all([0, 1, 2, 3].map(async () => {
    while (queue.length) {
      const c = queue.shift();
      const slug = encodeURIComponent(`${c.name}-${c.surname}`.toLowerCase());
      const p = await getJson(`https://${region}.api.blizzard.com/profile/wow/character/${slug}${qs}`, token);
      const patch: Record<string, unknown> = { armory_synced_at: new Date().toISOString() };
      if (p._status) { failed++; } else {
        const next = {
          level: p.level ?? c.level,
          item_level: p.equipped_item_level ?? p.average_item_level ?? c.item_level,
          race: nm(p.race) ?? c.race,
          guild: nm(p.guild),
        };
        if (next.level !== c.level || next.item_level !== c.item_level || next.race !== c.race || next.guild !== c.guild) updated++;
        else unchanged++;
        Object.assign(patch, next);
      }
      await fetch(`${url}/rest/v1/characters?id=eq.${c.id}`, { method: "PATCH", headers: h, body: JSON.stringify(patch) });
    }
  }));
  return { checked: chars.length, updated, unchanged, failed };
}

// ---------------------------------------------------------------------
//  wowtbc.gg: listas BiS de Warcraft Forever. Su web no deja leerlas
//  directo desde el navegador, así que esta función las trae y resume.
//  Se guardan 6 horas en memoria para no pedirlas a cada rato.
// ---------------------------------------------------------------------
const WOWTBC_SLOTS: Record<string, string> = {
  head: "head", neck: "neck", shoulder: "shoulder", back: "back", chest: "chest", wrist: "wrist", hands: "hands",
  waist: "waist", legs: "legs", feet: "feet", "finger 1": "finger1", "finger 2": "finger2", "trinket 1": "trinket1",
  "trinket 2": "trinket2", weapon: "main", "off hand": "off", ranged: "ranged",
};
const wowtbcCache = new Map<string, { at: number; data: unknown }>();

async function wowtbcList(slug: string) {
  if (!/^[a-z-]{3,40}$/.test(slug)) return { error: "Especialización no válida." };
  const hit = wowtbcCache.get(slug);
  if (hit && Date.now() - hit.at < 6 * 3600 * 1000) return hit.data;
  const r = await fetch(`https://wowtbc.gg/page-data/warcraftforever/bis-list/${slug}/page-data.json`, {
    headers: { "User-Agent": "Mozilla/5.0 (RaidPlanner)" },
  });
  if (!r.ok) return { error: `wowtbc.gg no respondió (${r.status}). Inténtalo más tarde.` };
  const pc = (await r.json())?.result?.pageContext ?? {};
  const info = new Map<number, any>((pc.gearData ?? []).map((g: any) => [g.id, g]));
  const phases: { key: string; label: string; slots: Record<string, unknown[]> }[] = [];
  for (const [key, v] of Object.entries<any>(pc.bisList ?? {})) {
    if (!v || typeof v !== "object" || !v.gear) continue;
    const slots: Record<string, unknown[]> = {};
    for (const [s, items] of Object.entries<any>(v.gear)) {
      const our = WOWTBC_SLOTS[s];
      if (!our || !Array.isArray(items)) continue;
      slots[our] = items.map((it: any) => {
        const g = info.get(it.id) ?? {};
        return { id: it.id, name: it.name ?? g.name, bis: !it.alternative, delta: it.delta ?? 0,
          quality: g.rarity ? String(g.rarity).toUpperCase() : null, ilvl: g.ilvl ?? null,
          source: g.source ?? null, sourceType: g.source_type ?? null, slot: g.slot ?? null,
          icon: g.icon ? `https://wow.zamimg.com/images/wow/icons/medium/${String(g.icon).toLowerCase()}.jpg` : null };
      });
    }
    phases.push({ key, label: key, slots });
  }
  const data = { spec: slug, phases };
  wowtbcCache.set(slug, { at: Date.now(), data });
  return data;
}

// ---------------------------------------------------------------------
//  Tooltip: convierte la "vista previa" del ítem de Blizzard en líneas
//  { l: texto izquierda, r: texto derecha, c: color } listas para mostrar.
//  Se guarda 1 día en memoria.
// ---------------------------------------------------------------------
const tooltipCache = new Map<string, { at: number; data: unknown }>();
const rgb = (c: any) => (c && typeof c.r === "number" ? `rgb(${c.r},${c.g},${c.b})` : null);

async function itemTooltip(id: number, region: string) {
  if (!(id > 0)) return { error: "ID de ítem inválido." };
  const key = `${region}:${id}`;
  const hit = tooltipCache.get(key);
  if (hit && Date.now() - hit.at < 24 * 3600 * 1000) return hit.data;
  const token = await getToken();
  const item = await getJson(`https://${region}.api.blizzard.com/data/wow/item/${id}?namespace=static-forever-${region}&locale=es_MX`, token);
  if (item._status) return { id, error: "Blizzard no tiene la ficha de este ítem.", status: item._status };
  const p = item.preview_item ?? {};
  const lines: { l: string; r?: string; c?: string }[] = [];
  const add = (l?: string | null, c?: string | null, r?: string | null) => { if (l) lines.push({ l, ...(r ? { r } : {}), ...(c ? { c } : {}) }); };
  const ds = (x: any) => x?.display_string ?? x?.display?.display_string ?? null;

  add(p.binding?.name);
  add(p.unique_equipped);
  if (p.inventory_type?.name && p.inventory_type?.type !== "NON_EQUIP") {
    lines.push({ l: p.inventory_type.name, ...(p.is_subclass_hidden ? {} : { r: p.item_subclass?.name ?? "" }) });
  } else if (p.item_subclass?.name && !p.is_subclass_hidden) add(p.item_subclass.name);
  if (p.weapon) {
    add(ds(p.weapon.damage), null, ds(p.weapon.attack_speed));
    add(ds(p.weapon.dps));
  }
  add(ds(p.armor), rgb(p.armor?.display?.color));
  add(p.shield_block?.display?.display_string ?? null);
  for (const st of p.stats ?? []) add(ds(st), st.is_equip_bonus ? "#1eff00" : rgb(st.display?.color));
  for (const r of p.resistances ?? []) add(ds(r));
  add(ds(p.durability));
  add(p.requirements?.playable_classes?.display_string ?? null);
  add(p.requirements?.level?.display_string ?? null);
  add(p.requirements?.skill?.display_string ?? null, "#ff2020");
  add(p.requirements?.reputation?.display_string ?? null);
  for (const sp of p.spells ?? []) add(sp.description, rgb(sp.display_color) ?? "#1eff00");
  if (p.set) {
    lines.push({ l: "" });
    add(p.set.display_string, "#ffd100");
    for (const it of p.set.items ?? []) add("  " + (it.item?.name ?? ""), it.is_equipped ? "#ffff98" : "#888");
    for (const ef of p.set.effects ?? []) add(ef.display_string, ef.is_active ? "#1eff00" : "#888");
  }
  if (p.description) add(`"${p.description}"`, "#ffd100");
  const sp = p.sell_price?.display_strings;
  if (sp) add(`${sp.header ?? "Precio de venta:"} ${sp.gold ?? 0} o ${sp.silver ?? 0} p ${sp.copper ?? 0} c`, "#ffffff");

  const data = { id, name: item.name ?? p.name ?? null, quality: item.quality?.type ?? null, level: p.level?.display_string ?? null, lines };
  tooltipCache.set(key, { at: Date.now(), data });
  return data;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const { name, surname, region: reg, itemId, sync, wowtbc, tooltip } = await req.json();
    const region = reg === "eu" ? "eu" : "us";

    if (sync) return json(await syncAll(region));

    // Búsqueda de un ítem por su ID (para las reservas suaves)
    if (itemId) {
      const id = parseInt(String(itemId), 10);
      if (!(id > 0)) return json({ error: "ID de ítem inválido." }, 400);
      const token = await getToken();
      const item = await getJson(`https://${region}.api.blizzard.com/data/wow/item/${id}?namespace=static-forever-${region}&locale=es_MX`, token);
      if (item._status) return json({ error: `Blizzard no encontró el ítem ${id} (${item._status}).`, status: item._status }, 200);
      // Ícono del ítem (no es grave si Blizzard no lo tiene)
      const media = await getJson(`https://${region}.api.blizzard.com/data/wow/media/item/${id}?namespace=static-forever-${region}`, token);
      const icon = Array.isArray(media.assets) ? (media.assets.find((x: any) => x.key === "icon") || {}).value ?? null : null;
      return json({ id, name: item.name ?? null, quality: item.quality?.type ?? null, inventory_type: item.inventory_type?.type ?? null, icon });
    }

    // Ficha del ítem para el tooltip de la web (como en el juego, en español)
    if (tooltip) return json(await itemTooltip(parseInt(String(tooltip), 10), region));

    // Listas BiS de Warcraft Forever publicadas en wowtbc.gg (por especialización)
    if (wowtbc) return json(await wowtbcList(String(wowtbc)));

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
