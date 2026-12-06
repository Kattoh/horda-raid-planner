import * as webpush from "jsr:@negrel/webpush@0.5.0";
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
// Todos los ítems vistos en wowtbc.gg (para el tooltip de ítems propios de Forever)
const wowtbcGear = new Map<number, any>();
let wowtbcIndexedAt = 0;
const WOWTBC_ALL = ["affliction-warlock", "arcane-mage", "arms-warrior", "assassination-rogue", "balance-druid", "beast-mastery-hunter",
  "combat-rogue", "demonology-warlock", "destruction-warlock", "discipline-priest", "elemental-shaman", "enhancement-shaman",
  "feral-dps-druid", "feral-tank-druid", "fire-mage", "frost-mage", "fury-warrior", "holy-paladin", "holy-priest",
  "marksmanship-hunter", "protection-paladin", "protection-warrior", "restoration-druid", "restoration-shaman",
  "retribution-paladin", "shadow-priest", "shockadin-paladin", "subtlety-rogue", "survival-hunter", "survival-melee-hunter"];
async function wowtbcFind(id: number) {
  if (wowtbcGear.has(id)) return wowtbcGear.get(id);
  if (Date.now() - wowtbcIndexedAt < 6 * 3600 * 1000) return null;   // ya se revisaron todas hace poco
  wowtbcIndexedAt = Date.now();
  const queue = WOWTBC_ALL.filter((sl) => !wowtbcCache.has(sl));
  await Promise.all([0, 1, 2, 3, 4, 5].map(async () => {
    while (queue.length) { const sl = queue.shift()!; try { await wowtbcList(sl); } catch (_) { /* siguiente */ } }
  }));
  return wowtbcGear.get(id) ?? null;
}

// Ficha armada con los datos de wowtbc.gg (en inglés allá; aquí se traduce lo principal)
const TT_SLOT: Record<string, string> = { head: "Cabeza", neck: "Cuello", shoulder: "Hombros", back: "Espalda", chest: "Pecho",
  wrist: "Muñecas", hands: "Manos", waist: "Cintura", legs: "Piernas", feet: "Pies", finger: "Dedo", trinket: "Abalorio",
  "main hand": "Mano principal", "off hand": "Mano secundaria", "one-hand": "Una mano", "two-hand": "Dos manos", ranged: "A distancia",
  thrown: "Arrojadiza", relic: "Reliquia" };
const TT_TYPE: Record<string, string> = { cloth: "Tela", leather: "Cuero", mail: "Malla", plate: "Placas", shield: "Escudo", axe: "Hacha",
  bow: "Arco", crossbow: "Ballesta", dagger: "Daga", "fist weapon": "Arma de puño", gun: "Arma de fuego", mace: "Maza", staff: "Bastón",
  sword: "Espada", thrown: "Arrojadiza", wand: "Varita", polearm: "Arma de asta" };
const TT_PRIMARY: Record<string, string> = { strength: "Fuerza", agility: "Agilidad", stamina: "Aguante", intellect: "Intelecto",
  spirit: "Espíritu", fire_resistance: "resistencia a Fuego", frost_resistance: "resistencia a Escarcha",
  nature_resistance: "resistencia a Naturaleza", shadow_resistance: "resistencia a Sombras", arcane_resistance: "resistencia a Arcano" };
const TT_SECONDARY: Record<string, (v: number) => string> = {
  hit: (v) => `Mejora tu probabilidad de acertar un ${v}%.`,
  crit: (v) => `Mejora tu probabilidad de conseguir un golpe crítico un ${v}%.`,
  attack_power: (v) => `+${v} p. de poder de ataque.`,
  ranged_attack_power: (v) => `+${v} p. de poder de ataque a distancia.`,
  spell_power: (v) => `Aumenta el daño y la sanación de hechizos hasta ${v} p.`,
  spell_damage: (v) => `Aumenta el daño de hechizos hasta ${v} p.`,
  spell_healing: (v) => `Aumenta la sanación de hechizos hasta ${v} p.`,
  mp5: (v) => `Restaura ${v} p. de maná cada 5 s.`,
  hp5: (v) => `Restaura ${v} p. de salud cada 5 s.`,
  defense: (v) => `Defensa aumentada +${v}.`,
  dodge: (v) => `Aumenta tu probabilidad de esquivar un ${v}%.`,
  parry: (v) => `Aumenta tu probabilidad de parar un ${v}%.`,
  block_rating: (v) => `Aumenta tu probabilidad de bloquear un ${v}%.`,
  block_value: (v) => `Aumenta el valor de bloqueo de tu escudo ${v} p.`,
  spell_penetration: (v) => `Reduce las resistencias mágicas de tus objetivos ${v} p.`,
  fire_damage: (v) => `Aumenta el daño de Fuego hasta ${v} p.`, frost_damage: (v) => `Aumenta el daño de Escarcha hasta ${v} p.`,
  shadow_damage: (v) => `Aumenta el daño de Sombras hasta ${v} p.`, nature_damage: (v) => `Aumenta el daño de Naturaleza hasta ${v} p.`,
  arcane_damage: (v) => `Aumenta el daño Arcano hasta ${v} p.`, holy_damage: (v) => `Aumenta el daño Sagrado hasta ${v} p.`,
};
function wowtbcTooltip(id: number, g: any) {
  const lines: { l: string; r?: string; c?: string }[] = [];
  const add = (l?: string | null, c?: string, r?: string) => { if (l) lines.push({ l, ...(r ? { r } : {}), ...(c ? { c } : {}) }); };
  add(g.bind === "bop" ? "Se liga al recogerlo" : g.bind === "boe" ? "Se liga al equiparlo" : null);
  if (g.unique || g.other_stats?.unique_equipped) add("Único");
  add(TT_SLOT[g.slot] ?? g.slot, undefined, TT_TYPE[g.type] ?? (g.type && g.type !== "None" ? g.type : undefined));
  const sp = g.special_stats ?? {};
  if (sp.weapon_damage) add(String(sp.weapon_damage).replace(/Damage/i, "p. de daño"), undefined, sp.weapon_speed ? `Velocidad ${Number(sp.weapon_speed).toFixed(2)}` : undefined);
  if (sp.weapon_dps) add(`(${sp.weapon_dps} p. de daño por segundo)`);
  if (sp.armor) add(`${sp.armor} p. de armadura`);
  if (sp.block) add(`${sp.block} bloqueo`);
  for (const [k, v] of Object.entries<any>(g.primary_stats ?? {})) add(`+${v} ${TT_PRIMARY[k] ?? k}`, k.endsWith("resistance") ? "rgb(0,255,0)" : undefined);
  for (const [k, v] of Object.entries<any>(g.secondary_stats ?? {})) {
    if (k === "crit_text") continue;
    const txt = typeof v === "string" ? v : (TT_SECONDARY[k] ? TT_SECONDARY[k](v) : `+${v} ${k.replace(/_/g, " ")}`);
    const pre = /^use/.test(k) ? "Uso: " : /^onhit/.test(k) ? "Probabilidad al acertar: " : "Equipar: ";
    add(/^(Equip|Use|Chance on hit)/i.test(txt) ? txt : pre + txt, "#1eff00");
  }
  const o = g.other_stats ?? {};
  if (o.classes) add(`Clases: ${o.classes}`);
  if (o.min_level) add(`Necesitas ser de nivel ${o.min_level}`);
  if (o.requirement) add(`Requiere ${o.requirement}`);
  if (g.set) add(`Conjunto: ${g.set}`, "#ffd100");
  if (g.source) add(`📍 ${g.source}${g.source_type && g.source_type !== g.source ? " · " + g.source_type : ""}`, "#9d9d9d");
  add("Datos de wowtbc.gg", "#6b6b8f");
  return { id, name: g.name, quality: g.rarity ? String(g.rarity).toUpperCase() : null, level: g.ilvl ? `Nivel de objeto ${g.ilvl}` : null, lines, source: "wowtbc" };
}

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
  info.forEach((g, gid) => wowtbcGear.set(gid, g));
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
//  Wowhead: guías BiS de WoW: Forever (una por especialización).
//  La página trae la guía en "markup" (tablas Rango | Ítem | Fuente) y
//  los datos de cada ítem (nombre, calidad, ícono y ranura). La ranura
//  sale del propio ítem, así no dependemos de cómo se llame cada sección.
//  Se guardan 6 horas en memoria.
// ---------------------------------------------------------------------
const wowheadCache = new Map<string, { at: number; data: unknown }>();
const WH_QUALITY = ["POOR", "COMMON", "UNCOMMON", "RARE", "EPIC", "LEGENDARY", "ARTIFACT", "HEIRLOOM"];
// slotbak de Wowhead → nuestras ranuras
const WH_SLOTS: Record<number, string[]> = {
  1: ["head"], 2: ["neck"], 3: ["shoulder"], 5: ["chest"], 20: ["chest"], 6: ["waist"], 7: ["legs"], 8: ["feet"],
  9: ["wrist"], 10: ["hands"], 11: ["finger1", "finger2"], 12: ["trinket1", "trinket2"], 16: ["back"],
  13: ["main", "off"], 21: ["main"], 17: ["main"], 22: ["off"], 14: ["off"], 23: ["off"],
  15: ["ranged"], 25: ["ranged"], 26: ["ranged"], 28: ["ranged"],
};
// Tipos de enlace de Wowhead → número de tipo en WH.Gatherer.addData
const WH_TYPES: Record<string, number> = { npc: 1, object: 2, item: 3, itemset: 4, quest: 5, spell: 6, zone: 7, faction: 8, skill: 15, currency: 17 };
const WH_RANK: [RegExp, string, number][] = [
  [/\bbis\b/i, "BiS", 0], [/great/i, "Muy bueno", 1], [/good/i, "Bueno", 2], [/okay|decent/i, "Aceptable", 3], [/option/i, "Opción", 3],
];
const WH_SLOT_WORDS = /^(head|neck|shoulders?|back|chest|wrists?|hands|waist|legs|feet|ring \d|trinket \d|main hand|off hand|ranged|two hand|helm & legs)$/i;

// Lee un string de JavaScript que empieza en h[i] (la comilla)
function readJsString(h: string, i: number): string {
  let j = i + 1;
  while (j < h.length && h[j] !== '"') j += h[j] === "\\" ? 2 : 1;
  return JSON.parse(h.slice(i, j + 1));
}
// Lee un objeto JSON que empieza en h[i] (la llave), respetando los strings
function readJsonObject(h: string, i: number): any {
  let depth = 0, j = i, inStr = false;
  for (; j < h.length; j++) {
    const ch = h[j];
    if (inStr) { if (ch === "\\") j++; else if (ch === '"') inStr = false; continue; }
    if (ch === '"') inStr = true;
    else if (ch === "{") depth++;
    else if (ch === "}" && --depth === 0) break;
  }
  return JSON.parse(h.slice(i, j + 1));
}

function parseWowhead(html: string, path: string) {
  // Datos de ítems, PNJ, misiones, etc.
  const db: Record<number, Record<string, any>> = {};
  const re = /WH\.Gatherer\.addData\((\d+),\s*\d+,\s*\{/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html))) {
    try { Object.assign((db[+m[1]] ??= {}), readJsonObject(html, m.index + m[0].length - 1)); } catch (_) { /* se ignora */ }
  }
  const start = html.indexOf('WH.markup.printHtml("[');
  if (start < 0) return { error: "No se pudo leer la guía de Wowhead." };
  const text = readJsString(html, start + "WH.markup.printHtml(".length);

  const nameOf = (type: string, id: string) => db[WH_TYPES[type]]?.[id]?.name_enus ?? null;
  const plain = (s: string) => s
    .replace(/\[(npc|object|item|itemset|quest|spell|zone|faction|skill|currency)=(\d+)[^\]]*\]/g, (_, t, id) => {
      const n = nameOf(t, id);
      return n ? (t === "quest" ? `Misión: ${n}` : n) : "";
    })
    .replace(/\[[^\]]*\]|\b(npc|quest|item|zone)=\d+\]?/g, " ")
    .replace(/\s+/g, " ").trim();

  // Fases = secciones [h2]; si la guía no tiene, una sola
  const parts: { label: string; body: string }[] = [];
  const h2 = /\[h2([^\]]*)\]([\s\S]*?)\[\/h2\]/g;
  let last = 0, label = "Actual";
  while ((m = h2.exec(text))) {
    parts.push({ label, body: text.slice(last, m.index) });
    const toc = /toc="([^"]*)"/.exec(m[1]);
    label = (toc ? toc[1] : m[2]).trim();
    last = h2.lastIndex;
  }
  parts.push({ label, body: text.slice(last) });
  // Lo que va antes de la primera fase (tabla resumen) se suma a esa fase
  if (parts.length > 1) { parts[1].body = parts[0].body + parts[1].body; parts.shift(); }

  const phaseName = (l: string) => {
    const ph = /phase\s*(\d+)/i.exec(l);
    if (ph) return `Fase ${ph[1]}`;
    if (/pre.?raid/i.test(l)) return "Pre-raid";
    return "Actual";
  };
  const phases: { key: string; label: string; slots: Record<string, any[]> }[] = [];
  for (const part of parts) {
    const slots: Record<string, any[]> = {};
    for (const tr of part.body.match(/\[tr\][\s\S]*?\[\/tr\]/g) ?? []) {
      const cells = [...tr.matchAll(/\[td[^\]]*\]([\s\S]*?)\[\/td\]/g)].map((c) => c[1]);
      const ic = cells.findIndex((c) => /\[item=\d+/.test(c));
      if (ic < 1) continue;
      const rankTxt = plain(cells.slice(0, ic).join(" "));
      const rk = WH_SLOT_WORDS.test(rankTxt) ? WH_RANK[0] : WH_RANK.find(([r]) => r.test(rankTxt));
      const rank = rk ? rk[1] : (rankTxt || "Opción");
      const order = rk ? rk[2] : 3;
      const source = plain(cells.slice(ic + 1).join(" · ").replace(/\s+or\s+/g, " o ")) || null;
      for (const im of cells[ic].matchAll(/\[item=(\d+)/g)) {
        const id = +im[1];
        const it = db[3]?.[id];
        const ours = it ? WH_SLOTS[it.jsonequip?.slotbak] : null;
        if (!ours) continue;
        for (const s of ours) {
          const list = (slots[s] ??= []);
          if (list.some((x) => x.id === id)) continue;
          list.push({ id, name: it.name_enus, bis: order === 0, rank, order, quality: WH_QUALITY[it.quality] ?? null, th: it.jsonequip?.slotbak === 17,
            source, icon: it.icon ? `https://wow.zamimg.com/images/wow/icons/medium/${String(it.icon).toLowerCase()}.jpg` : null });
        }
      }
    }
    if (!Object.keys(slots).length) continue;
    for (const s of Object.keys(slots)) slots[s].sort((a, b) => a.order - b.order);
    const key = phaseName(part.label);
    const prev = phases.find((p) => p.key === key);
    if (prev) for (const [s, l] of Object.entries(slots)) prev.slots[s] = [...(prev.slots[s] ?? []), ...l.filter((x) => !(prev.slots[s] ?? []).some((y) => y.id === x.id))];
    else phases.push({ key, label: key, slots });
  }
  if (!phases.length) return { error: "La guía de Wowhead no trae tablas de ítems." };
  // Una sección sin fase (resumen) se suma a la primera fase con nombre
  const gen = phases.findIndex((p) => p.key === "Actual");
  if (gen >= 0 && phases.length > 1) {
    const [g] = phases.splice(gen, 1);
    const t = phases[0];
    for (const [s, l] of Object.entries(g.slots)) {
      const rest = (t.slots[s] ?? []).filter((x) => !l.some((y) => y.id === x.id));
      t.slots[s] = [...l, ...rest].sort((a, b) => a.order - b.order);
    }
  }
  return { spec: path, phases };
}

async function wowheadList(path: string) {
  if (!/^[a-z]+\/[a-z-]+\/bis-gear(-tank|-dps)?$/.test(path)) return { error: "Especialización no válida." };
  const hit = wowheadCache.get(path);
  if (hit && Date.now() - hit.at < 6 * 3600 * 1000) return hit.data;
  const r = await fetch(`https://www.wowhead.com/forever/guide/classes/${path}`, { headers: { "User-Agent": "Mozilla/5.0 (RaidPlanner)" } });
  if (!r.ok) return { error: `Wowhead no respondió (${r.status}). Inténtalo más tarde.` };
  const data = parseWowhead(await r.text(), path);
  if (!("error" in data)) wowheadCache.set(path, { at: Date.now(), data });
  return data;
}

// ---------------------------------------------------------------------
//  Nombres de ítems en español e inglés (Blizzard). Para mostrar los
//  ítems en el idioma que prefiera cada jugador. Se guardan en memoria.
// ---------------------------------------------------------------------
const nameCache = new Map<number, { es: string | null; en: string | null }>();
const pickNames = (n: any) => (typeof n === "object" && n
  ? { es: n.es_MX ?? n.es_ES ?? null, en: n.en_US ?? n.en_GB ?? null }
  : { es: null, en: null });

async function itemNames(list: unknown[], region: string) {
  const ids = [...new Set(list.map((x) => parseInt(String(x), 10)).filter((x) => x > 0))].slice(0, 400);
  const missing = ids.filter((id) => !nameCache.has(id));
  if (missing.length) {
    const token = await getToken();
    for (let i = 0; i < missing.length; i += 100) {
      const chunk = missing.slice(i, i + 100);
      const r = await getJson(`https://${region}.api.blizzard.com/data/wow/search/item?namespace=static-forever-${region}&id=${chunk.join("||")}&_pageSize=100&orderby=id`, token);
      if (Array.isArray(r.results)) {
        for (const x of r.results) if (x.data?.id) nameCache.set(x.data.id, pickNames(x.data.name));
      } else {
        // Si la búsqueda falla, ítem por ítem (sin "locale" Blizzard trae todos los idiomas)
        const queue = [...chunk];
        await Promise.all([0, 1, 2, 3, 4, 5].map(async () => {
          while (queue.length) {
            const id = queue.shift()!;
            const it = await getJson(`https://${region}.api.blizzard.com/data/wow/item/${id}?namespace=static-forever-${region}`, token);
            if (!it._status) nameCache.set(id, pickNames(it.name));
          }
        }));
      }
      // Los que Blizzard no tiene (propios de Forever): sin traducción
      for (const id of chunk) if (!nameCache.has(id)) nameCache.set(id, { es: null, en: wowtbcGear.get(id)?.name ?? null });
    }
  }
  return { names: Object.fromEntries(ids.map((id) => [id, nameCache.get(id)])) };
}

// ---------------------------------------------------------------------
//  Avisos al celular (Web Push). Las claves VAPID se crean solas la
//  primera vez y se guardan en la tabla privada push_config (solo esta
//  función puede leerla). La base de datos deja los avisos en la cola
//  push_outbox; aquí se envían a cada dispositivo suscrito (push_subs).
// ---------------------------------------------------------------------
function restHeaders() {
  const url = Deno.env.get("SUPABASE_URL");
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !key) throw new Error("Faltan SUPABASE_URL o SUPABASE_SERVICE_ROLE_KEY");
  return { url, h: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json" } };
}
async function rest(path: string, init: RequestInit = {}) {
  const { url, h } = restHeaders();
  const r = await fetch(`${url}/rest/v1/${path}`, { ...init, headers: { ...h, ...(init.headers ?? {}) } });
  if (!r.ok) throw new Error(`Base de datos (${r.status}): ${(await r.text()).slice(0, 200)}`);
  const t = await r.text();
  return t ? JSON.parse(t) : null;
}

// ---------------------------------------------------------------------
//  Lista de miembros de la hermandad (API de Blizzard). Usa la hermandad
//  que más se repite entre los personajes vinculados al Armory y sigue el
//  enlace que Blizzard da en el perfil de uno de ellos. Se guarda 10 min.
// ---------------------------------------------------------------------
const CLASS_IDS: Record<number, string> = { 1: "Guerrero", 2: "Paladín", 3: "Cazador", 4: "Pícaro", 5: "Sacerdote", 7: "Chamán", 8: "Mago", 9: "Brujo", 11: "Druida" };
const RACE_IDS: Record<number, string> = { 1: "Humano", 2: "Orco", 3: "Enano", 4: "Elfo de la noche", 5: "No-muerto", 6: "Tauren", 7: "Gnomo", 8: "Trol" };
let rosterCache: { at: number; data: unknown } | null = null;
// Última conexión de cada miembro (viene en la ficha de cada personaje)
async function addLastLogin(members: any[], region: string, token: string) {
  const qs = `?namespace=profile-forever-${region}&locale=es_MX`;
  const queue = members.filter((m) => m.name && m.surname);
  await Promise.all(Array.from({ length: 8 }, async () => {
    while (queue.length) {
      const m = queue.shift();
      const slug = encodeURIComponent(`${m.name}-${m.surname}`.toLowerCase());
      const p = await getJson(`https://${region}.api.blizzard.com/profile/wow/character/${slug}${qs}`, token).catch(() => ({ _status: 0 }));
      m.last_login = p._status ? null : (p.last_login_timestamp ?? null);
      if (!p._status && p.level) m.level = p.level;
    }
  }));
}
async function guildRoster(region: string, probe: boolean) {
  if (!probe && rosterCache && Date.now() - rosterCache.at < 15 * 60 * 1000) return rosterCache.data;
  const chars: any[] = (await rest("characters?select=name,surname,guild&guild=not.is.null&surname=not.is.null&limit=500")) ?? [];
  if (!chars.length) return { error: "Ningún personaje vinculado al Armory tiene hermandad todavía." };
  const count: Record<string, number> = {};
  chars.forEach((c) => { count[c.guild] = (count[c.guild] ?? 0) + 1; });
  const guildName = Object.entries(count).sort((a, b) => b[1] - a[1])[0][0];
  const token = await getToken();
  const qs = `?namespace=profile-forever-${region}&locale=es_MX`;
  const tried: unknown[] = [];
  for (const c of chars.filter((x) => x.guild === guildName).slice(0, 3)) {
    const slug = encodeURIComponent(`${c.name}-${c.surname}`.toLowerCase());
    const p = await getJson(`https://${region}.api.blizzard.com/profile/wow/character/${slug}${qs}`, token);
    if (p._status) { tried.push({ status: p._status }); continue; }
    const href: string | undefined = p.guild?.key?.href;
    if (!href) { tried.push({ guild: p.guild ?? null }); continue; }
    const u = new URL(href);
    u.pathname = u.pathname.replace(/\/$/, "") + "/roster";
    u.searchParams.set("locale", "es_MX");
    const r = await getJson(u.toString(), token);
    if (r._status) { tried.push({ roster: u.pathname + u.search, status: r._status }); continue; }
    const members = (r.members ?? []).map((m: any) => {
      const ch = m.character ?? {};
      return {
        name: ch.name ?? null,
        surname: ch.surname ?? null,
        level: ch.level ?? null,
        class: CLASS_IDS[ch.playable_class?.id] ?? nm(ch.playable_class),
        race: RACE_IDS[ch.playable_race?.id] ?? nm(ch.playable_race),
        rank: m.rank ?? null,
      };
    });
    if (probe) {
      const few = members.slice(0, 5);
      await addLastLogin(few, region, token);
      const s0 = few[0] ? await getJson(`https://${region}.api.blizzard.com/profile/wow/character/${encodeURIComponent(`${few[0].name}-${few[0].surname}`.toLowerCase())}${qs}`, token) : {};
      return { guild: nm(r.guild) ?? guildName, count: members.length, members: few, profile_keys: Object.keys(s0), roster_path: u.pathname + u.search };
    }
    await addLastLogin(members, region, token);
    const data = { guild: nm(r.guild) ?? guildName, count: members.length, members, fetched_at: new Date().toISOString() };
    rosterCache = { at: Date.now(), data };
    return data;
  }
  return { error: "Blizzard no entregó la lista de la hermandad.", guild: guildName, tried };
}

let vapidCache: { keys: CryptoKeyPair; publicKey: string } | null = null;
async function getVapid() {
  if (vapidCache) return vapidCache;
  let row = (await rest("push_config?id=eq.1&select=*"))?.[0];
  if (!row) {
    const pair = await webpush.generateVapidKeys({ extractable: true });
    const exported = await webpush.exportVapidKeys(pair);
    const publicKey = await webpush.exportApplicationServerKey(pair);
    // Si otra llamada la creó al mismo tiempo, se queda la primera
    await rest("push_config?on_conflict=id", {
      method: "POST", headers: { Prefer: "resolution=ignore-duplicates" },
      body: JSON.stringify({ id: 1, public_key: publicKey, public_jwk: exported.publicKey, private_jwk: exported.privateKey }),
    });
    row = (await rest("push_config?id=eq.1&select=*"))[0];
  }
  const keys = await webpush.importVapidKeys({ publicKey: row.public_jwk, privateKey: row.private_jwk });
  vapidCache = { keys, publicKey: row.public_key };
  return vapidCache;
}

const PUSH_PREF: Record<string, string | null> = { new: "want_new", remind: "want_remind", wait: "want_wait", test: null, leader: null, personal: null };

async function pushFlush() {
  // Toma los avisos pendientes (marcarlos primero evita mandarlos dos veces)
  const now = new Date().toISOString();
  // Las raids nuevas esperan 1 minuto, por si llegan varias juntas (raids repetidas)
  const young = new Date(Date.now() - 60 * 1000).toISOString();
  const rows: any[] = await rest(`push_outbox?sent_at=is.null&or=${encodeURIComponent(`(kind.neq.new,created_at.lt."${young}")`)}&select=*`, {
    method: "PATCH", headers: { Prefer: "return=representation" }, body: JSON.stringify({ sent_at: now }),
  }) ?? [];
  if (!rows.length) return { sent: 0, messages: 0 };
  const fresh = rows.filter((x) => Date.now() - new Date(x.created_at).getTime() < 6 * 3600 * 1000);   // los muy viejos ya no sirven
  if (!fresh.length) return { sent: 0, messages: 0 };
  const subs: any[] = await rest("push_subs?select=*") ?? [];
  const { keys } = await getVapid();
  const site = (await rest("clan_settings?key=eq.site_url&select=value"))?.[0]?.value || "https://horda-de-aventura.netlify.app";
  const server = await webpush.ApplicationServer.new({ contactInformation: site, vapidKeys: keys });

  const jobs: { row: any; sub: any }[] = [];
  for (const row of fresh) {
    const pref = PUSH_PREF[row.kind];
    for (const sub of subs) {
      if (row.user_id ? sub.user_id !== row.user_id : sub.user_id === row.exclude_user) continue;
      if (pref && sub[pref] === false) continue;
      jobs.push({ row, sub });
    }
  }
  const counts: Record<number, number> = {};
  const gone: string[] = [];
  const okSubs = new Set<string>();
  let errors = 0;
  await Promise.all([0, 1, 2, 3, 4, 5].map(async () => {
    while (jobs.length) {
      const { row, sub } = jobs.shift()!;
      const many = row.kind === "new" && row.extra > 0;
      const payload = JSON.stringify({
        title: many ? `📅 ${row.extra + 1} raids nuevas: ${String(row.title).replace(/^📅 Nueva raid: /, "")}` : row.title,
        body: many ? "La primera es el {at}. ¡Inscríbete!" : row.body,
        url: many ? "./#/calendario" : (row.url || "./"), tag: row.tag || `rp-${row.id}`, at: row.at ?? null,
      });
      try {
        await server.subscribe({ endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } })
          .pushTextMessage(payload, { ttl: row.kind === "remind" ? 3600 : 86400, urgency: webpush.Urgency.High });
        counts[row.id] = (counts[row.id] ?? 0) + 1;
        okSubs.add(sub.endpoint);
      } catch (e: any) {
        const st = e?.response?.status;
        if (st === 404 || st === 410) gone.push(sub.endpoint);   // el dispositivo ya no existe
        else { errors++; console.warn("push", st, String(e)); }
      }
    }
  }));
  for (const ep of new Set(gone)) await rest(`push_subs?endpoint=eq.${encodeURIComponent(ep)}`, { method: "DELETE" });
  for (const ep of okSubs) await rest(`push_subs?endpoint=eq.${encodeURIComponent(ep)}`, { method: "PATCH", body: JSON.stringify({ last_ok_at: now }) });
  for (const row of fresh) await rest(`push_outbox?id=eq.${row.id}`, { method: "PATCH", body: JSON.stringify({ sent_count: counts[row.id] ?? 0 }) });
  return { messages: fresh.length, sent: Object.values(counts).reduce((a, b) => a + b, 0), removed: new Set(gone).size, errors };
}

// ---------------------------------------------------------------------
//  Calendario que se sincroniza: un enlace .ics personal que Google
//  Calendar, el iPhone u Outlook revisan solos cada cierto tiempo.
//  Netlify lo publica en /cal/<token>.ics y lo reenvía aquí (GET).
// ---------------------------------------------------------------------
const icsEsc = (t: string) => String(t ?? "").replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
const icsDate = (d: Date) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
// Las líneas de más de 75 bytes se parten (regla del formato iCalendar)
function icsFold(line: string) {
  const bytes = new TextEncoder().encode(line);
  if (bytes.length <= 75) return line;
  const out: string[] = [];
  let cur = "", len = 0;
  for (const ch of line) {
    const n = new TextEncoder().encode(ch).length;
    if (len + n > (out.length ? 74 : 75)) { out.push(cur); cur = ""; len = 0; }
    cur += ch; len += n;
  }
  out.push(cur);
  return out.join("\r\n ");
}
const ICS_ANSWER: Record<string, string> = { voy: "✅ ", tal_vez: "🤔 ", no_puedo: "❌ " };
const ICS_LABEL: Record<string, string> = { voy: "Voy", tal_vez: "Tal vez", no_puedo: "No puedo" };

async function icsFeed(rawToken: string) {
  const token = rawToken.replace(/\.ics$/i, "");
  const plain = (body: string, status = 200) => new Response(body, { status, headers: { ...cors, "Content-Type": "text/plain; charset=utf-8" } });
  if (!/^[a-f0-9]{16,40}$/.test(token)) return plain("Enlace de calendario no válido.", 404);
  const tk = (await rest(`cal_tokens?token=eq.${token}&select=user_id`))?.[0];
  if (!tk) return plain("Este enlace de calendario ya no existe. Genera uno nuevo en el Raid Planner (Calendario).", 404);
  const from = new Date(Date.now() - 45 * 86400000).toISOString();
  const to = new Date(Date.now() + 180 * 86400000).toISOString();
  const raids: any[] = await rest(`raids?starts_at=gte.${encodeURIComponent(from)}&starts_at=lte.${encodeURIComponent(to)}&select=id,title,instance,starts_at,duration_min,status,notes&order=starts_at`) ?? [];
  const mine: any[] = await rest(`signups?user_id=eq.${tk.user_id}&select=raid_id,status`) ?? [];
  const ans = Object.fromEntries(mine.map((x) => [x.raid_id, x.status]));
  const site = ((await rest("clan_settings?key=eq.site_url&select=value"))?.[0]?.value || "https://horda-de-aventura.netlify.app").replace(/\/$/, "");
  const clan = ((await rest("clan_settings?key=eq.clan_name&select=value"))?.[0]?.value) || "Horda de aventura";
  const now = icsDate(new Date());
  const lines = [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Raid Planner//ES", "CALSCALE:GREGORIAN", "METHOD:PUBLISH",
    `X-WR-CALNAME:${icsEsc("Raids · " + clan)}`, "X-WR-TIMEZONE:UTC",
    "REFRESH-INTERVAL;VALUE=DURATION:PT1H", "X-PUBLISHED-TTL:PT1H",
  ];
  for (const r of raids) {
    const a = ans[r.id];
    const start = new Date(r.starts_at);
    const end = new Date(start.getTime() + (r.duration_min || 180) * 60000);
    const desc = [
      a ? `Tu respuesta: ${ICS_LABEL[a]}` : "Todavía no respondes si vas.",
      r.instance ? `Instancia: ${r.instance}` : "",
      r.notes ? `Notas: ${r.notes}` : "",
      `Inscríbete o cambia tu respuesta: ${site}/#/raid/${r.id}`,
    ].filter(Boolean).join("\n");
    lines.push("BEGIN:VEVENT", `UID:raid-${r.id}@raidplanner`, `DTSTAMP:${now}`,
      `DTSTART:${icsDate(start)}`, `DTEND:${icsDate(end)}`,
      `SUMMARY:${icsEsc((r.status === "cancelada" ? "❌ CANCELADA: " : (ICS_ANSWER[a] ?? "")) + r.title)}`,
      `DESCRIPTION:${icsEsc(desc)}`, `URL:${site}/#/raid/${r.id}`,
      r.instance ? `LOCATION:${icsEsc("WoW Forever – " + r.instance)}` : "LOCATION:WoW Forever",
      `STATUS:${r.status === "cancelada" ? "CANCELLED" : "CONFIRMED"}`,
      ...(r.status === "programada" && a === "voy" ? ["BEGIN:VALARM", "ACTION:DISPLAY", `DESCRIPTION:${icsEsc(r.title)}`, "TRIGGER:-PT30M", "END:VALARM"] : []),
      "END:VEVENT");
  }
  lines.push("END:VCALENDAR");
  return new Response(lines.map(icsFold).join("\r\n") + "\r\n", {
    headers: { ...cors, "Content-Type": "text/calendar; charset=utf-8", "Cache-Control": "public, max-age=900",
      "Content-Disposition": 'inline; filename="raids.ics"' },
  });
}

// ---------------------------------------------------------------------
//  Diario de mazmorras de Blizzard: los jefes de cada raid (en español e
//  inglés) y qué ítems suelta cada uno. Sirve para marcar solos los jefes
//  derrotados al cargar el botín. Se guarda 12 horas en memoria.
// ---------------------------------------------------------------------
let journalCache: { at: number; data: unknown } | null = null;
async function journalRaids(region: string) {
  if (journalCache && Date.now() - journalCache.at < 12 * 3600 * 1000) return journalCache.data;
  const token = await getToken();
  const ns = `namespace=static-forever-${region}`;
  const base = `https://${region}.api.blizzard.com/data/wow`;
  const idx = await getJson(`${base}/journal-instance/index?${ns}`, token);
  if (idx._status) return { error: `Blizzard no tiene el diario de mazmorras de Forever (${idx._status}).`, status: idx._status };
  const all: any[] = idx.instances ?? [];
  const pool = async <T, R>(items: T[], n: number, fn: (x: T) => Promise<R>) => {
    const out: R[] = []; const q = items.map((x, i) => [x, i] as const);
    await Promise.all(Array.from({ length: n }, async () => { while (q.length) { const [x, i] = q.shift()!; out[i] = await fn(x); } }));
    return out;
  };
  const insts = await pool(all, 6, (x: any) => getJson(`${base}/journal-instance/${x.id}?${ns}`, token));
  const raids = insts.filter((x: any) => !x._status && x.category?.type === "RAID");
  const data = {
    total_instances: all.length,
    raids: await pool(raids, 3, async (r: any) => ({
      id: r.id, name: pickNames(r.name),
      encounters: await pool(r.encounters ?? [], 4, async (e: any) => {
        const enc = await getJson(`${base}/journal-encounter/${e.id}?${ns}`, token);
        return { id: e.id, name: pickNames(enc._status ? e.name : enc.name),
          items: enc._status ? [] : (enc.items ?? []).map((it: any) => it.item?.id).filter(Boolean) };
      }),
    })),
  };
  journalCache = { at: Date.now(), data };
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
  if (item._status) {
    // Ítems propios de Warcraft Forever: se arma la ficha con los datos de wowtbc.gg
    const g = item._status === 404 ? await wowtbcFind(id) : null;
    const data = g ? wowtbcTooltip(id, g) : { id, error: "No hay ficha disponible para este ítem.", status: item._status };
    if (g || item._status === 404) tooltipCache.set(key, { at: Date.now(), data });
    return data;
  }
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
  // Calendario .ics (lo piden Google Calendar, el iPhone, Outlook…)
  if (req.method === "GET") {
    const ics = new URL(req.url).searchParams.get("ics");
    if (ics) {
      try { return await icsFeed(ics); } catch (e) {
        return new Response("No se pudo armar el calendario: " + String(e), { status: 500, headers: cors });
      }
    }
  }
  try {
    const { name, surname, region: reg, itemId, sync, wowtbc, wowhead, tooltip, names, push_key, push_flush, journal, roster } = await req.json();
    const region = reg === "eu" ? "eu" : "us";

    if (sync) return json(await syncAll(region));

    // Miembros de la hermandad según Blizzard ("probe" devuelve una muestra para diagnóstico)
    if (roster) return json(await guildRoster(region, roster === "probe"));

    // Avisos al celular: clave pública para suscribirse, y envío de la cola
    if (push_key) return json({ key: (await getVapid()).publicKey });
    if (push_flush) return json(await pushFlush());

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

    // Jefes de cada raid y qué ítems sueltan (diario de mazmorras de Blizzard)
    if (journal) return json(await journalRaids(region));

    // Nombres de varios ítems en español e inglés
    if (Array.isArray(names)) return json(await itemNames(names, region));

    // Listas BiS de Warcraft Forever publicadas en wowtbc.gg (por especialización)
    if (wowtbc) return json(await wowtbcList(String(wowtbc)));

    // Guías BiS de WoW: Forever en Wowhead (por especialización)
    if (wowhead) return json(await wowheadList(String(wowhead)));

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
