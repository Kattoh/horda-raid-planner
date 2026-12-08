// =====================================================================
//  Raid Planner del clan — app.js (Fase 2: login, menú, perfil y personajes)
//  No hace falta editar este archivo: la configuración está en config.js
// =====================================================================
(() => {
  'use strict';

  const CFG = window.RAID_CONFIG || {};
  const DEMO = !CFG.SUPABASE_URL || !CFG.SUPABASE_ANON_KEY;

  // ---------------------------------------------------------------
  //  Datos fijos del juego
  // ---------------------------------------------------------------
  const CLASSES = {
    'Guerrero':  { color: '#C79C6E', specs: { 'Armas': 'dps', 'Furia': 'dps', 'Protección': 'tanque' } },
    'Paladín':   { color: '#F58CBA', specs: { 'Sagrado': 'sanador', 'Protección': 'tanque', 'Reprensión': 'dps' } },
    'Cazador':   { color: '#ABD473', specs: { 'Bestias': 'dps', 'Puntería': 'dps', 'Supervivencia': 'dps' } },
    'Pícaro':    { color: '#FFF569', specs: { 'Asesinato': 'dps', 'Combate': 'dps', 'Sutileza': 'dps' } },
    'Sacerdote': { color: '#FFFFFF', specs: { 'Disciplina': 'sanador', 'Sagrado': 'sanador', 'Sombra': 'dps' } },
    'Chamán':    { color: '#0070DE', specs: { 'Elemental': 'dps', 'Mejora': 'dps', 'Restauración': 'sanador' } },
    'Mago':      { color: '#69CCF0', specs: { 'Arcano': 'dps', 'Fuego': 'dps', 'Escarcha': 'dps' } },
    'Brujo':     { color: '#9482C9', specs: { 'Aflicción': 'dps', 'Demonología': 'dps', 'Destrucción': 'dps' } },
    'Druida':    { color: '#FF7D0A', specs: { 'Equilibrio': 'dps', 'Feral (tanque)': 'tanque', 'Feral (DPS)': 'dps', 'Restauración': 'sanador' } },
  };
  const ROLES = {
    tanque:  { label: 'Tanque',  icon: '🛡️' },
    sanador: { label: 'Sanador', icon: '💚' },
    dps:     { label: 'DPS',     icon: '⚔️' },
  };
  const USER_ROLES = { jugador: 'Jugador', lider: 'Raid líder', admin: 'Admin' };
  const PROFESSIONS = ['Alquimia', 'Herrería', 'Encantamiento', 'Ingeniería', 'Herboristería', 'Peletería',
    'Minería', 'Desuello', 'Sastrería', 'Cocina', 'Primeros auxilios', 'Pesca'];
  // Raids de WoW Forever (tamaño fijo, según Blizzard). Para agregar las de 2027, suma una línea aquí.
  const FOREVER_RAIDS = [
    { id: 'tumulo', name: 'Las Cavernas del Túmulo', en: 'Barrow Deeps',  size: 10, icon: '🪦' },
    { id: 'hyjal',  name: 'Cima Hyjal',              en: 'Hyjal Summit',  size: 20, icon: '🌳' },
    { id: 'ony',    name: 'Guarida de Onyxia',       en: "Onyxia's Lair", size: 40, icon: '🐉', attune: 'ony' },
  ];
  // Jefes de cada raid. Blizzard aún no publica los nombres (abren el 9 de dic.):
  // el admin los escribe en Ajustes; mientras tanto se usan "Jefe 1, Jefe 2…".
  const numbered = (n) => Array.from({ length: n }, (_, i) => `Jefe ${i + 1}`);
  const DEFAULT_BOSSES = { tumulo: numbered(8), hyjal: numbered(13), ony: ['Onyxia'] };
  const customBosses = (raidId) => {
    try {
      const b = JSON.parse((S.settings && S.settings.bosses) || '{}')[raidId];
      if (Array.isArray(b) && b.length) return b;
    } catch (_) { /* ajuste mal escrito: se usan los de siempre */ }
    return null;
  };
  // Nombres: los que escribió el admin; si no, los del diario de Blizzard; si no, "Jefe 1, Jefe 2…"
  const bossesOf = (raidId) => {
    const custom = customBosses(raidId);
    if (custom) return custom;
    const j = journalFor(raidId);
    if (j && j.encounters.length) return j.encounters.map((e) => (e.name && (e.name.es || e.name.en)) || `Jefe ${e.id}`);
    return DEFAULT_BOSSES[raidId] || [];
  };

  // ---------- Diario de mazmorras de Blizzard (qué jefe suelta cada ítem) ----------
  const JOURNAL_KEY = 'raidplanner_journal_v1';
  let journalData = null;
  try {
    const c = JSON.parse(localStorage.getItem(JOURNAL_KEY) || 'null');
    if (c && Date.now() - c.at < 86400000) journalData = c.data;
  } catch (_) { /* sin almacenamiento */ }
  async function loadJournal(force = false) {
    if (journalData && !force) return journalData;
    try {
      const data = await api.journal();
      if (data && Array.isArray(data.raids)) {
        journalData = data;
        try { localStorage.setItem(JOURNAL_KEY, JSON.stringify({ at: Date.now(), data })); } catch (_) { /* sin almacenamiento */ }
      }
    } catch (_) { /* sin diario: se usan los nombres de Ajustes */ }
    return journalData;
  }
  function journalFor(raidId) {
    const fr = FOREVER_RAIDS.find((x) => x.id === raidId);
    if (!fr || !journalData) return null;
    const names = [norm(fr.name), norm(fr.en)];
    return journalData.raids.find((r) => r.name && (names.includes(norm(r.name.es || '')) || names.includes(norm(r.name.en || '')))) || null;
  }
  // Jefe que suelta un ítem, con el nombre que usa la web para esa raid
  function bossForItem(raidId, itemId) {
    const j = journalFor(raidId);
    if (!j) return null;
    const i = j.encounters.findIndex((e) => e.items.includes(itemId));
    if (i < 0) return null;
    const names = bossesOf(raidId), e = j.encounters[i];
    const byName = names.find((n) => [norm(e.name.es || ''), norm(e.name.en || '')].includes(norm(n)));
    if (byName) return byName;
    return names.length === j.encounters.length ? names[i] : null;   // nombres propios del admin, en el mismo orden
  }
  // Al cargar botín de una raid: marca solos los jefes que soltaron esos ítems
  async function autoMarkBosses(raidId, itemIds) {
    if (!isLeader()) return [];
    const r = await api.getRaid(raidId);
    const fr = r && raidByName(r.instance);
    if (!fr) return [];
    await loadJournal();
    const killed = new Set((await api.listBossKills(raidId)).map((k) => k.boss));
    const found = [...new Set(itemIds.map((id) => bossForItem(fr.id, id)).filter(Boolean))].filter((b) => !killed.has(b));
    for (const b of found) await api.setBossKill(raidId, fr.id, b, true);
    if (found.length) toast(`☠️ Jefes marcados solos por el botín: ${found.join(', ')}`, 'ok');
    return found;
  }
  // Reinicio semanal de las raids (servidores de América: martes 15:00 UTC)
  const lastReset = (now = new Date()) => {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 15));
    d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() - 2 + 7) % 7));
    if (d > now) d.setUTCDate(d.getUTCDate() - 7);
    return d;
  };
  const raidByName = (name) => FOREVER_RAIDS.find((x) => norm(x.name) === norm(name) || norm(x.en) === norm(name)) || null;
  // Lista sugerida de instancias (se puede escribir cualquier otra)
  const INSTANCES = FOREVER_RAIDS.map((x) => x.name);
  const RAID_STATUS = {
    programada: { label: 'Programada', icon: '📅' },
    completada: { label: 'Completada', icon: '✅' },
    cancelada:  { label: 'Cancelada',  icon: '❌' },
  };
  const SIGNUP_STATUS = {
    voy:      { label: 'Voy',       icon: '✅' },
    tal_vez:  { label: 'Tal vez',   icon: '🤔' },
    no_puedo: { label: 'No puedo',  icon: '❌' },
  };
  // Para traducir lo que responde el Armory (en español o en inglés) a nuestras listas
  const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
  const ARMORY_ALIASES = {
    warrior: 'guerrero', paladin: 'paladin', hunter: 'cazador', rogue: 'picaro', priest: 'sacerdote',
    shaman: 'chaman', mage: 'mago', warlock: 'brujo', druid: 'druida',
    arms: 'armas', fury: 'furia', protection: 'proteccion', holy: 'sagrado', retribution: 'reprension',
    'beast mastery': 'bestias', 'dominio de bestias': 'bestias', marksmanship: 'punteria', survival: 'supervivencia',
    assassination: 'asesinato', combat: 'combate', outlaw: 'combate', forajido: 'combate', subtlety: 'sutileza',
    discipline: 'disciplina', shadow: 'sombra', enhancement: 'mejora', restoration: 'restauracion',
    arcane: 'arcano', fire: 'fuego', frost: 'escarcha', affliction: 'afliccion', demonology: 'demonologia',
    destruction: 'destruccion', balance: 'equilibrio', feral: 'feral (dps)', 'feral combat': 'feral (dps)', guardian: 'feral (tanque)',
    alchemy: 'alquimia', blacksmithing: 'herreria', enchanting: 'encantamiento', engineering: 'ingenieria',
    herbalism: 'herboristeria', leatherworking: 'peleteria', mining: 'mineria', skinning: 'desuello',
    tailoring: 'sastreria', cooking: 'cocina', 'first aid': 'primeros auxilios', fishing: 'pesca',
  };
  function matchOption(value, options) {
    if (!value) return null;
    const v = ARMORY_ALIASES[norm(value)] || norm(value);
    return options.find((o) => norm(o) === v) || options.find((o) => norm(o).startsWith(v) || v.startsWith(norm(o))) || null;
  }

  // Requisitos por personaje (si en WoW Forever cambian, se editan aquí)
  // En WoW Forever solo Onyxia pide sintonía (Cavernas del Túmulo y Cima Hyjal no piden nada)
  const REQ_ATTUNE = [
    { id: 'ony',  short: 'Ony',  label: 'Amuleto de Llamadragón (Onyxia)',    instance: 'onyxia' },
  ];
  const REQ_KEYS = [
    { id: 'aqual',  short: 'Agua', label: 'Quintaesencia acuática (invocar a Domo)' },
    { id: 'ubrs',   short: 'UBRS', label: 'Sello de Ascensión (Cumbre de Roca Negra)' },
    { id: 'scholo', short: 'Scholo', label: 'Llave esqueleto (Scholomance)' },
    { id: 'dm',     short: 'DM',   label: 'Llave de la luna creciente (La Masacre)' },
  ];
  const REQ_RESIST = [
    { id: 'fuego', label: 'Fuego', icon: '🔥' }, { id: 'naturaleza', label: 'Naturaleza', icon: '🌿' },
    { id: 'escarcha', label: 'Escarcha', icon: '❄️' }, { id: 'sombra', label: 'Sombra', icon: '🌑' },
    { id: 'arcano', label: 'Arcano', icon: '✨' },
  ];
  const reqOf = (c) => {
    const r = (c && c.requirements) || {};
    return { attune: r.attune || [], keys: r.keys || [], resist: r.resist || {} };
  };
  const attuneForInstance = (inst) => REQ_ATTUNE.find((a) => inst && norm(inst).includes(a.instance)) || null;

  // Asistencia y puntos (la fórmula real está en la vista player_stats de schema.sql)
  const ATT_STATUS = {
    presente:    { label: 'Presente',    icon: '✅', pts: 10 },
    tarde:       { label: 'Tarde',       icon: '⏰', pts: 5 },
    falta:       { label: 'Falta',       icon: '❌', pts: -10 },
    justificado: { label: 'Justificado', icon: '📝', pts: 0 },
  };
  const fmtPts = (n) => (n > 0 ? '+' + n : String(n));

  const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto',
    'septiembre', 'octubre', 'noviembre', 'diciembre'];
  const WEEKDAYS = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];

  // ---------------------------------------------------------------
  //  Utilidades
  // ---------------------------------------------------------------
  const $ = (sel, root = document) => root.querySelector(sel);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const classColor = (cls) => (CLASSES[cls] && CLASSES[cls].color) || 'var(--gold)';
  const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
  const newId = () => 'd' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

  // Fechas (siempre en la hora local de quien mira la página)
  const pad = (n) => String(n).padStart(2, '0');
  const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const ymKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
  const hm = (d) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
  const fmtLongDate = (d) => cap(d.toLocaleDateString('es-CL', { weekday: 'long', day: 'numeric', month: 'long' }));
  const fmtDuration = (min) => (min >= 60 ? `${Math.floor(min / 60)} h${min % 60 ? ' ' + (min % 60) + ' min' : ''}` : `${min} min`);
  const isLeader = () => !!S.me && (S.me.role === 'lider' || S.me.role === 'admin');

  function toast(msg, type = 'info') {
    const el = document.createElement('div');
    el.className = 'toast ' + type;
    el.textContent = msg;
    $('#toasts').appendChild(el);
    setTimeout(() => el.remove(), 4500);
  }

  // Descarga un CSV que Excel (en español) y Google Sheets abren bien: separador ";" y UTF-8 con BOM
  function downloadCsv(filename, header, rows) {
    const cell = (v) => {
      const s = v == null ? '' : String(v);
      return /[;"\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
    };
    const text = '﻿' + [header, ...rows].map((r) => r.map(cell).join(';')).join('\r\n');
    const url = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url; a.download = filename;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }
  const fileDate = () => ymd(new Date());

  // Ventana de confirmación propia (los navegadores pueden bloquear la de confirm())
  function askConfirm(text, { title = '¿Seguro?', ok = 'Sí', danger = false } = {}) {
    const dlg = $('#confirmModal');
    $('#confirmTitle').textContent = title;
    $('#confirmText').textContent = text;
    const yes = $('#confirmYes');
    yes.textContent = ok;
    yes.className = 'btn ' + (danger ? 'danger-solid' : 'primary');
    dlg.returnValue = 'no';
    dlg.showModal();
    $('#confirmNo').focus();
    return new Promise((resolve) => {
      dlg.addEventListener('close', () => resolve(dlg.returnValue === 'yes'), { once: true });
    });
  }

  function errMsg(e) {
    const m = (e && (e.message || e.error_description)) || String(e);
    if (/permission|policy|row-level/i.test(m)) return 'No tienes permiso para hacer eso.';
    if (/Failed to fetch|NetworkError/i.test(m)) return 'No hay conexión con el servidor. Revisa tu internet.';
    return m;
  }

  function avatarHtml(p, cls = '') {
    if (p && p.avatar_url) {
      return `<img class="avatar ${cls}" src="${esc(p.avatar_url)}" alt="" referrerpolicy="no-referrer">`;
    }
    const letter = ((p && p.display_name) || '?').trim().charAt(0).toUpperCase();
    return `<span class="avatar ${cls}">${esc(letter)}</span>`;
  }

  function roleBadge(role) {
    return `<span class="badge ${esc(role)}">${esc(USER_ROLES[role] || role)}</span>`;
  }

  // =================================================================
  //  CAPA DE DATOS — modo demo (navegador) o Supabase (real)
  //  Las dos tienen las mismas funciones, así el resto de la app
  //  no necesita saber cuál está usando.
  // =================================================================

  // ---------- Modo demo: datos de ejemplo en localStorage ----------
  const DEMO_KEY = 'raidplanner_demo_v1';

  function demoSeed() {
    const profiles = [
      { id: 'u1', display_name: 'Thrall',  avatar_url: null, role: 'admin' },
      { id: 'u2', display_name: 'Jaina',   avatar_url: null, role: 'lider' },
      { id: 'u3', display_name: 'Rexxar',  avatar_url: null, role: 'jugador' },
      { id: 'u4', display_name: 'Valeera', avatar_url: null, role: 'jugador' },
      { id: 'u5', display_name: 'Anduin',  avatar_url: null, role: 'jugador' },
      { id: 'u6', display_name: 'Malfurion', avatar_url: null, role: 'jugador' },
    ];
    const c = (user_id, name, cls, spec, extra = {}) => ({
      id: newId(), user_id, name, class: cls, spec, role: CLASSES[cls].specs[spec],
      level: 60, item_level: 60 + Math.floor(Math.random() * 10), professions: [], is_main: false, ...extra,
    });
    const characters = [
      c('u1', 'Thrallgar', 'Chamán', 'Mejora', { is_main: true, professions: ['Herrería', 'Minería'] }),
      c('u1', 'Orgrimito', 'Guerrero', 'Protección', { level: 52 }),
      c('u2', 'Jainita', 'Mago', 'Escarcha', { is_main: true, professions: ['Sastrería', 'Encantamiento'] }),
      c('u3', 'Rexxar', 'Cazador', 'Bestias', { is_main: true, professions: ['Peletería', 'Desuello'] }),
      c('u4', 'Valeera', 'Pícaro', 'Combate', { is_main: true, professions: ['Alquimia', 'Herboristería'] }),
      c('u5', 'Anduin', 'Sacerdote', 'Sagrado', { is_main: true, professions: ['Sastrería', 'Encantamiento'] }),
      c('u6', 'Malfurion', 'Druida', 'Restauración', { is_main: true, professions: ['Herboristería', 'Alquimia'] }),
    ];
    const base = { currentUserId: null, profiles, characters, ...demoRaidSeed(characters) };
    base.loot = demoLootSeed(base);
    base.settings = { discord_webhook: null, dkp_enabled: 'true' };
    return base;
  }

  // Botín de ejemplo en la raid completada
  function demoLootSeed(d) {
    const r3 = (d.raids || []).find((r) => r.id === 'r3');
    const mainOf = (uid) => (d.characters || []).find((c) => c.user_id === uid && c.is_main);
    const row = (uid, item_id, item_name, item_quality, cost) => {
      const c = mainOf(uid);
      return { id: newId(), raid_id: r3 ? 'r3' : null, user_id: uid, character_id: c ? c.id : null, winner: c ? c.name : '?',
        item_id, item_name, item_quality, cost, offspec: false, awarded_at: r3 ? r3.starts_at : new Date().toISOString(),
        source: 'manual', gargul_id: null, created_by: 'u1', created_at: new Date().toISOString() };
    };
    return [row('u1', 18814, 'Gargantilla del Señor del Fuego', 'EPIC', 15), row('u2', 16800, 'Botas de Arcanista', 'EPIC', 10)];
  }

  // Raids, inscripciones y un core de ejemplo (Fase 3)
  function demoRaidSeed(characters) {
    const core = { id: 'core1', name: 'Core Onyxia', size: 40, instance: 'Guarida de Onyxia', leader_id: 'u2', published: false };
    const core_members = characters.filter((c) => c.is_main)
      .map((c, i) => ({ core_id: 'core1', character_id: c.id, group_no: Math.floor(i / 5) + 1 }));
    const at = (days, h) => { const d = new Date(); d.setDate(d.getDate() + days); d.setHours(h, 0, 0, 0); return d.toISOString(); };
    const mainOf = (uid) => (characters.find((c) => c.user_id === uid && c.is_main) || {}).id || null;
    const raids = [
      { id: 'r1', title: 'Onyxia semanal', instance: 'Guarida de Onyxia', core_id: 'core1', starts_at: at(2, 21),
        duration_min: 120, status: 'programada', notes: 'Llevar pociones de resistencia al fuego. Todos con el Amuleto de Llamadragón.', created_by: 'u2' },
      { id: 'r2', title: 'Cima Hyjal', instance: 'Cima Hyjal', core_id: null, starts_at: at(5, 20),
        duration_min: 150, status: 'programada', notes: '', created_by: 'u2' },
      { id: 'r3', title: 'Las Cavernas del Túmulo', instance: 'Las Cavernas del Túmulo', core_id: null, starts_at: at(-4, 21),
        duration_min: 150, status: 'completada', notes: '', created_by: 'u1' },
    ];
    const now = new Date().toISOString();
    const signups = [
      { raid_id: 'r1', user_id: 'u2', status: 'voy', comment: '' },
      { raid_id: 'r1', user_id: 'u3', status: 'voy', comment: '' },
      { raid_id: 'r1', user_id: 'u4', status: 'tal_vez', comment: 'Llego como a las 21:15' },
      { raid_id: 'r1', user_id: 'u5', status: 'no_puedo', comment: 'Trabajo ese día' },
    ].map((s) => ({ ...s, character_id: mainOf(s.user_id), updated_at: now }));
    return { cores: [core], core_members, raids, signups, ...demoAttendanceSeed() };
  }

  // Asistencia de ejemplo para la raid ya completada (Fase 5)
  function demoAttendanceSeed() {
    const attendance = [
      { raid_id: 'r3', user_id: 'u1', status: 'presente' },
      { raid_id: 'r3', user_id: 'u2', status: 'presente' },
      { raid_id: 'r3', user_id: 'u3', status: 'tarde' },
      { raid_id: 'r3', user_id: 'u4', status: 'falta' },
      { raid_id: 'r3', user_id: 'u5', status: 'justificado' },
    ].map((a) => ({ ...a, marked_by: 'u1' }));
    const score_adjustments = [
      { id: 'adj1', user_id: 'u3', points: 5, reason: 'Trajo consumibles para todo el grupo', created_by: 'u2', created_at: new Date().toISOString() },
    ];
    return { attendance, score_adjustments };
  }

  function makeDemoApi() {
    let d;
    try { d = JSON.parse(localStorage.getItem(DEMO_KEY)); } catch (_) { d = null; }
    if (!d || !Array.isArray(d.profiles)) d = demoSeed();
    if (!Array.isArray(d.raids)) Object.assign(d, demoRaidSeed(d.characters)); // datos guardados antes de la Fase 3
    if (!Array.isArray(d.attendance)) Object.assign(d, demoAttendanceSeed()); // datos guardados antes de la Fase 5
    if (!Array.isArray(d.soft_reserves)) d.soft_reserves = []; // Fase 9
    if (!Array.isArray(d.loot)) d.loot = demoLootSeed(d); // Mejoras: botín y DKP
    if (!d.settings) d.settings = { discord_webhook: null, dkp_enabled: 'true' };
    if (!Array.isArray(d.availability)) d.availability = [
      { user_id: 'u2', slots: ['3-noche', '5-noche', '6-noche', '6-tarde'], note: '', updated_at: new Date().toISOString() },
      { user_id: 'u3', slots: ['5-noche', '6-noche', '7-tarde'], note: 'Los viernes llego 21:30', updated_at: new Date().toISOString() },
      { user_id: 'u4', slots: ['6-noche', '6-trasnoche', '5-noche'], note: '', updated_at: new Date().toISOString() }];
    if (!Array.isArray(d.bis)) d.bis = []; // listas BiS
    if (!Array.isArray(d.boss_kills)) d.boss_kills = []; // jefes derrotados
    if (!Array.isArray(d.applications)) d.applications = [{ id: 'ap1', char_name: 'Zul', char_surname: 'Colmillo', class: 'Chamán', role: 'sanador', level: 60,
      discord: 'zul_colmillo', days: ['mie', 'vie', 'sab'], schedule: 'desde las 21:00', experience: 'Hice Molten Core y BWL en Classic.',
      message: 'Busco un clan tranquilo para raidear los fines de semana.', status: 'pendiente', created_at: new Date().toISOString() }];
    if (!Array.isArray(d.app_comments)) d.app_comments = [];
    if (!Array.isArray(d.bank_items)) d.bank_items = [
      { id: 'bk1', name: 'Lingote de torio', item_id: 12359, item_icon: 'https://wow.zamimg.com/images/wow/icons/medium/inv_ingot_07.jpg', item_quality: 'COMMON', qty: 40, category: 'Materiales', note: null },
      { id: 'bk2', name: 'Poción de protección contra el Fuego superior', item_id: 13457, item_icon: 'https://wow.zamimg.com/images/wow/icons/medium/inv_potion_24.jpg', item_quality: 'COMMON', qty: 12, category: 'Consumibles', note: 'Para Onyxia' },
      { id: 'bk3', name: 'Tela rúnica', item_id: 14047, item_icon: 'https://wow.zamimg.com/images/wow/icons/medium/inv_fabric_purple_01.jpg', item_quality: 'COMMON', qty: 0, category: 'Materiales', note: null }];
    if (!d.bank_info) d.bank_info = { gold: 350 };
    if (!Array.isArray(d.bank_requests)) d.bank_requests = [{ id: 'rq1', user_id: 'u2', bank_item_id: 'bk2', item_name: 'Poción de protección contra el Fuego superior',
      item_id: 13457, item_icon: 'https://wow.zamimg.com/images/wow/icons/medium/inv_potion_24.jpg', item_quality: 'COMMON', qty: 2, reason: 'Para tanquear Onyxia', status: 'pendiente', created_at: new Date().toISOString() }];
    if (!Array.isArray(d.contacts)) d.contacts = [{ user_id: 'u3', whatsapp: '56911111111' }]; // WhatsApp de ejemplo
    const save =() => { try { localStorage.setItem(DEMO_KEY, JSON.stringify(d)); } catch (_) { /* sin almacenamiento */ } };
    const clone = (x) => JSON.parse(JSON.stringify(x));
    const sortChars = (a, b) => (b.is_main - a.is_main) || a.name.localeCompare(b.name);
    // Misma fórmula que la vista player_stats de schema.sql
    const demoStats = () => d.profiles.map((p) => {
      const a = d.attendance.filter((x) => x.user_id === p.id);
      const n = (s) => a.filter((x) => x.status === s).length;
      const pr = n('presente'), ta = n('tarde'), fa = n('falta'), ju = n('justificado');
      const adj = d.score_adjustments.filter((x) => x.user_id === p.id).reduce((s, x) => s + x.points, 0);
      const den = pr + ta + fa;
      const won = d.loot.filter((x) => x.user_id === p.id);
      const gastado = won.reduce((s, x) => s + (x.cost || 0), 0);
      const score = pr * 10 + ta * 5 - fa * 10 + adj;
      return { user_id: p.id, display_name: p.display_name, role: p.role, presente: pr, tarde: ta, falta: fa, justificado: ju,
        asistencia_pct: den ? Math.round((100 * (pr + ta)) / den) : null, score, gastado, dkp: score - gastado, items: won.length };
    });
    const demoIsLeader = () => {
      const me = d.profiles.find((x) => x.id === d.currentUserId);
      return !!me && (me.role === 'lider' || me.role === 'admin');
    };

    return {
      async session() { return d.currentUserId; },
      async demoUsers() { return clone(d.profiles); },
      async demoLogin(id) { d.currentUserId = id; save(); },
      async demoReset() { d = demoSeed(); save(); },
      async signIn() { /* en demo se elige un usuario en la pantalla de inicio */ },
      async signOut() { d.currentUserId = null; save(); },
      async getProfile(id) { const p = d.profiles.find((x) => x.id === id); return p ? clone(p) : null; },
      async listProfiles() { return clone(d.profiles).sort((a, b) => a.display_name.localeCompare(b.display_name)); },
      async updateProfile(id, patch) {
        const p = d.profiles.find((x) => x.id === id);
        if (!p) throw new Error('Perfil no encontrado');
        if ('role' in patch && patch.role !== p.role) {
          const me = d.profiles.find((x) => x.id === d.currentUserId);
          if (id === d.currentUserId || !me || me.role !== 'admin') throw new Error('No tienes permiso para cambiar este rol');
        }
        Object.assign(p, patch); save();
      },
      async listCharacters(userId) {
        return clone(d.characters.filter((c) => !userId || c.user_id === userId)).sort(sortChars);
      },
      async saveCharacter(ch) {
        if (ch.id) {
          const c = d.characters.find((x) => x.id === ch.id);
          if (!c || c.user_id !== d.currentUserId) throw new Error('No tienes permiso para hacer eso.');
          Object.assign(c, ch);
        } else {
          d.characters.push({ ...ch, id: newId(), user_id: d.currentUserId });
        }
        save();
      },
      async deleteCharacter(id) {
        const c = d.characters.find((x) => x.id === id);
        if (!c || c.user_id !== d.currentUserId) throw new Error('No tienes permiso para hacer eso.');
        d.characters = d.characters.filter((x) => x.id !== id); save();
      },
      async setMain(userId, charId) {
        d.characters.forEach((c) => { if (c.user_id === userId) c.is_main = c.id === charId; }); save();
      },
      async getStats(userId) { return demoStats().find((s) => s.user_id === userId) || null; },
      // ----- Asistencia y puntaje -----
      async listAttendance(raidId) { return clone(d.attendance.filter((a) => a.raid_id === raidId)); },
      // ----- Reservas suaves -----
      async listSoftReserves(raidId) {
        return clone(d.soft_reserves.filter((x) => x.raid_id === raidId)).sort((a, b) => a.created_at.localeCompare(b.created_at));
      },
      async addSoftReserve(row) {
        const raid = d.raids.find((r) => r.id === row.raid_id);
        const limit = raid && raid.sr_limit != null ? raid.sr_limit : 1;
        const mine = d.soft_reserves.filter((x) => x.raid_id === row.raid_id && x.user_id === d.currentUserId);
        if (!demoIsLeader() && (!raid || raid.sr_locked || raid.status !== 'programada' || mine.length >= limit)) throw new Error('row-level: sin reservas disponibles');
        if (mine.some((x) => x.item_id === row.item_id)) throw new Error('duplicate key');
        d.soft_reserves.push({ ...row, id: newId(), user_id: d.currentUserId, created_at: new Date().toISOString() }); save();
      },
      async deleteSoftReserve(id) {
        const x = d.soft_reserves.find((y) => y.id === id);
        if (!x || (x.user_id !== d.currentUserId && !demoIsLeader())) throw new Error('No tienes permiso para hacer eso.');
        d.soft_reserves = d.soft_reserves.filter((y) => y.id !== id); save();
      },
      async guildRoster() {
        const extra = [['Zul', 'Colmillo', 44, 'Chamán', 'Trol'], ['Grommash', 'Hellscream', 60, 'Guerrero', 'Orco'], ['Nazgrel', 'Roca', 38, 'Cazador', 'Orco'],
          ['Cairne', 'Pezuña', 60, 'Druida', 'Tauren'], ['Sylvana', 'Brisaveloz', 57, 'Cazador', 'No-muerto'], ['Rokhan', 'Lanza', 21, 'Pícaro', 'Trol']];
        const members = d.characters.map((c, i) => ({ name: c.name, surname: c.surname || null, level: c.level, class: c.class, race: c.race || 'Orco', rank: i === 0 ? 0 : 2 }))
          .concat(extra.map(([name, surname, level, cls, race]) => ({ name, surname, level, class: cls, race, rank: 4 })));
        const mins = [5, 40, 90, 300, 1500, 4000, 9000, 25000, 2, 600, 60 * 24 * 20, 50, 3000];
        members.forEach((m, i) => { m.last_login = i % 7 === 6 ? null : Date.now() - mins[i % mins.length] * 60000; });
        return { guild: CFG.CLAN_NAME || 'Hermandad', count: members.length, members, fetched_at: new Date().toISOString() };
      },
      async syncArmory() {
        await new Promise((r) => setTimeout(r, 600));
        return { checked: d.characters.filter((c) => c.armory_synced_at).length, updated: 0, unchanged: 0, failed: 0, demo: true };
      },
      async lookupItem(id) {
        const known = { 19019: ['Trueno Furioso, espada bendita del Hijo del Viento', 'LEGENDARY', 'WEAPON'], 18814: ['Gargantilla del Señor del Fuego', 'EPIC', 'NECK'],
          17076: ['Escudo de Bonereaver', 'EPIC', 'TWOHWEAPON'], 16800: ['Botas de Arcanista', 'EPIC', 'FEET'],
          16914: ['Corona de Viento Abisal', 'EPIC', 'HEAD'], 16917: ['Manto de Viento Abisal', 'EPIC', 'SHOULDER'], 16916: ['Togas de Viento Abisal', 'EPIC', 'ROBE'],
          16918: ['Ataduras de Viento Abisal', 'EPIC', 'WRIST'], 16913: ['Guantes de Viento Abisal', 'EPIC', 'HAND'], 16818: ['Cinturón de Viento Abisal', 'EPIC', 'WAIST'],
          16915: ['Pantalones de Viento Abisal', 'EPIC', 'LEGS'], 16912: ['Botas de Viento Abisal', 'EPIC', 'FEET'], 17102: ['Capa de Bruma Velada', 'EPIC', 'CLOAK'],
          19147: ['Anillo de Poder con Hechizos', 'EPIC', 'FINGER'], 19403: ['Sortija de Concentración Forzada', 'EPIC', 'FINGER'], 19379: ['Lágrima de Neltharion', 'EPIC', 'TRINKET'],
          19339: ['Gema de Mente Rápida', 'EPIC', 'TRINKET'], 19356: ['Bastón de la Llama de las Sombras', 'EPIC', 'TWOHWEAPON'], 19130: ['Golpe Helado', 'EPIC', 'RANGED'] }[id];
        if (!known) throw new Error(`(demo) No conozco el ítem ${id}.`);
        return { id, name: known[0], quality: known[1], inventory_type: known[2], icon: null };
      },
      async listAllAttendance() {
        return clone(d.attendance.map((a) => ({ ...a, raid: d.raids.find((r) => r.id === a.raid_id) || null })));
      },
      async listAttendanceByUser(userId) {
        return clone(d.attendance.filter((a) => a.user_id === userId)
          .map((a) => ({ ...a, raid: d.raids.find((r) => r.id === a.raid_id) || null })));
      },
      async setAttendance(rows) {
        if (!demoIsLeader()) throw new Error('No tienes permiso para hacer eso.');
        rows.forEach((row) => {
          const i = d.attendance.findIndex((a) => a.raid_id === row.raid_id && a.user_id === row.user_id);
          const v = { ...row, marked_by: d.currentUserId };
          if (i >= 0) d.attendance[i] = v; else d.attendance.push(v);
        });
        save();
      },
      async clearAttendance(raidId, userId) {
        if (!demoIsLeader()) throw new Error('No tienes permiso para hacer eso.');
        d.attendance = d.attendance.filter((a) => !(a.raid_id === raidId && a.user_id === userId)); save();
      },
      async listAdjustments(userId) {
        return clone(d.score_adjustments.filter((a) => a.user_id === userId))
          .sort((a, b) => b.created_at.localeCompare(a.created_at));
      },
      async addAdjustment(a) {
        if (!demoIsLeader()) throw new Error('No tienes permiso para hacer eso.');
        d.score_adjustments.push({ ...a, id: newId(), created_by: d.currentUserId, created_at: new Date().toISOString() }); save();
      },
      async deleteAdjustment(id) {
        if (!demoIsLeader()) throw new Error('No tienes permiso para hacer eso.');
        d.score_adjustments = d.score_adjustments.filter((a) => a.id !== id); save();
      },
      // ----- Raids -----
      async listRaids(fromISO, toISO) {
        return clone(d.raids.filter((r) => r.starts_at >= fromISO && r.starts_at < toISO))
          .sort((a, b) => a.starts_at.localeCompare(b.starts_at));
      },
      async getRaid(id) { const r = d.raids.find((x) => x.id === id); return r ? clone(r) : null; },
      async saveRaid(r) {
        if (!demoIsLeader()) throw new Error('No tienes permiso para hacer eso.');
        if (r.id) {
          const x = d.raids.find((y) => y.id === r.id);
          if (!x) throw new Error('Raid no encontrada');
          Object.assign(x, r); save(); return r.id;
        }
        const id = newId();
        d.raids.push({ status: 'programada', ...r, id, created_by: d.currentUserId }); save();
        return id;
      },
      async deleteRaid(id) {
        if (!demoIsLeader()) throw new Error('No tienes permiso para hacer eso.');
        d.raids = d.raids.filter((x) => x.id !== id);
        d.loot.forEach((x) => { if (x.raid_id === id) x.raid_id = null; });
        d.signups = d.signups.filter((x) => x.raid_id !== id);
        d.soft_reserves = d.soft_reserves.filter((x) => x.raid_id !== id); save();
      },
      async lookupArmory(name, surname) {
        // En el modo demo no hay conexión con Blizzard: se devuelve un ejemplo
        await new Promise((r) => setTimeout(r, 600));
        return { name, surname, level: 60, class: 'Mago', race: 'No-muerto', spec: 'Escarcha', item_level: 63,
          professions: ['Sastrería', 'Encantamiento', 'Primeros auxilios'], guild: CFG.CLAN_NAME || 'Mi Clan', demo: true };
      },
      async listCores() { return clone(d.cores).sort((a, b) => a.name.localeCompare(b.name)); },
      async listCoreMembers(coreId) { return clone(d.core_members.filter((m) => m.core_id === coreId)); },
      async listAllCoreMembers() { return clone(d.core_members); },
      async getCore(id) { const c = d.cores.find((x) => x.id === id); return c ? clone(c) : null; },
      async saveCore(c) {
        if (!demoIsLeader()) throw new Error('No tienes permiso para hacer eso.');
        if (c.id) {
          const x = d.cores.find((y) => y.id === c.id);
          if (!x) throw new Error('Core no encontrado');
          Object.assign(x, c); save(); return c.id;
        }
        const id = newId();
        d.cores.push({ published: false, ...c, id }); save();
        return id;
      },
      async deleteCore(id) {
        if (!demoIsLeader()) throw new Error('No tienes permiso para hacer eso.');
        d.cores = d.cores.filter((x) => x.id !== id);
        d.core_members = d.core_members.filter((m) => m.core_id !== id);
        d.raids.forEach((r) => { if (r.core_id === id) r.core_id = null; });
        save();
      },
      async setCoreMember(coreId, charId, groupNo) {
        if (!demoIsLeader()) throw new Error('No tienes permiso para hacer eso.');
        const m = d.core_members.find((x) => x.core_id === coreId && x.character_id === charId);
        if (m) m.group_no = groupNo; else d.core_members.push({ core_id: coreId, character_id: charId, group_no: groupNo });
        save();
      },
      async removeCoreMember(coreId, charId) {
        if (!demoIsLeader()) throw new Error('No tienes permiso para hacer eso.');
        d.core_members = d.core_members.filter((x) => !(x.core_id === coreId && x.character_id === charId)); save();
      },
      async listStats() { return demoStats(); },
      // ----- WhatsApp de los jugadores (privado: dueño y líderes) -----
      async getContact(userId) {
        if (userId !== d.currentUserId && !demoIsLeader()) return null;
        const c = d.contacts.find((x) => x.user_id === userId); return c ? clone(c) : null;
      },
      async listContacts() { return clone(d.contacts.filter((x) => demoIsLeader() || x.user_id === d.currentUserId)); },
      async saveContact(whatsapp) {
        d.contacts = d.contacts.filter((x) => x.user_id !== d.currentUserId);
        if (whatsapp) d.contacts.push({ user_id: d.currentUserId, whatsapp, updated_at: new Date().toISOString() });
        save();
      },
      // ----- Ajustes del clan -----
      async getSettings() {
        const s = clone(d.settings);
        if (!demoIsLeader()) delete s.discord_webhook; // igual que en Supabase: solo líderes lo ven
        return s;
      },
      async saveSetting(key, value) {
        const me = d.profiles.find((x) => x.id === d.currentUserId);
        if (!me || me.role !== 'admin') throw new Error('No tienes permiso para hacer eso.');
        d.settings[key] = value; save();
      },
      // ----- Fiabilidad (en la demo se calcula aquí; sin historial de bajas) -----
      async listBench() { return [{ user_id: 'u4', bench: 2 }]; },   // demo: Valeera se quedó 2 veces en la banca
      async listReliability() {
        const done = new Set(d.raids.filter((r) => r.status === 'completada').map((r) => r.id));
        return d.profiles.map((p) => {
          let cumplio = 0, tarde = 0, falto = 0;
          d.signups.filter((s) => s.user_id === p.id && s.status === 'voy' && done.has(s.raid_id)).forEach((s) => {
            const a = d.attendance.find((x) => x.raid_id === s.raid_id && x.user_id === p.id);
            if (!a) return;
            if (a.status === 'presente' || a.status === 'tarde') cumplio++;
            if (a.status === 'tarde') tarde++;
            if (a.status === 'falta') falto++;
          });
          const tot = cumplio + falto;
          return { user_id: p.id, cumplio, tarde, falto, bajas_tarde: 0, fiabilidad: tot ? Math.round((100 * cumplio) / tot) : null };
        });
      },
      // ----- Calendario sincronizado -----
      async myCalendarToken(reset) {
        if (reset || !d.cal_token) { d.cal_token = Math.random().toString(16).slice(2, 14) + Math.random().toString(16).slice(2, 14); save(); }
        return d.cal_token;
      },
      // ----- Postulaciones -----
      async submitApplication(p) {
        if (p.website) return { ok: true };
        if (!p.char_name || !p.discord || !p.class || !p.role) return { error: 'Completa los campos marcados con *.' };
        d.applications = d.applications || [];
        if (d.applications.some((a) => a.status === 'pendiente' && a.discord.toLowerCase() === p.discord.toLowerCase())) {
          return { error: 'Ya tienes una postulación pendiente. Los líderes te contactarán por Discord.' };
        }
        d.applications.push({ id: 'ap' + Date.now(), char_name: p.char_name.trim(), char_surname: (p.char_surname || '').trim() || null, class: p.class, role: p.role,
          level: p.level ? parseInt(p.level, 10) : null, discord: p.discord.trim(), days: p.days || [], schedule: p.schedule || null,
          experience: p.experience || null, message: p.message || null, status: 'pendiente', created_at: new Date().toISOString() });
        save();
        return { ok: true };
      },
      async listApplications() { return demoIsLeader() ? clone(d.applications || []) : []; },
      async decideApplication(id, status) {
        if (!demoIsLeader()) throw new Error('No tienes permiso para hacer eso.');
        const a = (d.applications || []).find((x) => x.id === id);
        if (a) { a.status = status; a.decided_by = d.currentUserId; a.decided_at = new Date().toISOString(); save(); }
      },
      async deleteApplication(id) {
        d.applications = (d.applications || []).filter((x) => x.id !== id);
        d.app_comments = (d.app_comments || []).filter((x) => x.app_id !== id); save();
      },
      async listAppComments() { return demoIsLeader() ? clone(d.app_comments || []) : []; },
      async addAppComment(appId, body) {
        d.app_comments = d.app_comments || [];
        d.app_comments.push({ id: 'ac' + Date.now(), app_id: appId, author: d.currentUserId, body, created_at: new Date().toISOString() }); save();
      },
      async deleteAppComment(id) { d.app_comments = (d.app_comments || []).filter((x) => x.id !== id); save(); },
      // ----- Banco del clan -----
      async listBank() {
        return { items: clone(d.bank_items), info: clone(d.bank_info), requests: clone(d.bank_requests) };
      },
      async saveBankItem(row) {
        if (!demoIsLeader()) throw new Error('No tienes permiso para hacer eso.');
        const now = new Date().toISOString();
        if (row.id) { const i = d.bank_items.findIndex((x) => x.id === row.id); d.bank_items[i] = { ...d.bank_items[i], ...row, updated_at: now }; }
        else d.bank_items.push({ ...row, id: 'bk' + Date.now(), updated_at: now, updated_by: d.currentUserId });
        save();
      },
      async deleteBankItem(id) { d.bank_items = d.bank_items.filter((x) => x.id !== id); save(); },
      async setBankGold(gold) {
        if (!demoIsLeader()) throw new Error('No tienes permiso para hacer eso.');
        Object.assign(d.bank_info, { gold, updated_at: new Date().toISOString(), updated_by: d.currentUserId }); save();
      },
      async createBankRequest(row) {
        d.bank_requests.push({ ...row, id: 'rq' + Date.now(), user_id: d.currentUserId, status: 'pendiente', created_at: new Date().toISOString() }); save();
      },
      async updateBankRequest(id, patch) {
        if (!demoIsLeader()) throw new Error('No tienes permiso para hacer eso.');
        Object.assign(d.bank_requests.find((x) => x.id === id) || {}, patch); save();
      },
      async deleteBankRequest(id) { d.bank_requests = d.bank_requests.filter((x) => x.id !== id); save(); },
      async deliverBankRequest(id) {
        if (!demoIsLeader()) throw new Error('No tienes permiso para hacer eso.');
        const r = d.bank_requests.find((x) => x.id === id);
        if (!r || !['pendiente', 'aprobado'].includes(r.status)) throw new Error('Ese pedido ya no está pendiente.');
        Object.assign(r, { status: 'entregado', decided_by: d.currentUserId, decided_at: new Date().toISOString() });
        const it = d.bank_items.find((x) => x.id === r.bank_item_id);
        if (it) it.qty = Math.max(0, it.qty - r.qty);
        save();
      },
      // ----- Avisos al celular (en la demo no hay servidor: la prueba se muestra en este navegador) -----
      async pushKey() { return null; },
      async getPushSub(endpoint) { return clone((d.push_subs || []).find((x) => x.endpoint === endpoint) || null); },
      async savePushSub(row) {
        d.push_subs = (d.push_subs || []).filter((x) => x.endpoint !== row.endpoint);
        d.push_subs.push({ want_new: true, want_remind: true, want_wait: true, ...row, user_id: d.currentUserId }); save();
      },
      async updatePushPrefs(endpoint, prefs) {
        const x = (d.push_subs || []).find((y) => y.endpoint === endpoint);
        if (x) { Object.assign(x, prefs); save(); }
      },
      async deletePushSub(endpoint) { d.push_subs = (d.push_subs || []).filter((x) => x.endpoint !== endpoint); save(); },
      async pushTest() { return { demo: true }; },
      // ----- Jefes derrotados -----
      async listBossKills(raidId) { return clone(d.boss_kills.filter((x) => !raidId || x.raid_id === raidId)); },
      async setBossKill(raidId, instance, boss, killed) {
        if (!demoIsLeader()) throw new Error('No tienes permiso para hacer eso.');
        d.boss_kills = d.boss_kills.filter((x) => !(x.raid_id === raidId && x.boss === boss));
        if (killed) d.boss_kills.push({ raid_id: raidId, instance, boss, killed_at: new Date().toISOString(), marked_by: d.currentUserId });
        save();
      },
      // ----- Botín -----
      async listLoot({ raidId, userId } = {}) {
        return clone(d.loot.filter((x) => (!raidId || x.raid_id === raidId) && (!userId || x.user_id === userId)))
          .sort((a, b) => b.awarded_at.localeCompare(a.awarded_at));
      },
      async addLoot(rows) {
        if (!demoIsLeader()) throw new Error('No tienes permiso para hacer eso.');
        let n = 0;
        rows.forEach((row) => {
          if (row.gargul_id && d.loot.some((x) => x.gargul_id === row.gargul_id)) return;
          d.loot.push({ cost: 0, offspec: false, source: 'manual', gargul_id: null, awarded_at: new Date().toISOString(), ...row,
            id: newId(), created_by: d.currentUserId, created_at: new Date().toISOString() });
          n++;
        });
        save();
        return n;
      },
      async updateLoot(id, patch) {
        if (!demoIsLeader()) throw new Error('No tienes permiso para hacer eso.');
        const x = d.loot.find((y) => y.id === id);
        if (!x) throw new Error('Ítem no encontrado');
        Object.assign(x, patch); save();
      },
      async deleteLoot(id) {
        if (!demoIsLeader()) throw new Error('No tienes permiso para hacer eso.');
        d.loot = d.loot.filter((x) => x.id !== id); save();
      },
      async listSignups(raidId) { return clone(d.signups.filter((s) => s.raid_id === raidId)); },
      // ----- Confirmación de un toque (enlaces personales) -----
      async rsvpLinks(raidId, userIds) {
        if (!demoIsLeader()) throw new Error('Solo los líderes pueden pedir confirmación.');
        d.rsvp = d.rsvp || [];
        const out = {};
        userIds.forEach((u) => {
          let t = d.rsvp.find((x) => x.raid_id === raidId && x.user_id === u);
          if (!t) { t = { token: Math.random().toString(36).slice(2, 12) + Math.random().toString(36).slice(2, 12), raid_id: raidId, user_id: u }; d.rsvp.push(t); }
          out[u] = t.token;
        });
        save();
        return out;
      },
      async rsvpInfo(token) {
        const t = (d.rsvp || []).find((x) => x.token === token);
        if (!t) return { error: 'Este enlace no es válido. Pídele uno nuevo a tu líder.' };
        const r = d.raids.find((x) => x.id === t.raid_id);
        const s = d.signups.find((x) => x.raid_id === t.raid_id && x.user_id === t.user_id);
        const c = d.characters.find((x) => s && x.id === s.character_id) || d.characters.find((x) => x.user_id === t.user_id && x.is_main);
        const p = d.profiles.find((x) => x.id === t.user_id);
        const core = d.cores.find((x) => x.id === r.core_id);
        const size = raidSize(r, core);
        const voy = d.signups.filter((x) => x.raid_id === r.id && x.status === 'voy')
          .sort((a, b) => (a.voy_at || '').localeCompare(b.voy_at || '') || a.user_id.localeCompare(b.user_id));
        const rk = s && s.status === 'voy' ? voy.findIndex((x) => x.user_id === t.user_id) + 1 : 0;
        return { raid_id: r.id, title: r.title, instance: r.instance, starts_at: r.starts_at, raid_status: r.status,
          open: r.status === 'programada' && new Date(r.starts_at) > new Date(),
          name: c ? fullName(c) : (p ? p.display_name : 'Jugador'), answer: s ? s.status : null,
          wait: rk > size ? rk - size : null, going: voy.length, size };
      },
      async rsvpSet(token, status) {
        const info = await this.rsvpInfo(token);
        if (info.error) return info;
        if (!info.open) return { error: 'Esta raid ya empezó o no está abierta, así que ya no se puede cambiar la respuesta.' };
        const t = d.rsvp.find((x) => x.token === token);
        const now = new Date().toISOString();
        const i = d.signups.findIndex((x) => x.raid_id === t.raid_id && x.user_id === t.user_id);
        if (i >= 0) {
          const old = d.signups[i];
          d.signups[i] = { ...old, status, updated_at: now, voy_at: status === 'voy' ? (old.status === 'voy' ? old.voy_at : now) : null };
        } else {
          const c = d.characters.find((x) => x.user_id === t.user_id && x.is_main) || d.characters.find((x) => x.user_id === t.user_id);
          d.signups.push({ raid_id: t.raid_id, user_id: t.user_id, character_id: c ? c.id : null, status, comment: null, updated_at: now, voy_at: status === 'voy' ? now : null });
        }
        save();
        return this.rsvpInfo(token);
      },
      async saveSignup(s) {
        const now = new Date().toISOString();
        const row = { comment: null, ...s, user_id: d.currentUserId, updated_at: now, voy_at: s.status === 'voy' ? now : null };
        const i = d.signups.findIndex((x) => x.raid_id === s.raid_id && x.user_id === d.currentUserId);
        if (i >= 0) {
          const old = d.signups[i];
          // Igual que en la base de datos: al marcar "Voy" se toma número; si ya iba, conserva su lugar
          const voy_at = s.status === 'voy' ? (old.status === 'voy' ? (old.voy_at || old.updated_at) : now) : null;
          d.signups[i] = { ...old, ...s, updated_at: now, voy_at };
        } else d.signups.push(row);
        save();
      },
      async listAvailability() { return clone(d.availability); },
      // ----- Listas BiS -----
      async listBis(characterId) { return clone(d.bis.filter((x) => !characterId || x.character_id === characterId)); },
      async saveBisItem(row) {
        const c = d.characters.find((x) => x.id === row.character_id);
        const admin = (d.profiles.find((x) => x.id === d.currentUserId) || {}).role === 'admin';
        if (!c || !(admin || (c.user_id === d.currentUserId && !c.bis_locked))) throw new Error('No tienes permiso para hacer eso.');
        d.bis = d.bis.filter((x) => !(x.character_id === row.character_id && x.slot === row.slot));
        d.bis.push({ source: 'wowhead', item_source: null, ...row, updated_at: new Date().toISOString(), updated_by: d.currentUserId }); save();
      },
      async deleteBisItem(characterId, slot) {
        const c = d.characters.find((x) => x.id === characterId);
        const admin = (d.profiles.find((x) => x.id === d.currentUserId) || {}).role === 'admin';
        if (!c || !(admin || (c.user_id === d.currentUserId && !c.bis_locked))) throw new Error('No tienes permiso para hacer eso.');
        d.bis = d.bis.filter((x) => !(x.character_id === characterId && x.slot === slot)); save();
      },
      async setBisLock(characterId, locked) {
        const c = d.characters.find((x) => x.id === characterId);
        const admin = (d.profiles.find((x) => x.id === d.currentUserId) || {}).role === 'admin';
        if (!c || !(admin || (locked && c.user_id === d.currentUserId))) throw new Error('Solo un admin puede desbloquear una lista BiS confirmada');
        c.bis_locked = locked; c.bis_locked_at = locked ? new Date().toISOString() : null; save();
      },
      async setBisSpec(characterId, spec, source) {
        const c = d.characters.find((x) => x.id === characterId);
        if (c) { c.bis_spec = spec; c.bis_source = source; save(); }
      },
      async itemTooltip(id) {
        await new Promise((r) => setTimeout(r, 300));
        return { id, name: null, quality: null, level: 'Nivel de objeto 63', lines: [
          { l: 'Se liga al recogerlo' }, { l: 'Cabeza', r: 'Placas' }, { l: '565 de armadura' },
          { l: '+18 Fuerza' }, { l: '+15 Aguante' }, { l: 'Durabilidad 100 / 100' }, { l: 'Requiere nivel 60' },
          { l: 'Equipar: Mejora tu probabilidad de conseguir un golpe crítico un 2%.', c: '#1eff00' },
          { l: '"Ficha de ejemplo del modo demo."', c: '#ffd100' }] };
      },
      async wowtbcList(slug) {
        const DEMO_ICONS = { head: 'inv_helmet_03', neck: 'inv_jewelry_necklace_07', shoulder: 'inv_shoulder_02', back: 'inv_misc_cape_02',
          chest: 'inv_chest_plate06', wrist: 'inv_bracer_07', hands: 'inv_gauntlets_04', waist: 'inv_belt_03', legs: 'inv_pants_04',
          feet: 'inv_boots_05', finger1: 'inv_jewelry_ring_03', finger2: 'inv_jewelry_ring_05', trinket1: 'inv_misc_orb_01',
          trinket2: 'inv_misc_gem_pearl_05', main: 'inv_sword_04', off: 'inv_shield_06', ranged: 'inv_weapon_bow_02' };
        // En el demo no hay conexión con wowtbc.gg: lista de ejemplo
        await new Promise((r) => setTimeout(r, 300));
        const slots = {};
        BIS_SLOTS.forEach((sl, i) => {
          slots[sl.id] = [1, 2, 3].map((k) => ({ id: 900000 + i * 10 + k, name: `${sl.label} de ejemplo ${k}`, bis: k === 1, delta: k === 1 ? 0 : -k,
            quality: k === 1 ? 'EPIC' : 'RARE', source: k === 1 ? 'Guarida de Onyxia' : 'Mazmorras', slot: sl.id,
            icon: `https://wow.zamimg.com/images/wow/icons/medium/${DEMO_ICONS[sl.id]}.jpg` }));
        });
        return { spec: slug, phases: [{ key: 'pre-raid', slots }], demo: true };
      },
      async itemNames(ids) {
        // Demo: nombres de ejemplo en los dos idiomas
        return Object.fromEntries(ids.map((id) => [id, { es: null, en: `Example item ${id}` }]));
      },
      async journal() {
        // Demo: un diario de ejemplo (los ítems de demostración los suelta el "Jefe 1" de cada raid)
        return { raids: FOREVER_RAIDS.map((fr, k) => ({ id: k + 1, name: { es: fr.name, en: fr.en },
          encounters: DEFAULT_BOSSES[fr.id].map((b, i) => ({ id: k * 100 + i, name: { es: b, en: b },
            items: i === 0 ? [18814, 19019, 17076, 16800, ...d.loot.map((x) => x.item_id)] : [] })) })) };
      },
      async wowheadList(path) {
        const data = await this.wowtbcList(path);
        Object.values(data.phases[0].slots).forEach((l) => l.forEach((it, k) => { it.rank = ['BiS', 'Muy bueno', 'Bueno'][k]; it.delta = 0; it.id += 50000; it.name += ' (Wowhead)'; }));
        data.phases[0].key = 'Fase 1';
        return data;
      },
      async getAvailability(userId) { const a = d.availability.find((x) => x.user_id === userId); return a ? clone(a) : null; },
      async saveAvailability(slots, note) {
        d.availability = d.availability.filter((x) => x.user_id !== d.currentUserId);
        d.availability.push({ user_id: d.currentUserId, slots, note, updated_at: new Date().toISOString() }); save();
      },
      onChange(cb) {
        // Si abres la demo en dos pestañas, los cambios de una se ven en la otra
        window.addEventListener('storage', (e) => {
          if (e.key !== DEMO_KEY) return;
          try { d = JSON.parse(e.newValue) || demoSeed(); } catch (_) { d = demoSeed(); }
          cb();
        });
      },
    };
  }

  // ---------- Supabase: la base de datos real ----------
  function makeSupabaseApi() {
    const sb = window.supabase.createClient(CFG.SUPABASE_URL, CFG.SUPABASE_ANON_KEY);
    const must = ({ data, error }) => { if (error) throw error; return data; };

    return {
      async session() {
        const { data } = await sb.auth.getSession();
        return (data.session && data.session.user && data.session.user.id) || null;
      },
      async signIn() {
        const redirectTo = location.origin + location.pathname;
        const { error } = await sb.auth.signInWithOAuth({ provider: 'discord', options: { redirectTo } });
        if (error) throw error;
      },
      async signOut() { await sb.auth.signOut(); },
      async getProfile(id) { return must(await sb.from('profiles').select('*').eq('id', id).maybeSingle()); },
      async listProfiles() { return must(await sb.from('profiles').select('*').order('display_name')); },
      async updateProfile(id, patch) { must(await sb.from('profiles').update(patch).eq('id', id).select()); },
      async listCharacters(userId) {
        let q = sb.from('characters').select('*').order('is_main', { ascending: false }).order('name');
        if (userId) q = q.eq('user_id', userId);
        return must(await q);
      },
      async saveCharacter(ch) {
        const { id, ...rest } = ch;
        if (id) must(await sb.from('characters').update(rest).eq('id', id).select());
        else must(await sb.from('characters').insert(rest));
      },
      async deleteCharacter(id) { must(await sb.from('characters').delete().eq('id', id)); },
      async setMain(userId, charId) {
        must(await sb.from('characters').update({ is_main: false }).eq('user_id', userId).eq('is_main', true));
        must(await sb.from('characters').update({ is_main: true }).eq('id', charId));
      },
      async getStats(userId) { return must(await sb.from('player_stats').select('*').eq('user_id', userId).maybeSingle()); },
      // ----- Raids -----
      async listRaids(fromISO, toISO) {
        return must(await sb.from('raids').select('*').gte('starts_at', fromISO).lt('starts_at', toISO).order('starts_at'));
      },
      async getRaid(id) { return must(await sb.from('raids').select('*').eq('id', id).maybeSingle()); },
      async saveRaid(r) {
        const { id, ...rest } = r;
        if (id) {
          const rows = must(await sb.from('raids').update(rest).eq('id', id).select('id'));
          if (!rows.length) throw new Error('No tienes permiso para hacer eso.');
          return id;
        }
        return must(await sb.from('raids').insert(rest).select('id').single()).id;
      },
      async deleteRaid(id) {
        const rows = must(await sb.from('raids').delete().eq('id', id).select('id'));
        if (!rows.length) throw new Error('No tienes permiso para hacer eso.');
      },
      async lookupArmory(name, surname) {
        const { data, error } = await sb.functions.invoke('armory', { body: { name, surname, region: CFG.REGION || 'us' } });
        if (error) throw new Error('No se pudo conectar con el Armory. ¿Está publicada la función "armory" en Supabase?');
        if (data && data.error) throw new Error(data.error);
        return data;
      },
      async listCores() { return must(await sb.from('cores').select('*').order('name')); },
      async listCoreMembers(coreId) { return must(await sb.from('core_members').select('*').eq('core_id', coreId)); },
      async listAllCoreMembers() { return must(await sb.from('core_members').select('*')); },
      async getCore(id) { return must(await sb.from('cores').select('*').eq('id', id).maybeSingle()); },
      async saveCore(c) {
        const { id, ...rest } = c;
        if (id) {
          const rows = must(await sb.from('cores').update(rest).eq('id', id).select('id'));
          if (!rows.length) throw new Error('No tienes permiso para hacer eso.');
          return id;
        }
        return must(await sb.from('cores').insert(rest).select('id').single()).id;
      },
      async deleteCore(id) {
        const rows = must(await sb.from('cores').delete().eq('id', id).select('id'));
        if (!rows.length) throw new Error('No tienes permiso para hacer eso.');
      },
      async setCoreMember(coreId, charId, groupNo) {
        must(await sb.from('core_members').upsert(
          { core_id: coreId, character_id: charId, group_no: groupNo }, { onConflict: 'core_id,character_id' }));
      },
      async removeCoreMember(coreId, charId) {
        must(await sb.from('core_members').delete().eq('core_id', coreId).eq('character_id', charId));
      },
      async listStats() { return must(await sb.from('player_stats').select('*')); },
      // ----- WhatsApp de los jugadores (privado: dueño y líderes) -----
      async getContact(userId) {
        const { data, error } = await sb.from('contacts').select('*').eq('user_id', userId).maybeSingle();
        return error ? null : data;
      },
      async listContacts() {
        const { data, error } = await sb.from('contacts').select('user_id,whatsapp');
        return error ? [] : data;
      },
      async saveContact(whatsapp) {
        if (!whatsapp) { must(await sb.from('contacts').delete().eq('user_id', S.uid)); return; }
        must(await sb.from('contacts').upsert({ user_id: S.uid, whatsapp, updated_at: new Date().toISOString() }, { onConflict: 'user_id' }));
      },
      // ----- Ajustes del clan -----
      async getSettings() {
        const { data, error } = await sb.from('clan_settings').select('key,value');
        if (error) { console.warn('Ajustes del clan no disponibles:', error.message); return {}; } // falta la migración
        return Object.fromEntries(data.map((x) => [x.key, x.value]));
      },
      async saveSetting(key, value) {
        must(await sb.from('clan_settings').upsert(
          { key, value, is_public: key !== 'discord_webhook', updated_at: new Date().toISOString() }, { onConflict: 'key' }));
      },
      // ----- Fiabilidad -----
      async listBench() {
        const { data, error } = await sb.from('bench_scores').select('*').gt('bench', 0);
        return error ? [] : data;
      },
      async listReliability() {
        const { data, error } = await sb.from('player_reliability').select('*');
        return error ? [] : data;   // si falta la migración, sin datos
      },
      // ----- Calendario sincronizado -----
      async myCalendarToken(reset = false) {
        const { data, error } = await sb.rpc('my_calendar_token', { p_reset: !!reset });
        if (error) throw new Error('No se pudo crear tu enlace de calendario.');
        return data;
      },
      // ----- Postulaciones -----
      async submitApplication(p) {
        const { data, error } = await sb.rpc('submit_application', { p });
        if (error) return { error: 'No se pudo enviar. Inténtalo de nuevo en un momento.' };
        return data;
      },
      async listApplications() {
        const { data, error } = await sb.from('applications').select('*').order('created_at', { ascending: false });
        return error ? [] : data;
      },
      async decideApplication(id, status) {
        must(await sb.from('applications').update({ status, decided_by: S.uid, decided_at: new Date().toISOString() }).eq('id', id).select('id'));
      },
      async deleteApplication(id) { must(await sb.from('applications').delete().eq('id', id).select('id')); },
      async listAppComments() {
        const { data, error } = await sb.from('application_comments').select('*');
        return error ? [] : data;
      },
      async addAppComment(appId, body) { must(await sb.from('application_comments').insert({ app_id: appId, body })); },
      async deleteAppComment(id) { must(await sb.from('application_comments').delete().eq('id', id).select('id')); },
      // ----- Banco del clan -----
      async listBank() {
        const [i, n, r] = await Promise.all([sb.from('bank_items').select('*'), sb.from('bank_info').select('*').eq('id', 1).maybeSingle(),
          sb.from('bank_requests').select('*').order('created_at', { ascending: false }).limit(300)]);
        return { items: i.error ? [] : i.data, info: (n.data || { gold: 0 }), requests: r.error ? [] : r.data };
      },
      async saveBankItem(row) {
        const { id, ...rest } = row;
        const data = { ...rest, updated_at: new Date().toISOString(), updated_by: S.uid };
        if (id) {
          const rows = must(await sb.from('bank_items').update(data).eq('id', id).select('id'));
          if (!rows.length) throw new Error('No tienes permiso para hacer eso.');
        } else must(await sb.from('bank_items').insert(data));
      },
      async deleteBankItem(id) { must(await sb.from('bank_items').delete().eq('id', id).select('id')); },
      async setBankGold(gold) {
        const rows = must(await sb.from('bank_info').update({ gold, updated_at: new Date().toISOString(), updated_by: S.uid }).eq('id', 1).select('id'));
        if (!rows.length) throw new Error('No tienes permiso para hacer eso.');
      },
      async createBankRequest(row) { must(await sb.from('bank_requests').insert({ ...row, user_id: S.uid })); },
      async updateBankRequest(id, patch) {
        const rows = must(await sb.from('bank_requests').update(patch).eq('id', id).select('id'));
        if (!rows.length) throw new Error('No tienes permiso para hacer eso.');
      },
      async deleteBankRequest(id) {
        const rows = must(await sb.from('bank_requests').delete().eq('id', id).select('id'));
        if (!rows.length) throw new Error('Ese pedido ya no se puede cancelar.');
      },
      async deliverBankRequest(id) {
        const { error } = await sb.rpc('bank_deliver', { p_req: id });
        if (error) throw new Error(error.message);
      },
      // ----- Avisos al celular -----
      async pushKey() {
        const { data, error } = await sb.functions.invoke('armory', { body: { push_key: true } });
        if (error || !data || !data.key) throw new Error('No se pudo preparar los avisos. Inténtalo más tarde.');
        return data.key;
      },
      async getPushSub(endpoint) {
        const { data, error } = await sb.from('push_subs').select('*').eq('endpoint', endpoint).maybeSingle();
        return error ? null : data;
      },
      async savePushSub(row) {
        must(await sb.from('push_subs').upsert({ ...row, user_id: S.uid }, { onConflict: 'endpoint' }));
      },
      async updatePushPrefs(endpoint, prefs) {
        must(await sb.from('push_subs').update(prefs).eq('endpoint', endpoint).select('endpoint'));
      },
      async deletePushSub(endpoint) { must(await sb.from('push_subs').delete().eq('endpoint', endpoint).select('endpoint')); },
      async pushTest() {
        must(await sb.from('push_outbox').insert({ kind: 'test', user_id: S.uid, title: '🔔 Prueba de avisos',
          body: '¡Listo! Así te llegarán los avisos de las raids.', url: './#/perfil', tag: 'test' }));
        const { data, error } = await sb.functions.invoke('armory', { body: { push_flush: true } });
        if (error) throw new Error('No se pudo enviar la prueba.');
        return data;
      },
      // ----- Jefes derrotados -----
      async listBossKills(raidId) {
        let q = sb.from('boss_kills').select('*');
        if (raidId) q = q.eq('raid_id', raidId);
        const { data, error } = await q;
        return error ? [] : data;   // si falta la migración, sin jefes
      },
      async setBossKill(raidId, instance, boss, killed) {
        if (killed) must(await sb.from('boss_kills').upsert({ raid_id: raidId, instance, boss }, { onConflict: 'raid_id,boss' }));
        else must(await sb.from('boss_kills').delete().eq('raid_id', raidId).eq('boss', boss));
      },
      // ----- Botín -----
      async listLoot({ raidId, userId } = {}) {
        let q = sb.from('loot').select('*').order('awarded_at', { ascending: false });
        if (raidId) q = q.eq('raid_id', raidId);
        if (userId) q = q.eq('user_id', userId);
        const { data, error } = await q;
        if (error) { console.warn('Botín no disponible:', error.message); return []; }
        return data;
      },
      async addLoot(rows) {
        const plain = rows.filter((r) => !r.gargul_id), fromGargul = rows.filter((r) => r.gargul_id);
        let n = 0;
        if (plain.length) n += must(await sb.from('loot').insert(plain).select('id')).length;
        if (fromGargul.length) {
          n += must(await sb.from('loot').upsert(fromGargul, { onConflict: 'gargul_id', ignoreDuplicates: true }).select('id')).length;
        }
        return n;
      },
      async updateLoot(id, patch) {
        const rows = must(await sb.from('loot').update(patch).eq('id', id).select('id'));
        if (!rows.length) throw new Error('No tienes permiso para hacer eso.');
      },
      async deleteLoot(id) {
        const rows = must(await sb.from('loot').delete().eq('id', id).select('id'));
        if (!rows.length) throw new Error('No tienes permiso para hacer eso.');
      },
      // ----- Asistencia y puntaje -----
      async listAttendance(raidId) { return must(await sb.from('attendance').select('*').eq('raid_id', raidId)); },
      // ----- Reservas suaves -----
      async listSoftReserves(raidId) {
        return must(await sb.from('soft_reserves').select('*').eq('raid_id', raidId).order('created_at'));
      },
      async addSoftReserve(row) { must(await sb.from('soft_reserves').insert(row)); },
      async deleteSoftReserve(id) {
        const rows = must(await sb.from('soft_reserves').delete().eq('id', id).select('id'));
        if (!rows.length) throw new Error('No se pudo quitar: las reservas están cerradas o no es tuya.');
      },
      async syncArmory() {
        const { data, error } = await sb.functions.invoke('armory', { body: { sync: true, region: CFG.REGION || 'us' } });
        if (error) throw new Error('No se pudo conectar con el Armory.');
        if (data && data.error) throw new Error(data.error);
        return data;
      },
      async lookupItem(id) {
        const { data, error } = await sb.functions.invoke('armory', { body: { itemId: id, region: CFG.REGION || 'us' } });
        if (error) throw new Error('No se pudo consultar a Blizzard.');
        if (data && data.error) throw new Error(data.error);
        return data;
      },
      async listAllAttendance() {
        return must(await sb.from('attendance').select('*, raid:raids(id,title,instance,starts_at,status)'));
      },
      async listAttendanceByUser(userId) {
        return must(await sb.from('attendance').select('*, raid:raids(id,title,instance,starts_at,status)').eq('user_id', userId));
      },
      async setAttendance(rows) {
        must(await sb.from('attendance').upsert(rows.map((r) => ({ ...r, marked_by: S.uid })), { onConflict: 'raid_id,user_id' }));
      },
      async clearAttendance(raidId, userId) {
        must(await sb.from('attendance').delete().eq('raid_id', raidId).eq('user_id', userId));
      },
      async listAdjustments(userId) {
        return must(await sb.from('score_adjustments').select('*').eq('user_id', userId).order('created_at', { ascending: false }));
      },
      async addAdjustment(a) { must(await sb.from('score_adjustments').insert(a)); },
      async deleteAdjustment(id) {
        const rows = must(await sb.from('score_adjustments').delete().eq('id', id).select('id'));
        if (!rows.length) throw new Error('No tienes permiso para hacer eso.');
      },
      async listSignups(raidId) { return must(await sb.from('signups').select('*').eq('raid_id', raidId)); },
      // ----- Confirmación de un toque (enlaces personales) -----
      async rsvpLinks(raidId, userIds) {
        const { data, error } = await sb.rpc('rsvp_links', { p_raid: raidId, p_users: userIds });
        if (error) throw new Error(error.message.includes('rsvp_links') ? 'Falta aplicar la actualización de la base de datos (confirmación de un toque).' : error.message);
        return Object.fromEntries((data || []).map((x) => [x.user_id, x.token]));
      },
      async rsvpInfo(token) {
        const { data, error } = await sb.rpc('rsvp_info', { p_token: token });
        if (error) return { error: 'No se pudo revisar el enlace. Inténtalo de nuevo en un momento.' };
        return data;
      },
      async rsvpSet(token, status) {
        const { data, error } = await sb.rpc('rsvp_set', { p_token: token, p_status: status });
        if (error) return { error: 'No se pudo guardar tu respuesta. Inténtalo de nuevo en un momento.' };
        return data;
      },
      // ----- Listas BiS -----
      async listBis(characterId) {
        let q = sb.from('bis_items').select('*');
        if (characterId) q = q.eq('character_id', characterId);
        const { data, error } = await q;
        if (error) { console.warn('Listas BiS no disponibles:', error.message); return []; }
        return data;
      },
      async saveBisItem(row) {
        must(await sb.from('bis_items').upsert({ ...row, updated_at: new Date().toISOString(), updated_by: S.uid }, { onConflict: 'character_id,slot' }));
      },
      async deleteBisItem(characterId, slot) {
        const rows = must(await sb.from('bis_items').delete().eq('character_id', characterId).eq('slot', slot).select('slot'));
        if (!rows.length) throw new Error('No tienes permiso para hacer eso.');
      },
      async setBisLock(characterId, locked) {
        const rows = must(await sb.from('characters').update({ bis_locked: locked }).eq('id', characterId).select('id'));
        if (!rows.length) throw new Error('No tienes permiso para hacer eso.');
      },
      async setBisSpec(characterId, spec, source) {
        must(await sb.from('characters').update({ bis_spec: spec, bis_source: source }).eq('id', characterId).select('id'));
      },
      async itemTooltip(id) {
        const { data, error } = await sb.functions.invoke('armory', { body: { tooltip: id, region: CFG.REGION || 'us' } });
        if (error) throw new Error('No se pudo cargar la ficha del ítem.');
        return data;
      },
      async wowtbcList(slug) {
        const { data, error } = await sb.functions.invoke('armory', { body: { wowtbc: slug } });
        if (error) throw new Error('No se pudo conectar con wowtbc.gg.');
        if (data && data.error) throw new Error(data.error);
        return data;
      },
      async itemNames(ids) {
        const { data, error } = await sb.functions.invoke('armory', { body: { names: ids, region: CFG.REGION || 'us' } });
        if (error || !data || !data.names) throw new Error('No se pudieron traducir los nombres.');
        return data.names;
      },
      async guildRoster() {
        const { data, error } = await sb.functions.invoke('armory', { body: { roster: true, region: CFG.REGION || 'us' } });
        if (error || !data || data.error || !Array.isArray(data.members)) return null;
        return data;
      },
      async journal() {
        const { data, error } = await sb.functions.invoke('armory', { body: { journal: true, region: CFG.REGION || 'us' } });
        if (error || !data || data.error) return null;
        return data;
      },
      async wowheadList(path) {
        const { data, error } = await sb.functions.invoke('armory', { body: { wowhead: path } });
        if (error) throw new Error('No se pudo conectar con Wowhead.');
        if (data && data.error) throw new Error(data.error);
        return data;
      },
      async listAvailability() {
        const { data, error } = await sb.from('availability').select('*');
        return error ? [] : data;
      },
      async getAvailability(userId) {
        const { data, error } = await sb.from('availability').select('*').eq('user_id', userId).maybeSingle();
        return error ? null : data;
      },
      async saveAvailability(slots, note) {
        must(await sb.from('availability').upsert({ user_id: S.uid, slots, note, updated_at: new Date().toISOString() }, { onConflict: 'user_id' }));
      },
      async saveSignup(s) {
        must(await sb.from('signups').upsert(
          { ...s, user_id: S.uid, updated_at: new Date().toISOString() },
          { onConflict: 'raid_id,user_id' }));
      },
      onChange(cb) {
        sb.channel('cambios-bd')
          .on('postgres_changes', { event: '*', schema: 'public' }, () => cb())
          .subscribe();
      },
      onAuthChange(cb) { sb.auth.onAuthStateChange((event) => cb(event)); },
    };
  }

  let api;
  try {
    api = DEMO ? makeDemoApi() : makeSupabaseApi();
  } catch (e) {
    console.error(e);
    $('#view').innerHTML = `<div class="panel"><h2>No se pudo iniciar</h2>
      <p>Revisa que <code>config.js</code> tenga la URL y la key correctas de Supabase.</p>
      <p class="muted small">${esc(errMsg(e))}</p></div>`;
    return;
  }

  // =================================================================
  //  ESTADO Y ARRANQUE
  // =================================================================
  const S = { uid: null, me: null, settings: {} };
  const dkpOn = () => S.settings.dkp_enabled === 'true';
  const loadSettings = async () => {
    S.settings = (await api.getSettings().catch(() => null)) || {};
    S.bench = Object.fromEntries(((await api.listBench().catch(() => [])) || []).map((x) => [x.user_id, x.bench]));
    if (!journalData) loadJournal();   // en segundo plano: nombres reales de los jefes
  };

  // Video de fondo: se quita si la persona pidió menos animación o ahorro de datos,
  // y se pausa cuando la pestaña no está a la vista (ahorra batería).
  function setupBgVideo() {
    const box = $('#bgVideo'); const v = box && box.querySelector('video');
    if (!v) return;
    const calm = matchMedia('(prefers-reduced-motion: reduce)').matches || (navigator.connection && navigator.connection.saveData);
    if (calm) { v.remove(); return; }
    v.play().catch(() => {});
    document.addEventListener('visibilitychange', () => { if (document.hidden) v.pause(); else v.play().catch(() => {}); });
  }

  async function boot() {
    document.title = (CFG.CLAN_NAME || 'Clan') + ' · Raid Planner';
    $('#clanName').textContent = CFG.CLAN_NAME || 'Raid Planner';
    $('#demoBanner').hidden = !DEMO;
    setupBgVideo();

    try {
      S.uid = await api.session();
    } catch (e) {
      console.error(e);
      S.uid = null;
    }

    // Enlace de confirmación de un toque: funciona sin iniciar sesión
    if (/^#\/c\//.test(location.hash)) {
      window.addEventListener('hashchange', () => { if (/^#\/c\//.test(location.hash)) renderRsvp(); else location.reload(); });
      return renderRsvp();
    }

    // Postular al clan: también funciona sin iniciar sesión
    if (!S.uid) {
      bindPublicHash();
      return /^#\/postular/.test(location.hash) ? renderApply() : renderLogin();
    }

    S.me = await api.getProfile(S.uid).catch(() => null);
    if (!S.me) {
      $('#topbar').hidden = true;
      $('#view').innerHTML = `<div class="panel login"><h2>Falta tu perfil</h2>
        <p>Iniciaste sesión, pero la base de datos no creó tu perfil. Lo más probable es que falte ejecutar
        <code>schema.sql</code> en Supabase (Fase 1).</p>
        <button class="btn" data-action="logout">Cerrar sesión</button></div>`;
      return;
    }

    await loadSettings();
    renderShell();
    if (!location.hash || location.hash === '#' || location.hash === '#/') location.hash = '#/inicio';
    else route();
  }

  // Cambios en tiempo real: si estás escribiendo en un campo, se espera a que termines
  let listening = false;
  let pendingRefresh = false;
  const typing = () => {
    const a = document.activeElement;
    return !!a && $('#view').contains(a) && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName);
  };
  function startListeners() {
    if (listening) return;
    listening = true;
    window.addEventListener('hashchange', route);
    api.onChange(debounce(async () => {
      if (!S.uid) return;
      S.me = (await api.getProfile(S.uid).catch(() => null)) || S.me;
      await loadSettings();
      renderUserBox();
      if (typing()) { pendingRefresh = true; return; }
      route();
    }, 300));
    document.addEventListener('focusout', () => setTimeout(() => {
      if (pendingRefresh && !typing()) { pendingRefresh = false; route(); }
    }, 300));
    if (api.onAuthChange) {
      api.onAuthChange((event) => { if (event === 'SIGNED_OUT') { S.uid = null; S.me = null; renderLogin(); } });
    }
  }

  // =================================================================
  //  PANTALLA DE INICIO DE SESIÓN
  // =================================================================
  // Páginas que se ven sin iniciar sesión (postular y confirmar con un toque)
  let publicHashBound = false;
  function bindPublicHash() {
    if (publicHashBound) return;
    publicHashBound = true;
    window.addEventListener('hashchange', () => {
      if (S.uid) return;
      if (/^#\/postular/.test(location.hash)) renderApply();
      else if (/^#\/c\//.test(location.hash)) renderRsvp();
      else renderLogin();
    });
  }

  async function renderLogin() {
    bindPublicHash();
    $('#topbar').hidden = true;
    document.body.classList.add('is-public');
    const clan = esc(CFG.CLAN_NAME || 'nuestro clan');
    let body;
    if (DEMO) {
      const users = await api.demoUsers();
      body = `
        <p class="muted">Estás en <strong>modo demo</strong>. Elige con qué usuario de ejemplo entrar
        para probar los distintos permisos:</p>
        <div class="demo-users">
          ${users.map((u) => `<button class="btn" data-action="demo-login" data-id="${esc(u.id)}">
            Entrar como ${esc(u.display_name)} &nbsp;${roleBadge(u.role)}</button>`).join('')}
        </div>
        <button class="btn small" data-action="demo-reset">Reiniciar datos de ejemplo</button>
        <p class="muted small" style="margin-top:16px">Cuando pongas tus datos de Supabase en <code>config.js</code>,
        aquí aparecerá el botón “Entrar con Discord”.</p>`;
    } else {
      body = `
        <p class="muted">Inicia sesión con tu cuenta de Discord para ver las raids, inscribirte y armar tu perfil.</p>
        <button class="btn discord" data-action="login">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M20.3 4.4A19.8 19.8 0 0 0 15.4 3l-.6 1.3a18.3 18.3 0 0 0-5.5 0L8.6 3a19.7 19.7 0 0 0-4.9 1.5C.6 9.1-.3 13.6.1 18.1a19.9 19.9 0 0 0 6 3l1.3-2a12.9 12.9 0 0 1-2-1l.5-.4a14.2 14.2 0 0 0 12.2 0l.5.4c-.6.4-1.3.7-2 1l1.3 2a19.8 19.8 0 0 0 6-3c.5-5.2-.8-9.7-3.6-13.7ZM8 15.3c-1.2 0-2.2-1.1-2.2-2.4S6.8 10.5 8 10.5s2.2 1.1 2.2 2.4-1 2.4-2.2 2.4Zm8 0c-1.2 0-2.2-1.1-2.2-2.4s1-2.4 2.2-2.4 2.2 1.1 2.2 2.4-1 2.4-2.2 2.4Z"/></svg>
          Entrar con Discord
        </button>`;
    }
    $('#view').innerHTML = `
      <div class="login">
        <img class="login-logo" src="media/logo.webp" alt="" width="720" height="384">
        <h1 class="sr-only">${clan}</h1>
        <p class="login-sub">Raid Planner</p>
        <div class="panel">${body}</div>
        <p class="muted small" style="margin-top:14px">¿Quieres unirte al clan? <a href="#/postular">📝 Postula aquí</a></p>
      </div>`;
  }

  // =================================================================
  //  BARRA SUPERIOR Y MENÚ
  // =================================================================
  function renderShell() {
    $('#topbar').hidden = false;
    document.body.classList.remove('is-public');
    renderUserBox();
    startListeners();
  }

  function renderUserBox() {
    if (!S.me) return;
    $('#userChip').innerHTML = `${avatarHtml(S.me)}<span class="name">${esc(S.me.display_name)}</span><svg class="ico caret"><use href="#i-down"/></svg>`;
    $('#userChip').setAttribute('aria-label', 'Tu cuenta: ' + S.me.display_name);
    $('#userBox').innerHTML = `
      <div class="um-head">${avatarHtml(S.me, 'lg')}<div><div class="name">${esc(S.me.display_name)}</div>${roleBadge(S.me.role)}</div></div>
      <a href="#/perfil" data-route="perfil"><svg class="ico"><use href="#i-user"/></svg>Mi perfil</a>
      <button type="button" data-action="install" id="installBtn" ${installReady() ? '' : 'hidden'}><svg class="ico"><use href="#i-phone"/></svg>Instalar app</button>
      <button type="button" data-action="logout" class="um-out"><svg class="ico"><use href="#i-out"/></svg>Cerrar sesión</button>`;
    refreshAppBadge();
    document.querySelectorAll('a[data-route="ajustes"]').forEach((a) => { a.hidden = S.me.role !== 'admin'; });
  }

  function setActiveNav(name) {
    document.querySelectorAll('#nav a[data-route], #tabbar a[data-route], #sheet a[data-route], #userBox a[data-route]').forEach((a) => {
      a.classList.toggle('active', a.dataset.route === name);
      if (a.dataset.route === name) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    });
    $('#navMoreBtn').classList.toggle('active', !!$('#navMore a.active'));
    $('#sheetBtn').classList.toggle('active', !!$('#sheet a.active'));
    $('#userChip').classList.toggle('active', name === 'perfil');
    closeMenus();
  }

  // Menús desplegables: "Más" (escritorio), cuenta del usuario y la hoja "Más" del celular
  function closeMenus(except) {
    [['#navMore', '#navMoreBtn'], ['#userMenu', '#userChip']].forEach(([box, btn]) => {
      if (box === except) return;
      $(box).classList.remove('open'); $(btn).setAttribute('aria-expanded', 'false');
    });
    if (except !== '#sheet') toggleSheet(false);
  }
  function toggleMenu(box, btn) {
    const open = !$(box).classList.contains('open');
    closeMenus(box);
    $(box).classList.toggle('open', open);
    $(btn).setAttribute('aria-expanded', String(open));
    if (open) { const f = $(box + ' a:not([hidden]), ' + box + ' button:not([hidden]):not(' + btn + ')'); if (f && f !== $(btn)) f.focus({ preventScroll: true }); }
  }
  function toggleSheet(open) {
    const sh = $('#sheet');
    if (!sh) return;
    if (open) { sh.hidden = false; requestAnimationFrame(() => sh.classList.add('open')); }
    else if (!sh.hidden) { sh.classList.remove('open'); setTimeout(() => { if (!sh.classList.contains('open')) sh.hidden = true; }, 200); }
    $('#sheetBtn').setAttribute('aria-expanded', String(!!open));
  }

  // =================================================================
  //  RUTAS (las pantallas)
  // =================================================================
  async function route() {
    if (!S.uid) return;
    const parts = (location.hash.replace(/^#\/?/, '') || 'inicio').split('/');
    const name = parts[0];
    setActiveNav(name === 'perfil' && parts[1] && parts[1] !== S.uid ? 'jugadores' : name === 'raid' ? 'calendario' : name === 'core' ? 'cores' : name);
    try {
      switch (name) {
        case 'inicio':     return await viewHome();
        case 'perfil':     return await viewProfile(parts[1] || S.uid);
        case 'jugadores':  return await viewPlayers();
        case 'hermandad':  return await viewGuild();
        case 'calendario': return await viewCalendar(parts[1]);
        case 'raid':       return await viewRaid(parts[1]);
        case 'c':          return await renderRsvp();
        case 'cores':      return await viewCores();
        case 'core':       return await viewCore(parts[1]);
        case 'botin':      return await viewLoot();
        case 'bis':        return parts[1] ? await viewBisChar(parts[1]) : await viewBisAll();
        case 'ajustes':    return await viewSettings();
        case 'banco':      return await viewBank();
        case 'guia':       return viewGuide();
        case 'estadisticas': return await viewStats();
        case 'postular':   return renderApply();
        case 'postulaciones': return await viewApplications();
        default:           location.hash = '#/inicio';
      }
    } catch (e) {
      console.error(e);
      $('#view').innerHTML = `<div class="panel"><h2>Algo salió mal</h2><p class="muted">${esc(errMsg(e))}</p></div>`;
    }
  }

  function viewComing(icon, title, text) {
    $('#view').innerHTML = `<div class="panel coming"><div class="icon">${icon}</div><h1>${esc(title)}</h1>
      <p class="muted">${esc(text)}</p></div>`;
  }

  // =================================================================
  //  LISTA DE ESPERA
  // =================================================================
  // Tamaño de una raid: el de su core o el de la raid de Forever
  const raidSize = (r, core) => (core && core.size) || (raidByName(r && r.instance) || {}).size || 40;
  // Confirmados y lista de espera, por orden de llegada al marcar "Voy" (igual que en la base de datos)
  // Con rotación justa (Ajustes), primero quien se quedó más veces en la banca; igual que raid_lineup() en la base de datos
  const fairBench = () => S.settings.fair_bench !== 'false';
  const benchOf = (uid) => (fairBench() && S.bench ? S.bench[uid] || 0 : 0);
  function splitGoing(signups, size) {
    const key = (s) => String(s.voy_at || s.updated_at || '');
    const voy = signups.filter((s) => s.status === 'voy')
      .sort((a, b) => benchOf(b.user_id) - benchOf(a.user_id) || key(a).localeCompare(key(b)) || String(a.user_id).localeCompare(String(b.user_id)));
    return { going: voy.slice(0, size), waiting: voy.slice(size) };
  }

  // =================================================================
  //  AGREGAR AL CALENDARIO (Google Calendar o archivo .ics)
  // =================================================================
  const calStamp = (d) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  function raidCalendarInfo(r) {
    const start = new Date(r.starts_at);
    const end = new Date(start.getTime() + (r.duration_min || 180) * 60000);
    const link = `${SITE_URL()}#/raid/${r.id}`;
    const title = `${r.title} · ${CFG.CLAN_NAME || 'Raid'}`;
    const details = [r.instance ? `Raid: ${r.instance}` : '', r.notes || '', `Inscripciones: ${link}`].filter(Boolean).join('\n');
    return { start, end, link, title, details, location: `WoW Forever${r.instance ? ' – ' + r.instance : ''}` };
  }
  function googleCalUrl(r) {
    const c = raidCalendarInfo(r);
    return 'https://calendar.google.com/calendar/render?action=TEMPLATE' +
      `&text=${encodeURIComponent(c.title)}&dates=${calStamp(c.start)}/${calStamp(c.end)}` +
      `&details=${encodeURIComponent(c.details)}&location=${encodeURIComponent(c.location)}`;
  }
  function downloadIcs(r) {
    const c = raidCalendarInfo(r);
    const e = (s) => String(s).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
    const ics = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Horda de aventura//Raid Planner//ES', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
      'BEGIN:VEVENT', `UID:raid-${r.id}@raid-planner`, `DTSTAMP:${calStamp(new Date())}`, `DTSTART:${calStamp(c.start)}`, `DTEND:${calStamp(c.end)}`,
      `SUMMARY:${e(c.title)}`, `LOCATION:${e(c.location)}`, `DESCRIPTION:${e(c.details)}`, `URL:${c.link}`,
      'BEGIN:VALARM', 'TRIGGER:-PT30M', 'ACTION:DISPLAY', `DESCRIPTION:${e(r.title + ' en 30 minutos')}`, 'END:VALARM',
      'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
    const url = URL.createObjectURL(new Blob([ics], { type: 'text/calendar;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url; a.download = `raid-${ymd(c.start)}-${norm(r.title).replace(/[^a-z0-9]+/g, '-')}.ics`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }
  const calButtonsHtml = (r) => `<div class="btn-row cal-btns">
    <a class="btn small" href="${esc(googleCalUrl(r))}" target="_blank" rel="noopener">📅 Google Calendar</a>
    <button class="btn small" data-action="ics" data-id="${esc(r.id)}" title="Para el calendario del iPhone, Outlook u otros. Incluye una alarma 30 minutos antes.">📲 Calendario del celular (.ics)</button>
  </div>`;

  // =================================================================
  //  DISPONIBILIDAD SEMANAL
  // =================================================================
  const AV_DAYS = [[1, 'Lun'], [2, 'Mar'], [3, 'Mié'], [4, 'Jue'], [5, 'Vie'], [6, 'Sáb'], [7, 'Dom']];
  const AV_SLOTS = [['manana', 'Mañana', '8–13 h'], ['tarde', 'Tarde', '13–19 h'], ['noche', 'Noche', '19–23 h'], ['trasnoche', 'Trasnoche', '23–2 h']];

  // Cuadro de casillas (editable para el dueño, solo lectura para el resto)
  function availabilityGrid(slots, editable) {
    const on = new Set(slots || []);
    return `<div class="table-wrap"><table class="av-grid">
      <thead><tr><th></th>${AV_DAYS.map(([, l]) => `<th>${l}</th>`).join('')}</tr></thead>
      <tbody>${AV_SLOTS.map(([k, l, h]) => `<tr><th class="av-slot">${l}<span class="muted small">${h}</span></th>${AV_DAYS.map(([d, dl]) => {
        const id = `${d}-${k}`;
        return `<td>${editable ? `<label class="av-cell${on.has(id) ? ' on' : ''}"><input type="checkbox" name="av" value="${id}" ${on.has(id) ? 'checked' : ''} aria-label="${dl} ${l}"></label>`
          : `<span class="av-cell${on.has(id) ? ' on' : ''}">${on.has(id) ? '✓' : ''}</span>`}</td>`; }).join('')}</tr>`).join('')}</tbody>
    </table></div>`;
  }

  function availabilityPanel(av, own) {
    if (!own && !(av && av.slots && av.slots.length)) return '';
    return `<div class="panel" id="disponibilidad">
      <div class="panel-head"><h2>🗓️ ${own ? 'Mi disponibilidad' : 'Disponibilidad'}</h2>
        ${av && av.updated_at ? `<span class="muted small">Actualizada el ${esc(new Date(av.updated_at).toLocaleDateString('es-CL'))}</span>` : ''}</div>
      ${own ? '<p class="muted small" style="margin-top:0">Marca los días y horarios en que normalmente puedes jugar. Los líderes lo usan para elegir el mejor día de raid.</p>' : ''}
      ${availabilityGrid(av && av.slots, own)}
      ${own ? `<div class="field" style="margin-top:10px"><label for="av-note">Nota (opcional)</label>
          <input id="av-note" maxlength="120" placeholder="Ej: los viernes llego a las 21:30" value="${esc((av && av.note) || '')}"></div>
        <div class="btn-row" style="margin-top:10px"><button class="btn primary" data-action="save-av">Guardar disponibilidad</button></div>`
        : av.note ? `<p class="small" style="margin:8px 0 0">📝 ${esc(av.note)}</p>` : ''}
    </div>`;
  }

  // Mapa de calor del clan (en el Calendario)
  const avFilter = { core: '' };
  async function availabilityHeatmap() {
    const [all, profiles, cores, chars, members] = await Promise.all([api.listAvailability(), api.listProfiles(), api.listCores(),
      api.listCharacters(), api.listAllCoreMembers()]);
    const pById = byId(profiles), cById = byId(chars);
    const mainByUser = {}; chars.forEach((c) => { if (c.is_main) mainByUser[c.user_id] = c; });
    const visibleCores = cores.filter((c) => c.published || isLeader());
    if (avFilter.core && !visibleCores.some((c) => c.id === avFilter.core)) avFilter.core = '';
    const inCore = avFilter.core ? new Set(members.filter((m) => m.core_id === avFilter.core).map((m) => (cById[m.character_id] || {}).user_id)) : null;
    const people = profiles.filter((p) => !inCore || inCore.has(p.id)).map((p) => p.id);
    const rows = all.filter((a) => people.includes(a.user_id) && pById[a.user_id]);
    const count = {};
    rows.forEach((a) => (a.slots || []).forEach((s) => { (count[s] = count[s] || []).push(a.user_id); }));
    const max = Math.max(1, ...Object.values(count).map((x) => x.length));
    const nameOf = (u) => (mainByUser[u] ? fullName(mainByUser[u]) : pById[u].display_name);
    const best = Object.entries(count).sort((a, b) => b[1].length - a[1].length).slice(0, 3)
      .map(([k, us]) => { const [d, s] = k.split('-'); return `${AV_DAYS[+d - 1][1]} ${AV_SLOTS.find((x) => x[0] === s)[1].toLowerCase()} (${us.length})`; });
    return `<div class="panel" id="heatmap">
      <div class="panel-head"><h2>📊 Disponibilidad del clan</h2>
        <select id="av-core" aria-label="Filtrar por core"><option value="">Todo el clan</option>
          ${visibleCores.map((c) => `<option value="${esc(c.id)}" ${avFilter.core === c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></div>
      ${rows.length ? `<div class="table-wrap"><table class="av-grid heat">
        <thead><tr><th></th>${AV_DAYS.map(([, l]) => `<th>${l}</th>`).join('')}</tr></thead>
        <tbody>${AV_SLOTS.map(([k, l, h]) => `<tr><th class="av-slot">${l}<span class="muted small">${h}</span></th>${AV_DAYS.map(([d]) => {
          const us = count[`${d}-${k}`] || [];
          const a = us.length / max;
          return `<td><span class="av-cell heat-cell" style="--a:${a.toFixed(2)}" title="${esc(us.map(nameOf).join(', ') || 'Nadie')}">${us.length || ''}</span></td>`; }).join('')}</tr>`).join('')}</tbody>
      </table></div>
      <p class="small" style="margin:8px 0 0">⭐ Mejores horarios: <b>${best.join(' · ') || '—'}</b></p>
      <p class="muted small" style="margin:4px 0 0">${rows.length} de ${people.length} jugadores marcaron su disponibilidad. Pasa el mouse sobre una casilla para ver quiénes. Cada uno la marca en <a href="#/perfil">Mi perfil</a>.</p>`
      : `<div class="empty">Nadie ha marcado su disponibilidad todavía. Cada jugador la marca en <a href="#/perfil">Mi perfil → 🗓️ Mi disponibilidad</a>.</div>`}
    </div>`;
  }

  // ---------- Calendario ----------
  async function viewCalendar(ym) {
    const now = new Date();
    let y = now.getFullYear(), m = now.getMonth();
    if (/^\d{4}-\d{2}$/.test(ym || '')) { y = +ym.slice(0, 4); m = +ym.slice(5) - 1; }
    const first = new Date(y, m, 1);
    const offset = (first.getDay() + 6) % 7; // la semana empieza el lunes
    const daysInMonth = new Date(y, m + 1, 0).getDate();
    const weeks = Math.ceil((offset + daysInMonth) / 7);
    const gridStart = new Date(y, m, 1 - offset);
    const gridEnd = new Date(y, m, 1 - offset + weeks * 7);
    const raids = await api.listRaids(gridStart.toISOString(), gridEnd.toISOString());

    const byDay = {};
    raids.forEach((r) => { const k = ymd(new Date(r.starts_at)); (byDay[k] = byDay[k] || []).push(r); });
    const todayKey = ymd(now);
    const leader = isLeader();

    let cells = '';
    for (let i = 0; i < weeks * 7; i++) {
      const d = new Date(y, m, 1 - offset + i);
      const k = ymd(d);
      const out = d.getMonth() !== m;
      const past = k < todayKey;
      const list = byDay[k] || [];
      cells += `
        <div class="cal-day${out ? ' out' : ''}${k === todayKey ? ' today' : ''}">
          <div class="cal-num"><span>${d.getDate()}</span>
            ${leader && !past ? `<button class="cal-add" data-action="new-raid" data-date="${k}" title="Programar raid este día" aria-label="Programar raid el ${d.getDate()}">+</button>` : ''}
          </div>
          ${list.map((r) => `<a class="cal-raid st-${esc(r.status)}" href="#/raid/${esc(r.id)}" title="${esc(r.title)}">
              <span class="t">${hm(new Date(r.starts_at))}</span> <span class="n">${esc(r.title)}</span></a>`).join('')}
        </div>`;
    }

    const monthRaids = raids.filter((r) => new Date(r.starts_at).getMonth() === m);
    $('#view').innerHTML = `
      <div class="panel">
        <div class="panel-head">
          <div class="cal-nav">
            <a class="btn small" href="#/calendario/${ymKey(new Date(y, m - 1, 1))}" aria-label="Mes anterior">‹</a>
            <h2>${cap(MONTHS[m])} ${y}</h2>
            <a class="btn small" href="#/calendario/${ymKey(new Date(y, m + 1, 1))}" aria-label="Mes siguiente">›</a>
            ${ymKey(now) !== ymKey(first) ? `<a class="btn small" href="#/calendario">Hoy</a>` : ''}
          </div>
          ${leader ? `<button class="btn primary" data-action="new-raid">+ Programar raid</button>` : ''}
        </div>
        <div class="cal">
          ${WEEKDAYS.map((w) => `<div class="cal-wd">${w}</div>`).join('')}
          ${cells}
        </div>
        <div class="cal-legend small muted">
          ${Object.entries(RAID_STATUS).map(([k, s]) => `<span><i class="dot st-${k}"></i>${s.label}</span>`).join('')}
        </div>
      </div>

      <div class="panel">
        <div class="panel-head"><h2>Raids de ${MONTHS[m]}</h2></div>
        ${monthRaids.length ? `<div class="raid-list">${monthRaids.map(raidRow).join('')}</div>`
          : `<div class="empty">No hay raids programadas este mes.${leader ? ' Usa “Programar raid” para crear una.' : ''}</div>`}
      </div>
      <div id="heatmapWrap"></div>
      ${calendarSyncHtml()}`;
    const renderHeat = async () => {
      const wrap = $('#heatmapWrap');
      if (!wrap) return;
      wrap.innerHTML = await availabilityHeatmap();
      const sel = $('#av-core');
      if (sel) sel.addEventListener('change', () => { avFilter.core = sel.value; renderHeat(); });
    };
    await renderHeat();
  }

  function raidRow(r) {
    const d = new Date(r.starts_at);
    const st = RAID_STATUS[r.status] || RAID_STATUS.programada;
    return `<a class="raid-row st-${esc(r.status)}" href="#/raid/${esc(r.id)}">
      <div class="raid-date"><span class="day">${d.getDate()}</span><span class="mon">${MONTHS[d.getMonth()].slice(0, 3)}</span></div>
      <div class="raid-info">
        <div class="raid-title">${esc(r.title)}</div>
        <div class="muted small">${fmtLongDate(d)} · ${hm(d)}${r.instance ? ' · ' + esc(r.instance) : ''}</div>
      </div>
      <span class="badge st-${esc(r.status)}">${st.icon} ${st.label}</span>
    </a>`;
  }

  // ---------- Detalle de raid ----------
  async function viewRaid(id) {
    const [r, profiles, chars, signups, cores, attendance, bisItems, loot, kills] = await Promise.all([
      api.getRaid(id), api.listProfiles(), api.listCharacters(), api.listSignups(id), api.listCores(), api.listAttendance(id),
      api.listBis(), api.listLoot({ raidId: id }), api.listBossKills(id)]);
    if (!r) {
      $('#view').innerHTML = `<div class="panel"><h2>Raid no encontrada</h2><a href="#/calendario">Volver al calendario</a></div>`;
      return;
    }
    const core = cores.find((c) => c.id === r.core_id) || null;
    const members = core ? await api.listCoreMembers(core.id) : [];
    const pById = Object.fromEntries(profiles.map((p) => [p.id, p]));
    const cById = Object.fromEntries(chars.map((c) => [c.id, c]));
    const mainByUser = {};
    chars.forEach((c) => { if (c.is_main) mainByUser[c.user_id] = c; });
    const charOf = (s) => cById[s.character_id] || mainByUser[s.user_id] || null;

    const d = new Date(r.starts_at);
    const st = RAID_STATUS[r.status] || RAID_STATUS.programada;
    const leader = isLeader();
    const size = raidSize(r, core);
    const { going, waiting } = splitGoing(signups, size);
    const myWait = waiting.findIndex((s) => s.user_id === S.uid);
    const count = { tanque: 0, sanador: 0, dps: 0 };
    going.forEach((s) => { const c = charOf(s); count[c ? c.role : 'dps']++; });

    // Miembros del core que aún no responden
    const answered = new Set(signups.map((s) => s.user_id));
    const pendingUsers = [...new Set(members.map((mm) => cById[mm.character_id] && cById[mm.character_id].user_id).filter(Boolean))]
      .filter((uid) => !answered.has(uid));

    const mine = signups.find((s) => s.user_id === S.uid);
    const myChars = chars.filter((c) => c.user_id === S.uid).sort((a, b) => (b.is_main - a.is_main) || a.name.localeCompare(b.name));
    const myCharId = (mine && mine.character_id) || (myChars[0] && myChars[0].id);

    const personHtml = (s) => {
      const c = charOf(s), p = pById[s.user_id];
      return `<div class="signup-row">
        <div>${c ? `<span class="cls" style="--cls:${classColor(c.class)}">${esc(fullName(c))}</span>` : ''}
          <a class="muted small" href="#/perfil/${esc(s.user_id)}">${esc(p ? p.display_name : 'Jugador')}</a>
          ${s.status === 'voy' && benchOf(s.user_id) ? `<span class="bench-tag" title="Se quedó ${benchOf(s.user_id)} ${benchOf(s.user_id) === 1 ? 'vez' : 'veces'} en la banca en los últimos 60 días: tiene prioridad">🪑 ${benchOf(s.user_id)}</span>` : ''}</div>
        ${s.comment ? `<div class="small muted">💬 ${esc(s.comment)}</div>` : ''}
      </div>`;
    };
    const roleGroup = (role) => {
      const list = going.filter((s) => { const c = charOf(s); return (c ? c.role : 'dps') === role; });
      return `<div class="role-col"><h3>${ROLES[role].icon} ${ROLES[role].label} (${list.length})</h3>
        ${list.length ? list.map(personHtml).join('') : '<p class="muted small">Nadie todavía</p>'}</div>`;
    };
    const simpleList = (status) => {
      const list = signups.filter((s) => s.status === status);
      return list.length ? list.map(personHtml).join('') : '<p class="muted small">Nadie</p>';
    };

    $('#view').innerHTML = `
      <p><a href="#/calendario/${ymKey(d)}" class="small">‹ Volver al calendario</a></p>
      <div class="panel">
        <div class="panel-head">
          <div>
            <h1 style="margin-bottom:4px">${esc(r.title)}</h1>
            <span class="badge st-${esc(r.status)}">${st.icon} ${st.label}</span>
          </div>
          ${leader ? `<div class="btn-row">
            <button class="btn small" data-action="edit-raid" data-id="${esc(r.id)}">✏️ Editar</button>
            ${r.status === 'programada' ? `
              <button class="btn small" data-action="raid-status" data-status="completada" data-id="${esc(r.id)}">✅ Marcar completada</button>
              <button class="btn small danger" data-action="raid-status" data-status="cancelada" data-id="${esc(r.id)}">Cancelar raid</button>`
            : `<button class="btn small" data-action="raid-status" data-status="programada" data-id="${esc(r.id)}">↩️ Volver a programada</button>`}
            <button class="btn small danger" data-action="del-raid" data-id="${esc(r.id)}">🗑️ Borrar</button>
          </div>` : ''}
        </div>
        <div class="raid-facts">
          <div><span class="muted small">Fecha</span><div>🗓️ ${fmtLongDate(d)}</div></div>
          <div><span class="muted small">Hora</span><div>🕘 ${hm(d)} · ${fmtDuration(r.duration_min || 180)}</div></div>
          <div><span class="muted small">Instancia</span><div>🏰 ${esc(r.instance || '—')}</div></div>
          <div><span class="muted small">Core</span><div>👥 ${core ? esc(core.name) + ` (${core.size})` : 'Abierta a todos'}</div></div>
        </div>
        ${r.notes ? `<p class="raid-notes">📝 ${esc(r.notes)}</p>` : ''}
        ${r.status === 'programada' ? calButtonsHtml(r) : ''}
      </div>

      <div class="panel">
        <div class="panel-head"><h2>Mi inscripción</h2>
          ${mine ? (myWait >= 0 ? `<span class="badge st-programada">⏳ En lista de espera (#${myWait + 1})</span>`
            : `<span class="badge">${SIGNUP_STATUS[mine.status].icon} ${SIGNUP_STATUS[mine.status].label}</span>`) : ''}</div>
        ${r.status !== 'programada' ? `<p class="muted">Esta raid está ${st.label.toLowerCase()}; ya no se puede cambiar la inscripción.</p>`
        : !myChars.length ? `<p class="muted">Para inscribirte primero <a href="#/perfil">agrega un personaje en tu perfil</a>.</p>`
        : `<div class="form-grid">
            <div class="field"><label for="su-char">Personaje</label>
              <select id="su-char">${myChars.map((c) => `<option value="${esc(c.id)}" ${c.id === myCharId ? 'selected' : ''}>
                ${esc(fullName(c))} · ${esc(c.class)} ${ROLES[c.role].icon}</option>`).join('')}</select></div>
            <div class="field"><label for="su-comment">Comentario (opcional)</label>
              <input id="su-comment" maxlength="140" placeholder="Ej: llego 15 min tarde" value="${esc(mine ? mine.comment : '')}"></div>
          </div>
          <div class="signup-btns">
            ${Object.entries(SIGNUP_STATUS).map(([k, s]) => `<button class="btn su-${k}${mine && mine.status === k ? ' active' : ''}"
              data-action="signup" data-status="${k}" data-id="${esc(r.id)}">${s.icon} ${s.label}</button>`).join('')}
          </div>
          <p class="muted small" style="margin:8px 0 0">${myWait >= 0 ? `La raid está llena (${size}). Eres el #${myWait + 1} de la lista de espera: si alguien se baja, entras automáticamente.`
            : mine ? 'Puedes cambiar tu respuesta cuando quieras.' : going.length >= size ? `⚠️ La raid está llena: si marcas “Voy” quedas en la lista de espera.` : 'Elige una opción para responder.'}</p>`}
      </div>

      <div class="panel">
        <div class="panel-head">
          <h2>Inscritos: ${going.length}/${size}</h2>
          <div class="role-counts">🛡️ ${count.tanque} · 💚 ${count.sanador} · ⚔️ ${count.dps}</div>
        </div>
        ${(() => {
          // Aviso: inscritos sin la sintonía que pide esta instancia
          const att = attuneForInstance(r.instance);
          if (!att) return '';
          const missing = going.map(charOf).filter((c) => c && !reqOf(c).attune.includes(att.id));
          return missing.length ? `<div class="warnings" style="margin-bottom:12px">⚠️ Sin “${esc(att.label)}” (según su perfil): ${missing.map((c) => esc(fullName(c))).join(', ')}</div>` : '';
        })()}
        ${compositionHtml(going.map(charOf).filter(Boolean), size, r.instance)}
        <div class="roles-grid">${roleGroup('tanque')}${roleGroup('sanador')}${roleGroup('dps')}</div>
        <div class="roles-grid" style="margin-top:14px">
          ${waiting.length ? `<div class="role-col waitlist"><h3>⏳ Lista de espera (${waiting.length})</h3>
            ${waiting.map((s, i) => `<div class="wait-row"><span class="wait-n">${i + 1}</span>${personHtml(s)}</div>`).join('')}</div>` : ''}
          <div class="role-col"><h3>🤔 Tal vez (${signups.filter((s) => s.status === 'tal_vez').length})</h3>${simpleList('tal_vez')}</div>
          <div class="role-col"><h3>❌ No pueden (${signups.filter((s) => s.status === 'no_puedo').length})</h3>${simpleList('no_puedo')}</div>
          ${core ? `<div class="role-col"><h3>⏳ Aún no responden (${pendingUsers.length})</h3>
            ${pendingUsers.length ? pendingUsers.map((uid) => {
              const c = mainByUser[uid], p = pById[uid];
              return `<div class="signup-row"><div>${c ? `<span class="cls" style="--cls:${classColor(c.class)}">${esc(fullName(c))}</span> ` : ''}
                <a class="muted small" href="#/perfil/${esc(uid)}">${esc(p ? p.display_name : 'Jugador')}</a></div></div>`;
            }).join('') : '<p class="muted small">¡Todos respondieron!</p>'}</div>` : ''}
        </div>
      </div>

      ${bossPanelHtml(r, kills, leader)}
      ${raidBisHtml(r, { participants: [...going, ...waiting].map(charOf).filter(Boolean), bisItems, leader })}
      ${raidLootHtml(r, { loot, leader, cById, pById })}
      ${leader ? waRaidPanel(r, { signups, members, attendance, core, pById, cById, mainByUser }) : ''}
      ${attendanceHtml(r, { leader, signups, members, attendance, profiles, pById, cById, mainByUser })}`;
  }

  // ---------- Revisión de composición (inscritos que van) ----------
  const RAID_UTILS = [
    { cls: ['Sacerdote'], txt: 'Palabra de poder: entereza' },
    { cls: ['Mago'], txt: 'Intelecto Arcano y Eliminar maldición' },
    { cls: ['Druida'], txt: 'Marca de lo Salvaje y Renacer (resurrección en combate)' },
    { cls: ['Guerrero'], txt: 'Grito de batalla y Hender armadura' },
    { cls: ['Brujo'], txt: 'Ritual de invocación y Piedra de alma' },
    { cls: ['Chamán', 'Paladín'], txt: 'Tótems (chamán) o Bendiciones (paladín)' },
  ];
  const INSTANCE_UTILS = {
    ony: [{ cls: ['Chamán', 'Sacerdote'], txt: 'Contra el miedo de la fase 3: Tótem de tremor o Protección contra el miedo' }],
  };
  function compositionHtml(chars, size, instance) {
    const fr = raidByName(instance);
    const t = targetComp(size);
    const n = { tanque: 0, sanador: 0, dps: 0 }, byClass = {};
    chars.forEach((c) => { n[c.role]++; byClass[c.class] = (byClass[c.class] || 0) + 1; });
    const roleBox = (k) => {
      const ok = n[k] >= t[k];
      return `<div class="comp-role${ok ? ' ok' : ''}"><span>${ROLES[k].icon} ${ROLES[k].label}</span>
        <b>${n[k]}/${t[k]}</b>${ok ? '<span class="comp-ok">✓</span>' : `<span class="comp-miss">faltan ${t[k] - n[k]}</span>`}</div>`;
    };
    const utils = [...RAID_UTILS, ...((fr && INSTANCE_UTILS[fr.id]) || [])];
    const missing = utils.filter((u) => !u.cls.some((x) => byClass[x]));
    return `<div class="comp">
      <div class="comp-roles">${['tanque', 'sanador', 'dps'].map(roleBox).join('')}</div>
      <div class="comp-classes">${Object.keys(CLASSES).map((k) => `<span class="comp-cls${byClass[k] ? '' : ' none'}" style="--cls:${classColor(k)}" title="${esc(k)}: ${byClass[k] || 0}">${esc(k)} <b>${byClass[k] || 0}</b></span>`).join('')}</div>
      ${chars.length ? (missing.length
        ? `<div class="warnings comp-warn">⚠️ Falta para la raid:<ul>${missing.map((u) => `<li><b>${esc(u.cls.join(' o '))}</b>: ${esc(u.txt)}</li>`).join('')}</ul></div>`
        : '<div class="ok-note">✓ Están todas las clases clave (buffs y utilidades).</div>') : ''}
      <p class="muted small" style="margin:6px 0 0"><a href="#/guia">📖 Qué aporta cada clase</a> · Objetivo para ${size}: ${t.tanque} tanques, ${t.sanador} sanadores y ${t.dps} DPS (orientativo). Solo cuenta a quienes van, no la lista de espera.</p>
    </div>`;
  }

  // ---------- Jefes de la raid ----------
  function bossPanelHtml(r, kills, leader) {
    const fr = raidByName(r.instance);
    if (!fr) return '';
    const bosses = bossesOf(fr.id);
    const killed = Object.fromEntries(kills.map((k) => [k.boss, k]));
    const done = bosses.filter((b) => killed[b]).length;
    return `<div class="panel">
      <div class="panel-head"><h2>⚔️ Jefes (${done}/${bosses.length})</h2>
        <div class="bis-bar boss-bar" title="${done} de ${bosses.length}"><div style="width:${bosses.length ? Math.round((100 * done) / bosses.length) : 0}%"></div></div></div>
      <div class="boss-list">${bosses.map((b) => {
        const k = killed[b];
        const tip = k ? `Derrotado el ${new Date(k.killed_at).toLocaleString('es-CL', { dateStyle: 'short', timeStyle: 'short' })}` : 'Sin derrotar';
        return leader
          ? `<button class="boss-chip${k ? ' killed' : ''}" data-action="boss-kill" data-id="${esc(r.id)}" data-inst="${esc(fr.id)}" data-boss="${esc(b)}" aria-pressed="${!!k}" title="${esc(tip)}">${k ? '☠️' : '⬜'} ${esc(b)}</button>`
          : `<span class="boss-chip${k ? ' killed' : ''}" title="${esc(tip)}">${k ? '☠️' : '⬜'} ${esc(b)}</span>`;
      }).join('')}</div>
      <p class="muted small" style="margin:8px 0 0">${leader ? 'Toca un jefe para marcarlo como derrotado (o desmarcarlo). ' : ''}El avance de la semana se ve en Inicio.${S.me.role === 'admin' && /^Jefe \d+$/.test(bosses[0] || '') ? ' Los nombres de los jefes se cambian en <a href="#/ajustes">Ajustes</a>.' : ''}</p>
    </div>`;
  }

  // ---------- Progreso del clan (Inicio) ----------
  function progressHtml(kills) {
    const reset = lastReset();
    const rows = FOREVER_RAIDS.map((fr) => {
      const bosses = bossesOf(fr.id);
      const mine = kills.filter((k) => k.instance === fr.id);
      const week = new Set(mine.filter((k) => new Date(k.killed_at) >= reset).map((k) => k.boss));
      const first = {};
      mine.forEach((k) => { if (!first[k.boss] || k.killed_at < first[k.boss]) first[k.boss] = k.killed_at; });
      const ever = bosses.filter((b) => first[b]).length;
      const wk = bosses.filter((b) => week.has(b)).length;
      return `<div class="prog-raid">
        <div class="prog-head"><span>${fr.icon} <b>${esc(fr.name)}</b></span><span class="muted small">Esta semana ${wk}/${bosses.length} · Mejor avance ${ever}/${bosses.length}</span></div>
        <div class="bis-bar boss-bar" title="Esta semana: ${wk} de ${bosses.length}"><div style="width:${bosses.length ? Math.round((100 * wk) / bosses.length) : 0}%"></div></div>
        <div class="boss-list small">${bosses.map((b) => `<span class="boss-chip${week.has(b) ? ' killed' : first[b] ? ' once' : ''}"
          title="${first[b] ? 'Primera vez: ' + esc(new Date(first[b]).toLocaleDateString('es-CL')) + (week.has(b) ? ' · derrotado esta semana' : '') : 'Nunca derrotado'}">${week.has(b) ? '☠️' : first[b] ? '✓' : '⬜'} ${esc(b)}</span>`).join('')}</div>
      </div>`;
    }).join('');
    return `<div class="panel"><div class="panel-head"><h2>🏆 Progreso del clan</h2>
        <span class="muted small" title="Las raids se reinician cada martes">Desde el reinicio del ${esc(reset.toLocaleDateString('es-CL', { weekday: 'long', day: 'numeric', month: 'short' }))}</span></div>
      ${rows}
      <p class="muted small" style="margin:6px 0 0">☠️ derrotado esta semana · ✓ derrotado alguna vez · ⬜ nunca. Los líderes los marcan en la página de cada raid.</p></div>`;
  }

  function waRaidPanel(r, ctx) {
    Object.assign(waTexts, waRaidTexts(r, ctx));
    const btn = (k, label, extra = '') => `<button class="btn wa-btn" data-action="wa" data-kind="${k}" ${extra}>${label}</button>`;
    return `<div class="panel">
      <div class="panel-head"><h2>📲 Avisar al clan</h2>${discordOn() ? '<span class="badge">WhatsApp · Discord</span>' : ''}</div>
      <div class="btn-row">
        ${btn('anuncio', '📢 Anuncio')}
        ${r.status === 'programada' ? btn('recordatorio', '⏰ Recordatorio') : ''}
        ${r.status === 'programada' ? `<button class="btn wa-btn" data-action="confirm-req" data-id="${esc(r.id)}">✋ Pedir confirmación</button>` : ''}
        ${ctx.attendance.length ? btn('asistencia', '✅ Asistencia') : ''}
      </div>
      <p class="muted small" style="margin:8px 0 0">${discordOn() ? 'Revisa el mensaje y envíalo por WhatsApp (tú eliges el grupo) o directo al canal de Discord.' : 'Abre WhatsApp con el mensaje ya escrito; tú eliges el grupo y lo envías.'}${ctx.attendance.length ? '' : ' El mensaje de asistencia aparece cuando la marques.'}</p>
    </div>`;
  }

  // =================================================================
  //  WHATSAPP: plantillas de mensaje (sección 7 del plan)
  // =================================================================
  const SITE_URL = () => CFG.SITE_URL || (location.origin + location.pathname);
  const waTexts = {}; // los mensajes de la pantalla actual, listos para enviar

  // Nombre para los mensajes: el personaje principal (o el de la inscripción) y, si no hay, el nombre de Discord
  const waName = (uid, ctx, charId) => {
    const c = (charId && ctx.cById[charId]) || ctx.mainByUser[uid];
    return c ? fullName(c) : ((ctx.pById[uid] || {}).display_name || 'Jugador');
  };
  const waList = (arr) => (arr.length ? arr.join(', ') : '—');
  const dayWord = (d) => {
    const now = new Date();
    const days = Math.round((new Date(d.getFullYear(), d.getMonth(), d.getDate()) -
      new Date(now.getFullYear(), now.getMonth(), now.getDate())) / 86400000);
    return days === 0 ? 'hoy' : days === 1 ? 'mañana' : 'el ' + fmtLongDate(d).toLowerCase();
  };
  // Composición objetivo según el tamaño (para el "Faltan:")
  const targetComp = (size) => {
    const tanque = size >= 40 ? 4 : size >= 20 ? 3 : 2;
    const sanador = Math.round(size * 0.25);
    return { tanque, sanador, dps: size - tanque - sanador };
  };

  function waRaidTexts(r, ctx) {
    const { signups, members, attendance, core } = ctx;
    const d = new Date(r.starts_at);
    const link = `${SITE_URL()}#/raid/${r.id}`;
    const size = raidSize(r, core);
    const { going, waiting } = splitGoing(signups, size);
    const n = { tanque: 0, sanador: 0, dps: 0 };
    going.forEach((s) => { const c = ctx.cById[s.character_id] || ctx.mainByUser[s.user_id]; n[c ? c.role : 'dps']++; });

    const anuncio = [
      `📢 *${r.title}*${r.instance ? ' – ' + r.instance : ''}`,
      `🗓️ ${fmtLongDate(d)} a las ${hm(d)}`,
      `Inscritos: ${going.length}/${size} · 🛡️${n.tanque} 💚${n.sanador} ⚔️${n.dps}`,
      `Inscríbete aquí: ${link}`,
    ].join('\n');

    const answered = new Set(signups.map((s) => s.user_id));
    const pendingUsers = [...new Set(members.map((m) => ctx.cById[m.character_id] && ctx.cById[m.character_id].user_id).filter(Boolean))]
      .filter((u) => !answered.has(u));
    const t = targetComp(size);
    const missing = [['tanque', 'tanque', 'tanques'], ['sanador', 'sanador', 'sanadores'], ['dps', 'DPS', 'DPS']]
      .map(([k, one, many]) => { const f = t[k] - n[k]; return f > 0 ? `${f} ${f === 1 ? one : many}` : null; }).filter(Boolean);
    const recordatorio = [
      `⏰ Recordatorio: *${r.title}* es ${dayWord(d)} a las ${hm(d)}`,
      core ? `Aún no responden: ${waList(pendingUsers.map((u) => waName(u, ctx)))}`
        : `Tal vez: ${waList(signups.filter((s) => s.status === 'tal_vez').map((s) => waName(s.user_id, ctx, s.character_id)))}`,
      `Faltan: ${missing.length ? missing.join(', ') : '¡nada, estamos completos! 🎉'}`,
      waiting.length ? `En espera: ${waList(waiting.map((s) => waName(s.user_id, ctx, s.character_id)))}` : null,
      link,
    ].filter(Boolean).join('\n');

    const by = (st) => attendance.filter((a) => a.status === st).map((a) => {
      const s = signups.find((x) => x.user_id === a.user_id);
      return waName(a.user_id, ctx, s && s.character_id);
    });
    const asistencia = [
      `✅ Asistencia – *${r.title}* (${d.toLocaleDateString('es-CL', { day: 'numeric', month: 'long' })})`,
      `Presentes: ${waList(by('presente'))}`,
      `Tarde: ${waList(by('tarde'))}`,
      `Faltaron: ${waList(by('falta'))}`,
      `Justificados: ${waList(by('justificado'))}`,
      `Ranking actualizado: ${SITE_URL()}#/inicio`,
    ].join('\n');

    return { anuncio, recordatorio, asistencia };
  }

  function waCoreText(core, members, cById) {
    const nG = Math.max(core.size / 5, ...members.map((m) => m.group_no || 0));
    const nm = (m) => fullName(cById[m.character_id]);
    const lines = [`🏰 Core *${core.name}* publicado`];
    for (let i = 1; i <= nG; i++) {
      const g = members.filter((m) => m.group_no === i);
      if (g.length) lines.push(`G${i}: ${g.map(nm).join(', ')}`);
    }
    lines.push(`Suplentes: ${waList(members.filter((m) => !m.group_no).map(nm))}`);
    lines.push(`${SITE_URL()}#/core/${core.id}`);
    return lines.join('\n');
  }

  // =================================================================
  //  PEDIR CONFIRMACIÓN DE ASISTENCIA (WhatsApp al grupo y uno por uno)
  // =================================================================
  const waDigits = (s) => String(s || '').replace(/\D/g, '');
  const fmtPhone = (digits) => '+' + digits;
  // Valida lo que escribe el jugador: con código de país, 8 a 15 dígitos
  function parsePhone(text) {
    const raw = String(text || '').trim();
    const digits = waDigits(raw.replace(/^00/, ''));
    if (!digits) return { digits: null };
    if (!raw.startsWith('+') && !raw.startsWith('00') && digits.length <= 9) {
      return { error: 'Agrega el código de país al inicio (Chile: +56, Argentina: +54, México: +52, Perú: +51…).' };
    }
    if (digits.length < 8 || digits.length > 15) return { error: 'Ese número no parece válido. Ejemplo: +56 9 1234 5678' };
    return { digits };
  }

  function confirmPersonalText(r, name, token) {
    const d = new Date(r.starts_at);
    const link = (st) => `${SITE_URL()}#/c/${token}/${st}`;
    return [
      `Hola ${name} 👋`,
      `¿Vas a la raid *${r.title}*${r.instance && r.instance !== r.title ? ' – ' + r.instance : ''}? Es ${dayWord(d)} a las ${hm(d)}.`,
      ...(token ? ['Toca tu respuesta:', `✅ Voy: ${link('voy')}`, `🤔 Tal vez: ${link('tal_vez')}`, `❌ No puedo: ${link('no_puedo')}`]
        : [`Confirma aquí (✅ Voy / 🤔 Tal vez / ❌ No puedo): ${SITE_URL()}#/raid/${r.id}`]),
    ].join('\n');
  }

  // ---------- Página del enlace de un toque (no pide iniciar sesión) ----------
  async function renderRsvp() {
    const [, , token, want] = location.hash.split('/');
    $('#topbar').hidden = !S.me;
    const view = $('#view');
    view.innerHTML = '<div class="panel rsvp"><p class="muted">Cargando…</p></div>';
    let info = await api.rsvpInfo(token || '');
    let saved = false;
    if (!info.error && SIGNUP_STATUS[want] && info.open && info.answer !== want) {
      info = await api.rsvpSet(token, want);
      saved = !info.error;
    } else if (!info.error && SIGNUP_STATUS[want] && info.answer === want) saved = true;
    if (info.error) {
      view.innerHTML = `<div class="panel rsvp"><h2>⚠️ No se pudo</h2><p>${esc(info.error)}</p>
        <a class="btn" href="${esc(SITE_URL())}#/inicio">Ir al Raid Planner</a></div>`;
      return;
    }
    const d = new Date(info.starts_at);
    const st = SIGNUP_STATUS[info.answer];
    const msg = !st ? 'Todavía no respondes.'
      : info.answer === 'voy' && info.wait ? `⏳ La raid está llena: quedaste <b>#${info.wait} en la lista de espera</b>. Si alguien se baja, entras automáticamente.`
      : info.answer === 'voy' ? `✅ <b>¡Confirmado!</b> Te esperamos. Van ${info.going} de ${info.size}.`
      : info.answer === 'tal_vez' ? '🤔 Quedaste como <b>Tal vez</b>. Cuando sepas, confirma con uno de los botones.'
      : '❌ Quedaste como <b>No puedo</b>. ¡Gracias por avisar!';
    view.innerHTML = `<div class="panel rsvp">
      <p class="muted small" style="margin:0">Hola, ${esc(info.name || 'jugador')} 👋</p>
      <h1 style="margin:4px 0">${esc(info.title)}</h1>
      <p class="muted">🗓️ ${esc(fmtLongDate(d))} · 🕘 ${hm(d)}${info.instance && info.instance !== info.title ? ' · 🏰 ' + esc(info.instance) : ''}</p>
      <div class="rsvp-state${saved ? ' saved' : ''}">${msg}</div>
      ${info.open ? `<p class="muted small" style="margin:14px 0 6px">${st ? '¿Cambió algo? Elige otra respuesta:' : '¿Vas?'}</p>
        <div class="signup-btns">${Object.entries(SIGNUP_STATUS).map(([k, x]) => `<button class="btn su-${k}${info.answer === k ? ' active' : ''}" data-rsvp="${k}">${x.icon} ${x.label}</button>`).join('')}</div>`
        : '<p class="muted small" style="margin-top:14px">Esta raid ya empezó o no está abierta: ya no se puede cambiar la respuesta.</p>'}
      <p style="margin:16px 0 0"><a class="small" href="${esc(SITE_URL())}#/raid/${esc(info.raid_id)}">Ver la raid completa en el Raid Planner ›</a></p>
    </div>`;
    view.querySelectorAll('[data-rsvp]').forEach((b) => b.addEventListener('click', () => {
      view.querySelectorAll('[data-rsvp]').forEach((x) => { x.disabled = true; });
      location.hash = `#/c/${token}/${b.dataset.rsvp}`;
    }));
  }

  async function openConfirmRequest(raidId) {
    const r = await api.getRaid(raidId);
    if (!r) return toast('Raid no encontrada', 'error');
    const [profiles, chars, signups, contacts, members] = await Promise.all([api.listProfiles(), api.listCharacters(),
      api.listSignups(raidId), api.listContacts(), r.core_id ? api.listCoreMembers(r.core_id) : Promise.resolve([])]);
    const pById = byId(profiles), cById = byId(chars);
    const mainByUser = {}; chars.forEach((c) => { if (c.is_main) mainByUser[c.user_id] = c; });
    const ctx = { pById, cById, mainByUser };
    const phone = Object.fromEntries(contacts.map((c) => [c.user_id, c.whatsapp]));
    const signupOf = Object.fromEntries(signups.map((s) => [s.user_id, s]));
    // A quién preguntar: los del core (o todo el clan si la raid es abierta) que no respondieron, más los "Tal vez"
    const pool = r.core_id
      ? [...new Set(members.map((m) => cById[m.character_id] && cById[m.character_id].user_id).filter(Boolean))]
      : profiles.map((p) => p.id);
    const noAnswer = pool.filter((u) => !signupOf[u] && pById[u]);
    const maybe = signups.filter((s) => s.status === 'tal_vez' && pById[s.user_id]).map((s) => s.user_id);
    const ask = [...noAnswer, ...maybe];
    const nameOf = (u) => waName(u, ctx, signupOf[u] && signupOf[u].character_id);
    const d = new Date(r.starts_at);
    const groupText = [
      `✋ Confirmen asistencia: *${r.title}* es ${dayWord(d)} a las ${hm(d)}`,
      `Sin responder: ${waList(noAnswer.map(nameOf))}`,
      maybe.length ? `Tal vez: ${waList(maybe.map(nameOf))}` : null,
      `Respondan aquí: ${SITE_URL()}#/raid/${r.id}`,
    ].filter(Boolean).join('\n');
    const waUrl = (t, num = '') => `https://wa.me/${num}?text=${encodeURIComponent(t)}`;
    const withPhone = ask.filter((u) => phone[u]).length;
    // Enlaces personales de un toque (Voy / Tal vez / No puedo) para cada jugador
    let tokens = {};
    if (ask.length) {
      try { tokens = await api.rsvpLinks(raidId, ask); } catch (e) { toast(errMsg(e), 'error'); }
    }
    const personal = (u) => confirmPersonalText(r, nameOf(u), tokens[u]);

    openModal(`
      <h2>✋ Pedir confirmación</h2>
      <p class="muted small" style="margin-top:0">${esc(r.title)} · ${esc(fmtLongDate(d))} a las ${hm(d)}.
        ${ask.length ? `${ask.length} jugador${ask.length > 1 ? 'es' : ''} por confirmar.` : ''}</p>
      ${!ask.length ? '<div class="empty">🎉 ¡Todos respondieron! No hay nadie a quien preguntar.</div>' : `
      <h3 class="req-h">Al grupo del clan</h3>
      <textarea id="cf-group" rows="5" class="wa-text">${esc(groupText)}</textarea>
      <div class="btn-row" style="margin-top:8px">
        <button type="button" class="btn small" id="cf-copy">📋 Copiar</button>
        ${discordOn() ? '<button type="button" class="btn small discord" id="cf-discord">💬 Enviar a Discord</button>' : ''}
        <a class="btn small wa-btn" id="cf-open" href="${esc(waUrl(groupText))}" target="_blank" rel="noopener">📲 Abrir WhatsApp</a>
      </div>
      <h3 class="req-h">Uno por uno, a su WhatsApp</h3>
      <div class="cf-list">${ask.map((u) => {
        const st = signupOf[u] ? SIGNUP_STATUS[signupOf[u].status] : null;
        const c = (signupOf[u] && cById[signupOf[u].character_id]) || mainByUser[u];
        return `<div class="cf-row">
          <div>${c ? `<span class="cls" style="--cls:${classColor(c.class)}">${esc(fullName(c))}</span> ` : ''}<span class="muted small">${esc(pById[u].display_name)}</span>
            <span class="badge">${st ? st.icon + ' ' + st.label : '⏳ Sin responder'}</span></div>
          <div class="btn-row">
            ${phone[u] ? `<a class="btn small wa-btn cf-send" href="${esc(waUrl(personal(u), phone[u]))}" target="_blank" rel="noopener">📲 Enviar</a>`
              : '<span class="muted small" title="Todavía no guarda su WhatsApp en su perfil">Sin WhatsApp</span>'}
            <button type="button" class="btn small cf-copy1" data-u="${esc(u)}" title="Copia su mensaje con los enlaces, para mandarlo por Discord u otro chat">📋</button>
          </div>
        </div>`; }).join('')}</div>
      <p class="muted small" style="margin:8px 0 0">Cada mensaje trae 3 enlaces personales (✅ Voy · 🤔 Tal vez · ❌ No puedo): el jugador toca uno y queda inscrito, sin iniciar sesión.
        ${withPhone} de ${ask.length} tienen WhatsApp habilitado (se agrega en <b>Mi perfil → 📱 Mi WhatsApp</b>); a los demás puedes copiarles el mensaje con 📋.</p>`}
      <div class="modal-actions"><button type="button" class="btn" data-action="close-modal">Cerrar</button></div>`, async () => false);

    const ta = $('#cf-group');
    if (!ta) return;
    ta.addEventListener('input', () => { $('#cf-open').href = waUrl(ta.value); });
    $('#cf-copy').addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(ta.value); } catch (_) { ta.select(); document.execCommand('copy'); }
      toast('Mensaje copiado', 'ok');
    });
    const dBtn = $('#cf-discord');
    if (dBtn) dBtn.addEventListener('click', async () => {
      dBtn.disabled = true;
      try { await sendDiscord(ta.value); toast('Aviso enviado a Discord', 'ok'); } catch (e) { toast(errMsg(e), 'error'); } finally { dBtn.disabled = false; }
    });
    modalForm.querySelectorAll('.cf-copy1').forEach((b) => b.addEventListener('click', async () => {
      const t = personal(b.dataset.u);
      try { await navigator.clipboard.writeText(t); toast('Mensaje copiado con sus enlaces', 'ok'); } catch (_) { prompt('Copia el mensaje:', t); }
    }));
    modalForm.querySelectorAll('.cf-send').forEach((a) => a.addEventListener('click', () => {
      setTimeout(() => { a.textContent = '✓ Enviado'; a.classList.add('sent'); }, 200);
    }));
  }

  const WA_TITLES = { anuncio: '📢 Anuncio de raid', recordatorio: '⏰ Recordatorio', asistencia: '✅ Asistencia', core: '🏰 Core publicado' };

  // Vista previa: se puede editar, copiar o abrir directo en WhatsApp
  function openWhatsApp(kind) {
    const text = waTexts[kind];
    if (!text) return toast('No hay mensaje para enviar', 'error');
    const waUrl = (t) => 'https://wa.me/?text=' + encodeURIComponent(t);
    openModal(`
      <h2>📲 ${WA_TITLES[kind] || 'WhatsApp'}</h2>
      <p class="muted small" style="margin-top:0">Revisa el mensaje (puedes editarlo). ${discordOn() ? 'Envíalo al canal de Discord o abre WhatsApp y elige el grupo del clan.' : 'Al abrir WhatsApp, elige el grupo del clan y envíalo.'}</p>
      <textarea id="wa-text" rows="9" class="wa-text">${esc(text)}</textarea>
      <div class="modal-actions">
        <button type="button" class="btn" data-action="close-modal">Cerrar</button>
        <button type="button" class="btn" id="wa-copy">📋 Copiar</button>
        ${discordOn() ? '<button type="button" class="btn discord" id="wa-discord">💬 Enviar a Discord</button>' : ''}
        <a class="btn wa-btn" id="wa-open" href="${esc(waUrl(text))}" target="_blank" rel="noopener">📲 Abrir WhatsApp</a>
      </div>`, async () => false);
    const dBtn = $('#wa-discord');
    if (dBtn) dBtn.addEventListener('click', async () => {
      dBtn.disabled = true;
      try { await sendDiscord($('#wa-text').value); toast('Aviso enviado a Discord', 'ok'); closeModal(); }
      catch (e) { $('#formError').textContent = errMsg(e); } finally { dBtn.disabled = false; }
    });
    const ta = $('#wa-text'), open = $('#wa-open');
    ta.addEventListener('input', () => { open.href = waUrl(ta.value); });
    open.addEventListener('click', () => setTimeout(closeModal, 300));
    $('#wa-copy').addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(ta.value); } catch (_) { ta.select(); document.execCommand('copy'); }
      toast('Mensaje copiado', 'ok');
    });
  }

  // =================================================================
  //  RESERVAS SUAVES (Soft-Res) + exportación para el addon Gargul
  // =================================================================
  const QUALITY_COLOR = { POOR: '#9d9d9d', COMMON: '#ffffff', UNCOMMON: '#1eff00', RARE: '#0070dd', EPIC: '#a335ee', LEGENDARY: '#ff8000' };
  const GARGUL_CLASS = { 'Guerrero': 'warrior', 'Paladín': 'paladin', 'Cazador': 'hunter', 'Pícaro': 'rogue', 'Sacerdote': 'priest',
    'Chamán': 'shaman', 'Mago': 'mage', 'Brujo': 'warlock', 'Druida': 'druid' };
  const wowheadUrl = (id) => `https://www.wowhead.com/forever/item=${id}`;
  // Nombre completo como lo reconoce Gargul en WoW Forever ("Nombre Apellido")
  const fullName = (c) => (c ? c.name + (c.surname ? ' ' + c.surname : '') : '');

  // Acepta un link de Wowhead (…/item=19019/trueno-furioso…) o solo el número
  function parseItemInput(text) {
    const s = String(text || '').trim();
    let m = s.match(/item[=/](\d+)(?:\/([a-z0-9-]+))?/i);
    if (!m) m = s.match(/^(\d{1,7})$/);
    if (!m) return null;
    const slug = m[2] ? m[2].split('-').map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ') : null;
    return { id: parseInt(m[1], 10), slugName: slug };
  }

  function softResHtml(r, ctx) {
    const { reserves, leader, signups, myChars, pById, cById, mainByUser } = ctx;
    const limit = r.sr_limit ?? 1;
    if (!limit && !reserves.length) return '';
    const open = r.status === 'programada' && !r.sr_locked && limit > 0;
    const mine = reserves.filter((x) => x.user_id === S.uid);
    const charOfRes = (x) => cById[x.character_id] || mainByUser[x.user_id] || null;
    const itemLink = (x) => `<a class="item-link" href="${wowheadUrl(x.item_id)}" target="_blank" rel="noopener"
      style="color:${QUALITY_COLOR[x.item_quality] || 'var(--gold-2)'}">[${esc(x.item_name)}]</a>`;

    // Agrupar por ítem
    const byItem = {};
    reserves.forEach((x) => { (byItem[x.item_id] = byItem[x.item_id] || { item: x, list: [] }).list.push(x); });
    const items = Object.values(byItem).sort((a, b) => b.list.length - a.list.length || a.item.item_name.localeCompare(b.item.item_name));
    const players = new Set(reserves.map((x) => x.user_id)).size;

    return `<div class="panel" id="reservas">
      <div class="panel-head">
        <h2>🎁 Reservas suaves</h2>
        <div class="btn-row">
          <span class="badge">${limit} por jugador</span>
          ${r.sr_locked ? '<span class="badge st-cancelada">🔒 Cerradas</span>' : ''}
          ${leader ? `
            <button class="btn small" data-action="sr-lock" data-id="${esc(r.id)}">${r.sr_locked ? '🔓 Abrir' : '🔒 Cerrar'} reservas</button>
            ${reserves.length ? `<button class="btn small primary" data-action="sr-export" data-id="${esc(r.id)}">📋 Exportar a Gargul</button>
            <button class="btn small" data-action="sr-csv" data-id="${esc(r.id)}">⬇️ CSV</button>` : ''}` : ''}
        </div>
      </div>

      ${limit > 0 ? `<div class="sr-mine">
        <div class="small"><b>Mis reservas (${mine.length}/${limit}):</b>
          ${mine.length ? mine.map((x) => `<span class="sr-tag">${itemLink(x)}${open || leader
            ? ` <button class="sr-x" data-action="sr-del" data-id="${esc(x.id)}" title="Quitar reserva">✕</button>` : ''}</span>`).join(' ')
          : '<span class="muted">ninguna</span>'}</div>
        ${open && mine.length < limit ? (myChars.length ? `
          <div class="sr-add">
            <input id="sr-item" placeholder="Pega el link de Wowhead o escribe el ID del ítem" autocomplete="off">
            <input id="sr-name" placeholder="Nombre del ítem" autocomplete="off" hidden>
            <button class="btn primary" data-action="sr-add" data-id="${esc(r.id)}">🎁 Reservar</button>
          </div>
          <p class="small muted" id="sr-msg" style="margin:6px 0 0">Busca el ítem en <a href="https://www.wowhead.com/forever" target="_blank" rel="noopener">Wowhead</a> y copia su link (o el número de “item=”).</p>`
          : '<p class="small muted">Agrega un personaje en tu perfil para poder reservar.</p>')
        : !open ? `<p class="small muted">${r.sr_locked ? 'El líder cerró las reservas.' : 'Esta raid ya no acepta reservas.'}</p>` : ''}
      </div>` : ''}

      ${items.length ? `<div class="table-wrap" style="margin-top:12px"><table class="sr-table">
        <thead><tr><th>Ítem</th><th class="num">#</th><th>Reservado por</th></tr></thead>
        <tbody>${items.map(({ item, list }) => `<tr class="${list.length > 1 ? 'contested' : ''}">
          <td class="wrap">${itemLink(item)} <span class="muted small">#${item.item_id}</span></td>
          <td class="num">${list.length > 1 ? `<b class="gold">${list.length}</b>` : 1}</td>
          <td class="wrap">${list.map((x) => { const c = charOfRes(x); return `<span class="sr-who">${c
            ? `<span class="cls" style="--cls:${classColor(c.class)}">${esc(fullName(c))}</span>` : esc((pById[x.user_id] || {}).display_name || '?')}${leader && x.user_id !== S.uid
            ? `<button class="sr-x" data-action="sr-del" data-id="${esc(x.id)}" title="Quitar reserva">✕</button>` : ''}</span>`; }).join(' ')}</td>
        </tr>`).join('')}</tbody></table></div>
        <p class="muted small" style="margin:8px 0 0">${reserves.length} reservas de ${players} jugadores · ${items.filter((i) => i.list.length > 1).length} ítems con competencia.</p>`
      : '<p class="muted" style="margin-top:10px">Nadie ha reservado todavía.</p>'}
    </div>`;
  }

  // zlib + base64 (lo que espera Gargul en /gl sr), usando la compresión que trae el navegador
  async function zlibBase64(text) {
    const cs = new CompressionStream('deflate');
    const writer = cs.writable.getWriter();
    writer.write(new TextEncoder().encode(text));
    writer.close();
    const bytes = new Uint8Array(await new Response(cs.readable).arrayBuffer());
    let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(bin);
  }

  async function openGargulExport(raidId) {
    const [r, reserves, chars, profiles] = await Promise.all([api.getRaid(raidId), api.listSoftReserves(raidId), api.listCharacters(), api.listProfiles()]);
    const cById = byId(chars), pById = byId(profiles);
    const mainByUser = {}; chars.forEach((c) => { if (c.is_main) mainByUser[c.user_id] = c; });
    const charOfRes = (x) => cById[x.character_id] || mainByUser[x.user_id] || null;

    // Agrupar por personaje
    const byPlayer = {};
    reserves.forEach((x) => {
      const c = charOfRes(x);
      const name = c ? fullName(c) : (pById[x.user_id] || {}).display_name || 'Desconocido';
      (byPlayer[name] = byPlayer[name] || { name, class: c ? GARGUL_CLASS[c.class] : 'priest', items: [] }).items.push(x.item_id);
    });
    const now = Math.floor(Date.now() / 1000);
    const softres = {
      metadata: { id: 'raidplanner-' + r.id, createdAt: now, updatedAt: now,
        raidStartsAt: Math.floor(new Date(r.starts_at).getTime() / 1000), url: `${SITE_URL()}#/raid/${r.id}`, discordUrl: '', hidden: false },
      softreserves: Object.values(byPlayer).map((p) => ({ name: p.name, class: p.class, note: '', plusOnes: 0, items: p.items.map((id) => ({ id })) })),
      hardreserves: [],
    };
    const tmb = { wishlists: {} };
    Object.values(byPlayer).forEach((p) => p.items.forEach((id, i) => {
      (tmb.wishlists[String(id)] = tmb.wishlists[String(id)] || []).push(`${p.name}|${i + 1}|2`);
    }));
    let srString;
    try { srString = await zlibBase64(JSON.stringify(softres)); } catch (_) { srString = null; }
    const tmbString = JSON.stringify(tmb);

    openModal(`
      <h2>📋 Exportar a Gargul</h2>
      <p class="muted small" style="margin-top:0">${esc(r.title)} · ${reserves.length} reservas de ${Object.keys(byPlayer).length} personajes. Copia uno de estos textos y pégalo en el juego.</p>
      <div class="gx-block">
        <div class="gx-head"><b>⭐ Soft-Res</b> <span class="muted small">(recomendado)</span></div>
        <p class="small muted">En el juego escribe <code>/gl sr</code>, pega el texto y presiona <b>Import</b>.</p>
        ${srString ? `<textarea class="gx-text" id="gx-sr" rows="3" readonly>${esc(srString)}</textarea>
          <button type="button" class="btn small primary" data-copy="gx-sr">📋 Copiar Soft-Res</button>`
          : '<p class="form-error">Tu navegador no puede comprimir el texto. Usa el formato TMB de abajo o actualiza el navegador.</p>'}
      </div>
      <div class="gx-block">
        <div class="gx-head"><b>That's My BIS</b> <span class="muted small">(como lista de deseos)</span></div>
        <p class="small muted">En el juego escribe <code>/gl tmb</code>, pega el texto y presiona <b>Import</b>.</p>
        <textarea class="gx-text" id="gx-tmb" rows="3" readonly>${esc(tmbString)}</textarea>
        <button type="button" class="btn small" data-copy="gx-tmb">📋 Copiar TMB</button>
      </div>
      <p class="muted small">Los nombres van como “Nombre Apellido”, igual que en WoW Forever. Si alguien no tiene apellido en su perfil, Gargul te pedirá emparejarlo con un miembro del grupo.</p>
      <div class="modal-actions"><button type="button" class="btn" data-action="close-modal">Cerrar</button></div>`, async () => false);
    modalForm.querySelectorAll('[data-copy]').forEach((b) => b.addEventListener('click', async () => {
      const ta = $('#' + b.dataset.copy);
      try { await navigator.clipboard.writeText(ta.value); } catch (_) { ta.select(); document.execCommand('copy'); }
      toast('Copiado. Pégalo en Gargul.', 'ok');
    }));
  }

  // =================================================================
  //  AVISOS A DISCORD (webhook de un canal; lo configura el admin)
  // =================================================================
  const discordOn = () => !!S.settings.discord_webhook;
  const WEBHOOK_RE = /^https:\/\/(?:ptb\.|canary\.)?discord(?:app)?\.com\/api\/webhooks\/\d+\/[\w-]+$/;
  // WhatsApp usa *negrita*; Discord usa **negrita**
  const toDiscord = (text) => String(text).replace(/(^|[^*])\*([^*\n]+)\*(?!\*)/g, '$1**$2**');
  // Discord muestra <t:…> en la hora local de cada jugador
  const discordTime = (iso) => { const t = Math.floor(new Date(iso).getTime() / 1000); return `<t:${t}:F> (<t:${t}:R>)`; };

  async function sendDiscord(text, webhook = S.settings.discord_webhook) {
    if (!webhook) throw new Error('Falta configurar el webhook de Discord (menú ⚙️ Ajustes).');
    const payload = { content: toDiscord(text).slice(0, 2000), username: (CFG.CLAN_NAME || 'Raid Planner') + ' · Raids',
      allowed_mentions: { parse: [] } };
    let res;
    try {
      res = await fetch(webhook + '?wait=true', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
    } catch (_) {
      // Si el navegador no deja leer la respuesta, se envía igual como formulario (sin confirmación)
      const fd = new FormData();
      fd.append('payload_json', JSON.stringify(payload));
      await fetch(webhook, { method: 'POST', mode: 'no-cors', body: fd });
      return;
    }
    if (!res.ok) {
      throw new Error(res.status === 401 || res.status === 404 ? 'Ese webhook de Discord no existe o fue borrado. Revísalo en ⚙️ Ajustes.'
        : res.status === 429 ? 'Discord pide esperar un momento antes de enviar otro aviso.' : `Discord respondió con un error (${res.status}).`);
    }
  }

  // Pregunta y envía (para después de crear o cancelar una raid)
  async function offerDiscord(title, text) {
    if (!discordOn()) return;
    // En la vista previa, la hora de Discord se muestra como fecha normal
    const preview = text.replace(/<t:(\d+):F> \(<t:\d+:R>\)/g, (_, t) => {
      const d = new Date(t * 1000);
      return `${fmtLongDate(d)} a las ${hm(d)} (en Discord cada uno la ve en su hora)`;
    });
    if (!(await askConfirm('Se publicará este aviso en el canal de Discord del clan:\n\n' + preview, { title, ok: 'Enviar a Discord' }))) return;
    try { await sendDiscord(text); toast('Aviso enviado a Discord', 'ok'); } catch (e) { toast(errMsg(e), 'error'); }
  }

  function discordNewRaidText(r, id, times) {
    return [
      `📢 Nueva raid: *${r.title}*${r.instance && r.instance !== r.title ? ' – ' + r.instance : ''}`,
      `🗓️ ${discordTime(r.starts_at)}`,
      times > 1 ? `🔁 Se repite ${times - 1} ${times > 2 ? 'semanas' : 'semana'} más, mismo día y hora.` : null,
      r.notes ? `📝 ${r.notes}` : null,
      `Inscríbete aquí: ${SITE_URL()}#/raid/${id}`,
    ].filter(Boolean).join('\n');
  }

  // =================================================================
  //  BOTÍN ENTREGADO (+ DKP)
  // =================================================================
  // =================================================================
  //  NOMBRES DE ÍTEMS EN ESPAÑOL O INGLÉS (cada jugador elige; se
  //  recuerda en este navegador). Los nombres traducidos vienen de
  //  Blizzard y se guardan 30 días. Todo nombre de ítem va en un
  //  <span class="iname" data-item> y se cambia solo al cargar.
  // =================================================================
  const LANG_KEY = 'raidplanner_itemlang', NAMES_KEY = 'raidplanner_names_v1';
  let itemLang = 'es';
  try { itemLang = localStorage.getItem(LANG_KEY) === 'en' ? 'en' : 'es'; } catch (_) { /* sin almacenamiento */ }
  let nameDb = {};
  try { nameDb = JSON.parse(localStorage.getItem(NAMES_KEY) || '{}'); } catch (_) { nameDb = {}; }
  const nameFresh = (id) => nameDb[id] && Date.now() - nameDb[id].at < 30 * 86400000;
  const itemDisplayName = (id, fallback) => {
    const n = nameDb[id];
    return (n && n[itemLang]) || fallback || (n && (n.en || n.es)) || `Ítem ${id}`;
  };
  const inameHtml = (id, name) => `<span class="iname" data-item="${esc(id)}" data-orig="${esc(name || '')}">${esc(itemDisplayName(id, name))}</span>`;
  const namesPending = new Set();
  let namesTimer = null;
  function refreshItemNames(root = document) {
    root.querySelectorAll('.iname[data-item]').forEach((el) => {
      const t = itemDisplayName(el.dataset.item, el.dataset.orig);
      if (el.textContent !== t) el.textContent = t;
    });
  }
  async function loadItemNames() {
    namesTimer = null;
    const ids = [...new Set([...document.querySelectorAll('.iname[data-item]')].map((el) => parseInt(el.dataset.item, 10)))]
      .filter((id) => id > 0 && !nameFresh(id) && !namesPending.has(id));
    if (ids.length) {
      ids.forEach((id) => namesPending.add(id));
      try {
        const got = await api.itemNames(ids);
        Object.entries(got || {}).forEach(([id, n]) => { nameDb[id] = { es: (n && n.es) || null, en: (n && n.en) || null, at: Date.now() }; });
        const keys = Object.keys(nameDb);
        if (keys.length > 3000) keys.sort((a, b) => nameDb[a].at - nameDb[b].at).slice(0, keys.length - 3000).forEach((k) => delete nameDb[k]);
        try { localStorage.setItem(NAMES_KEY, JSON.stringify(nameDb)); } catch (_) { /* sin almacenamiento */ }
      } catch (_) { /* se queda el nombre original */ }
      ids.forEach((id) => namesPending.delete(id));
    }
    refreshItemNames();
  }
  const scheduleItemNames = () => { if (!namesTimer) namesTimer = setTimeout(loadItemNames, 60); };
  new MutationObserver((muts) => {
    if (muts.some((m) => [...m.addedNodes].some((n) => n.nodeType === 1 && (n.matches('.iname') || n.querySelector('.iname'))))) scheduleItemNames();
    if (!cardsTimer && muts.some((m) => [...m.addedNodes].some((n) => n.nodeType === 1 && (n.matches('table, tr') || n.querySelector('table'))))) {
      cardsTimer = requestAnimationFrame(() => { cardsTimer = 0; cardifyTables(); });
    }
  }).observe(document.body, { childList: true, subtree: true });

  // Tablas → tarjetas en el celular: aquí solo se ponen las etiquetas de cada dato;
  // el cambio de aspecto lo hace el CSS (por debajo de 760 px de ancho).
  let cardsTimer = 0;
  function cardifyTables() {
    document.querySelectorAll('.table-wrap > table:not(.av-grid)').forEach((t) => {
      t.classList.add('t-cards');
      const heads = [];
      const hr = t.tHead && t.tHead.rows[t.tHead.rows.length - 1];
      if (hr) [...hr.cells].forEach((th) => {
        const txt0 = th.textContent.trim();
        const lab = (th.dataset.label || (/[A-Za-zÁÉÍÓÚáéíóúñÑ%#]/.test(txt0) ? txt0 : (th.title ? txt0 + ' ' + th.title : txt0)) || '').replace(/[▼▲]/g, '').replace(/\s+/g, ' ').trim();
        for (let i = 0; i < (th.colSpan || 1); i++) heads.push(lab);
      });
      t.classList.toggle('t-sort', !!(hr && hr.querySelector('th.sortable')));
      [...t.tBodies].forEach((tb) => [...tb.rows].forEach((tr) => {
        if (tr.dataset.card) return;
        tr.dataset.card = '1';
        const cells = [...tr.cells];
        const main = cells.find((td) => td.colSpan < 2 && td.querySelector('.player-cell, .cls, .iname, a[href]'));
        let col = 0;
        cells.forEach((td) => {
          const lab = heads[col] || '';
          col += td.colSpan || 1;
          if (td.colSpan > 1 || cells.length === 1) { td.classList.add('t-full'); return; }
          if (td === main) { td.classList.add('t-main'); return; }
          const txt = td.textContent.trim();
          if (lab === '#' && main) { main.dataset.rank = txt; td.classList.add('t-empty'); return; }
          if (lab) td.dataset.label = lab;
          if (!txt && !td.querySelector('img, svg, select, input, button, .badge')) td.classList.add('t-empty');
          else if (!lab || txt.length > 26 || td.classList.contains('wrap') || td.querySelector('select, input, textarea, .btn-row, .btn + .btn')) td.classList.add('t-full');
        });
      }));
    });
  }
  function setItemLang(lang) {
    itemLang = lang === 'en' ? 'en' : 'es';
    try { localStorage.setItem(LANG_KEY, itemLang); } catch (_) { /* sin almacenamiento */ }
    document.querySelectorAll('.lang-seg .seg-btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.lang === itemLang);
      b.setAttribute('aria-checked', String(b.dataset.lang === itemLang));
    });
    refreshItemNames();
  }
  const langToggleHtml = () => `<div class="seg seg-sm lang-seg" role="radiogroup" aria-label="Idioma de los nombres de ítems">
      ${[['es', 'Español'], ['en', 'English']].map(([k, l]) => `<button class="seg-btn${k === itemLang ? ' active' : ''}" role="radio" aria-checked="${k === itemLang}" data-action="item-lang" data-lang="${k}" title="Nombres de los ítems en ${l}">${l}</button>`).join('')}
    </div>`;

  const itemIconHtml = (x) => (x.item_icon ? `<img class="item-icon" src="${esc(x.item_icon)}" alt="" decoding="async" referrerpolicy="no-referrer"
    style="--q:${QUALITY_COLOR[x.item_quality] || 'var(--border)'}" onerror="this.remove()">` : '');
  const lootItemLink = (x) => `<a class="item-link" href="${wowheadUrl(x.item_id)}" target="_blank" rel="noopener"
    data-item="${esc(x.item_id)}" data-name="${esc(x.item_name)}" data-q="${esc(x.item_quality || '')}"
    style="color:${QUALITY_COLOR[x.item_quality] || 'var(--gold-2)'}">${itemIconHtml(x)}[${inameHtml(x.item_id, x.item_name)}]</a>`;

  function lootWinnerHtml(x, cById, pById) {
    const c = cById[x.character_id];
    const p = pById[x.user_id];
    if (c) return `<span class="cls" style="--cls:${classColor(c.class)}">${esc(fullName(c))}</span>${p ? ` <a class="muted small" href="#/perfil/${esc(p.id)}">${esc(p.display_name)}</a>` : ''}`;
    if (p) return `<a href="#/perfil/${esc(p.id)}">${esc(x.winner)}</a>`;
    return `${esc(x.winner)} <span class="muted small" title="No coincide con ningún personaje del Raid Planner">(sin perfil)</span>`;
  }

  function lootTableHtml(rows, { cById, pById, raidsById = null, leader }) {
    const dkp = dkpOn();
    return `<div class="table-wrap"><table class="loot-table">
      <thead><tr><th>Fecha</th><th>Ítem</th><th>Ganador</th>${raidsById ? '<th>Raid</th>' : ''}${dkp ? '<th class="num">DKP</th>' : ''}${leader ? '<th></th>' : ''}</tr></thead>
      <tbody>${rows.map((x) => {
        const r = raidsById && x.raid_id ? raidsById[x.raid_id] : null;
        return `<tr>
          <td class="muted">${esc(new Date(x.awarded_at).toLocaleDateString('es-CL'))}</td>
          <td class="wrap">${lootItemLink(x)}${x.offspec ? ' <span class="badge" title="Segunda especialización">OS</span>' : ''}</td>
          <td class="wrap">${lootWinnerHtml(x, cById, pById)}</td>
          ${raidsById ? `<td class="wrap">${r ? `<a href="#/raid/${esc(r.id)}">${esc(r.title)}</a>` : '<span class="muted">—</span>'}</td>` : ''}
          ${dkp ? `<td class="num">${x.cost ? `<b class="neg">−${esc(x.cost)}</b>` : '<span class="muted">0</span>'}</td>` : ''}
          ${leader ? `<td class="nowrap"><button class="btn small" data-action="loot-edit" data-id="${esc(x.id)}" title="Editar">✏️</button>
            <button class="btn small danger" data-action="loot-del" data-id="${esc(x.id)}" title="Borrar">✕</button></td>` : ''}
        </tr>`; }).join('')}</tbody></table></div>`;
  }

  // Panel en la página de la raid
  function raidLootHtml(r, { loot, leader, cById, pById }) {
    if (!loot.length && !leader) return '';
    const spent = loot.reduce((s, x) => s + (x.cost || 0), 0);
    return `<div class="panel" id="botin">
      <div class="panel-head"><h2>💰 Botín entregado (${loot.length})</h2>
        ${leader ? `<div class="btn-row">
          <button class="btn small" data-action="loot-add" data-raid="${esc(r.id)}">➕ Agregar ítem</button>
          <button class="btn small primary" data-action="loot-import" data-raid="${esc(r.id)}">📥 Importar de Gargul</button></div>` : ''}</div>
      ${loot.length ? lootTableHtml(loot, { cById, pById, leader }) + (dkpOn() && spent ? `<p class="muted small" style="margin:8px 0 0">Total gastado en esta raid: ${spent} DKP.</p>` : '')
        : '<p class="muted">Todavía no hay botín registrado. Al terminar, el loot master exporta desde Gargul con <code>/gl export</code> y lo importa aquí.</p>'}
    </div>`;
  }

  // Página "Botín": historial completo y tabla de DKP
  const lootFilter = { user: '' };
  async function viewLoot() {
    const [loot, profiles, chars, raids, stats] = await Promise.all([api.listLoot(), api.listProfiles(), api.listCharacters(),
      api.listRaids('2000-01-01T00:00:00Z', '2100-01-01T00:00:00Z'), dkpOn() ? api.listStats() : Promise.resolve([])]);
    const cById = byId(chars), pById = byId(profiles), raidsById = byId(raids);
    const mainOf = {}; chars.forEach((c) => { if (c.is_main) mainOf[c.user_id] = c; });
    const leader = isLeader();
    const winners = [...new Set(loot.map((x) => x.user_id).filter(Boolean))].filter((u) => pById[u])
      .sort((a, b) => pById[a].display_name.localeCompare(pById[b].display_name));
    if (lootFilter.user && !winners.includes(lootFilter.user)) lootFilter.user = '';
    const shown = lootFilter.user ? loot.filter((x) => x.user_id === lootFilter.user) : loot;

    const dkpTable = () => {
      const rows = stats.filter((s) => pById[s.user_id]).sort((a, b) => (b.dkp || 0) - (a.dkp || 0));
      return `<div class="panel">
        <div class="panel-head"><h2>🪙 DKP del clan</h2>
          <button class="btn small" data-action="csv-dkp">⬇️ DKP (CSV)</button></div>
        <div class="table-wrap"><table>
          <thead><tr><th>#</th><th>Jugador</th><th>Personaje</th><th class="num">Ganado</th><th class="num">Gastado</th><th class="num">DKP</th><th class="num">Ítems</th></tr></thead>
          <tbody>${rows.map((s, i) => { const m = mainOf[s.user_id]; return `<tr>
            <td class="muted">${i + 1}</td>
            <td><a class="player-cell" href="#/perfil/${esc(s.user_id)}">${avatarHtml(pById[s.user_id])}<span>${esc(pById[s.user_id].display_name)}</span></a></td>
            <td>${m ? `<span class="cls" style="--cls:${classColor(m.class)}">${esc(fullName(m))}</span>` : '<span class="muted">—</span>'}</td>
            <td class="num">${esc(s.score ?? 0)}</td>
            <td class="num">${s.gastado ? `−${esc(s.gastado)}` : '<span class="muted">0</span>'}</td>
            <td class="num"><b class="${(s.dkp || 0) < 0 ? 'neg' : 'gold'}">${esc(s.dkp ?? 0)}</b></td>
            <td class="num">${esc(s.items ?? 0)}</td></tr>`; }).join('')}</tbody>
        </table></div>
        <p class="muted small" style="margin:8px 0 0">Ganado = puntaje de asistencia + ajustes del líder. Gastado = costo de los ítems recibidos. DKP = ganado − gastado.</p>
      </div>`;
    };

    $('#view').innerHTML = `
      ${dkpOn() ? dkpTable() : ''}
      <div class="panel">
        <div class="panel-head"><h2>💰 Botín entregado (${shown.length})</h2>
          <div class="btn-row">
            ${langToggleHtml()}
            ${winners.length ? `<select id="loot-user" aria-label="Filtrar por jugador"><option value="">Todos los jugadores</option>
              ${winners.map((u) => `<option value="${esc(u)}" ${u === lootFilter.user ? 'selected' : ''}>${esc(pById[u].display_name)}</option>`).join('')}</select>` : ''}
            ${loot.length ? '<button class="btn small" data-action="csv-loot">⬇️ CSV</button>' : ''}
            ${leader ? '<button class="btn small primary" data-action="loot-add">➕ Agregar ítem</button>' : ''}
          </div></div>
        ${shown.length ? lootTableHtml(shown, { cById, pById, raidsById, leader })
          : `<div class="empty">Todavía no hay botín registrado.${leader ? '<br>Ábrelo desde una raid para importarlo de Gargul, o agrégalo a mano.' : ''}</div>`}
      </div>`;
    const sel = $('#loot-user');
    if (sel) sel.addEventListener('change', () => { lootFilter.user = sel.value; viewLoot(); });
  }

  // Formulario: agregar o editar un ítem entregado
  async function openLootForm({ raidId = null, id = null } = {}) {
    const from = new Date(); from.setDate(from.getDate() - 180);
    const to = new Date(); to.setDate(to.getDate() + 60);
    const [chars, profiles, raids, all] = await Promise.all([api.listCharacters(), api.listProfiles(),
      api.listRaids(from.toISOString(), to.toISOString()), id ? api.listLoot() : Promise.resolve([])]);
    const x = id ? all.find((l) => l.id === id) : null;
    if (id && !x) return toast('Ítem no encontrado', 'error');
    const pById = byId(profiles);
    const rid = x ? x.raid_id : raidId;
    const raid = raids.find((r) => r.id === rid) || (rid ? await api.getRaid(rid) : null);
    if (raid && !raids.some((r) => r.id === raid.id)) raids.push(raid);
    raids.sort((a, b) => b.starts_at.localeCompare(a.starts_at));
    const sortedChars = [...chars].sort((a, b) => a.name.localeCompare(b.name));
    const dateVal = x ? ymd(new Date(x.awarded_at)) : raid ? ymd(new Date(raid.starts_at)) : ymd(new Date());

    openModal(`
      <h2>${x ? '✏️ Editar ítem entregado' : '➕ Agregar ítem entregado'}</h2>
      <div class="form-grid">
        ${x ? `<div class="field full"><label>Ítem</label><div>${lootItemLink(x)}</div></div>` : `
        <div class="field full"><label for="l-item">Ítem</label>
          <input id="l-item" name="item" required autocomplete="off" placeholder="Pega el link de Wowhead o escribe el ID del ítem"></div>
        <div class="field full" id="l-name-wrap" hidden><label for="l-name">Nombre del ítem</label>
          <input id="l-name" name="item_name" maxlength="80" autocomplete="off"></div>`}
        <div class="field full"><label for="l-char">Ganador</label>
          <select id="l-char" name="character_id" required><option value="">Elige el personaje</option>
            ${sortedChars.map((c) => `<option value="${esc(c.id)}" ${x && x.character_id === c.id ? 'selected' : ''}>${esc(fullName(c))} · ${esc(c.class)} (${esc((pById[c.user_id] || {}).display_name || '?')})</option>`).join('')}
          </select>
          ${x && !x.character_id ? `<span class="muted small">En el juego salió como “${esc(x.winner)}”.</span>` : ''}</div>
        <div class="field"><label for="l-raid">Raid</label>
          <select id="l-raid" name="raid_id"><option value="">Sin raid</option>
            ${raids.map((r) => `<option value="${esc(r.id)}" ${r.id === rid ? 'selected' : ''}>${esc(new Date(r.starts_at).toLocaleDateString('es-CL'))} · ${esc(r.title)}</option>`).join('')}
          </select></div>
        <div class="field"><label for="l-date">Fecha</label>
          <input id="l-date" name="date" type="date" required value="${dateVal}"></div>
        ${dkpOn() ? `<div class="field"><label for="l-cost">Costo en DKP</label>
          <input id="l-cost" name="cost" type="number" min="0" max="9999" value="${esc(x ? x.cost : 0)}"></div>` : ''}
        <div class="field"><label>&nbsp;</label>
          <label class="req-check"><input type="checkbox" name="offspec" ${x && x.offspec ? 'checked' : ''}> Segunda especialización (OS)</label></div>
      </div>
      <p class="muted small" id="l-msg"></p>
      <div class="modal-actions">
        <button type="button" class="btn" data-action="close-modal">Cancelar</button>
        <button type="submit" class="btn primary">${x ? 'Guardar' : 'Agregar'}</button>
      </div>`,
    async (fd) => {
      const c = chars.find((ch) => ch.id === fd.get('character_id'));
      if (!c) { $('#formError').textContent = 'Elige quién se llevó el ítem.'; return false; }
      const raidSel = raids.find((r) => r.id === fd.get('raid_id')) || null;
      const date = fd.get('date');
      // Si la fecha es la de la raid, se usa su hora de inicio
      const awarded = raidSel && ymd(new Date(raidSel.starts_at)) === date ? raidSel.starts_at : new Date(`${date}T12:00`).toISOString();
      const row = { raid_id: raidSel ? raidSel.id : null, user_id: c.user_id, character_id: c.id, winner: fullName(c),
        cost: Math.max(0, parseInt(fd.get('cost') || '0', 10) || 0), offspec: fd.get('offspec') === 'on', awarded_at: awarded };
      if (!dkpOn()) delete row.cost;
      if (x) {
        await api.updateLoot(x.id, row);
        toast('Ítem actualizado', 'ok');
      } else {
        const parsed = parseItemInput(fd.get('item'));
        if (!parsed) { $('#formError').textContent = 'No reconozco el ítem. Pega un link de Wowhead (con “item=”) o escribe su número.'; return false; }
        let name = String(fd.get('item_name') || '').trim(), quality = null, icon = null;
        if (!name) {
          $('#l-msg').textContent = 'Buscando el ítem…';
          try { const it = await api.lookupItem(parsed.id); name = it.name; quality = it.quality; icon = it.icon || null; } catch (_) { name = parsed.slugName || ''; }
          $('#l-msg').textContent = '';
        }
        if (!name) {
          $('#l-name-wrap').hidden = false; $('#l-name').focus();
          $('#formError').textContent = `No encontré el nombre del ítem ${parsed.id}. Escríbelo y presiona “Agregar” otra vez.`;
          return false;
        }
        await api.addLoot([{ ...row, item_id: parsed.id, item_name: name, item_quality: quality, item_icon: icon, source: 'manual' }]);
        toast(`Registrado: ${name} → ${fullName(c)}`, 'ok');
        if (row.raid_id) await autoMarkBosses(row.raid_id, [parsed.id]).catch(() => []);
      }
      route();
    });
  }

  // ---------- Importar desde Gargul (/gl export) ----------
  // Formatos de Gargul: TMB (por defecto) "dateTime,character,itemID,offspec,id",
  // personalizado "@ID;@DATE @TIME;@WINNER" y DFT "fecha;[id];nombre".
  function parseGargulExport(text) {
    const lines = String(text || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    const toDate = (s) => {
      let m = s.match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{1,2}):(\d{2}))?$/);
      if (m) return { date: `${m[1]}-${m[2]}-${m[3]}`, time: m[4] ? `${pad(+m[4])}:${m[5]}` : null };
      m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
      if (m) {
        let day = +m[1], mon = +m[2];
        if (mon > 12) { mon = +m[1]; day = +m[2]; } // formato de EE.UU. (mes/día)
        return { date: `${m[3]}-${pad(mon)}-${pad(day)}`, time: null };
      }
      return null;
    };
    const out = [];
    let tmb = false;
    lines.forEach((line) => {
      if (/^datetime\s*,\s*character/i.test(line)) { tmb = true; return; }
      const t = line.split(/[;,\t]/).map((x) => x.trim().replace(/^"|"$/g, ''));
      let row = null;
      if (tmb && t.length >= 3 && toDate(t[0]) && /^\d+$/.test(t[2])) {
        const dt = toDate(t[0]);
        row = { ...dt, winner: t[1], itemId: +t[2], offspec: t[3] === '1', key: t[4] || '' };
      } else {
        const idTok = t.find((x) => /^\[?\d{2,7}\]?$/.test(x));
        const dtTok = t.find((x) => toDate(x));
        const name = [...t].reverse().find((x) => x !== idTok && x !== dtTok && /[A-Za-zÀ-ÿ_]/.test(x) && !toDate(x));
        if (idTok && name) row = { ...(dtTok ? toDate(dtTok) : { date: null, time: null }), winner: name, itemId: +idTok.replace(/\D/g, ''), offspec: false, key: '' };
      }
      if (!row) return;
      row.de = /^_?disenchant/i.test(row.winner);
      row.gargulId = 'g:' + (row.key || `${row.date || ''}|${row.time || ''}|${row.itemId}|${norm(row.winner)}`);
      out.push(row);
    });
    return out;
  }

  // Empareja el nombre del juego ("Nombre Apellido", "Nombre" o "Nombre-Reino") con un personaje
  function matchCharByName(name, chars) {
    let n = String(name || '').trim();
    if (!/\s/.test(n)) n = n.replace(/-[^-]+$/, '');
    n = norm(n);
    const full = chars.filter((c) => norm(fullName(c)) === n);
    if (full.length === 1) return full[0];
    const first = chars.filter((c) => norm(c.name) === n || norm(c.name) === n.split(' ')[0]);
    return first.length === 1 ? first[0] : null;
  }

  async function openGargulImport(raidId) {
    const [raid, chars, profiles, existing] = await Promise.all([api.getRaid(raidId), api.listCharacters(), api.listProfiles(), api.listLoot()]);
    if (!raid) return toast('Raid no encontrada', 'error');
    const pById = byId(profiles);
    const known = new Set(existing.map((x) => x.gargul_id).filter(Boolean));
    const raidDay = new Date(raid.starts_at);
    const near = (date) => {
      if (!date) return true;
      const diff = Math.abs(new Date(`${date}T12:00`) - new Date(raidDay.getFullYear(), raidDay.getMonth(), raidDay.getDate(), 12));
      return diff <= 86400000 * 1.01; // el mismo día o el siguiente (raids que pasan la medianoche)
    };

    const step1 = (prev = '') => openModal(`
      <h2>📥 Importar botín de Gargul</h2>
      <ol class="steps small">
        <li>En el juego escribe <code>/gl export</code>.</li>
        <li>Deja el formato <b>TMB</b> (viene por defecto) y elige la fecha de la raid.</li>
        <li>Copia todo el texto (<b>Ctrl+A</b> y <b>Ctrl+C</b>) y pégalo aquí.</li>
      </ol>
      <textarea id="gi-text" name="text" rows="8" class="gx-text" placeholder="dateTime,character,itemID,offspec,id&#10;${ymd(raidDay)},Nombre Apellido,18814,0,…">${esc(prev)}</textarea>
      <div class="modal-actions">
        <button type="button" class="btn" data-action="close-modal">Cancelar</button>
        <button type="submit" class="btn primary">Revisar</button>
      </div>`,
    async (fd) => {
      const text = String(fd.get('text') || '');
      const rows = parseGargulExport(text);
      if (!rows.length) { $('#formError').textContent = 'No encontré ítems en ese texto. ¿Copiaste todo lo que muestra /gl export?'; return false; }
      step2(rows, text);
      return false;
    });

    const step2 = (rows, text) => {
      rows.forEach((r) => { r.char = r.de ? null : matchCharByName(r.winner, chars); r.dup = known.has(r.gargulId); });
      const okDefault = (r) => !r.dup && !r.de && near(r.date);
      const charOpts = (sel) => `<option value="">— sin perfil —</option>` + [...chars].sort((a, b) => a.name.localeCompare(b.name))
        .map((c) => `<option value="${esc(c.id)}" ${sel && sel.id === c.id ? 'selected' : ''}>${esc(fullName(c))} (${esc((pById[c.user_id] || {}).display_name || '?')})</option>`).join('');
      const unmatched = rows.filter((r) => !r.char && !r.de && !r.dup).length;
      openModal(`
        <h2>📥 Revisa el botín</h2>
        <p class="muted small" style="margin-top:0">${esc(raid.title)} · ${esc(fmtLongDate(raidDay))}. Marca lo que quieres importar${dkpOn() ? ' y su costo en DKP' : ''}.
          ${unmatched ? `<br>⚠️ ${unmatched} ganador${unmatched > 1 ? 'es' : ''} no coincide${unmatched > 1 ? 'n' : ''} con ningún personaje: elígelo en la lista o déjalo “sin perfil”.` : ''}</p>
        <div class="table-wrap gi-wrap"><table class="loot-table">
          <thead><tr><th></th><th>Fecha</th><th>Ítem</th><th>En el juego</th><th>Personaje</th>${dkpOn() ? '<th class="num">DKP</th>' : ''}</tr></thead>
          <tbody>${rows.map((r, i) => `<tr class="${okDefault(r) ? '' : 'gi-off'}">
            <td><input type="checkbox" name="pick" value="${i}" ${okDefault(r) ? 'checked' : ''} ${r.dup ? 'disabled' : ''} aria-label="Importar fila ${i + 1}"></td>
            <td class="muted nowrap">${esc(r.date || '—')}</td>
            <td><a href="${wowheadUrl(r.itemId)}" target="_blank" rel="noopener">#${r.itemId}</a>${r.offspec ? ' <span class="badge">OS</span>' : ''}</td>
            <td class="wrap">${esc(r.winner)}${r.dup ? ' <span class="badge">ya importado</span>' : r.de ? ' <span class="badge">desencantado</span>' : !near(r.date) ? ' <span class="badge">otra fecha</span>' : ''}</td>
            <td>${r.de ? '<span class="muted">—</span>' : `<select name="char-${i}" aria-label="Personaje de la fila ${i + 1}">${charOpts(r.char)}</select>`}</td>
            ${dkpOn() ? `<td class="num"><input type="number" name="cost-${i}" min="0" max="9999" value="0" class="gi-cost" aria-label="Costo DKP de la fila ${i + 1}"></td>` : ''}
          </tr>`).join('')}</tbody></table></div>
        <p class="muted small" id="gi-msg"></p>
        <div class="modal-actions">
          <button type="button" class="btn" id="gi-back">‹ Volver</button>
          <button type="submit" class="btn primary">Importar</button>
        </div>`,
      async (fd) => {
        const picks = fd.getAll('pick').map(Number);
        if (!picks.length) { $('#formError').textContent = 'No marcaste ningún ítem.'; return false; }
        const ids = [...new Set(picks.map((i) => rows[i].itemId))];
        const info = {};
        let done = 0;
        const msg = $('#gi-msg');
        // Nombres de los ítems desde Blizzard (de a 4 a la vez)
        const queue = [...ids];
        await Promise.all([0, 1, 2, 3].map(async () => {
          while (queue.length) {
            const itemId = queue.shift();
            try { info[itemId] = await api.lookupItem(itemId); } catch (_) { info[itemId] = { name: `Ítem ${itemId}`, quality: null }; }
            msg.textContent = `Buscando nombres de ítems… ${++done}/${ids.length}`;
          }
        }));
        const toInsert = picks.map((i) => {
          const r = rows[i];
          const c = chars.find((ch) => ch.id === fd.get('char-' + i)) || null;
          const awarded = r.date && r.time ? new Date(`${r.date}T${r.time}`) : r.date && r.date !== ymd(raidDay) ? new Date(`${r.date}T12:00`) : new Date(raid.starts_at);
          const row = { raid_id: raid.id, user_id: c ? c.user_id : null, character_id: c ? c.id : null, winner: c ? fullName(c) : r.winner,
            item_id: r.itemId, item_name: info[r.itemId].name, item_quality: info[r.itemId].quality || null, item_icon: info[r.itemId].icon || null, offspec: r.offspec,
            awarded_at: awarded.toISOString(), source: 'gargul', gargul_id: r.gargulId };
          if (dkpOn()) row.cost = Math.max(0, parseInt(fd.get('cost-' + i) || '0', 10) || 0);
          return row;
        });
        msg.textContent = 'Guardando…';
        const n = await api.addLoot(toInsert);
        toast(n === toInsert.length ? `Se importaron ${n} ítems` : `Se importaron ${n} ítems (${toInsert.length - n} ya estaban)`, 'ok');
        await autoMarkBosses(raid.id, toInsert.map((x) => x.item_id)).catch(() => []);
        route();
      });
      $('#gi-back').addEventListener('click', () => step1(text));
      modalForm.querySelectorAll('input[name=pick]').forEach((cb) => cb.addEventListener('change', () => cb.closest('tr').classList.toggle('gi-off', !cb.checked)));
    };
    step1();
  }

  // =================================================================
  //  AJUSTES DEL CLAN (solo admin): Discord y DKP
  // =================================================================
  async function viewSettings() {
    if (!S.me || S.me.role !== 'admin') { location.hash = '#/inicio'; return; }
    await loadSettings();
    const wh = S.settings.discord_webhook || '';
    $('#view').innerHTML = `
      <div class="panel">
        <div class="panel-head"><h2>💬 Avisos a Discord</h2>
          ${wh ? '<span class="badge st-completada">✓ Conectado</span>' : '<span class="badge">Sin configurar</span>'}</div>
        <p class="muted" style="margin-top:0">Los líderes podrán publicar en un canal de Discord los anuncios de raids, recordatorios, asistencia y cores, con un clic. No necesita bot ni pagar nada.</p>
        <ol class="steps small">
          <li>En Discord, pasa el mouse sobre el canal de anuncios y presiona ⚙️ <b>Editar canal</b>.</li>
          <li>Ve a <b>Integraciones</b> → <b>Webhooks</b> → <b>Nuevo webhook</b>. Ponle de nombre “Raid Planner”.</li>
          <li>Presiona <b>Copiar URL del webhook</b>, pégala aquí abajo y presiona <b>Guardar</b>.</li>
        </ol>
        <div class="field"><label for="set-wh">URL del webhook</label>
          <input id="set-wh" autocomplete="off" spellcheck="false" placeholder="https://discord.com/api/webhooks/…" value="${esc(wh)}"></div>
        <div class="btn-row" style="margin-top:10px">
          <button class="btn primary" data-action="set-webhook">Guardar</button>
          ${wh ? `<button class="btn" data-action="test-webhook">📣 Enviar mensaje de prueba</button>
            <button class="btn danger" data-action="del-webhook">Quitar</button>` : ''}
        </div>
        <p class="muted small" style="margin:10px 0 0">🔒 Solo los líderes y el admin pueden ver esta URL. Si se filtra, bórrala en Discord y crea otra.</p>
      </div>

      <div class="panel">
        <div class="panel-head"><h2>🤖 Avisos automáticos</h2>
          ${S.settings.auto_discord === 'false' ? '<span class="badge">Desactivados</span>' : wh ? '<span class="badge st-completada">✓ Activados</span>' : '<span class="badge">Falta el webhook</span>'}</div>
        <p class="muted" style="margin-top:0">Sin que nadie haga nada, se publica en el canal de Discord:</p>
        <ul class="steps small">
          <li>⏰ Un recordatorio <b>24 horas antes</b> de cada raid, con confirmados, quiénes no han respondido y qué roles faltan.</li>
          <li>🔔 Otro <b>1 hora antes</b>.</li>
          <li>✅ Cuando alguien se baja de una raid llena, quién entra desde la <b>lista de espera</b>.</li>
        </ul>
        ${wh ? `<button class="btn ${S.settings.auto_discord === 'false' ? 'primary' : ''}" data-action="toggle-auto">${S.settings.auto_discord === 'false' ? 'Activar avisos automáticos' : 'Desactivar avisos automáticos'}</button>`
          : '<p class="muted small">Primero configura el webhook de Discord (arriba).</p>'}
      </div>

      <div class="panel">
        <div class="panel-head"><h2>🪙 Sistema DKP</h2>
          ${dkpOn() ? '<span class="badge st-completada">✓ Activado</span>' : '<span class="badge">Desactivado</span>'}</div>
        <p class="muted" style="margin-top:0">Con DKP, cada ítem entregado tiene un costo. Los jugadores <b>ganan</b> DKP con su puntaje de asistencia (y los ajustes del líder) y los <b>gastan</b> al recibir botín.
          Se ve en la página <a href="#/botin">Botín</a>, en el ranking de Jugadores y en cada perfil.</p>
        <p class="muted small">Las reservas suaves siguen funcionando igual; puedes usar las dos cosas o solo una.</p>
        <button class="btn ${dkpOn() ? '' : 'primary'}" data-action="toggle-dkp">${dkpOn() ? 'Desactivar DKP' : 'Activar DKP'}</button>
      </div>

      <div class="panel">
        <div class="panel-head"><h2>🪑 Rotación justa de suplentes</h2>
          ${fairBench() ? '<span class="badge st-completada">✓ Activada</span>' : '<span class="badge">Desactivada</span>'}</div>
        <p class="muted" style="margin-top:0">Cuando una raid se llena, entra primero quien se quedó <b>más veces en la banca</b> (lista de espera de raids completadas)
          en los últimos 60 días; entre iguales, el que se anotó antes. Si alguien con prioridad desplaza a otro, al desplazado le llega un aviso al celular.</p>
        <button class="btn ${fairBench() ? '' : 'primary'}" data-action="toggle-bench">${fairBench() ? 'Desactivar (volver a orden de llegada)' : 'Activar rotación justa'}</button>
      </div>

      <div class="panel">
        <div class="panel-head"><h2>⚔️ Jefes de cada raid</h2></div>
        <p class="muted" style="margin-top:0">Se usan para marcar los jefes derrotados en cada raid y para el “Progreso del clan” en Inicio.
          ${FOREVER_RAIDS.some((fr) => journalFor(fr.id)) ? 'Los nombres vienen solos del diario de mazmorras de Blizzard, y con él la web sabe qué jefe suelta cada ítem: al cargar el botín de una raid, los jefes se marcan solos.'
            : 'Blizzard todavía no publica los jefes en su diario de mazmorras (las raids abren el 9 de diciembre). Cuando lo haga, los nombres aparecerán solos aquí y los jefes se marcarán solos al cargar el botín.'}
          Si quieres otros nombres, escríbelos <b>uno por línea y en el mismo orden</b>.</p>
        <div class="form-grid">${FOREVER_RAIDS.map((fr) => `<div class="field"><label for="boss-${fr.id}">${fr.icon} ${esc(fr.name)}</label>
          <textarea id="boss-${fr.id}" data-raid="${fr.id}" class="boss-ta" rows="${Math.min(14, Math.max(3, bossesOf(fr.id).length + 1))}">${esc(bossesOf(fr.id).join('\n'))}</textarea></div>`).join('')}</div>
        <p class="muted small">⚠️ Si cambias el nombre de un jefe que ya fue marcado, ese registro anterior deja de contarse.</p>
        <button class="btn primary" data-action="save-bosses">Guardar jefes</button>
      </div>`;
  }

  // =================================================================
  //  FIABILIDAD DE ASISTENCIA
  //  Cumplió = dijo "Voy" y vino (aunque llegara tarde). Bajó tarde = dejó
  //  el "Voy" menos de 24 h antes. Solo cuentan raids completadas.
  // =================================================================
  const fiabClass = (v) => (v == null ? '' : v >= 90 ? 'fiab-hi' : v >= 70 ? 'fiab-mid' : 'fiab-lo');
  function reliabilityHtml(r) {
    r = r || {};
    const total = (r.cumplio || 0) + (r.falto || 0) + (r.bajas_tarde || 0);
    return `<div class="fiab">
      <div class="fiab-big ${fiabClass(r.fiabilidad)}">${r.fiabilidad == null ? '—' : r.fiabilidad + '%'}</div>
      <div>
        <div><b>Fiabilidad</b> <span class="muted small">${total ? `cumplió ${r.cumplio || 0} de ${total} veces que dijo “Voy”` : 'todavía sin raids completadas'}</span></div>
        <div class="fiab-parts small">
          <span title="Dijo Voy y vino">✅ Cumplió ${r.cumplio || 0}</span>
          <span title="Dijo Voy y llegó tarde (cuenta como cumplido)">⏰ Tarde ${r.tarde || 0}</span>
          <span title="Dijo Voy y no vino">❌ Faltó ${r.falto || 0}</span>
          <span title="Se bajó menos de 24 horas antes">🏃 Se bajó a última hora ${r.bajas_tarde || 0}</span>
        </div>
      </div>
    </div>`;
  }

  // =================================================================
  //  CALENDARIO QUE SE SINCRONIZA (enlace .ics personal)
  // =================================================================
  let calToken = null;
  const calUrl = (t) => new URL(`cal/${t}.ics`, SITE_URL()).href;
  function calendarSyncHtml() {
    if (!calToken) {
      return `<div class="panel" id="cal-sync">
        <div class="panel-head"><h2>📆 Las raids en tu calendario</h2></div>
        <p class="muted" style="margin-top:0">Agrega las raids del clan a Google Calendar o al calendario de tu celular <b>una sola vez</b>:
          las raids nuevas, los cambios de hora y las cancelaciones aparecen solos. Cada raid muestra lo que respondiste (✅ / 🤔 / ❌).</p>
        <button class="btn primary" data-action="cal-token">📆 Conectar mi calendario</button>
      </div>`;
    }
    const url = calUrl(calToken);
    const webcal = url.replace(/^https?:/, 'webcal:');
    return `<div class="panel" id="cal-sync">
      <div class="panel-head"><h2>📆 Las raids en tu calendario</h2><span class="badge st-completada">Enlace listo</span></div>
      <div class="cal-sync-btns">
        <a class="btn primary" href="https://calendar.google.com/calendar/render?cid=${encodeURIComponent(webcal)}" target="_blank" rel="noopener">📅 Agregar a Google Calendar</a>
        <a class="btn" href="${esc(webcal)}">🍎 iPhone, Mac u Outlook</a>
        <button class="btn" data-action="cal-copy">📋 Copiar enlace</button>
      </div>
      <ol class="steps small">
        <li><b>Google Calendar</b>: toca el botón y luego <b>Agregar</b>. En el celular, Google lo muestra después de sincronizar (puede tardar unas horas la primera vez).</li>
        <li><b>iPhone</b>: toca “iPhone, Mac u Outlook” y confirma <b>Suscribirse</b>.</li>
        <li>Otros calendarios: copia el enlace y agrégalo como “calendario desde URL”.</li>
      </ol>
      <p class="muted small" style="margin:8px 0 0">🔒 El enlace es personal (muestra tus respuestas). Si lo compartiste por error,
        <button class="linklike" data-action="cal-reset">genera uno nuevo</button> y el anterior deja de funcionar.${DEMO ? ' <b>En la demo el enlace no funciona.</b>' : ''}</p>
    </div>`;
  }
  async function calendarAction(action) {
    if (action === 'cal-copy') {
      try { await navigator.clipboard.writeText(calUrl(calToken)); toast('Enlace copiado', 'ok'); } catch (_) { prompt('Copia el enlace:', calUrl(calToken)); }
      return;
    }
    if (action === 'cal-reset' && !(await askConfirm('El enlace actual dejará de funcionar y tendrás que volver a agregar el calendario.', { title: '¿Generar un enlace nuevo?', ok: 'Generar' }))) return;
    calToken = await api.myCalendarToken(action === 'cal-reset');
    const box = $('#cal-sync');
    if (box) box.outerHTML = calendarSyncHtml();
    if (action === 'cal-reset') toast('Listo: enlace nuevo generado. Vuelve a agregarlo en tu calendario.', 'ok');
  }

  // =================================================================
  //  POSTULACIONES AL CLAN
  // =================================================================
  const APP_DAYS = [['lun', 'Lun'], ['mar', 'Mar'], ['mie', 'Mié'], ['jue', 'Jue'], ['vie', 'Vie'], ['sab', 'Sáb'], ['dom', 'Dom']];
  const APP_STATUS = { pendiente: { label: 'Pendiente', icon: '⏳' }, aceptada: { label: 'Aceptada', icon: '✅' }, rechazada: { label: 'Rechazada', icon: '❌' } };

  // Formulario público (funciona sin iniciar sesión)
  function renderApply() {
    $('#topbar').hidden = !S.me;
    const clan = esc(CFG.CLAN_NAME || 'el clan');
    document.body.classList.toggle('is-public', !S.me);
    $('#view').innerHTML = `<div class="apply-wrap">
      <figure class="apply-video">
        <video controls playsinline preload="none" poster="media/reclutamiento.jpg" aria-label="Video de reclutamiento de ${clan}">
          <source src="media/reclutamiento.mp4" type="video/mp4">
        </video>
        <figcaption class="muted small">▶ Toca para ver el video (10 s)</figcaption>
      </figure>
      <div class="panel apply">
      <img class="apply-logo" src="media/logo.webp" alt="" width="720" height="384">
      <h1 style="margin-bottom:4px">📝 Postula a ${clan}</h1>
      <p class="muted" style="margin-top:0">Cuéntanos de tu personaje. Los líderes revisan cada postulación y te contactan por Discord.</p>
      <form id="apply-form" class="form-grid" autocomplete="off">
        <div class="field"><label for="ap-name">Nombre del personaje *</label><input id="ap-name" name="char_name" required maxlength="24"></div>
        <div class="field"><label for="ap-surname">Apellido (WoW Forever)</label><input id="ap-surname" name="char_surname" maxlength="24"></div>
        <div class="field"><label for="ap-class">Clase *</label><select id="ap-class" name="class" required>
          <option value="">Elige…</option>${Object.keys(CLASSES).map((k) => `<option>${esc(k)}</option>`).join('')}</select></div>
        <div class="field"><label for="ap-role">Rol *</label><select id="ap-role" name="role" required>
          <option value="">Elige…</option>${Object.entries(ROLES).map(([k, r]) => `<option value="${k}">${r.icon} ${r.label}</option>`).join('')}</select></div>
        <div class="field"><label for="ap-level">Nivel</label><input id="ap-level" name="level" type="number" min="1" max="100" inputmode="numeric"></div>
        <div class="field"><label for="ap-discord">Tu usuario de Discord *</label><input id="ap-discord" name="discord" required maxlength="40" placeholder="ej. thrall_123"></div>
        <div class="field full"><label>¿Qué días puedes jugar?</label>
          <div class="day-picks">${APP_DAYS.map(([k, l]) => `<label class="day-pick"><input type="checkbox" name="days" value="${k}"><span>${l}</span></label>`).join('')}</div></div>
        <div class="field full"><label for="ap-schedule">¿En qué horario?</label><input id="ap-schedule" name="schedule" maxlength="60" placeholder="ej. desde las 21:00 (hora de Chile)"></div>
        <div class="field full"><label for="ap-exp">Experiencia en raids</label><textarea id="ap-exp" name="experience" rows="3" maxlength="1500" placeholder="¿Qué raids has hecho? ¿En qué expansión o servidor?"></textarea></div>
        <div class="field full"><label for="ap-msg">¿Por qué quieres unirte?</label><textarea id="ap-msg" name="message" rows="3" maxlength="1500"></textarea></div>
        <div class="hp" aria-hidden="true"><label>No llenar <input name="website" tabindex="-1" autocomplete="off"></label></div>
        <div class="field full"><button class="btn primary" type="submit">Enviar postulación</button>
          <p class="form-error" id="ap-err" style="margin:8px 0 0"></p></div>
      </form>
      ${S.me ? '' : '<p class="muted small" style="margin:16px 0 0">¿Ya eres del clan? <a href="#/">Entra con Discord</a>.</p>'}
    </div></div>`;
    $('#apply-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const btn = e.target.querySelector('[type=submit]');
      btn.disabled = true;
      $('#ap-err').textContent = '';
      const payload = Object.fromEntries([...fd.entries()].filter(([k]) => k !== 'days'));
      payload.days = fd.getAll('days');
      try {
        const r = await api.submitApplication(payload);
        if (r && r.error) throw new Error(r.error);
        $('#view').innerHTML = `<div class="panel apply"><h1>🎉 ¡Postulación enviada!</h1>
          <p>Gracias, <b>${esc(payload.char_name)}</b>. Los líderes la revisarán y te escribirán a <b>${esc(payload.discord)}</b> en Discord.</p>
          <p class="muted small">Si cambias de usuario de Discord, avísale a algún miembro del clan.</p></div>`;
      } catch (err) { $('#ap-err').textContent = '⚠️ ' + errMsg(err); btn.disabled = false; }
    });
  }

  const appsUI = { tab: 'pendiente' };
  async function viewApplications() {
    if (!isLeader()) { location.hash = '#/inicio'; return; }
    const [apps, comments, profiles] = await Promise.all([api.listApplications(), api.listAppComments(), api.listProfiles()]);
    const pById = byId(profiles);
    const count = (st) => apps.filter((a) => a.status === st).length;
    const shown = apps.filter((a) => appsUI.tab === 'todas' || a.status === appsUI.tab)
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
    const link = new URL('#/postular', SITE_URL()).href;
    const card = (a) => {
      const cm = comments.filter((c) => c.app_id === a.id).sort((x, y) => x.created_at.localeCompare(y.created_at));
      const st = APP_STATUS[a.status];
      return `<div class="app-card">
        <div class="panel-head">
          <div><span class="cls" style="--cls:${classColor(a.class)}"><b>${esc(a.char_name)}${a.char_surname ? ' ' + esc(a.char_surname) : ''}</b></span>
            <span class="muted small">${esc(a.class)} · ${ROLES[a.role].icon} ${ROLES[a.role].label}${a.level ? ' · nivel ' + esc(a.level) : ''}</span></div>
          <span class="badge${a.status === 'aceptada' ? ' st-completada' : a.status === 'pendiente' ? ' st-programada' : ''}">${st.icon} ${st.label}</span>
        </div>
        <div class="app-facts small">
          <span>💬 Discord: <b>${esc(a.discord)}</b> <button class="linklike" data-action="app-copy" data-text="${esc(a.discord)}">copiar</button></span>
          <span>🗓️ ${a.days && a.days.length ? APP_DAYS.filter(([k]) => a.days.includes(k)).map(([, l]) => l).join(', ') : 'sin días'}${a.schedule ? ' · ' + esc(a.schedule) : ''}</span>
          <span class="muted">Llegó el ${esc(new Date(a.created_at).toLocaleString('es-CL', { dateStyle: 'short', timeStyle: 'short' }))}</span>
        </div>
        ${a.experience ? `<p class="app-text"><b>Experiencia:</b> ${esc(a.experience)}</p>` : ''}
        ${a.message ? `<p class="app-text"><b>Por qué quiere unirse:</b> ${esc(a.message)}</p>` : ''}
        <div class="app-comments">
          ${cm.map((c) => `<div class="app-comment"><b>${esc((pById[c.author] || {}).display_name || 'Líder')}</b>: ${esc(c.body)}
            <span class="muted small">${esc(new Date(c.created_at).toLocaleDateString('es-CL'))}</span>
            ${c.author === S.uid || S.me.role === 'admin' ? `<button class="linklike" data-action="app-uncomment" data-id="${esc(c.id)}" title="Borrar comentario">✕</button>` : ''}</div>`).join('')}
          <div class="sr-add"><input class="app-cin" data-id="${esc(a.id)}" maxlength="1000" placeholder="Comentario para los líderes (solo lo ven ustedes)">
            <button class="btn small" data-action="app-comment" data-id="${esc(a.id)}">Comentar</button></div>
        </div>
        <div class="btn-row" style="margin-top:10px">
          ${a.status !== 'aceptada' ? `<button class="btn small primary" data-action="app-decide" data-id="${esc(a.id)}" data-st="aceptada">✅ Aceptar</button>` : ''}
          ${a.status !== 'rechazada' ? `<button class="btn small danger" data-action="app-decide" data-id="${esc(a.id)}" data-st="rechazada">❌ Rechazar</button>` : ''}
          ${a.status !== 'pendiente' ? `<button class="btn small" data-action="app-decide" data-id="${esc(a.id)}" data-st="pendiente">↩️ Volver a pendiente</button>` : ''}
          ${S.me.role === 'admin' ? `<button class="btn small" data-action="app-del" data-id="${esc(a.id)}" title="Borrar postulación">🗑️</button>` : ''}
        </div>
      </div>`;
    };
    $('#view').innerHTML = `
      <div class="panel">
        <div class="panel-head"><h2>📝 Postulaciones</h2>
          <div class="btn-row"><button class="btn small" data-action="app-copy" data-text="${esc(link)}">🔗 Copiar enlace para postular</button></div></div>
        <p class="muted small" style="margin-top:0">Comparte el enlace en Discord, foros o con quien quiera unirse: no necesita cuenta.
          Cada postulación nueva avisa en Discord y al celular de los líderes. Solo los líderes ven esta página.</p>
        <div class="seg" role="tablist" aria-label="Filtrar postulaciones">
          ${[['pendiente', `⏳ Pendientes (${count('pendiente')})`], ['aceptada', `✅ Aceptadas (${count('aceptada')})`], ['rechazada', `❌ Rechazadas (${count('rechazada')})`], ['todas', `Todas (${apps.length})`]]
            .map(([k, l]) => `<button class="seg-btn${appsUI.tab === k ? ' active' : ''}" role="tab" aria-selected="${appsUI.tab === k}" data-action="app-tab" data-tab="${k}">${l}</button>`).join('')}
        </div>
        ${shown.length ? shown.map(card).join('') : `<div class="empty">${appsUI.tab === 'pendiente' ? 'No hay postulaciones pendientes. 🎉' : 'No hay postulaciones aquí.'}</div>`}
      </div>`;
    document.querySelectorAll('.app-cin').forEach((inp) => inp.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); const b = inp.nextElementSibling; if (b) b.click(); }
    }));
  }
  // Muestra cuántas postulaciones pendientes hay en el menú (solo líderes)
  async function refreshAppBadge() {
    const links = document.querySelectorAll('a[data-route="postulaciones"]');
    links.forEach((a) => { a.hidden = !isLeader(); });
    if (!isLeader()) return;
    const n = (await api.listApplications().catch(() => [])).filter((x) => x.status === 'pendiente').length;
    links.forEach((a) => {
      let c = a.querySelector('.nav-count');
      if (!c) { c = document.createElement('span'); c.className = 'nav-count'; (a.querySelector('b') || a).appendChild(c); }
      c.hidden = !n; c.textContent = n;
    });
    document.querySelectorAll('[data-more-count]').forEach((mc) => { mc.hidden = !n; mc.textContent = n; });
  }

  async function appAction(action, el) {
    switch (action) {
      case 'app-tab': appsUI.tab = el.dataset.tab; return viewApplications();
      case 'app-copy':
        try { await navigator.clipboard.writeText(el.dataset.text); toast('Copiado', 'ok'); } catch (_) { prompt('Copia:', el.dataset.text); }
        return;
      case 'app-comment': {
        const inp = document.querySelector(`.app-cin[data-id="${el.dataset.id}"]`);
        const body = inp ? inp.value.trim() : '';
        if (!body) return;
        el.disabled = true;
        await api.addAppComment(el.dataset.id, body);
        pendingRefresh = false;
        return viewApplications();
      }
      case 'app-uncomment':
        await api.deleteAppComment(el.dataset.id);
        return viewApplications();
      case 'app-decide': {
        const st = el.dataset.st;
        const a = (await api.listApplications()).find((x) => x.id === el.dataset.id);
        if (!a) return;
        const nm = a.char_name + (a.char_surname ? ' ' + a.char_surname : '');
        if (st === 'rechazada' && !(await askConfirm(`Se marcará la postulación de ${nm} como rechazada. Recuerda avisarle por Discord (${a.discord}).`, { title: '¿Rechazar la postulación?', ok: 'Rechazar' }))) return;
        await api.decideApplication(a.id, st);
        toast(st === 'aceptada' ? `✅ ${nm} aceptado. Escríbele por Discord: ${a.discord}` : st === 'rechazada' ? 'Postulación rechazada' : 'Volvió a pendiente', 'ok');
        refreshAppBadge();
        await viewApplications();
        if (st === 'aceptada') offerDiscord('🎉 Dar la bienvenida en Discord', `🎉 ¡Damos la bienvenida a **${nm}** (${a.class}, ${ROLES[a.role].label}) a ${CFG.CLAN_NAME || 'la hermandad'}! Pásate por el Raid Planner para armar tu perfil: ${SITE_URL()}`);
        return;
      }
      case 'app-del':
        if (!(await askConfirm('Se borrará la postulación y sus comentarios. No se puede deshacer.', { title: '¿Borrar postulación?', ok: 'Borrar' }))) return;
        await api.deleteApplication(el.dataset.id);
        refreshAppBadge();
        return viewApplications();
      default:
    }
  }

  // =================================================================
  //  BANCO DEL CLAN
  // =================================================================
  const BANK_CATS = ['Materiales', 'Consumibles', 'Equipo', 'Recetas', 'Otros'];
  const BANK_ST = { pendiente: { label: 'Pendiente', icon: '⏳' }, aprobado: { label: 'Aprobado', icon: '👍' }, entregado: { label: 'Entregado', icon: '📦' }, rechazado: { label: 'Rechazado', icon: '🚫' } };
  const bankUI = { q: '', cat: '', reqTab: 'abiertos' };
  const goldHtml = (g) => `<span class="gold-amt">${Number(g || 0).toLocaleString('es-CL')} <span class="coin">🪙</span></span>`;
  const bankItemName = (x) => (x.item_id ? lootItemLink({ item_id: x.item_id, item_name: x.name || x.item_name, item_quality: x.item_quality, item_icon: x.item_icon })
    : `<span>${esc(x.name || x.item_name)}</span>`);

  async function viewBank() {
    const [{ items, info, requests }, profiles] = await Promise.all([api.listBank(), api.listProfiles()]);
    const pById = byId(profiles);
    const leader = isLeader();
    const q = norm(bankUI.q);
    const list = items.filter((x) => (!bankUI.cat || x.category === bankUI.cat) && (!q || norm(x.name).includes(q)))
      .sort((a, b) => BANK_CATS.indexOf(a.category) - BANK_CATS.indexOf(b.category) || a.name.localeCompare(b.name));
    const open = requests.filter((r) => r.status === 'pendiente' || r.status === 'aprobado');
    const reqs = (bankUI.reqTab === 'abiertos' ? open : bankUI.reqTab === 'mios' ? requests.filter((r) => r.user_id === S.uid) : requests)
      .sort((a, b) => (a.status === 'pendiente' ? 0 : 1) - (b.status === 'pendiente' ? 0 : 1) || b.created_at.localeCompare(a.created_at));

    const itemRow = (x) => `<tr class="${x.qty ? '' : 'bank-empty'}">
      <td class="wrap">${bankItemName(x)}${x.note ? `<div class="muted small">${esc(x.note)}</div>` : ''}</td>
      <td class="muted small">${esc(x.category)}</td>
      <td class="num">${leader ? `<div class="qty-ctl">
          <button class="btn small" data-action="bank-qty" data-id="${esc(x.id)}" data-d="-1" aria-label="Quitar uno">−</button>
          <b>${esc(x.qty)}</b>
          <button class="btn small" data-action="bank-qty" data-id="${esc(x.id)}" data-d="1" aria-label="Agregar uno">+</button></div>` : `<b>${esc(x.qty)}</b>`}</td>
      <td class="c">${x.qty ? `<button class="btn small" data-action="bank-ask" data-id="${esc(x.id)}">Pedir</button>` : '<span class="muted small">Agotado</span>'}</td>
      ${leader ? `<td class="c nowrap"><button class="btn small" data-action="bank-edit" data-id="${esc(x.id)}" title="Editar">✏️</button>
        <button class="btn small danger" data-action="bank-del" data-id="${esc(x.id)}" title="Borrar">✕</button></td>` : ''}
    </tr>`;
    const reqRow = (r) => {
      const st = BANK_ST[r.status];
      const mine = r.user_id === S.uid;
      return `<div class="bank-req st-${r.status}">
        <div class="bank-req-main">
          <div>${bankItemName(r)} <b>× ${esc(r.qty)}</b></div>
          <div class="muted small">${esc((pById[r.user_id] || {}).display_name || 'Jugador')} · ${esc(new Date(r.created_at).toLocaleDateString('es-CL'))}${r.reason ? ' · “' + esc(r.reason) + '”' : ''}</div>
          ${r.leader_note ? `<div class="small">📝 ${esc(r.leader_note)}</div>` : ''}
        </div>
        <span class="badge${r.status === 'entregado' ? ' st-completada' : r.status === 'pendiente' ? ' st-programada' : ''}">${st.icon} ${st.label}</span>
        <div class="btn-row">
          ${leader && r.status === 'pendiente' ? `<button class="btn small" data-action="bank-req" data-id="${esc(r.id)}" data-st="aprobado">👍 Aprobar</button>` : ''}
          ${leader && (r.status === 'pendiente' || r.status === 'aprobado') ? `<button class="btn small primary" data-action="bank-deliver" data-id="${esc(r.id)}">📦 Entregado</button>
            <button class="btn small danger" data-action="bank-req" data-id="${esc(r.id)}" data-st="rechazado">🚫 Rechazar</button>` : ''}
          ${mine && r.status === 'pendiente' ? `<button class="btn small" data-action="bank-cancel" data-id="${esc(r.id)}">Cancelar</button>` : ''}
        </div>
      </div>`;
    };

    $('#view').innerHTML = `
      <div class="panel">
        <div class="panel-head"><h2>🏦 Banco del clan</h2>
          <div class="btn-row">
            <span class="bank-gold" title="Oro del banco">${goldHtml(info.gold)}</span>
            ${leader ? `<button class="btn small" data-action="bank-gold">✏️ Oro</button>
              <button class="btn small primary" data-action="bank-new">+ Agregar ítem</button>` : ''}
            <button class="btn small" data-action="bank-ask">🙋 Pedir algo</button>
          </div></div>
        <div class="bank-filters">
          <input id="bank-q" placeholder="Buscar en el banco…" value="${esc(bankUI.q)}" autocomplete="off" aria-label="Buscar en el banco">
          <select id="bank-cat" aria-label="Categoría"><option value="">Todas las categorías</option>
            ${BANK_CATS.map((c) => `<option ${bankUI.cat === c ? 'selected' : ''}>${c}</option>`).join('')}</select>
        </div>
        ${list.length ? `<div class="table-wrap"><table class="bank-table">
          <thead><tr><th>Ítem</th><th>Categoría</th><th class="num">Cantidad</th><th></th>${leader ? '<th></th>' : ''}</tr></thead>
          <tbody>${list.map(itemRow).join('')}</tbody></table></div>`
          : `<div class="empty">${items.length ? 'No hay ítems con ese filtro.' : `El banco está vacío.${leader ? ' Usa “Agregar ítem” para cargar lo que tiene el banco de la hermandad.' : ''}`}</div>`}
        ${info.updated_at && info.updated_by ? `<p class="muted small" style="margin:8px 0 0">Oro actualizado por ${esc((pById[info.updated_by] || {}).display_name || 'un líder')} el ${esc(new Date(info.updated_at).toLocaleDateString('es-CL'))}.</p>` : ''}
      </div>

      <div class="panel">
        <div class="panel-head"><h2>🙋 Pedidos</h2>
          <div class="seg seg-sm" role="tablist" aria-label="Filtrar pedidos">
            ${[['abiertos', `Abiertos (${open.length})`], ['mios', 'Míos'], ['todos', 'Todos']].map(([k, l]) =>
              `<button class="seg-btn${bankUI.reqTab === k ? ' active' : ''}" role="tab" aria-selected="${bankUI.reqTab === k}" data-action="bank-tab" data-tab="${k}">${l}</button>`).join('')}
          </div></div>
        <p class="muted small" style="margin-top:0">Pide lo que necesites del banco. ${leader ? 'Al marcar “Entregado” se descuenta del inventario solo.' : 'Un líder lo aprueba y te avisa al celular (si activaste los avisos) cuando te lo entregue.'}</p>
        ${reqs.length ? reqs.map(reqRow).join('') : '<div class="empty">No hay pedidos aquí.</div>'}
      </div>`;
    const qi = $('#bank-q');
    qi.addEventListener('input', debounce(() => { bankUI.q = qi.value; viewBank().then(() => { const n = $('#bank-q'); n.focus(); n.setSelectionRange(n.value.length, n.value.length); }); }, 250));
    $('#bank-cat').addEventListener('change', (e) => { bankUI.cat = e.target.value; viewBank(); });
  }

  function openBankItemForm(item) {
    const x = item || { category: 'Materiales', qty: 1 };
    openModal(`
      <h2>${item ? '✏️ Editar ítem del banco' : '+ Agregar ítem al banco'}</h2>
      <div class="form-grid">
        <div class="field full"><label for="bk-link">Link de Wowhead o número del ítem (opcional)</label>
          <input id="bk-link" name="link" value="${x.item_id ? esc(x.item_id) : ''}" placeholder="https://www.wowhead.com/forever/item=…" autocomplete="off">
          <span class="muted small">Con el link se completan solos el nombre en español y el ícono.</span></div>
        <div class="field full"><label for="bk-name">Nombre</label><input id="bk-name" name="name" value="${esc(x.name || '')}" maxlength="80" placeholder="ej. Lingote de torio"></div>
        <div class="field"><label for="bk-qty">Cantidad</label><input id="bk-qty" name="qty" type="number" min="0" max="999999" value="${esc(x.qty)}" required></div>
        <div class="field"><label for="bk-cat">Categoría</label><select id="bk-cat" name="category">${BANK_CATS.map((c) => `<option ${x.category === c ? 'selected' : ''}>${c}</option>`).join('')}</select></div>
        <div class="field full"><label for="bk-note">Nota (opcional)</label><input id="bk-note" name="note" value="${esc(x.note || '')}" maxlength="140" placeholder="ej. reservado para Onyxia"></div>
      </div>
      <p class="muted small" id="bk-msg"></p>
      <div class="modal-actions"><button type="button" class="btn" data-action="close-modal">Cancelar</button>
        <button type="submit" class="btn primary">Guardar</button></div>`, async (fd) => {
      const row = { id: item ? item.id : undefined, name: String(fd.get('name') || '').trim(), qty: Math.max(0, parseInt(fd.get('qty'), 10) || 0),
        category: fd.get('category'), note: String(fd.get('note') || '').trim() || null,
        item_id: item ? item.item_id : null, item_icon: item ? item.item_icon : null, item_quality: item ? item.item_quality : null };
      const raw = String(fd.get('link') || '').trim();
      const parsed = raw ? parseItemInput(raw) : null;
      if (raw && !parsed) throw new Error('No reconozco ese link. Pega un link de Wowhead (con “item=”) o el número del ítem.');
      if (parsed && parsed.id !== row.item_id) {
        $('#bk-msg').textContent = 'Buscando el ítem…';
        let it = null;
        try { it = await api.lookupItem(parsed.id); } catch (_) { it = null; }
        Object.assign(row, { item_id: parsed.id, item_icon: (it && it.icon) || null, item_quality: (it && it.quality) || null });
        if (!row.name) row.name = (it && it.name) || parsed.slugName || '';
      }
      if (!parsed) Object.assign(row, { item_id: null, item_icon: null, item_quality: null });
      if (!row.name) throw new Error('Escribe el nombre del ítem (o pega su link de Wowhead).');
      await api.saveBankItem(row);
      toast(item ? 'Ítem actualizado' : 'Ítem agregado al banco', 'ok');
      viewBank();
    });
  }

  async function openBankRequest(itemId) {
    const { items } = await api.listBank();
    const avail = items.filter((x) => x.qty > 0).sort((a, b) => a.name.localeCompare(b.name));
    openModal(`
      <h2>🙋 Pedir al banco</h2>
      <div class="form-grid">
        <div class="field full"><label for="rq-item">¿Qué necesitas?</label>
          <select id="rq-item" name="item"><option value="">Otro (lo escribo abajo)</option>
            ${avail.map((x) => `<option value="${esc(x.id)}" ${x.id === itemId ? 'selected' : ''}>${esc(x.name)} (hay ${esc(x.qty)})</option>`).join('')}</select></div>
        <div class="field full" id="rq-free-wrap" ${itemId ? 'hidden' : ''}><label for="rq-free">Escribe qué necesitas</label>
          <input id="rq-free" name="free" maxlength="80" placeholder="ej. Frasco de titanes"></div>
        <div class="field"><label for="rq-qty">Cantidad</label><input id="rq-qty" name="qty" type="number" min="1" max="9999" value="1" required></div>
        <div class="field full"><label for="rq-reason">¿Para qué? (opcional)</label><input id="rq-reason" name="reason" maxlength="140" placeholder="ej. resistencia al fuego para Onyxia"></div>
      </div>
      <div class="modal-actions"><button type="button" class="btn" data-action="close-modal">Cancelar</button>
        <button type="submit" class="btn primary">Enviar pedido</button></div>`, async (fd) => {
      const it = items.find((x) => x.id === fd.get('item'));
      const name = it ? it.name : String(fd.get('free') || '').trim();
      if (!name) throw new Error('Elige un ítem o escribe qué necesitas.');
      const qty = Math.max(1, parseInt(fd.get('qty'), 10) || 1);
      if (it && qty > it.qty) throw new Error(`En el banco solo hay ${it.qty}.`);
      await api.createBankRequest({ bank_item_id: it ? it.id : null, item_name: name, item_id: it ? it.item_id : null,
        item_icon: it ? it.item_icon : null, item_quality: it ? it.item_quality : null, qty, reason: String(fd.get('reason') || '').trim() || null });
      toast('Pedido enviado a los líderes', 'ok');
      bankUI.reqTab = 'mios';
      viewBank();
    });
    const sel = $('#rq-item');
    sel.addEventListener('change', () => { $('#rq-free-wrap').hidden = !!sel.value; });
  }

  async function bankAction(action, el) {
    const id = el.dataset.id;
    switch (action) {
      case 'bank-tab': bankUI.reqTab = el.dataset.tab; return viewBank();
      case 'bank-new': return openBankItemForm(null);
      case 'bank-edit': return openBankItemForm((await api.listBank()).items.find((x) => x.id === id));
      case 'bank-del':
        if (!(await askConfirm('Se quitará este ítem del inventario del banco.', { title: '¿Borrar ítem?', ok: 'Borrar' }))) return;
        await api.deleteBankItem(id); return viewBank();
      case 'bank-qty': {
        const it = (await api.listBank()).items.find((x) => x.id === id);
        if (!it) return;
        el.disabled = true;
        await api.saveBankItem({ ...it, qty: Math.max(0, it.qty + parseInt(el.dataset.d, 10)) });
        pendingRefresh = false;
        return viewBank();
      }
      case 'bank-gold': {
        const { info } = await api.listBank();
        openModal(`<h2>🪙 Oro del banco</h2>
          <div class="field"><label for="bk-gold">Oro (monedas de oro, sin plata ni cobre)</label>
            <input id="bk-gold" name="gold" type="number" min="0" max="99999999" value="${esc(info.gold || 0)}" required></div>
          <div class="modal-actions"><button type="button" class="btn" data-action="close-modal">Cancelar</button>
            <button type="submit" class="btn primary">Guardar</button></div>`, async (fd) => {
          await api.setBankGold(Math.max(0, parseInt(fd.get('gold'), 10) || 0));
          toast('Oro actualizado', 'ok');
          viewBank();
        });
        return;
      }
      case 'bank-ask': return openBankRequest(id || null);
      case 'bank-cancel':
        if (!(await askConfirm('Se cancelará tu pedido.', { title: '¿Cancelar pedido?', ok: 'Cancelar pedido' }))) return;
        await api.deleteBankRequest(id); return viewBank();
      case 'bank-req': {
        const st = el.dataset.st;
        const save = async (note) => {
          await api.updateBankRequest(id, { status: st, leader_note: note, decided_at: new Date().toISOString(), decided_by: S.uid });
          toast(st === 'aprobado' ? 'Pedido aprobado' : 'Pedido rechazado', 'ok');
          viewBank();
        };
        if (st !== 'rechazado') return save(null);
        openModal(`<h2>🚫 Rechazar pedido</h2>
          <div class="field"><label for="rq-note">¿Por qué? (opcional, el jugador lo verá)</label>
            <input id="rq-note" name="note" maxlength="140" placeholder="ej. lo guardamos para la raid del sábado"></div>
          <div class="modal-actions"><button type="button" class="btn" data-action="close-modal">Volver</button>
            <button type="submit" class="btn danger">Rechazar</button></div>`, async (fd) => save(String(fd.get('note') || '').trim() || null));
        return;
      }
      case 'bank-deliver':
        await api.deliverBankRequest(id);
        toast('📦 Entregado: se descontó del inventario', 'ok');
        return viewBank();
      default:
    }
  }

  // =================================================================
  //  GUÍA DE CLASES: qué aporta cada clase al grupo y quién quita qué
  //  (Basado en las clases de Classic; si Forever cambia algo, se edita aquí)
  // =================================================================
  const ICON = (n) => `https://wow.zamimg.com/images/wow/icons/medium/${n}.jpg`;
  // tipo: grupo = a tu grupo de 5 · raid = a quien lo pidas (o a toda la raid) · enemigo = debuff al jefe · util = utilidad
  const GUIDE_BUFFS = {
    'Guerrero': [
      ['ability_warrior_battleshout', 'Grito de batalla', 'Más poder de ataque para todo su grupo.', 'grupo'],
      ['ability_warrior_sunder', 'Hender armadura', 'Baja la armadura del jefe (hasta 5 veces): todo el daño físico pega más.', 'enemigo'],
      ['ability_warrior_warcry', 'Grito desmoralizador', 'El jefe pega menos fuerte.', 'enemigo'],
      ['spell_nature_thunderclap', 'Atronar', 'Los enemigos atacan más lento.', 'enemigo'],
    ],
    'Paladín': [
      ['spell_holy_fistofjustice', 'Bendición de poderío', 'Más poder de ataque (guerreros, pícaros, cazadores).', 'raid'],
      ['spell_holy_sealofwisdom', 'Bendición de sabiduría', 'Recupera maná: ideal para sanadores y casters.', 'raid'],
      ['spell_holy_sealofsalvation', 'Bendición de salvación', 'Genera menos amenaza (todos menos los tanques).', 'raid'],
      ['spell_magic_magearmor', 'Bendición de reyes', '+10 % a todas las estadísticas (talento).', 'raid'],
      ['spell_holy_prayerofhealing02', 'Bendición de luz', 'Las curaciones que recibes sanan más.', 'raid'],
      ['spell_holy_devotionaura', 'Aura de devoción', 'Más armadura para el grupo.', 'grupo'],
      ['spell_holy_mindsooth', 'Aura de concentración', 'Los casters no se interrumpen tanto al recibir golpes.', 'grupo'],
      ['spell_fire_sealoffire', 'Auras de resistencia', 'Resistencia a fuego, escarcha o sombras para el grupo.', 'grupo'],
    ],
    'Cazador': [
      ['ability_trueshot', 'Aura de disparo certero', 'Más poder de ataque para el grupo (talento).', 'grupo'],
      ['spell_nature_protectionformnature', 'Aspecto de lo salvaje', 'Resistencia a la naturaleza para el grupo.', 'grupo'],
      ['ability_hunter_snipershot', 'Marca del cazador', 'Más poder de ataque a distancia contra el jefe.', 'enemigo'],
      ['spell_nature_drowsy', 'Disparo tranquilizante', 'Quita el frenesí o la furia de un jefe.', 'util'],
    ],
    'Pícaro': [
      ['ability_kick', 'Patada', 'Interrumpe hechizos enemigos.', 'util'],
      ['ability_warrior_riposte', 'Exponer armadura', 'Baja la armadura del jefe (si no hay guerrero haciendo Hender).', 'enemigo'],
    ],
    'Sacerdote': [
      ['spell_holy_wordfortitude', 'Palabra de poder: entereza', 'Más aguante (vida) para todos.', 'raid'],
      ['spell_holy_divinespirit', 'Espíritu divino', 'Más espíritu: los casters recuperan más maná (talento).', 'raid'],
      ['spell_shadow_antishadow', 'Protección contra las Sombras', 'Resistencia a las sombras para todos.', 'raid'],
      ['spell_holy_excorcism', 'Protección contra el miedo', 'Evita un miedo (solo sacerdotes enanos).', 'raid'],
      ['spell_holy_powerinfusion', 'Infusión de poder', 'Un caster hace más daño un rato (talento).', 'raid'],
    ],
    'Chamán': [
      ['spell_nature_windfury', 'Tótem Viento Furioso', 'Ataques extra para los cuerpo a cuerpo del grupo.', 'grupo'],
      ['spell_nature_earthbindtotem', 'Tótem Fuerza de la tierra', 'Más fuerza para el grupo.', 'grupo'],
      ['spell_nature_invisibilitytotem', 'Tótem Gracia del aire', 'Más agilidad para el grupo.', 'grupo'],
      ['spell_nature_manaregentotem', 'Tótem Fuente de maná', 'Recupera maná al grupo.', 'grupo'],
      ['inv_spear_04', 'Tótem Corriente de sanación', 'Cura un poco al grupo todo el rato.', 'grupo'],
      ['spell_nature_tremortotem', 'Tótem de temblor', 'Quita el miedo, el encanto y el sueño al grupo.', 'grupo'],
      ['spell_nature_brilliance', 'Tótem Aire sosegado', 'El grupo genera menos amenaza.', 'grupo'],
      ['spell_fireresistancetotem_01', 'Tótems de resistencia', 'Resistencia a fuego, escarcha o naturaleza.', 'grupo'],
    ],
    'Mago': [
      ['spell_holy_magicalsentry', 'Intelecto Arcano', 'Más intelecto (maná) para todos.', 'raid'],
      ['spell_holy_flashheal', 'Amplificar / Atenuar magia', 'Sube o baja el daño y la sanación mágica que recibes.', 'raid'],
      ['inv_drink_18', 'Crear agua y comida', 'Comida y bebida para recuperar vida y maná.', 'util'],
      ['spell_nature_polymorph', 'Polimorfia', 'Deja fuera de combate a un enemigo humanoide o bestia.', 'util'],
    ],
    'Brujo': [
      ['spell_shadow_bloodboil', 'Pacto de sangre', 'Más aguante para el grupo (con el diablillo).', 'grupo'],
      ['inv_stone_04', 'Piedra de salud', 'Una cura instantánea para cada jugador.', 'raid'],
      ['spell_shadow_soulgem', 'Piedra de alma', 'Permite revivir a alguien (normalmente a un sanador).', 'raid'],
      ['spell_shadow_twilight', 'Ritual de invocación', 'Trae a los que faltan hasta la raid.', 'util'],
      ['spell_shadow_chilltouch', 'Maldición de los elementos', 'El jefe recibe más daño de fuego y escarcha.', 'enemigo'],
      ['spell_shadow_curseofachimonde', 'Maldición de las Sombras', 'El jefe recibe más daño de sombras y arcano.', 'enemigo'],
      ['spell_shadow_unholystrength', 'Maldición de temeridad', 'Baja la armadura del jefe.', 'enemigo'],
    ],
    'Druida': [
      ['spell_nature_regeneration', 'Marca de lo Salvaje', 'Armadura, todas las estadísticas y resistencias para todos.', 'raid'],
      ['spell_nature_thorns', 'Espinas', 'Daña a quien golpee al tanque.', 'raid'],
      ['spell_nature_unyeildingstamina', 'Líder de la manada', 'Más golpes críticos físicos para el grupo (feral).', 'grupo'],
      ['spell_nature_moonglow', 'Aura de lechúcico lunar', 'Más críticos de hechizos para el grupo (equilibrio).', 'grupo'],
      ['spell_nature_lightning', 'Estimular', 'Un sanador recupera maná muy rápido.', 'raid'],
      ['spell_nature_reincarnation', 'Renacer', 'Revive a alguien en pleno combate.', 'raid'],
    ],
  };
  const GUIDE_TAGS = { grupo: ['Grupo', 'A los 5 de su grupo'], raid: ['Raid', 'A quien lo pida o a toda la raid'], enemigo: ['Al jefe', 'Debuff en el enemigo'], util: ['Utilidad', 'Ayuda en la raid'] };
  // Quién quita qué. Cada fila: tipo, ícono del tipo, explicación, y [clase, ícono, hechizo]
  const GUIDE_DISPELS = [
    ['Magia', 'spell_holy_dispelmagic', 'Debuffs mágicos (azules) en tus compañeros', [
      ['Sacerdote', 'spell_holy_dispelmagic', 'Disipar magia'], ['Paladín', 'spell_holy_renew', 'Limpiar'], ['Brujo', 'spell_nature_purge', 'Devorar magia (manáfago)']]],
    ['Maldición', 'spell_nature_removecurse', 'Maldiciones (moradas)', [
      ['Mago', 'spell_nature_removecurse', 'Quitar maldición menor'], ['Druida', 'spell_holy_removecurse', 'Eliminar maldición']]],
    ['Veneno', 'spell_nature_nullifypoison', 'Venenos (verdes)', [
      ['Druida', 'spell_nature_nullifypoison_02', 'Quitar / Suprimir veneno'], ['Paladín', 'spell_holy_purify', 'Purificar / Limpiar'],
      ['Chamán', 'spell_nature_poisoncleansingtotem', 'Curar veneno · Tótem de limpieza de veneno']]],
    ['Enfermedad', 'spell_holy_nullifydisease', 'Enfermedades (marrones)', [
      ['Sacerdote', 'spell_holy_nullifydisease', 'Curar / Suprimir enfermedad'], ['Paladín', 'spell_holy_purify', 'Purificar / Limpiar'],
      ['Chamán', 'spell_nature_diseasecleansingtotem', 'Curar enfermedad · Tótem de limpieza de enfermedades']]],
    ['Miedo', 'spell_nature_tremortotem', 'Miedo, encanto y sueño', [
      ['Chamán', 'spell_nature_tremortotem', 'Tótem de temblor (todo el grupo)'], ['Sacerdote', 'spell_holy_excorcism', 'Protección contra el miedo (enano, antes del miedo)'],
      ['Guerrero', 'spell_nature_ancestralguardian', 'Furia rabiosa (solo a sí mismo)']]],
    ['Buffs del enemigo', 'spell_nature_corrosivebreath', 'Quitar la magia o el frenesí de un jefe', [
      ['Chamán', 'spell_nature_corrosivebreath', 'Purgar'], ['Sacerdote', 'spell_holy_dispelmagic', 'Disipar magia (ofensivo)'],
      ['Brujo', 'spell_nature_purge', 'Devorar magia (manáfago)'], ['Cazador', 'spell_nature_drowsy', 'Disparo tranquilizante (frenesí)']]],
  ];
  const guideUI = { cls: '', tag: '' };

  function viewGuide() {
    const iconImg = (n, alt = '') => `<img class="g-icon" src="${ICON(n)}" alt="${esc(alt)}" decoding="async" referrerpolicy="no-referrer" onerror="this.style.visibility='hidden'">`;
    const classes = Object.keys(GUIDE_BUFFS).filter((c) => !guideUI.cls || c === guideUI.cls);
    $('#view').innerHTML = `
      <div class="panel">
        <div class="panel-head"><h2>📖 Guía de clases</h2>
          <div class="btn-row">
            <select id="g-cls" aria-label="Filtrar por clase"><option value="">Todas las clases</option>
              ${Object.keys(GUIDE_BUFFS).map((c) => `<option ${guideUI.cls === c ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select>
            <select id="g-tag" aria-label="Filtrar por tipo"><option value="">Todo lo que aportan</option>
              ${Object.entries(GUIDE_TAGS).map(([k, [l]]) => `<option value="${k}" ${guideUI.tag === k ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>
          </div></div>
        <p class="muted" style="margin-top:0">Qué aporta cada clase al equipo y quién puede quitar cada tipo de efecto. Sirve para armar los grupos:
          los buffs de <b>Grupo</b> solo llegan a los 5 de ese grupo, así que conviene repartir bien a chamanes, paladines y guerreros.</p>
        <div class="g-legend small">${Object.entries(GUIDE_TAGS).map(([k, [l, d]]) => `<span><span class="g-tag g-${k}">${esc(l)}</span> ${esc(d)}</span>`).join('')}</div>
        <div class="g-grid">${classes.map((c) => {
          const list = GUIDE_BUFFS[c].filter((b) => !guideUI.tag || b[3] === guideUI.tag);
          if (!list.length) return '';
          return `<section class="g-card" style="--cls:${classColor(c)}">
            <h3><span class="cls" style="--cls:${classColor(c)}">${esc(c)}</span></h3>
            <ul>${list.map(([ic, name, desc, tag]) => `<li>${iconImg(ic, name)}
              <div><b>${esc(name)}</b> <span class="g-tag g-${tag}">${esc(GUIDE_TAGS[tag][0])}</span><div class="muted small">${esc(desc)}</div></div></li>`).join('')}</ul>
          </section>`;
        }).join('')}</div>
        <p class="muted small" style="margin:10px 0 0">Paladín y Chamán dependen de la facción en el juego clásico; en WoW Forever revisa cuáles puede usar tu hermandad.</p>
      </div>

      <div class="panel">
        <div class="panel-head"><h2>🧹 ¿Quién quita qué?</h2></div>
        <p class="muted" style="margin-top:0">Cuando a alguien le cae un efecto malo, estas clases pueden quitarlo. El color del borde del ícono en el juego te dice el tipo.</p>
        <div class="g-dispels">${GUIDE_DISPELS.map(([type, ic, desc, who]) => `<div class="g-disp">
          <div class="g-disp-type">${iconImg(ic, type)}<div><b>${esc(type)}</b><div class="muted small">${esc(desc)}</div></div></div>
          <div class="g-disp-who">${who.map(([c, wic, spell]) => `<div class="g-who">${iconImg(wic, spell)}
            <div><span class="cls" style="--cls:${classColor(c)}"><b>${esc(c)}</b></span><div class="muted small">${esc(spell)}</div></div></div>`).join('')}</div>
        </div>`).join('')}</div>
      </div>`;
    $('#g-cls').addEventListener('change', (e) => { guideUI.cls = e.target.value; viewGuide(); });
    $('#g-tag').addEventListener('change', (e) => { guideUI.tag = e.target.value; viewGuide(); });
  }

  // =================================================================
  //  ESTADÍSTICAS DEL CLAN (gráficos simples con barras, sin librerías)
  // =================================================================
  // Barras horizontales: [{label, value, max?, color?, sub?, href?}]. El valor va al final de la barra.
  function hbarsHtml(rows, { unit = '', maxValue, empty = 'Todavía no hay datos.' } = {}) {
    if (!rows.length) return `<p class="muted">${esc(empty)}</p>`;
    const max = maxValue || Math.max(1, ...rows.map((r) => r.max || r.value));
    return `<div class="hbars">${rows.map((r) => {
      const pct = Math.max(0, Math.min(100, (100 * r.value) / (r.max || max)));
      const tip = `${r.label}: ${r.value}${r.max ? ' de ' + r.max : ''}${unit}`;
      return `<div class="hbar" tabindex="0" title="${esc(tip)}" aria-label="${esc(tip)}">
        <div class="hbar-label">${r.color ? `<i class="hbar-key" style="background:${r.color}"></i>` : ''}${r.href ? `<a href="${esc(r.href)}">${esc(r.label)}</a>` : esc(r.label)}${r.sub ? ` <span class="muted small">${esc(r.sub)}</span>` : ''}</div>
        <div class="hbar-track${r.max ? ' has-max' : ''}"><div class="hbar-fill" style="width:${pct}%;${r.color ? `background:${r.color}` : ''}"></div></div>
        <div class="hbar-val">${esc(r.value)}${r.max ? `<span class="muted">/${esc(r.max)}</span>` : ''}${esc(unit)}</div>
      </div>`;
    }).join('')}</div>`;
  }
  // Columnas (una serie): [{label, value, title}] con eje 0–100 %
  function columnsHtml(cols, { unit = '%', max = 100 } = {}) {
    if (!cols.some((c) => c.value != null)) return '<p class="muted">Todavía no hay asistencia marcada.</p>';
    return `<div class="cols" role="img" aria-label="Asistencia por semana">
      <div class="cols-grid"><span>${max}${unit}</span><span>${max / 2}${unit}</span><span>0</span></div>
      <div class="cols-bars">${cols.map((c) => `<div class="col" tabindex="0" title="${esc(c.title)}" aria-label="${esc(c.title)}">
        <div class="col-area">${c.value == null ? '<div class="col-none">—</div>'
          : `<div class="col-fill" style="height:${Math.max(2, (100 * c.value) / max)}%"><span class="col-val">${esc(c.value)}</span></div>`}</div>
        <div class="col-label">${esc(c.label)}</div></div>`).join('')}</div>
    </div>`;
  }
  const weekStart = (d) => { const x = new Date(d); x.setHours(0, 0, 0, 0); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return x; };

  async function viewStats() {
    const now = new Date();
    const [raids, att, loot, chars, profiles, kills, stats] = await Promise.all([
      api.listRaids(new Date(now.getTime() - 365 * 86400000).toISOString(), now.toISOString()), api.listAllAttendance(), api.listLoot(),
      api.listCharacters(), api.listProfiles(), api.listBossKills(), api.listStats()]);
    const done = raids.filter((r) => r.status === 'completada');
    const marked = att.filter((a) => a.status !== 'justificado');
    const came = marked.filter((a) => a.status === 'presente' || a.status === 'tarde').length;
    const pById = byId(profiles), cById = byId(chars);
    const mainOf = {}; chars.forEach((c) => { if (c.is_main) mainOf[c.user_id] = c; });

    // 1) Asistencia por semana (12 semanas)
    const ws = weekStart(now);
    const weeks = Array.from({ length: 12 }, (_, i) => { const s = new Date(ws); s.setDate(s.getDate() - 7 * (11 - i)); return s; });
    const cols = weeks.map((s) => {
      const e = new Date(s); e.setDate(e.getDate() + 7);
      const rows = marked.filter((a) => a.raid && new Date(a.raid.starts_at) >= s && new Date(a.raid.starts_at) < e);
      const ok = rows.filter((a) => a.status === 'presente' || a.status === 'tarde').length;
      const v = rows.length ? Math.round((100 * ok) / rows.length) : null;
      const lab = `${s.getDate()}/${s.getMonth() + 1}`;
      return { label: lab, value: v, title: v == null ? `Semana del ${lab}: sin asistencia marcada` : `Semana del ${lab}: ${v}% de asistencia (${ok} de ${rows.length})` };
    });

    // 2) Cuántos fueron a cada raid (últimas 10 completadas)
    const lastDone = [...done].sort((a, b) => b.starts_at.localeCompare(a.starts_at)).slice(0, 10);
    const cores = await api.listCores();
    const raidRows = lastDone.map((r) => ({
      label: r.title, sub: new Date(r.starts_at).toLocaleDateString('es-CL', { day: 'numeric', month: 'short' }), href: `#/raid/${r.id}`,
      value: att.filter((a) => a.raid_id === r.id && (a.status === 'presente' || a.status === 'tarde')).length,
      max: raidSize(r, cores.find((c) => c.id === r.core_id)),
    }));

    // 3) Botín por clase y 4) jugadores con más botín
    const byClass = {};
    loot.forEach((l) => { const c = cById[l.character_id] || mainOf[l.user_id]; const k = c ? c.class : 'Sin perfil'; byClass[k] = (byClass[k] || 0) + 1; });
    const classRows = Object.entries(byClass).sort((a, b) => b[1] - a[1])
      .map(([k, v]) => ({ label: k, value: v, color: CLASSES[k] ? classColor(k) : 'var(--muted)' }));
    const byUser = {};
    loot.filter((l) => l.user_id).forEach((l) => { byUser[l.user_id] = (byUser[l.user_id] || 0) + 1; });
    const userRows = Object.entries(byUser).sort((a, b) => b[1] - a[1]).slice(0, 10).map(([u, v]) => ({
      label: mainOf[u] ? fullName(mainOf[u]) : ((pById[u] || {}).display_name || 'Jugador'), sub: mainOf[u] ? (pById[u] || {}).display_name : '',
      value: v, color: mainOf[u] ? classColor(mainOf[u].class) : null, href: `#/perfil/${u}` }));

    // 5) Jefes: veces derrotado cada uno
    const bossRows = FOREVER_RAIDS.flatMap((fr) => bossesOf(fr.id).map((b) => ({
      label: b, sub: fr.name, value: kills.filter((k) => k.instance === fr.id && k.boss === b).length })))
      .filter((x) => x.value > 0).sort((a, b) => b.value - a.value).slice(0, 12);

    const avgPct = marked.length ? Math.round((100 * came) / marked.length) : null;
    const tile = (v, l, s = '') => `<div class="stat"><div class="value">${esc(v)}</div><div class="label">${esc(l)}</div>${s ? `<div class="muted small">${esc(s)}</div>` : ''}</div>`;
    const tableHtml = (head, rows) => `<details class="stats-table"><summary class="small">Ver como tabla</summary><div class="table-wrap"><table>
      <thead><tr>${head.map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead>
      <tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></div></details>`;

    $('#view').innerHTML = `
      <div class="panel">
        <div class="panel-head"><h2>📊 Estadísticas del clan</h2><span class="muted small">Último año</span></div>
        <div class="grid stats">
          ${tile(done.length, 'Raids completadas')}
          ${tile(avgPct == null ? '—' : avgPct + '%', 'Asistencia promedio', marked.length ? `${came} de ${marked.length} marcadas` : '')}
          ${tile(loot.length, 'Ítems repartidos')}
          ${tile(kills.length, 'Jefes derrotados', new Set(kills.map((k) => k.instance + '|' + k.boss)).size + ' distintos')}
          ${tile(profiles.length, 'Jugadores')}
        </div>
      </div>
      <div class="stats-grid">
        <div class="panel"><div class="panel-head"><h2>Asistencia por semana</h2><span class="muted small">últimas 12</span></div>
          ${columnsHtml(cols)}
          ${tableHtml(['Semana', 'Asistencia'], cols.map((c) => [c.label, c.value == null ? '—' : c.value + '%']))}</div>
        <div class="panel"><div class="panel-head"><h2>Cuántos fueron</h2><span class="muted small">últimas raids completadas</span></div>
          ${hbarsHtml(raidRows, { empty: 'Todavía no hay raids completadas con asistencia.' })}
          ${raidRows.length ? tableHtml(['Raid', 'Fecha', 'Fueron', 'Cupos'], raidRows.map((r) => [r.label, r.sub, r.value, r.max])) : ''}</div>
        <div class="panel"><div class="panel-head"><h2>Botín por clase</h2><span class="muted small">${loot.length} ítems</span></div>
          ${hbarsHtml(classRows, { empty: 'Todavía no hay botín registrado.' })}
          ${classRows.length ? tableHtml(['Clase', 'Ítems'], classRows.map((r) => [r.label, r.value])) : ''}</div>
        <div class="panel"><div class="panel-head"><h2>Más botín recibido</h2><span class="muted small">top 10</span></div>
          ${hbarsHtml(userRows, { empty: 'Todavía no hay botín registrado.' })}
          ${userRows.length ? tableHtml(['Personaje', 'Jugador', 'Ítems'], userRows.map((r) => [r.label, r.sub, r.value])) : ''}</div>
        <div class="panel"><div class="panel-head"><h2>Jefes más derrotados</h2></div>
          ${hbarsHtml(bossRows, { empty: 'Todavía no hay jefes marcados como derrotados.' })}
          ${bossRows.length ? tableHtml(['Jefe', 'Raid', 'Veces'], bossRows.map((r) => [r.label, r.sub, r.value])) : ''}</div>
        <div class="panel"><div class="panel-head"><h2>Mejor asistencia</h2><span class="muted small">top 10 por %</span></div>
          ${hbarsHtml(stats.filter((s) => s.asistencia_pct != null && (s.presente + s.tarde + s.falta) >= 2)
            .sort((a, b) => b.asistencia_pct - a.asistencia_pct || (b.presente + b.tarde) - (a.presente + a.tarde)).slice(0, 10)
            .map((s) => ({ label: mainOf[s.user_id] ? fullName(mainOf[s.user_id]) : s.display_name, value: s.asistencia_pct, maxValue: 100,
              color: mainOf[s.user_id] ? classColor(mainOf[s.user_id].class) : null, href: `#/perfil/${s.user_id}`,
              sub: `${s.presente + s.tarde} raids` })), { unit: '%', maxValue: 100, empty: 'Hace falta asistencia marcada en al menos 2 raids.' })}</div>
      </div>`;
  }

  // =================================================================
  //  LOGROS E INSIGNIAS (se calculan solos con lo que ya registra la web)
  // =================================================================
  const ACHIEVEMENTS = [
    { id: 'primera', icon: '🎉', name: 'Primera raid', desc: 'Asistió a su primera raid.' },
    { id: 'veterano', icon: '⚔️', name: 'Veterano', desc: 'Asistió a 10 raids.', goal: 10 },
    { id: 'leyenda', icon: '👑', name: 'Leyenda', desc: 'Asistió a 25 raids.', goal: 25 },
    { id: 'racha', icon: '🔥', name: 'En racha', desc: '5 raids seguidas sin faltar.', goal: 5 },
    { id: 'puntual', icon: '⏰', name: 'Puntual', desc: '10 raids seguidas llegando a la hora.', goal: 10 },
    { id: 'mes', icon: '🗓️', name: 'Mes perfecto', desc: 'Un mes con 3 o más raids, sin faltar a ninguna.' },
    { id: 'fiable', icon: '🤝', name: 'De palabra', desc: 'Cumplió todas las veces que dijo “Voy” (mínimo 5).', goal: 5 },
    { id: 'matajefes', icon: '☠️', name: 'Matajefes', desc: 'Estuvo en la muerte de un jefe.' },
    { id: 'pionero', icon: '🥇', name: 'Pionero', desc: 'Estuvo en la primera muerte de un jefe para el clan.' },
    { id: 'dragon', icon: '🐉', name: 'Cazadragones', desc: 'Estuvo en una muerte de Onyxia.' },
    { id: 'botin', icon: '💰', name: 'Primer botín', desc: 'Recibió su primer ítem en una raid.' },
    { id: 'bislista', icon: '📜', name: 'Lista BiS confirmada', desc: 'Confirmó su lista BiS.' },
    { id: 'bismitad', icon: '💎', name: 'Medio equipado', desc: 'Consiguió 8 piezas de su lista BiS.', goal: 8 },
    { id: 'biscompleto', icon: '🏆', name: 'BiS completo', desc: 'Consiguió todas las piezas de su lista BiS.' },
  ];
  async function loadAchievementData() {
    const now = new Date();
    const [att, kills, loot, bis, chars, rel] = await Promise.all([api.listAllAttendance(), api.listBossKills(), api.listLoot(),
      api.listBis(), api.listCharacters(), api.listReliability()]);
    return { att, kills, loot, bis, chars, rel, now };
  }
  // Devuelve [{...logro, earned, date, progress}] para un jugador
  function achievementsFor(uid, ctx) {
    const mine = ctx.att.filter((a) => a.user_id === uid && a.raid).sort((a, b) => a.raid.starts_at.localeCompare(b.raid.starts_at));
    const came = mine.filter((a) => a.status === 'presente' || a.status === 'tarde');
    const res = {};
    const set = (id, earned, date, progress) => { res[id] = { earned: !!earned, date: date || null, progress: progress ?? null }; };
    set('primera', came[0], came[0] && came[0].raid.starts_at);
    set('veterano', came.length >= 10, came[9] && came[9].raid.starts_at, came.length);
    set('leyenda', came.length >= 25, came[24] && came[24].raid.starts_at, came.length);
    // Rachas (los justificados no cortan ni suman)
    let run = 0, best = 0, runDate = null, punct = 0, bestP = 0, pDate = null;
    mine.filter((a) => a.status !== 'justificado').forEach((a) => {
      if (a.status === 'falta') run = 0; else { run++; if (run > best) best = run; if (run === 5 && !runDate) runDate = a.raid.starts_at; }
      if (a.status === 'presente') { punct++; if (punct > bestP) bestP = punct; if (punct === 10 && !pDate) pDate = a.raid.starts_at; } else punct = 0;
    });
    set('racha', best >= 5, runDate, best);
    set('puntual', bestP >= 10, pDate, bestP);
    const months = {};
    mine.filter((a) => a.status !== 'justificado').forEach((a) => {
      const k = a.raid.starts_at.slice(0, 7);
      (months[k] = months[k] || { n: 0, miss: 0, last: null }).n++;
      if (a.status === 'falta') months[k].miss++;
      months[k].last = a.raid.starts_at;
    });
    const perfect = Object.values(months).filter((m) => m.n >= 3 && !m.miss).sort((a, b) => a.last.localeCompare(b.last))[0];
    set('mes', perfect, perfect && perfect.last);
    const r = ctx.rel.find((x) => x.user_id === uid) || {};
    const tot = (r.cumplio || 0) + (r.falto || 0) + (r.bajas_tarde || 0);
    set('fiable', tot >= 5 && r.fiabilidad === 100, null, r.cumplio || 0);
    // Jefes: estuvo presente en la raid donde murió
    const cameRaids = new Set(came.map((a) => a.raid_id));
    const myKills = ctx.kills.filter((k) => cameRaids.has(k.raid_id)).sort((a, b) => a.killed_at.localeCompare(b.killed_at));
    set('matajefes', myKills[0], myKills[0] && myKills[0].killed_at);
    const firstOf = {};
    [...ctx.kills].sort((a, b) => a.killed_at.localeCompare(b.killed_at)).forEach((k) => { const key = k.instance + '|' + k.boss; if (!firstOf[key]) firstOf[key] = k; });
    const pioneer = Object.values(firstOf).filter((k) => cameRaids.has(k.raid_id)).sort((a, b) => a.killed_at.localeCompare(b.killed_at));
    set('pionero', pioneer[0], pioneer[0] && pioneer[0].killed_at, pioneer.length);
    const ony = myKills.find((k) => k.instance === 'ony');
    set('dragon', ony, ony && ony.killed_at);
    const myLoot = ctx.loot.filter((l) => l.user_id === uid).sort((a, b) => String(a.awarded_at).localeCompare(String(b.awarded_at)));
    set('botin', myLoot[0], myLoot[0] && myLoot[0].awarded_at);
    // BiS: el mejor de sus personajes
    const myChars = ctx.chars.filter((c) => c.user_id === uid);
    const locked = myChars.filter((c) => c.bis_locked).sort((a, b) => String(a.bis_locked_at).localeCompare(String(b.bis_locked_at)))[0];
    set('bislista', locked, locked && locked.bis_locked_at);
    let bestGot = 0, bestTotal = 0;
    myChars.forEach((c) => {
      const items = ctx.bis.filter((x) => x.character_id === c.id);
      const got = gotBis(items, ctx.loot, c.id).size;
      if (got > bestGot) { bestGot = got; bestTotal = items.length; }
    });
    set('bismitad', bestGot >= 8, null, bestGot);
    set('biscompleto', bestTotal >= BIS_REQUIRED && bestGot >= bestTotal, null);
    return ACHIEVEMENTS.map((a) => ({ ...a, ...res[a.id] }));
  }
  function achievementsHtml(list) {
    const earned = list.filter((a) => a.earned);
    return `<div class="ach-head muted small">${earned.length} de ${list.length} logros</div>
      <div class="ach-grid">${list.map((a) => `<div class="ach${a.earned ? ' on' : ''}" tabindex="0"
        title="${esc(a.name)}: ${esc(a.desc)}${a.earned && a.date ? ' · ' + new Date(a.date).toLocaleDateString('es-CL') : ''}${!a.earned && a.goal ? ` · lleva ${a.progress || 0} de ${a.goal}` : ''}">
        <div class="ach-icon" aria-hidden="true">${a.icon}</div>
        <div><b>${esc(a.name)}</b><div class="muted small">${a.earned ? (a.date ? 'Conseguido el ' + esc(new Date(a.date).toLocaleDateString('es-CL')) : 'Conseguido') : a.goal ? `${esc(a.progress || 0)} de ${esc(a.goal)}` : esc(a.desc)}</div>
          ${!a.earned && a.goal ? `<div class="ach-bar"><div style="width:${Math.min(100, Math.round((100 * (a.progress || 0)) / a.goal))}%"></div></div>` : ''}</div>
      </div>`).join('')}</div>`;
  }
  // Para Inicio: los últimos logros conseguidos en el clan
  function recentAchievementsHtml(profiles, ctx) {
    const mainOf = {}; ctx.chars.forEach((c) => { if (c.is_main) mainOf[c.user_id] = c; });
    const all = profiles.flatMap((p) => achievementsFor(p.id, ctx).filter((a) => a.earned && a.date).map((a) => ({ ...a, p })))
      .sort((a, b) => String(b.date).localeCompare(String(a.date))).slice(0, 6);
    if (!all.length) return '';
    return `<div class="panel"><div class="panel-head"><h2>🏅 Logros recientes</h2></div>
      <ul class="ach-feed">${all.map((a) => `<li><span class="ach-icon" aria-hidden="true">${a.icon}</span>
        <div><a href="#/perfil/${esc(a.p.id)}">${mainOf[a.p.id] ? `<span class="cls" style="--cls:${classColor(mainOf[a.p.id].class)}">${esc(fullName(mainOf[a.p.id]))}</span>` : esc(a.p.display_name)}</a> consiguió <b>${esc(a.name)}</b>
          <div class="muted small">${esc(new Date(a.date).toLocaleDateString('es-CL'))}</div></div></li>`).join('')}</ul></div>`;
  }

  // =================================================================
  //  INSTALAR COMO APP (PWA)
  // =================================================================
  let deferredInstall = null;
  const isStandalone = () => window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  const isIos = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const installReady = () => !isStandalone() && (!!deferredInstall || isIos());
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredInstall = e;
    const b = $('#installBtn'); if (b) b.hidden = false;
  });
  window.addEventListener('appinstalled', () => {
    deferredInstall = null;
    const b = $('#installBtn'); if (b) b.hidden = true;
    toast('¡App instalada! Ya la tienes en tu pantalla de inicio.', 'ok');
  });
  async function installApp() {
    if (deferredInstall) {
      deferredInstall.prompt();
      const { outcome } = await deferredInstall.userChoice;
      deferredInstall = null;
      if (outcome === 'accepted') { const b = $('#installBtn'); if (b) b.hidden = true; }
      return;
    }
    openModal(`
      <h2>📱 Instalar en iPhone o iPad</h2>
      <ol class="steps">
        <li>Abre esta página en <b>Safari</b>.</li>
        <li>Toca el botón <b>Compartir</b> (el cuadrado con la flecha hacia arriba ⬆️).</li>
        <li>Elige <b>Agregar a pantalla de inicio</b> y luego <b>Agregar</b>.</li>
      </ol>
      <div class="modal-actions"><button type="button" class="btn primary" data-action="close-modal">Entendido</button></div>`, async () => false);
  }

  // =================================================================
  //  LISTAS BiS (reemplazan a las reservas suaves)
  //  Una pieza por ranura; se elige de wowtbc.gg o pegando un link de
  //  Wowhead. Al confirmar queda bloqueada: solo un admin la cambia.
  // =================================================================
  const BIS_SLOTS = [
    { id: 'head', label: 'Cabeza', inv: ['HEAD'] },
    { id: 'neck', label: 'Cuello', inv: ['NECK'] },
    { id: 'shoulder', label: 'Hombros', inv: ['SHOULDER'] },
    { id: 'back', label: 'Espalda', inv: ['CLOAK'] },
    { id: 'chest', label: 'Pecho', inv: ['CHEST', 'ROBE'] },
    { id: 'wrist', label: 'Muñecas', inv: ['WRIST'] },
    { id: 'hands', label: 'Manos', inv: ['HAND'] },
    { id: 'waist', label: 'Cintura', inv: ['WAIST'] },
    { id: 'legs', label: 'Piernas', inv: ['LEGS'] },
    { id: 'feet', label: 'Pies', inv: ['FEET'] },
    { id: 'finger1', label: 'Anillo 1', inv: ['FINGER'] },
    { id: 'finger2', label: 'Anillo 2', inv: ['FINGER'] },
    { id: 'trinket1', label: 'Abalorio 1', inv: ['TRINKET'] },
    { id: 'trinket2', label: 'Abalorio 2', inv: ['TRINKET'] },
    { id: 'main', label: 'Mano principal', inv: ['WEAPON', 'TWOHWEAPON', 'WEAPONMAINHAND'] },
    { id: 'off', label: 'Mano secundaria', inv: ['WEAPON', 'WEAPONOFFHAND', 'SHIELD', 'HOLDABLE'], optional: true },
    { id: 'ranged', label: 'A distancia / Reliquia', inv: ['RANGED', 'RANGEDRIGHT', 'THROWN', 'RELIC'] },
  ];
  const BIS_REQUIRED = BIS_SLOTS.filter((s) => !s.optional).length;
  const INV_LABEL = { HEAD: 'Cabeza', NECK: 'Cuello', SHOULDER: 'Hombros', CLOAK: 'Espalda', CHEST: 'Pecho', ROBE: 'Pecho', WRIST: 'Muñecas',
    HAND: 'Manos', WAIST: 'Cintura', LEGS: 'Piernas', FEET: 'Pies', FINGER: 'Anillo', TRINKET: 'Abalorio', WEAPON: 'Arma de una mano',
    TWOHWEAPON: 'Arma de dos manos', WEAPONMAINHAND: 'Mano principal', WEAPONOFFHAND: 'Mano secundaria', SHIELD: 'Escudo',
    HOLDABLE: 'Sostener en mano secundaria', RANGED: 'A distancia', RANGEDRIGHT: 'A distancia', THROWN: 'Arrojadiza', RELIC: 'Reliquia',
    BODY: 'Camisa', TABARD: 'Tabardo' };
  // Especializaciones de las listas de Warcraft Forever en wowtbc.gg
  const WOWTBC_SPECS = {
    'Guerrero': [['Armas', 'arms-warrior'], ['Furia', 'fury-warrior'], ['Protección', 'protection-warrior']],
    'Paladín': [['Sagrado', 'holy-paladin'], ['Protección', 'protection-paladin'], ['Reprensión', 'retribution-paladin'], ['Shockadin', 'shockadin-paladin']],
    'Cazador': [['Bestias', 'beast-mastery-hunter'], ['Puntería', 'marksmanship-hunter'], ['Supervivencia', 'survival-hunter'], ['Supervivencia (cuerpo a cuerpo)', 'survival-melee-hunter']],
    'Pícaro': [['Asesinato', 'assassination-rogue'], ['Combate', 'combat-rogue'], ['Sutileza', 'subtlety-rogue']],
    'Sacerdote': [['Disciplina', 'discipline-priest'], ['Sagrado', 'holy-priest'], ['Sombra', 'shadow-priest']],
    'Chamán': [['Elemental', 'elemental-shaman'], ['Mejora', 'enhancement-shaman'], ['Restauración', 'restoration-shaman']],
    'Mago': [['Arcano', 'arcane-mage'], ['Fuego', 'fire-mage'], ['Escarcha', 'frost-mage']],
    'Brujo': [['Aflicción', 'affliction-warlock'], ['Demonología', 'demonology-warlock'], ['Destrucción', 'destruction-warlock']],
    'Druida': [['Equilibrio', 'balance-druid'], ['Feral (tanque)', 'feral-tank-druid'], ['Feral (DPS)', 'feral-dps-druid'], ['Restauración', 'restoration-druid']],
  };
  // Guías BiS de WoW: Forever en Wowhead (wowhead.com/forever/guide/classes/<ruta>)
  const WOWHEAD_SPECS = {
    'Guerrero': [['Armas', 'warrior/arms/bis-gear'], ['Furia', 'warrior/fury/bis-gear'], ['Protección', 'warrior/protection/bis-gear']],
    'Paladín': [['Sagrado', 'paladin/holy/bis-gear'], ['Protección', 'paladin/protection/bis-gear'], ['Reprensión', 'paladin/retribution/bis-gear']],
    'Cazador': [['Bestias', 'hunter/beast-mastery/bis-gear'], ['Puntería', 'hunter/marksmanship/bis-gear'], ['Supervivencia', 'hunter/survival/bis-gear']],
    'Pícaro': [['Asesinato', 'rogue/assassination/bis-gear'], ['Combate', 'rogue/combat/bis-gear'], ['Sutileza', 'rogue/subtlety/bis-gear']],
    'Sacerdote': [['Disciplina', 'priest/discipline/bis-gear'], ['Sagrado', 'priest/holy/bis-gear'], ['Sombra', 'priest/shadow/bis-gear']],
    'Chamán': [['Elemental', 'shaman/elemental/bis-gear'], ['Mejora', 'shaman/enhancement/bis-gear'], ['Restauración', 'shaman/restoration/bis-gear']],
    'Mago': [['Arcano', 'mage/arcane/bis-gear'], ['Fuego', 'mage/fire/bis-gear'], ['Escarcha', 'mage/frost/bis-gear']],
    'Brujo': [['Aflicción', 'warlock/affliction/bis-gear'], ['Demonología', 'warlock/demonology/bis-gear'], ['Destrucción', 'warlock/destruction/bis-gear']],
    'Druida': [['Equilibrio', 'druid/balance/bis-gear'], ['Feral (tanque)', 'druid/feral/bis-gear-tank'], ['Feral (DPS)', 'druid/feral/bis-gear-dps'], ['Restauración', 'druid/restoration/bis-gear']],
  };
  // Guías de WoW Forever en Icy Veins (icy-veins.com/wow-forever/<ruta>-pve-gear-best-in-slot).
  // Icy Veins no deja que otras webs lean sus listas: solo se enlaza la guía.
  const ICYVEINS_SPECS = {
    'Guerrero': [['Armas', 'arms-warrior-melee-dps'], ['Furia', 'fury-warrior-melee-dps'], ['Protección', 'protection-warrior-tank']],
    'Paladín': [['Sagrado', 'holy-paladin-healer'], ['Protección', 'protection-paladin-tank'], ['Reprensión', 'retribution-paladin-melee-dps']],
    'Cazador': [['Bestias', 'beast-mastery-hunter-ranged-dps'], ['Puntería', 'marksmanship-hunter-ranged-dps'], ['Supervivencia', 'survival-hunter-melee-dps']],
    'Pícaro': [['Asesinato', 'assassination-rogue-melee-dps'], ['Combate', 'combat-rogue-melee-dps'], ['Sutileza', 'subtlety-rogue-melee-dps']],
    'Sacerdote': [['Disciplina', 'discipline-priest-healer'], ['Sagrado', 'holy-priest-healer'], ['Sombra', 'shadow-priest-ranged-dps']],
    'Chamán': [['Elemental', 'elemental-shaman-ranged-dps'], ['Mejora', 'enhancement-shaman-melee-dps'], ['Restauración', 'restoration-shaman-healer']],
    'Mago': [['Arcano', 'arcane-mage-ranged-dps'], ['Fuego', 'fire-mage-ranged-dps'], ['Escarcha', 'frost-mage-ranged-dps']],
    'Brujo': [['Aflicción', 'affliction-warlock-ranged-dps'], ['Demonología', 'demonology-warlock-ranged-dps'], ['Destrucción', 'destruction-warlock-ranged-dps']],
    'Druida': [['Equilibrio', 'balance-druid-ranged-dps'], ['Feral (tanque y DPS)', 'feral-druid-melee-dps-and-tank'], ['Restauración', 'restoration-druid-healer']],
  };
  const BIS_SOURCES = {
    wowtbc: { label: 'wowtbc.gg', specs: WOWTBC_SPECS, url: (s) => `https://wowtbc.gg/warcraftforever/bis-list/${s}/` },
    wowhead: { label: 'Wowhead', specs: WOWHEAD_SPECS, url: (s) => `https://www.wowhead.com/forever/guide/classes/${s}` },
    icyveins: { label: 'Icy Veins', specs: ICYVEINS_SPECS, url: (s) => `https://www.icy-veins.com/wow-forever/${s}-pve-gear-best-in-slot`, manual: true },
  };
  const bisSource = (c) => (BIS_SOURCES[c.bis_source] ? c.bis_source : 'wowtbc');
  const specDefault = (c, src) => {
    const list = BIS_SOURCES[src].specs[c.class] || [];
    return (list.find(([l]) => l === c.spec) || list[0] || [])[1] || '';
  };
  // Especialización guardada (solo vale si es de la fuente elegida)
  const bisSpecOf = (c, src = bisSource(c)) => ((BIS_SOURCES[src].specs[c.class] || []).some(([, s]) => s === c.bis_spec) ? c.bis_spec : specDefault(c, src));
  const specLabel = (c, src, slug) => ((BIS_SOURCES[src].specs[c.class] || []).find(([, s]) => s === slug) || [])[0] || '';
  const phaseLabel = (k) => ({ 'pre-raid': 'Pre-raid', 'pre-raid-realistic': 'Pre-raid (realista)' }[k] || cap(String(k).replace(/-/g, ' ')));
  // Ítems BiS del personaje que ya recibió (según el historial de botín)
  const gotBis = (items, loot, charId) => {
    const won = new Set(loot.filter((l) => l.character_id === charId).map((l) => l.item_id));
    return new Set(items.filter((x) => won.has(x.item_id)).map((x) => x.item_id));
  };
  const bisCount = (items) => BIS_SLOTS.filter((s) => !s.optional && items.some((x) => x.slot === s.id)).length;
  const bisBadge = (c, n) => (c.bis_locked ? '<span class="badge st-completada">🔒 Confirmada</span>'
    : `<span class="badge${n >= BIS_REQUIRED ? ' st-programada' : ''}">✏️ ${n}/${BIS_REQUIRED}</span>`);

  // ---------- Página de la lista BiS de un personaje ----------
  const bisUI = { charId: null, source: 'wowtbc', spec: '', phase: '', list: null, error: '', ivImport: null };

  // Saca los números de ítem (en orden y sin repetir) de lo que se copió de una guía.
  // Sirve para links de Wowhead ("item=19019"), atributos data-wowhead y texto suelto.
  function extractItemIds(html, text) {
    const ids = [];
    const add = (n) => { const id = parseInt(n, 10); if (id > 0 && id < 10000000 && !ids.includes(id)) ids.push(id); };
    const re = /\bitems?(?:=|%3D|\/|:)(\d{2,7})/gi;
    for (const src of [html || '', text || '']) { let m; while ((m = re.exec(src))) add(m[1]); if (ids.length) break; }
    return ids;
  }

  // Vista previa de lo que se reconoció al pegar la guía de Icy Veins
  function ivPreviewHtml(imp, bySlot, n, count) {
    const filled = BIS_SLOTS.filter((x) => imp.slots[x.id]);
    const li = (x) => {
      const it = imp.slots[x.id];
      if (it) return `<li><span class="muted">${esc(x.label)}:</span> ${lootItemLink({ item_id: it.id, item_name: it.name, item_quality: it.quality, item_icon: it.icon })}${bySlot[x.id] && bySlot[x.id].item_id !== it.id ? ' <span class="muted small">(ahora tienes otro)</span>' : ''}</li>`;
      if (x.id === 'off' && imp.twoHand) return `<li class="muted">${esc(x.label)}: — vacía (arma de dos manos)</li>`;
      return `<li class="muted">${esc(x.label)}: — no apareció en lo que pegaste</li>`;
    };
    return `<div class="iv-preview">
      <p style="margin:0 0 6px">Encontré <b>${imp.found}</b> ítems y ubiqué <b>${filled.length}</b> en tus ranuras${imp.failed ? ` (${imp.failed} no se ${imp.failed === 1 ? 'pudo' : 'pudieron'} consultar)` : ''}. Revisa antes de guardar:</p>
      <ul>${BIS_SLOTS.map(li).join('')}</ul>
      <div class="btn-row">
        <button class="btn small primary" data-action="iv-apply" ${n >= BIS_REQUIRED ? 'disabled' : ''}>⭐ Rellenar lo vacío</button>
        ${count ? '<button class="btn small" data-action="iv-apply" data-all="1">🔄 Reemplazar todo</button>' : ''}
        <button class="btn small" data-action="iv-cancel">Descartar</button>
      </div></div>`;
  }

  // Reparte una lista de ítems (en el orden de la guía) entre las ranuras BiS.
  // El primero que calza en cada ranura gana: las guías ponen el mejor arriba.
  function assignBisSlots(infos) {
    const out = {};
    let twoHand = false;
    const OFF_ONLY = ['WEAPONOFFHAND', 'SHIELD', 'HOLDABLE'];
    for (const it of infos) {
      const t = it && it.inventory_type;
      if (!t) continue;
      let slot = null;
      if (t === 'TWOHWEAPON' || t === 'WEAPONMAINHAND') { if (!out.main) slot = 'main'; }
      else if (t === 'WEAPON') { if (!out.main) slot = 'main'; else if (!out.off && !twoHand) slot = 'off'; }
      else if (OFF_ONLY.includes(t)) { if (!out.off && !twoHand) slot = 'off'; }
      else { const sl = BIS_SLOTS.find((x) => x.inv.includes(t) && !out[x.id]); slot = sl ? sl.id : null; }
      if (!slot) continue;
      out[slot] = it;
      if (slot === 'main' && t === 'TWOHWEAPON') { twoHand = true; delete out.off; }
    }
    return { slots: out, twoHand };
  }

  async function viewBisChar(charId) {
    const [chars, profiles, items, loot] = await Promise.all([api.listCharacters(), api.listProfiles(), api.listBis(charId), api.listLoot()]);
    const c = chars.find((x) => x.id === charId);
    if (!c) { $('#view').innerHTML = '<div class="panel"><h2>Personaje no encontrado</h2><a href="#/bis">Volver a BiS</a></div>'; return; }
    const p = byId(profiles)[c.user_id];
    const owner = c.user_id === S.uid, admin = S.me.role === 'admin';
    const editable = admin || (owner && !c.bis_locked);
    if (bisUI.charId !== charId) Object.assign(bisUI, { charId, source: bisSource(c), spec: bisSpecOf(c), phase: '', list: null, error: '', ivImport: null });
    const src = BIS_SOURCES[bisUI.source];
    if (editable && !src.manual && !bisUI.list && bisUI.spec && !bisUI.error) {
      try { bisUI.list = await (bisUI.source === 'wowhead' ? api.wowheadList(bisUI.spec) : api.wowtbcList(bisUI.spec)); } catch (e) { bisUI.error = errMsg(e); }
    }
    const phases = (bisUI.list && bisUI.list.phases) || [];
    if (!phases.some((x) => x.key === bisUI.phase)) bisUI.phase = (phases[0] || {}).key || '';
    const phase = phases.find((x) => x.key === bisUI.phase) || null;
    const bySlot = Object.fromEntries(items.map((x) => [x.slot, x]));
    const n = bisCount(items);
    const complete = n >= BIS_REQUIRED;
    const got = gotBis(items, loot, charId);

    const row = (s) => {
      const cur = bySlot[s.id];
      const opts = phase && phase.slots[s.id] ? phase.slots[s.id] : [];
      return `<tr class="${cur ? '' : 'bis-empty'}${cur && got.has(cur.item_id) ? ' bis-got' : ''}">
        <td class="bis-slot">${esc(s.label)}${s.optional ? '<span class="muted small">opcional</span>' : ''}</td>
        <td class="wrap">${cur ? `${lootItemLink(cur)}${got.has(cur.item_id) ? ' <span class="badge st-completada" title="Ya lo recibió según el historial de botín">✅ Obtenido</span>' : ''} <span class="badge src-${esc(cur.source)}" title="Elegido desde ${cur.source === 'wowtbc' ? 'wowtbc.gg' : cur.source === 'icyveins' ? 'Icy Veins' : 'Wowhead'}">${cur.source === 'wowtbc' ? 'wowtbc' : cur.source === 'icyveins' ? 'Icy Veins' : 'Wowhead'}</span>
            ${cur.item_source ? `<div class="muted small">📍 ${esc(cur.item_source)}</div>` : ''}`
          : `<span class="muted">${s.optional ? '— (vacío si usas arma de dos manos)' : '— sin elegir —'}</span>`}</td>
        ${editable ? `<td class="bis-pick">
          ${opts.length ? `<button class="ipick-btn" data-action="bis-pick" data-slot="${s.id}" aria-haspopup="listbox" aria-expanded="false">
            <span>Elegir de ${esc(src.label)} <span class="muted small">(${opts.length})</span></span><span aria-hidden="true">▾</span></button>` : ''}
          <div class="bis-wh">
            <input class="bis-link" data-slot="${s.id}" placeholder="o pega un link de Wowhead" autocomplete="off" aria-label="Link de Wowhead para ${esc(s.label)}">
            <button class="btn small" data-action="bis-wh" data-slot="${s.id}">Usar</button>
            ${cur ? `<button class="btn small danger" data-action="bis-del" data-slot="${s.id}" title="Quitar">✕</button>` : ''}
          </div></td>` : ''}
      </tr>`;
    };

    $('#view').innerHTML = `
      <p><a href="#/bis" class="small">‹ Volver a BiS del clan</a></p>
      <div class="panel">
        <div class="panel-head">
          <div>
            <h1 style="margin-bottom:4px"><span class="cls" style="--cls:${classColor(c.class)}">${esc(fullName(c))}</span></h1>
            <span class="muted small">${esc(c.class)}${c.spec ? ' ' + esc(c.spec) : ''} · Nivel ${esc(c.level || '?')} · ${esc(p ? p.display_name : '')}</span>
            ${bisBadge(c, n)}
          </div>
          <div class="btn-row">
            ${owner && !c.bis_locked ? `<button class="btn ${complete ? 'primary' : ''}" data-action="bis-lock" data-id="${esc(c.id)}" ${complete ? '' : 'disabled'}
              title="${complete ? 'Confirmar y bloquear la lista' : `Faltan ${BIS_REQUIRED - n} ranuras`}">✅ Confirmar lista</button>` : ''}
            ${admin && !owner && !c.bis_locked ? `<button class="btn" data-action="bis-lock" data-id="${esc(c.id)}">🔒 Confirmar (admin)</button>` : ''}
            ${admin && c.bis_locked ? `<button class="btn" data-action="bis-unlock" data-id="${esc(c.id)}">🔓 Desbloquear</button>` : ''}
          </div>
        </div>
        ${c.bis_locked ? `<div class="ok-note">🔒 Lista confirmada${c.bis_locked_at ? ' el ' + esc(new Date(c.bis_locked_at).toLocaleDateString('es-CL')) : ''}. ${admin ? 'Como admin puedes editarla o desbloquearla.' : 'Solo un admin puede cambiarla.'}</div>`
          : owner ? `<p class="muted small" style="margin:8px 0 0">Elige una pieza para cada ranura (la mano secundaria es opcional). ${complete ? 'Ya está completa: revísala y presiona <b>✅ Confirmar lista</b>. Después no podrás cambiarla.' : `Te faltan <b>${BIS_REQUIRED - n}</b>.`}</p>` : ''}
      </div>

      ${editable ? `<div class="panel">
        <div class="panel-head"><h2>Lista BiS de referencia</h2>
          <div class="btn-row">
            ${bisUI.spec ? `<a class="btn small" href="${esc(src.url(bisUI.spec))}" target="_blank" rel="noopener">🔗 Ver la guía en ${esc(src.label)}</a>` : ''}
          </div></div>
        <div class="seg" role="radiogroup" aria-label="Fuente de la lista BiS">
          ${Object.entries(BIS_SOURCES).map(([k, v]) => `<button class="seg-btn${k === bisUI.source ? ' active' : ''}" role="radio" aria-checked="${k === bisUI.source}" data-action="bis-source" data-src="${k}">${esc(v.label)}</button>`).join('')}
        </div>
        <div class="form-grid">
          <div class="field"><label for="bis-spec">Especialización (${esc(src.label)})</label>
            <select id="bis-spec">${(src.specs[c.class] || []).map(([l, s]) => `<option value="${s}" ${s === bisUI.spec ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></div>
          ${src.manual ? '' : `<div class="field"><label for="bis-phase">Fase</label>
            <select id="bis-phase" ${phases.length ? '' : 'disabled'}>${phases.map((x) => `<option value="${esc(x.key)}" ${x.key === bisUI.phase ? 'selected' : ''}>${esc(phaseLabel(x.key))}</option>`).join('') || '<option>—</option>'}</select></div>`}
        </div>
        ${src.manual && bisUI.spec ? `<div class="iv-note">
          <p style="margin:0 0 8px"><b>Icy Veins no deja que otras webs lean sus listas</b>, así que la traes tú copiando y pegando:</p>
          <ol>
            <li>Abre la guía: <a class="btn small primary" href="${esc(src.url(bisUI.spec))}" target="_blank" rel="noopener">🔗 Guía de ${esc(specLabel(c, 'icyveins', bisUI.spec))} en Icy Veins</a></li>
            <li>Selecciona con el mouse la tabla de la fase que quieres (o toda la página con <kbd>Ctrl</kbd>+<kbd>A</kbd>) y cópiala con <kbd>Ctrl</kbd>+<kbd>C</kbd>.</li>
            <li>Pégala en el recuadro de abajo con <kbd>Ctrl</kbd>+<kbd>V</kbd>: la web reconoce los ítems y te muestra en qué ranura va cada uno.</li>
          </ol>
          <textarea id="iv-paste" class="iv-paste" rows="2" placeholder="Pega aquí lo que copiaste de Icy Veins…" aria-label="Pegar la lista de Icy Veins"></textarea>
          <p class="small" id="iv-msg" style="margin:6px 0 0"></p>
          ${bisUI.ivImport ? ivPreviewHtml(bisUI.ivImport, bySlot, n, items.length) : ''}
          <p class="muted small" style="margin:8px 0 0">¿Falta alguna pieza? Búscala en <a href="https://www.wowhead.com/forever" target="_blank" rel="noopener">Wowhead</a> y pega su link en la ranura, abajo.</p></div>` : ''}
        ${bisUI.error ? `<p class="form-error">⚠️ No se pudo cargar la lista de ${esc(src.label)}: ${esc(bisUI.error)} Prueba con la otra fuente o pega links de Wowhead.</p>` : ''}
        ${phase ? `<div class="btn-row" style="margin-top:10px">
          <button class="btn small primary" data-action="bis-fill" ${n >= BIS_REQUIRED ? 'disabled' : ''}>⭐ Rellenar lo vacío con los BiS de ${esc(src.label)}</button>
          ${items.length ? `<button class="btn small" data-action="bis-fill" data-all="1">🔄 Reemplazar todo con los BiS de ${esc(src.label)}</button>` : ''}</div>` : ''}
        <p class="muted small" style="margin:8px 0 0">Elige de qué página sacas tu lista: <b>wowtbc.gg</b>, <b>Wowhead</b> o <b>Icy Veins</b>. ${src.manual ? 'Con Icy Veins, copia la tabla de la guía y pégala en el recuadro de arriba.' : `En cada ranura elige de esa lista
          (⭐ = BiS; ${bisUI.source === 'wowhead' ? 'entre paréntesis, qué tan buena es la alternativa según Wowhead' : 'el número es cuánto rinde menos'}) o pega el link de un ítem de Wowhead.`}</p>
      </div>` : ''}

      <div class="panel">
        <div class="panel-head"><h2>🎯 Lista BiS</h2><div class="btn-row">${langToggleHtml()}<span class="muted small">${n}/${BIS_REQUIRED} ranuras</span>
          ${items.length ? `<span class="badge${got.size ? ' st-completada' : ''}" title="Piezas BiS que ya recibió según el historial de botín">🎒 Obtenidas ${got.size}/${items.length}</span>` : ''}</div></div>
        <div class="table-wrap"><table class="bis-table">
          <thead><tr><th>Ranura</th><th>Ítem</th>${editable ? '<th>Cambiar</th>' : ''}</tr></thead>
          <tbody>${BIS_SLOTS.map(row).join('')}</tbody>
        </table></div>
        <p class="muted small" id="bis-msg" style="margin:8px 0 0"></p>
      </div>`;

    if (!editable) return;
    $('#bis-spec').addEventListener('change', async (e) => {
      bisUI.spec = e.target.value; bisUI.list = null; bisUI.error = ''; bisUI.phase = '';
      try { await api.setBisSpec(c.id, bisUI.spec, bisUI.source); } catch (_) { /* no es grave */ }
      viewBisChar(charId);
    });
    if ($('#bis-phase')) $('#bis-phase').addEventListener('change', (e) => { bisUI.phase = e.target.value; viewBisChar(charId); });
    const ivBox = $('#iv-paste');
    if (ivBox) ivBox.addEventListener('paste', async (e) => {
      e.preventDefault();
      const cd = e.clipboardData || window.clipboardData;
      const html = cd ? cd.getData('text/html') : '';
      const text = cd ? cd.getData('text/plain') : '';
      const msg = $('#iv-msg');
      const ids = extractItemIds(html, text).slice(0, 120);
      if (!ids.length) {
        msg.textContent = '⚠️ No encontré ítems en lo que pegaste. Selecciona la tabla con el mouse (no solo el texto de un nombre) y vuelve a copiar. Si no funciona, usa los links de Wowhead en cada ranura.';
        return;
      }
      ivBox.disabled = true;
      let done = 0, failed = 0;
      const infos = new Array(ids.length);
      const work = ids.map((id, i) => async () => {
        try { infos[i] = await api.lookupItem(id); } catch (_) { infos[i] = null; failed++; }
        done++; msg.textContent = `Buscando ítems… ${done}/${ids.length}`;
      });
      const queue = work.slice();
      await Promise.all(Array.from({ length: 6 }, async () => { while (queue.length) await queue.shift()(); }));
      const { slots, twoHand } = assignBisSlots(infos.filter(Boolean));
      if (!Object.keys(slots).length) {
        ivBox.disabled = false;
        msg.textContent = `⚠️ Encontré ${ids.length} números de ítem, pero ninguno es equipo para las ranuras BiS.`;
        return;
      }
      bisUI.ivImport = { slots, twoHand, found: ids.length, failed };
      viewBisChar(charId);
    });
    // Lo que usa el selector de ítems (con íconos) de cada ranura
    bisUI.pick = async (slot, it) => {
      try {
        await saveBisPick(c, items, slot, { item_id: it.id, item_name: it.name, item_quality: it.quality,
          item_icon: it.icon || null, source: bisUI.source, item_source: it.source || it.sourceType || null });
        pendingRefresh = false;
        viewBisChar(charId);
      } catch (e) { toast(errMsg(e), 'error'); }
    };
    bisUI.options = (slot) => ({ list: (phase && phase.slots[slot]) || [], current: bySlot[slot] ? bySlot[slot].item_id : null });
  }

  // ---------- Selector de ítems con ícono (una lista propia: el <select> no muestra imágenes) ----------
  let ipickEl = null, ipickBtn = null;
  function closeItemPicker() {
    if (ipickEl) ipickEl.remove();
    if (ipickBtn) { ipickBtn.setAttribute('aria-expanded', 'false'); ipickBtn.focus({ preventScroll: true }); }
    ipickEl = null; ipickBtn = null;
  }
  function placeItemPicker() {
    if (!ipickEl || !ipickBtn) return;
    const r = ipickBtn.getBoundingClientRect(), m = 8;
    const w = Math.min(420, innerWidth - 2 * m);
    ipickEl.style.width = w + 'px';
    ipickEl.style.left = Math.max(m, Math.min(r.right - w, innerWidth - w - m)) + 'px';
    const below = innerHeight - r.bottom - m, above = r.top - m;
    const up = below < 260 && above > below;
    ipickEl.style.maxHeight = Math.max(160, Math.min(420, up ? above : below) - 4) + 'px';
    ipickEl.style.top = up ? '' : (r.bottom + 4) + 'px';
    ipickEl.style.bottom = up ? (innerHeight - r.top + 4) + 'px' : '';
  }
  function openItemPicker(btn) {
    const same = ipickBtn === btn;
    closeItemPicker();
    if (same || !bisUI.options) return;
    const slot = btn.dataset.slot;
    const { list, current } = bisUI.options(slot);
    ipickBtn = btn;
    btn.setAttribute('aria-expanded', 'true');
    ipickEl = document.createElement('div');
    ipickEl.className = 'ipick';
    ipickEl.setAttribute('role', 'listbox');
    ipickEl.setAttribute('aria-label', 'Elegir ítem');
    ipickEl.innerHTML = list.map((it, i) => {
      const rank = it.rank ? it.rank : it.bis ? 'BiS' : it.delta ? String(it.delta) : '';
      return `<button class="ipick-opt item-link${current === it.id ? ' current' : ''}" role="option" aria-selected="${current === it.id}" data-i="${i}"
          data-item="${esc(it.id)}" data-name="${esc(it.name)}" data-q="${esc(it.quality || '')}">
        ${itemIconHtml({ item_icon: it.icon, item_quality: it.quality })}
        <span class="ipick-main"><span class="ipick-name" style="color:${QUALITY_COLOR[it.quality] || 'var(--gold-2)'}">${inameHtml(it.id, it.name)}</span>
          ${it.source ? `<span class="ipick-src">📍 ${esc(it.source)}</span>` : ''}</span>
        ${rank ? `<span class="badge${it.bis ? ' st-completada' : ''}">${it.bis ? '⭐ ' : ''}${esc(rank)}</span>` : ''}
      </button>`;
    }).join('');
    document.body.appendChild(ipickEl);
    placeItemPicker();
    ipickEl.addEventListener('click', (e) => {
      const o = e.target.closest('.ipick-opt');
      if (!o) return;
      e.preventDefault();
      const it = list[+o.dataset.i];
      hideTip();
      closeItemPicker();
      bisUI.pick(slot, it);
    });
    ipickEl.addEventListener('keydown', (e) => {
      const opts = [...ipickEl.querySelectorAll('.ipick-opt')];
      const k = opts.indexOf(document.activeElement);
      if (e.key === 'ArrowDown') { e.preventDefault(); (opts[k + 1] || opts[0]).focus(); }
      if (e.key === 'ArrowUp') { e.preventDefault(); (opts[k - 1] || opts[opts.length - 1]).focus(); }
    });
    (ipickEl.querySelector('.ipick-opt.current') || ipickEl.querySelector('.ipick-opt')).focus({ preventScroll: true });
    const cur = ipickEl.querySelector('.ipick-opt.current');
    if (cur) cur.scrollIntoView({ block: 'nearest' });
  }
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && ipickEl) { hideTip(); closeItemPicker(); } });
  document.addEventListener('mousedown', (e) => {
    if (ipickEl && !ipickEl.contains(e.target) && !(ipickBtn && ipickBtn.contains(e.target))) closeItemPicker();
  });
  window.addEventListener('resize', () => placeItemPicker());
  window.addEventListener('scroll', (e) => { if (ipickEl && !(e.target instanceof Node && ipickEl.contains(e.target))) placeItemPicker(); }, true);
  window.addEventListener('hashchange', () => { if (ipickEl) closeItemPicker(); });

  // Guarda una pieza (evita repetir el mismo anillo o abalorio en las dos ranuras)
  async function saveBisPick(c, items, slot, item) {
    const pair = { finger1: 'finger2', finger2: 'finger1', trinket1: 'trinket2', trinket2: 'trinket1' }[slot];
    if (pair && items.some((x) => x.slot === pair && x.item_id === item.item_id)) {
      throw new Error(`Ese ítem ya está en ${BIS_SLOTS.find((s) => s.id === pair).label}. Elige otro.`);
    }
    await api.saveBisItem({ character_id: c.id, slot, ...item });
  }

  // ---------- Página "BiS" del clan ----------
  const bisAllUI = { core: '', q: '', sort: 'lista' };
  async function viewBisAll() {
    const [chars, profiles, items, cores, members, loot] = await Promise.all([api.listCharacters(), api.listProfiles(), api.listBis(),
      api.listCores(), api.listAllCoreMembers(), api.listLoot()]);
    const pById = byId(profiles), cById = byId(chars);
    const itemsBy = {};
    items.forEach((x) => { (itemsBy[x.character_id] = itemsBy[x.character_id] || []).push(x); });
    const visibleCores = cores.filter((c) => c.published || isLeader());
    if (bisAllUI.core && !visibleCores.some((c) => c.id === bisAllUI.core)) bisAllUI.core = '';
    const inCore = bisAllUI.core ? new Set(members.filter((m) => m.core_id === bisAllUI.core).map((m) => m.character_id)) : null;
    const list = chars.filter((c) => (inCore ? inCore.has(c.id) : (c.is_main || itemsBy[c.id] || c.user_id === S.uid)) && pById[c.user_id])
      .sort((a, b) => (b.user_id === S.uid) - (a.user_id === S.uid) || (b.bis_locked - a.bis_locked) || bisCount(itemsBy[b.id] || []) - bisCount(itemsBy[a.id] || []) || a.name.localeCompare(b.name));
    const gotBy = Object.fromEntries(list.map((c) => [c.id, gotBis(itemsBy[c.id] || [], loot, c.id).size]));
    const gotPct = (c) => { const t = (itemsBy[c.id] || []).length; return t ? gotBy[c.id] / t : -1; };
    if (bisAllUI.sort !== 'lista') list.sort((a, b) => (bisAllUI.sort === 'mas' ? 1 : -1) * (gotPct(b) - gotPct(a)) || a.name.localeCompare(b.name));
    const confirmed = list.filter((c) => c.bis_locked).length;

    $('#view').innerHTML = `
      <div class="panel">
        <div class="panel-head"><h2>🎯 Listas BiS (${confirmed}/${list.length} confirmadas)</h2>
          <div class="btn-row">
            <select id="bis-core" aria-label="Filtrar por core"><option value="">${inCore ? 'Todos' : 'Principales del clan'}</option>
              ${visibleCores.map((c) => `<option value="${esc(c.id)}" ${bisAllUI.core === c.id ? 'selected' : ''}>Core: ${esc(c.name)}</option>`).join('')}</select>
            <select id="bis-sort" aria-label="Ordenar">
              ${[['lista', 'Orden: avance de la lista'], ['mas', 'Orden: más BiS obtenido'], ['menos', 'Orden: menos BiS obtenido']].map(([k, l]) => `<option value="${k}" ${bisAllUI.sort === k ? 'selected' : ''}>${l}</option>`).join('')}</select>
            ${langToggleHtml()}
            ${isLeader() ? `<button class="btn small primary" data-action="bis-export-all">📋 Exportar a Gargul</button>` : ''}
          </div></div>
        <p class="muted small" style="margin-top:0">Cada jugador elige una pieza por ranura y confirma su lista; después solo un admin puede cambiarla.
          El loot master importa las listas confirmadas en Gargul y, cuando cae un ítem, ve quiénes lo tienen como BiS.</p>
        <div class="table-wrap"><table>
          <thead><tr><th>Personaje</th><th>Jugador</th><th>Especialización</th><th>Lista</th><th>Obtenido</th><th>Estado</th><th></th></tr></thead>
          <tbody>${list.map((c) => { const n = bisCount(itemsBy[c.id] || []); return `<tr>
            <td><span class="cls" style="--cls:${classColor(c.class)}">${esc(fullName(c))}</span> <span class="muted small">${esc(c.class)}</span></td>
            <td class="muted">${esc(pById[c.user_id].display_name)}</td>
            <td class="muted small">${esc(specLabel(c, bisSource(c), bisSpecOf(c)) || c.spec || '—')} <span class="badge src-${bisSource(c)}" title="Lista de referencia">${esc(BIS_SOURCES[bisSource(c)].label)}</span></td>
            <td><div class="bis-bar" title="${n} de ${BIS_REQUIRED}"><div style="width:${Math.round((100 * n) / BIS_REQUIRED)}%"></div></div></td>
            <td>${(itemsBy[c.id] || []).length ? `<div class="got-cell" title="${gotBy[c.id]} de ${(itemsBy[c.id] || []).length} piezas BiS recibidas">
              <div class="bis-bar got-bar"><div style="width:${Math.round((100 * gotBy[c.id]) / (itemsBy[c.id] || []).length)}%"></div></div>
              <span class="small">${gotBy[c.id]}/${(itemsBy[c.id] || []).length}</span></div>` : '<span class="muted small">—</span>'}</td>
            <td>${bisBadge(c, n)}</td>
            <td><a class="btn small" href="#/bis/${esc(c.id)}">${(c.user_id === S.uid && !c.bis_locked) || S.me.role === 'admin' ? 'Editar' : 'Ver'}</a></td>
          </tr>`; }).join('')}</tbody>
        </table></div>
      </div>

      <div class="panel">
        <div class="panel-head"><h2>🔎 ¿Quién tiene un ítem como BiS?</h2></div>
        <input id="bis-q" placeholder="Escribe parte del nombre del ítem o su número" autocomplete="off" value="${esc(bisAllUI.q)}">
        <div id="bis-results" style="margin-top:10px"></div>
      </div>`;

    const renderResults = () => {
      const q = norm(bisAllUI.q.trim());
      const box = $('#bis-results');
      if (q.length < 2) { box.innerHTML = '<p class="muted small">Escribe al menos 2 letras.</p>'; return; }
      const hits = items.filter((x) => cById[x.character_id] && (norm(x.item_name).includes(q) || String(x.item_id) === q));
      const byItem = {};
      hits.forEach((x) => { (byItem[x.item_id] = byItem[x.item_id] || { item: x, who: [] }).who.push(cById[x.character_id]); });
      const groups = Object.values(byItem).sort((a, b) => b.who.length - a.who.length).slice(0, 30);
      box.innerHTML = groups.length ? `<div class="table-wrap"><table><tbody>${groups.map((g) => `<tr>
          <td class="wrap">${lootItemLink(g.item)}</td>
          <td class="wrap">${g.who.map((c) => `<a href="#/bis/${esc(c.id)}" class="cls" style="--cls:${classColor(c.class)}">${esc(fullName(c))}</a>${c.bis_locked ? '' : ' <span class="muted small">(sin confirmar)</span>'}`).join(', ')}</td>
        </tr>`).join('')}</tbody></table></div>` : '<p class="muted small">Nadie tiene un ítem con ese nombre en su lista.</p>';
    };
    renderResults();
    $('#bis-q').addEventListener('input', (e) => { bisAllUI.q = e.target.value; renderResults(); });
    $('#bis-core').addEventListener('change', (e) => { bisAllUI.core = e.target.value; viewBisAll(); });
    $('#bis-sort').addEventListener('change', (e) => { bisAllUI.sort = e.target.value; viewBisAll(); });
  }

  // ---------- Exportar a Gargul (formato That's My BIS: /gl tmb) ----------
  async function openBisExport(title, charIds) {
    const [chars, items, loot] = await Promise.all([api.listCharacters(), api.listBis(), api.listLoot()]);
    const cById = byId(chars);
    const set = new Set(charIds);
    const got = new Set(loot.filter((l) => l.character_id).map((l) => `${l.character_id}:${l.item_id}`));
    const pending = chars.filter((c) => set.has(c.id) && !c.bis_locked);
    const included = chars.filter((c) => set.has(c.id) && c.bis_locked);
    const wishlists = {};
    let entries = 0, received = 0;
    items.forEach((x) => {
      const c = cById[x.character_id];
      if (!c || !c.bis_locked || !set.has(c.id)) return;
      if (got.has(`${c.id}:${x.item_id}`)) { received++; return; } // ya lo recibió: no se exporta
      const entry = `${fullName(c)}|1|2`;
      const list = (wishlists[String(x.item_id)] = wishlists[String(x.item_id)] || []);
      if (!list.includes(entry)) { list.push(entry); entries++; }
    });
    const text = JSON.stringify({ wishlists });
    openModal(`
      <h2>📋 Exportar BiS a Gargul</h2>
      <p class="muted small" style="margin-top:0">${esc(title)} · ${included.length} listas confirmadas · ${entries} ítems${received ? ` · ${received} ya recibidos (no se incluyen)` : ''}.</p>
      ${pending.length ? `<div class="warnings">⚠️ Sin confirmar (no se incluyen): ${pending.map((c) => esc(fullName(c))).join(', ')}</div>` : ''}
      ${entries ? `<ol class="steps small">
        <li>En el juego escribe <code>/gl tmb</code>.</li>
        <li>Pega este texto y presiona <b>Import</b>.</li>
        <li>Cuando caiga un ítem, Gargul muestra en su descripción quiénes lo tienen como BiS (lista de deseos).</li>
      </ol>
      <textarea class="gx-text" id="bis-export" rows="5" readonly>${esc(text)}</textarea>
      <div class="btn-row" style="margin-top:8px"><button type="button" class="btn primary" id="bis-copy">📋 Copiar</button></div>`
      : '<div class="empty">No hay listas confirmadas para exportar todavía.</div>'}
      <div class="modal-actions"><button type="button" class="btn" data-action="close-modal">Cerrar</button></div>`, async () => false);
    const b = $('#bis-copy');
    if (b) b.addEventListener('click', async () => {
      const ta = $('#bis-export');
      try { await navigator.clipboard.writeText(ta.value); } catch (_) { ta.select(); document.execCommand('copy'); }
      toast('Copiado. Pégalo en Gargul con /gl tmb', 'ok');
    });
  }

  // ---------- Panel en la página de la raid ----------
  function raidBisHtml(r, { participants, bisItems, leader }) {
    if (!participants.length) return '';
    const itemsBy = {};
    bisItems.forEach((x) => { (itemsBy[x.character_id] = itemsBy[x.character_id] || []).push(x); });
    const ok = participants.filter((c) => c.bis_locked);
    const missing = participants.filter((c) => !c.bis_locked);
    return `<div class="panel" id="bis">
      <div class="panel-head"><h2>🎯 BiS de los inscritos</h2>
        <div class="btn-row"><span class="badge">${ok.length}/${participants.length} confirmadas</span>
          ${leader ? `<button class="btn small primary" data-action="bis-export-raid" data-id="${esc(r.id)}">📋 Exportar a Gargul</button>` : ''}</div></div>
      ${missing.length ? `<p class="small" style="margin-top:0">⏳ Sin confirmar: ${missing.map((c) => `<a href="#/bis/${esc(c.id)}" class="cls" style="--cls:${classColor(c.class)}">${esc(fullName(c))}</a> <span class="muted small">(${bisCount(itemsBy[c.id] || [])}/${BIS_REQUIRED})</span>`).join(', ')}</p>`
        : '<p class="ok-note" style="margin-top:0">✅ Todos los inscritos tienen su lista BiS confirmada.</p>'}
      <p class="muted small" style="margin:0">Antes de la raid, el loot master exporta las listas a Gargul (<code>/gl tmb</code>). Para ver quién tiene un ítem, usa la página <a href="#/bis">BiS</a>.</p>
    </div>`;
  }

  // ---------- Asistencia de una raid ----------
  function attendanceHtml(r, { leader, signups, members, attendance, profiles, pById, cById, mainByUser }) {
    const attByUser = Object.fromEntries(attendance.map((a) => [a.user_id, a.status]));
    const signByUser = Object.fromEntries(signups.map((s) => [s.user_id, s]));
    const memberUsers = members.map((m) => cById[m.character_id] && cById[m.character_id].user_id).filter(Boolean);
    const userIds = [...new Set([...signups.map((s) => s.user_id), ...memberUsers, ...attendance.map((a) => a.user_id)])]
      .filter((u) => pById[u])
      .sort((a, b) => pById[a].display_name.localeCompare(pById[b].display_name));
    const counts = Object.fromEntries(Object.keys(ATT_STATUS).map((k) => [k, attendance.filter((a) => a.status === k).length]));
    const countsHtml = Object.entries(ATT_STATUS).map(([k, s]) => `<span>${s.icon} ${s.label}: <b>${counts[k]}</b></span>`).join('');

    const who = (uid) => {
      const s = signByUser[uid];
      const c = (s && cById[s.character_id]) || mainByUser[uid];
      return `<div class="att-who">${c ? `<span class="cls" style="--cls:${classColor(c.class)}">${esc(fullName(c))}</span> ` : ''}
        <span class="muted small">${esc(pById[uid].display_name)}</span>
        <span class="small muted">${s ? '· dijo ' + SIGNUP_STATUS[s.status].icon : '· no respondió'}</span></div>`;
    };

    if (!leader) {
      if (!attendance.length) return '';
      return `<div class="panel"><div class="panel-head"><h2>Asistencia</h2></div>
        <div class="att-counts">${countsHtml}</div>
        <div class="roles-grid" style="margin-top:12px">${Object.entries(ATT_STATUS).map(([k, s]) => {
          const list = attendance.filter((a) => a.status === k && pById[a.user_id]);
          return `<div class="role-col"><h3>${s.icon} ${s.label} (${list.length})</h3>
            ${list.map((a) => `<div class="signup-row">${who(a.user_id)}</div>`).join('') || '<p class="muted small">Nadie</p>'}</div>`;
        }).join('')}</div></div>`;
    }

    const others = profiles.filter((p) => !userIds.includes(p.id));
    const unmarked = userIds.filter((u) => !attByUser[u]).length;
    return `
      <div class="panel" id="asistencia">
        <div class="panel-head">
          <h2>Asistencia</h2>
          <div class="btn-row">
            <button class="btn small" data-action="att-fill" data-id="${esc(r.id)}">🪄 Rellenar desde inscripciones</button>
            ${attendance.length ? `<button class="btn small" data-action="csv-raid" data-id="${esc(r.id)}">⬇️ CSV</button>` : ''}
          </div>
        </div>
        <div class="att-counts">${countsHtml}${unmarked ? `<span class="muted">· Sin marcar: <b>${unmarked}</b></span>` : ''}</div>
        ${r.status === 'programada' && new Date(r.starts_at) > new Date() ? '<p class="muted small">Esta raid todavía no empieza; normalmente la asistencia se marca al terminar.</p>' : ''}
        <div class="att-list">
          ${userIds.length ? userIds.map((uid) => {
            const cur = attByUser[uid];
            return `<div class="att-row${cur ? '' : ' unmarked'}">
              ${who(uid)}
              <div class="att-btns">
                ${Object.entries(ATT_STATUS).map(([k, s]) => `<button class="att-btn att-${k}${cur === k ? ' active' : ''}"
                  data-action="att-set" data-id="${esc(r.id)}" data-user="${esc(uid)}" data-status="${k}" title="${s.label} (${fmtPts(s.pts)})">
                  ${s.icon}<span> ${s.label}</span></button>`).join('')}
                ${cur ? `<button class="att-btn att-clear" data-action="att-clear" data-id="${esc(r.id)}" data-user="${esc(uid)}" title="Quitar marca">✕</button>` : ''}
              </div>
            </div>`;
          }).join('') : '<div class="empty">Nadie se ha inscrito todavía. Puedes agregar jugadores abajo.</div>'}
        </div>
        ${others.length ? `<div class="att-add">
          <select class="att-add-sel" data-id="${esc(r.id)}" aria-label="Agregar jugador a la asistencia">
            <option value="" selected disabled>+ Agregar otro jugador (vino sin inscribirse)</option>
            ${others.map((p) => `<option value="${esc(p.id)}">${esc(p.display_name)}</option>`).join('')}
          </select></div>` : ''}
        <p class="muted small" style="margin:10px 0 0">Puntos: ✅ Presente +10 · ⏰ Tarde +5 · 📝 Justificado 0 · ❌ Falta −10.</p>
      </div>`;
  }

  // ---------- Cores ----------
  const byId = (arr) => Object.fromEntries(arr.map((x) => [x.id, x]));
  const composition = (members, cById) => {
    const n = { tanque: 0, sanador: 0, dps: 0 };
    members.forEach((m) => { const c = cById[m.character_id]; if (c) n[c.role]++; });
    return n;
  };
  const compHtml = (n) => `🛡️ ${n.tanque} · 💚 ${n.sanador} · ⚔️ ${n.dps}`;

  async function viewCores() {
    const [cores, all, chars, profiles] = await Promise.all([
      api.listCores(), api.listAllCoreMembers(), api.listCharacters(), api.listProfiles()]);
    const leader = isLeader();
    const visible = leader ? cores : cores.filter((c) => c.published);
    const cById = byId(chars), pById = byId(profiles);
    const card = (c) => {
      const mem = all.filter((m) => m.core_id === c.id);
      const inGroups = mem.filter((m) => m.group_no);
      const lead = pById[c.leader_id];
      return `<a class="core-card" href="#/core/${esc(c.id)}">
        <div class="core-card-top"><h3>${esc(c.name)}</h3>
          ${c.published ? '<span class="badge st-completada">📢 Publicado</span>' : '<span class="badge">🔒 Oculto</span>'}</div>
        <div class="muted small">Core de ${c.size} · Líder: ${esc(lead ? lead.display_name : '—')}</div>
        <div class="core-card-stats"><b>${inGroups.length}/${c.size}</b> en grupos · ${mem.length - inGroups.length} suplentes</div>
        <div class="role-counts small">${compHtml(composition(inGroups, cById))}</div>
      </a>`;
    };
    // Una sección por cada raid de Forever, y "Otros" para cores sin raid o de otra instancia
    const sections = FOREVER_RAIDS.map((raid) => ({ raid, list: visible.filter((c) => raidByName(c.instance) === raid) }));
    const others = visible.filter((c) => !raidByName(c.instance));
    $('#view').innerHTML = `
      <h1>Cores</h1>
      ${sections.map(({ raid, list }) => `
        <div class="panel">
          <div class="panel-head">
            <div><h2 style="margin:0">${raid.icon} ${esc(raid.name)}</h2>
              <span class="muted small">${raid.size} jugadores · ${raid.size / 5} grupos${raid.attune ? ' · requiere Amuleto de Llamadragón' : ''}</span></div>
            ${leader ? `<button class="btn small primary" data-action="new-core" data-raid="${raid.id}">+ Core para ${esc(raid.name)}</button>` : ''}
          </div>
          ${list.length ? `<div class="grid cards">${list.map(card).join('')}</div>`
            : `<div class="empty small">${leader ? 'Sin cores todavía.' : 'Sin cores publicados.'}</div>`}
        </div>`).join('')}
      ${others.length ? `<div class="panel"><div class="panel-head"><h2>Otros cores</h2></div>
        <p class="muted small" style="margin-top:0">Cores sin raid asignada. Edítalos para asociarlos a una raid de Forever.</p>
        <div class="grid cards">${others.map(card).join('')}</div></div>` : ''}`;
  }

  // Estado del editor de core (se mantiene entre actualizaciones en tiempo real)
  const coreUI = { id: null, cls: '', role: '', q: '', kind: '' };

  async function viewCore(id) {
    const [core, members, chars, profiles, stats] = await Promise.all([
      api.getCore(id), api.listCoreMembers(id), api.listCharacters(), api.listProfiles(), api.listStats()]);
    if (!core) {
      $('#view').innerHTML = `<div class="panel"><h2>Core no encontrado</h2><a href="#/cores">Volver a Cores</a></div>`;
      return;
    }
    const leader = isLeader();
    if (!core.published && !leader) {
      $('#view').innerHTML = `<div class="panel coming"><div class="icon">🔒</div><h2>${esc(core.name)}</h2>
        <p class="muted">El raid líder todavía no publica este core.</p><a href="#/cores">Volver a Cores</a></div>`;
      return;
    }
    if (coreUI.id !== id) Object.assign(coreUI, { id, cls: '', role: '', q: '', kind: '' });

    const cById = byId(chars), pById = byId(profiles);
    const sByUser = Object.fromEntries(stats.map((s) => [s.user_id, s]));
    const maxUsed = Math.max(0, ...members.map((m) => m.group_no || 0));
    const nGroups = Math.max(core.size / 5, maxUsed);
    const valid = members.filter((m) => cById[m.character_id]);
    const groups = Array.from({ length: nGroups }, (_, i) => valid.filter((m) => m.group_no === i + 1));
    const bench = valid.filter((m) => !m.group_no);
    const inGroups = valid.filter((m) => m.group_no);
    const comp = composition(inGroups, cById);
    const lead = pById[core.leader_id];
    waTexts.core = waCoreText(core, valid, cById);

    // Avisos de composición
    const warnings = [];
    groups.forEach((g, i) => { if (g.length > 5) warnings.push(`El grupo ${i + 1} tiene ${g.length} jugadores (máximo 5).`); });
    if (inGroups.length > core.size) warnings.push(`Hay ${inGroups.length} jugadores en grupos y el core es de ${core.size}.`);
    if (inGroups.length && comp.tanque === 0) warnings.push('No hay tanques.');
    const minHeal = Math.round(core.size * 0.2);
    if (inGroups.length && comp.sanador < minHeal) warnings.push(`Pocos sanadores: hay ${comp.sanador} y se recomiendan al menos ${minHeal}.`);
    const users = inGroups.map((m) => cById[m.character_id].user_id);
    const dupes = [...new Set(users.filter((u, i) => users.indexOf(u) !== i))];
    const lowLvl = inGroups.map((m) => cById[m.character_id]).filter((c) => (c.level || 0) < 60);
    if (lowLvl.length) warnings.push(`Bajo nivel 60 en los grupos: ${lowLvl.map((c) => `${fullName(c)} (${c.level || '?'})`).join(', ')}.`);
    dupes.forEach((u) => warnings.push(`${(pById[u] || {}).display_name || 'Un jugador'} tiene más de un personaje en los grupos.`));

    const moveOptions = (current) => [
      ...Array.from({ length: nGroups }, (_, i) => (current === i + 1 ? '' : `<option value="${i + 1}">Grupo ${i + 1}</option>`)),
      current == null ? '' : '<option value="bench">Suplentes</option>',
    ].join('');

    // Nivel y principal/alter de cada personaje
    const lvlTag = (c) => `<span class="lvl-tag${(c.level || 0) < 60 ? ' low' : ''}" title="Nivel ${esc(c.level || '?')}">Nv ${esc(c.level || '?')}</span>`;
    const mainTag = (c) => (c.is_main ? '<span class="alt-tag main" title="Personaje principal">★ Principal</span>' : '<span class="alt-tag" title="Personaje secundario">Alter</span>');
    const chip = (m) => {
      const c = cById[m.character_id], p = pById[c.user_id], r = ROLES[c.role];
      return `<div class="core-chip" ${leader ? 'draggable="true"' : ''} data-char="${esc(c.id)}" style="--cls:${classColor(c.class)}">
        <span class="role-ico" title="${r.label}">${r.icon}</span>
        <span class="chip-main"><span class="chip-name">${esc(fullName(c))}</span>
          <span class="chip-player">${lvlTag(c)} ${c.is_main ? '<span class="alt-tag main" title="Personaje principal">★</span>' : '<span class="alt-tag" title="Personaje secundario">Alter</span>'} ${esc(p ? p.display_name : '')}</span></span>
        ${leader ? `<select class="move-sel" data-char="${esc(c.id)}" aria-label="Mover a ${esc(fullName(c))}">
          <option value="" selected disabled>⇄</option>${moveOptions(m.group_no || null)}
          <option value="remove">✕ Quitar del core</option></select>` : ''}
      </div>`;
    };

    const groupBox = (g, i) => `
      <div class="core-group" data-drop="${i + 1}">
        <div class="cg-head"><span>Grupo ${i + 1}</span><span class="${g.length > 5 ? 'over' : 'muted'}">${g.length}/5</span></div>
        ${g.map(chip).join('')}
        ${leader && g.length < 5 ? '<div class="cg-empty">Arrastra aquí</div>' : ''}
      </div>`;

    $('#view').innerHTML = `
      <p><a href="#/cores" class="small">‹ Volver a Cores</a></p>
      <div class="panel">
        <div class="panel-head">
          <div>
            <h1 style="margin-bottom:4px">${esc(core.name)}</h1>
            <span class="muted small">${raidByName(core.instance) ? `${raidByName(core.instance).icon} ${esc(core.instance)} · ` : ''}Core de ${core.size} · Líder: ${esc(lead ? lead.display_name : '—')}</span>
            ${core.published ? '<span class="badge st-completada">📢 Publicado</span>' : '<span class="badge">🔒 Oculto</span>'}
          </div>
          ${leader ? `<div class="btn-row">
            <button class="btn small ${core.published ? '' : 'primary'}" data-action="core-publish" data-id="${esc(core.id)}">${core.published ? '🔒 Ocultar' : '📢 Publicar'}</button>
            ${core.published ? '<button class="btn small wa-btn" data-action="wa" data-kind="core">📲 WhatsApp</button>' : ''}
            <button class="btn small" data-action="armory-sync" title="Trae el nivel y nivel de objeto actuales desde el Armory de Blizzard">🔄 Actualizar niveles</button>
            <button class="btn small" data-action="edit-core" data-id="${esc(core.id)}">✏️ Editar</button>
            <button class="btn small danger" data-action="del-core" data-id="${esc(core.id)}">🗑️ Borrar</button>
          </div>` : ''}
        </div>
        <div class="core-summary">
          <div><b>${inGroups.length}/${core.size}</b> en grupos</div>
          <div><b>${bench.length}</b> suplentes</div>
          <div class="role-counts">${compHtml(comp)}</div>
        </div>
        ${leader && warnings.length ? `<div class="warnings">${warnings.map((w) => `<div>⚠️ ${esc(w)}</div>`).join('')}</div>` : ''}
        ${leader && !warnings.length && inGroups.length ? '<div class="ok-note">✅ La composición se ve bien.</div>' : ''}
      </div>

      <div class="${leader ? 'core-editor' : ''}">
        ${leader ? `<div class="panel roster" data-drop="remove">
          <div class="panel-head"><h2>Jugadores</h2><span class="muted small" id="rosterCount"></span></div>
          <div class="roster-filters">
            <input id="cf-q" placeholder="Buscar nombre…" value="${esc(coreUI.q)}" autocomplete="off">
            <select id="cf-class"><option value="">Todas las clases</option>${Object.keys(CLASSES).map((k) =>
              `<option ${coreUI.cls === k ? 'selected' : ''}>${esc(k)}</option>`).join('')}</select>
            <select id="cf-kind" aria-label="Principal o alter"><option value="">Principales y alters</option>
              <option value="main" ${coreUI.kind === 'main' ? 'selected' : ''}>★ Solo principales</option>
              <option value="alt" ${coreUI.kind === 'alt' ? 'selected' : ''}>Solo alters</option></select>
            <select id="cf-role"><option value="">Todos los roles</option>${Object.entries(ROLES).map(([k, r]) =>
              `<option value="${k}" ${coreUI.role === k ? 'selected' : ''}>${r.icon} ${r.label}</option>`).join('')}</select>
          </div>
          <div id="rosterList" class="roster-list"></div>
          <p class="muted small" style="margin:10px 0 0">Arrastra un jugador a un grupo, o usa “+ Agregar”. Para quitar a alguien, arrástralo de vuelta aquí.</p>
        </div>` : ''}
        <div>
          <div class="core-groups">${groups.map(groupBox).join('')}</div>
          <div class="panel core-bench" data-drop="bench">
            <div class="cg-head"><span>🪑 Suplentes</span><span class="muted">${bench.length}</span></div>
            <div class="bench-list">${bench.map(chip).join('') || '<div class="cg-empty">Nadie en la banca</div>'}</div>
          </div>
          ${coreReqHtml(valid.map((m) => cById[m.character_id]))}
        </div>
      </div>`;

    if (!leader) return;

    // Lista de jugadores disponibles (los que no están en este core), con filtros
    const inCore = new Set(members.map((m) => m.character_id));
    const pool = chars.filter((c) => !inCore.has(c.id));
    const addOptions = Array.from({ length: nGroups }, (_, i) => `<option value="${i + 1}">Grupo ${i + 1}</option>`).join('') +
      '<option value="bench">Suplentes</option>';
    const renderRoster = () => {
      const q = norm(coreUI.q);
      const list = pool.filter((c) => (!coreUI.cls || c.class === coreUI.cls) && (!coreUI.role || c.role === coreUI.role) &&
        (!coreUI.kind || (coreUI.kind === 'main') === !!c.is_main) &&
        (!q || norm(c.name).includes(q) || norm((pById[c.user_id] || {}).display_name).includes(q)))
        .sort((a, b) => (b.is_main - a.is_main) || ((sByUser[b.user_id] || {}).score || 0) - ((sByUser[a.user_id] || {}).score || 0) || a.name.localeCompare(b.name));
      $('#rosterCount').textContent = `${list.length} disponibles`;
      $('#rosterList').innerHTML = list.length ? list.map((c) => {
        const s = sByUser[c.user_id] || {}, p = pById[c.user_id], r = ROLES[c.role];
        return `<div class="roster-row" draggable="true" data-char="${esc(c.id)}" style="--cls:${classColor(c.class)}">
          <div class="rr-info">
            <div><span class="role-ico">${r.icon}</span> <span class="cls">${esc(fullName(c))}</span>
              <span class="muted small">${esc(c.class)}${c.spec ? ' ' + esc(c.spec) : ''}</span></div>
            <div class="muted small">${lvlTag(c)} ${mainTag(c)}${c.item_level ? ` <span title="Nivel de objeto">iLvl ${esc(c.item_level)}</span>` : ''} · ${esc(p ? p.display_name : '')} · ⭐ ${esc(s.score ?? 0)} · ${s.asistencia_pct == null ? 'sin asistencia' : s.asistencia_pct + '% asist.'}</div>
          </div>
          <select class="add-sel" data-char="${esc(c.id)}" aria-label="Agregar a ${esc(fullName(c))}">
            <option value="" selected disabled>+ Agregar</option>${addOptions}</select>
        </div>`;
      }).join('') : '<div class="empty">No hay jugadores con esos filtros.</div>';
    };
    renderRoster();
    $('#cf-q').addEventListener('input', (e) => { coreUI.q = e.target.value; renderRoster(); });
    $('#cf-class').addEventListener('change', (e) => { coreUI.cls = e.target.value; renderRoster(); });
    $('#cf-role').addEventListener('change', (e) => { coreUI.role = e.target.value; renderRoster(); });
    $('#cf-kind').addEventListener('change', (e) => { coreUI.kind = e.target.value; renderRoster(); });
  }

  // Mover un personaje dentro del core: número de grupo, 'bench' (suplentes) o 'remove' (quitar)
  async function moveInCore(charId, target) {
    if (!coreUI.id || !charId || !target) return;
    try {
      if (target === 'remove') await api.removeCoreMember(coreUI.id, charId);
      else await api.setCoreMember(coreUI.id, charId, target === 'bench' ? null : parseInt(target, 10));
      pendingRefresh = false;
      route();
    } catch (err) {
      console.error(err);
      toast(errMsg(err), 'error');
      route();
    }
  }

  // Arrastrar y soltar (computador); en el celular se usan los selectores
  document.addEventListener('dragstart', (e) => {
    const el = e.target.closest && e.target.closest('[draggable="true"][data-char]');
    if (!el) return;
    e.dataTransfer.setData('text/plain', el.dataset.char);
    e.dataTransfer.effectAllowed = 'move';
    el.classList.add('dragging');
  });
  document.addEventListener('dragend', (e) => {
    const el = e.target.closest && e.target.closest('[data-char]');
    if (el) el.classList.remove('dragging');
    document.querySelectorAll('.drop-over').forEach((z) => z.classList.remove('drop-over'));
  });
  document.addEventListener('dragover', (e) => {
    const zone = e.target.closest && e.target.closest('[data-drop]');
    if (!zone) return;
    e.preventDefault();
    document.querySelectorAll('.drop-over').forEach((z) => { if (z !== zone) z.classList.remove('drop-over'); });
    zone.classList.add('drop-over');
  });
  document.addEventListener('drop', (e) => {
    const zone = e.target.closest && e.target.closest('[data-drop]');
    if (!zone) return;
    e.preventDefault();
    zone.classList.remove('drop-over');
    moveInCore(e.dataTransfer.getData('text/plain'), zone.dataset.drop);
  });
  document.addEventListener('change', async (e) => {
    const t = e.target;
    if (!t.closest) return;
    const sel = t.closest('.move-sel, .add-sel');
    if (sel) return moveInCore(sel.dataset.char, sel.value);
    try {
      // Agregar a la asistencia a alguien que no estaba inscrito
      if (t.matches('.att-add-sel') && t.value) {
        await api.setAttendance([{ raid_id: t.dataset.id, user_id: t.value, status: 'presente' }]);
        toast('Jugador agregado como presente', 'ok');
        pendingRefresh = false; route();
      }
      // Cambiar el permiso de un jugador (solo admin)
      if (t.matches('.role-sel')) {
        const p = await api.getProfile(t.dataset.user);
        const ok = await askConfirm(`${p.display_name} pasará a ser ${USER_ROLES[t.value]}.`, { title: '¿Cambiar permiso?', ok: 'Cambiar' });
        if (!ok) { t.value = p.role; return; }
        await api.updateProfile(t.dataset.user, { role: t.value });
        toast('Permiso actualizado', 'ok');
        pendingRefresh = false; route();
      }
    } catch (err) {
      console.error(err);
      toast(errMsg(err), 'error');
      route();
    }
  });

  // ---------- Ajuste manual de puntaje (solo líder) ----------
  async function openAdjustForm(userId) {
    const p = await api.getProfile(userId);
    if (!p) return toast('Jugador no encontrado', 'error');
    openModal(`
      <h2>± Ajustar puntaje</h2>
      <p class="muted" style="margin-top:0">Jugador: <b>${esc(p.display_name)}</b></p>
      <div class="quick-pts">${[-10, -5, 5, 10].map((n) =>
        `<button type="button" class="btn small ${n < 0 ? 'danger' : ''}" data-pts="${n}">${fmtPts(n)}</button>`).join('')}</div>
      <div class="form-grid">
        <div class="field"><label for="a-pts">Puntos (negativo para descontar)</label>
          <input id="a-pts" name="points" type="number" step="1" required placeholder="Ej: 5 o -10"></div>
        <div class="field full"><label for="a-reason">Motivo</label>
          <input id="a-reason" name="reason" maxlength="140" required placeholder="Ej: trajo consumibles para todos"></div>
      </div>
      <div class="modal-actions">
        <button type="button" class="btn" data-action="close-modal">Cancelar</button>
        <button type="submit" class="btn primary">Guardar ajuste</button>
      </div>`,
    async (fd) => {
      const points = parseInt(fd.get('points'), 10);
      const reason = String(fd.get('reason') || '').trim();
      if (!points) { $('#formError').textContent = 'Escribe cuántos puntos (distinto de 0).'; return false; }
      if (!reason) { $('#formError').textContent = 'Escribe el motivo del ajuste.'; return false; }
      await api.addAdjustment({ user_id: userId, points, reason });
      toast(`Ajuste de ${fmtPts(points)} guardado`, 'ok');
      route();
    });
    modalForm.querySelectorAll('[data-pts]').forEach((b) =>
      b.addEventListener('click', () => { $('#a-pts').value = b.dataset.pts; $('#a-reason').focus(); }));
  }

  async function openCoreForm(id, raidId) {
    const profiles = await api.listProfiles();
    const leaders = profiles.filter((p) => p.role === 'lider' || p.role === 'admin');
    const preset = FOREVER_RAIDS.find((x) => x.id === raidId);
    let c = { name: '', size: preset ? preset.size : 40, instance: preset ? preset.name : FOREVER_RAIDS[0].name, leader_id: S.uid };
    if (id) {
      c = await api.getCore(id);
      if (!c) return toast('Core no encontrado', 'error');
    }
    const current = raidByName(c.instance);
    openModal(`
      <h2>${id ? 'Editar core' : 'Nuevo core'}</h2>
      <div class="form-grid">
        <div class="field full"><label for="c-raid">Raid</label>
          <select id="c-raid" name="raid">${FOREVER_RAIDS.map((x) =>
            `<option value="${x.id}" ${current === x ? 'selected' : ''}>${x.icon} ${esc(x.name)} (${x.size})</option>`).join('')}
            <option value="" ${current ? '' : 'selected'}>Otra / sin raid</option></select></div>
        <div class="field full"><label for="c-name">Nombre</label>
          <input id="c-name" name="name" maxlength="40" required placeholder="Ej: Core Principal" value="${esc(c.name)}"></div>
        <div class="field"><label for="c-size">Tamaño</label>
          <select id="c-size" name="size">${[10, 20, 40].map((n) =>
            `<option value="${n}" ${n === c.size ? 'selected' : ''}>${n} jugadores (${n / 5} grupos)</option>`).join('')}</select></div>
        <div class="field"><label for="c-leader">Raid líder</label>
          <select id="c-leader" name="leader_id">${leaders.map((p) =>
            `<option value="${esc(p.id)}" ${p.id === c.leader_id ? 'selected' : ''}>${esc(p.display_name)}</option>`).join('')}</select></div>
      </div>
      <div class="modal-actions">
        <button type="button" class="btn" data-action="close-modal">Cancelar</button>
        <button type="submit" class="btn primary">${id ? 'Guardar' : 'Crear core'}</button>
      </div>`,
    async (fd) => {
      const name = String(fd.get('name') || '').trim();
      if (!name) { $('#formError').textContent = 'Escribe un nombre para el core.'; return false; }
      const raid = FOREVER_RAIDS.find((x) => x.id === fd.get('raid'));
      const data = { name, size: raid ? raid.size : parseInt(fd.get('size'), 10), instance: raid ? raid.name : null,
        leader_id: fd.get('leader_id') || null };
      if (id) data.id = id;
      const savedId = await api.saveCore(data);
      toast(id ? 'Core actualizado' : 'Core creado', 'ok');
      if (location.hash === '#/core/' + savedId) route(); else location.hash = '#/core/' + savedId;
    });
    // Las raids de Forever tienen tamaño fijo: se ajusta solo
    const raidSel = $('#c-raid'), sizeSel = $('#c-size');
    const sync = () => {
      const raid = FOREVER_RAIDS.find((x) => x.id === raidSel.value);
      if (raid) sizeSel.value = String(raid.size);
      sizeSel.disabled = !!raid;
      if (!id && raid && !$('#c-name').value) $('#c-name').placeholder = `Ej: Core ${raid.name}`;
    };
    raidSel.addEventListener('change', sync);
    sync();
  }

  // ---------- Inicio: dashboard ----------
  async function viewHome() {
    const now = new Date();
    const from = new Date(now.getTime() - 3 * 3600 * 1000);   // incluye raids que empezaron hace poco
    const to = new Date(now.getTime() + 60 * 24 * 3600 * 1000);
    const [raids, profiles, chars, stats, cores, allMembers, kills] = await Promise.all([
      api.listRaids(from.toISOString(), to.toISOString()), api.listProfiles(), api.listCharacters(),
      api.listStats(), api.listCores(), api.listAllCoreMembers(), api.listBossKills()]);
    const upcoming = raids.filter((r) => r.status === 'programada' &&
      new Date(r.starts_at).getTime() + (r.duration_min || 180) * 60000 > now.getTime());
    const next = upcoming[0] || null;
    const [signups, nextCore] = next ? await Promise.all([
      api.listSignups(next.id), next.core_id ? api.getCore(next.core_id) : null]) : [[], null];

    const pById = byId(profiles), cById = byId(chars);
    const mainByUser = {};
    chars.forEach((c) => { if (c.is_main) mainByUser[c.user_id] = c; });
    const sBy = Object.fromEntries(stats.map((s) => [s.user_id, s]));
    const myChars = chars.filter((c) => c.user_id === S.uid).sort((a, b) => (b.is_main - a.is_main) || a.name.localeCompare(b.name));
    const myMain = mainByUser[S.uid];
    const mySt = sBy[S.uid] || {};
    const nameHtml = (c) => (c ? `<span class="cls" style="--cls:${classColor(c.class)}">${esc(fullName(c))}</span>` : '');

    // --- Próxima raid ---
    let nextHtml;
    if (!next) {
      nextHtml = `<div class="panel dash-next"><h2>Próxima raid</h2>
        <div class="empty">No hay raids programadas.${isLeader() ? ' <a href="#/calendario">Programa una en el calendario</a>.' : ''}</div></div>`;
    } else {
      const d = new Date(next.starts_at);
      const size = raidSize(next, nextCore);
      const { going, waiting } = splitGoing(signups, size);
      const n = { tanque: 0, sanador: 0, dps: 0 };
      going.forEach((s) => { const c = cById[s.character_id] || mainByUser[s.user_id]; n[c ? c.role : 'dps']++; });
      const mine = signups.find((s) => s.user_id === S.uid);
      const myWait = waiting.findIndex((s) => s.user_id === S.uid);
      const diffH = (d - now) / 3600000;
      const days = Math.round((new Date(d.getFullYear(), d.getMonth(), d.getDate()) -
        new Date(now.getFullYear(), now.getMonth(), now.getDate())) / 86400000); // días de calendario
      const when = diffH < 0 ? '🔴 En curso' : days === 0 ? '¡Hoy!' : days === 1 ? 'Mañana' : `En ${days} días`;
      const pct = Math.min(100, Math.round((going.length / size) * 100));
      nextHtml = `
        <div class="panel dash-next">
          <div class="panel-head"><h2>Próxima raid</h2><span class="badge st-programada">${when}</span></div>
          <a class="next-title" href="#/raid/${esc(next.id)}">${esc(next.title)}</a>
          <div class="muted">🗓️ ${fmtLongDate(d)} · 🕘 ${hm(d)}${next.instance ? ' · 🏰 ' + esc(next.instance) : ''}${nextCore ? ' · 👥 ' + esc(nextCore.name) : ''}</div>
          <div class="next-bar" title="${going.length} de ${size}"><div style="width:${pct}%"></div></div>
          <div class="next-counts"><b>${going.length}/${size}</b> van · 🛡️ ${n.tanque} · 💚 ${n.sanador} · ⚔️ ${n.dps}
            <span class="muted small">· 🤔 ${signups.filter((s) => s.status === 'tal_vez').length} tal vez${waiting.length ? ` · ⏳ ${waiting.length} en espera` : ''}</span></div>
          ${myWait >= 0 ? `<p class="small" style="margin:6px 0 0">⏳ Estás en la lista de espera (#${myWait + 1}). Si alguien se baja, entras automáticamente.</p>` : ''}
          ${myChars.length ? `
            <div class="quick-signup">
              <select id="su-char" aria-label="Personaje">${myChars.map((c) =>
                `<option value="${esc(c.id)}" ${(mine ? mine.character_id === c.id : c.is_main) ? 'selected' : ''}>${esc(fullName(c))} ${ROLES[c.role].icon}</option>`).join('')}</select>
              ${Object.entries(SIGNUP_STATUS).map(([k, s]) => `<button class="btn su-${k}${mine && mine.status === k ? ' active' : ''}"
                data-action="signup" data-status="${k}" data-id="${esc(next.id)}">${s.icon} ${s.label}</button>`).join('')}
            </div>`
          : `<p class="muted small">Para inscribirte, <a href="#/perfil">agrega un personaje</a>.</p>`}
          <a class="small" href="#/raid/${esc(next.id)}">Ver detalle e inscritos ›</a>
        </div>`;
    }

    // --- Próximas raids ---
    const rest = upcoming.slice(next ? 1 : 0, (next ? 1 : 0) + 5);
    const upcomingHtml = `<div class="panel"><div class="panel-head"><h2>Próximas raids</h2><a class="small" href="#/calendario">Calendario ›</a></div>
      ${rest.length ? `<div class="raid-list">${rest.map(raidRow).join('')}</div>` : '<p class="muted">No hay más raids programadas.</p>'}</div>`;

    // --- Mi resumen ---
    const summaryHtml = `<div class="panel dash-me">
      <div class="panel-head"><h2>Mi resumen</h2><a class="small" href="#/perfil">Mi perfil ›</a></div>
      <div class="me-main">${myMain ? `${nameHtml(myMain)} <span class="muted small">${esc(myMain.class)}${myMain.spec ? ' ' + esc(myMain.spec) : ''} · ${ROLES[myMain.role].icon}</span>`
        : '<span class="muted">Sin personaje principal. <a href="#/perfil">Agrega uno</a>.</span>'}</div>
      <div class="grid stats" style="margin-top:10px">
        <div class="stat"><div class="value">${esc(mySt.score ?? 0)}</div><div class="label">Puntaje</div></div>
        <div class="stat"><div class="value">${mySt.asistencia_pct == null ? '—' : esc(mySt.asistencia_pct) + '%'}</div><div class="label">Asistencia</div></div>
      </div></div>`;

    // --- Ranking ---
    const ranking = profiles.map((p) => ({ p, s: sBy[p.id] || {}, m: mainByUser[p.id] }))
      .sort((a, b) => (b.s.score || 0) - (a.s.score || 0) || (b.s.asistencia_pct ?? -1) - (a.s.asistencia_pct ?? -1)).slice(0, 10);
    const rankingHtml = `<div class="panel"><div class="panel-head"><h2>Ranking</h2><a class="small" href="#/jugadores">Ver todos ›</a></div>
      <ol class="rank-list">${ranking.map(({ p, s, m }, i) => `<li class="${p.id === S.uid ? 'me' : ''}">
        <span class="rk">${i < 3 && (s.score || 0) > 0 ? ['🥇', '🥈', '🥉'][i] : i + 1}</span>
        <a href="#/perfil/${esc(p.id)}" class="rk-name">${m ? nameHtml(m) : esc(p.display_name)}
          ${m ? `<span class="muted small">${esc(p.display_name)}</span>` : ''}</a>
        <span class="rk-pct muted small">${s.asistencia_pct == null ? '—' : esc(s.asistencia_pct) + '%'}</span>
        <b class="rk-score ${(s.score || 0) < 0 ? 'neg' : 'gold'}">${esc(s.score ?? 0)}</b>
      </li>`).join('')}</ol></div>`;

    // --- Cores publicados ---
    const pubCores = cores.filter((c) => c.published);
    const coresHtml = pubCores.length ? pubCores.map((core) => {
      const mem = allMembers.filter((m) => m.core_id === core.id && cById[m.character_id]);
      const nG = Math.max(core.size / 5, ...mem.map((m) => m.group_no || 0));
      const bench = mem.filter((m) => !m.group_no);
      return `<div class="panel">
        <div class="panel-head"><h2>🏰 ${esc(core.name)}</h2><a class="small" href="#/core/${esc(core.id)}">Ver core ›</a></div>
        <div class="dash-groups">${Array.from({ length: nG }, (_, i) => {
          const g = mem.filter((m) => m.group_no === i + 1);
          return `<div class="dash-group"><div class="dg-head">G${i + 1}</div>
            ${g.map((m) => `<div class="dg-name">${ROLES[cById[m.character_id].role].icon} ${nameHtml(cById[m.character_id])}</div>`).join('') || '<div class="muted small">—</div>'}</div>`;
        }).join('')}</div>
        ${bench.length ? `<div class="small" style="margin-top:8px"><span class="muted">🪑 Suplentes:</span> ${bench.map((m) => nameHtml(cById[m.character_id])).join(', ')}</div>` : ''}
      </div>`;
    }).join('') : '<div class="panel"><h2>Cores</h2><p class="muted">Todavía no hay cores publicados.</p></div>';

    $('#view').innerHTML = `
      <h1>¡Hola, ${esc(S.me.display_name)}!</h1>
      <div class="dash">
        <div class="dash-a">${nextHtml}${progressHtml(kills)}</div>
        <div class="dash-b">${summaryHtml}${rankingHtml}<div id="home-ach"></div></div>
        <div class="dash-c">${upcomingHtml}${coresHtml}</div>
      </div>`;
    loadAchievementData().then((ctx) => {
      const b = $('#home-ach');
      if (b) b.innerHTML = recentAchievementsHtml(profiles, ctx);
    }).catch(() => {});
  }

  function statsHtml(st) {
    st = st || {};
    const pct = st.asistencia_pct == null ? '—' : st.asistencia_pct + '%';
    return `<div class="grid stats">
      <div class="stat"><div class="value">${esc(st.score ?? 0)}</div><div class="label">Puntaje</div></div>
      ${dkpOn() ? `<div class="stat"><div class="value">${esc(st.dkp ?? st.score ?? 0)}</div><div class="label">DKP</div></div>` : ''}
      <div class="stat"><div class="value">${esc(pct)}</div><div class="label">Asistencia</div></div>
      <div class="stat"><div class="value">${esc(st.presente ?? 0)}</div><div class="label">Presente</div></div>
      <div class="stat"><div class="value">${esc(st.tarde ?? 0)}</div><div class="label">Tarde</div></div>
      <div class="stat"><div class="value">${esc(st.falta ?? 0)}</div><div class="label">Falta</div></div>
      <div class="stat"><div class="value">${esc(st.justificado ?? 0)}</div><div class="label">Justificado</div></div>
    </div>`;
  }

  // ---------- Perfil ----------
  async function viewProfile(id) {
    const [p, chars, st, history, adjustments, profiles, loot, allChars, allRaids, contact, av, bisMine] = await Promise.all([api.getProfile(id), api.listCharacters(id),
      api.getStats(id), api.listAttendanceByUser(id), api.listAdjustments(id), api.listProfiles(), api.listLoot({ userId: id }), api.listCharacters(),
      api.listRaids('2000-01-01T00:00:00Z', '2100-01-01T00:00:00Z'), api.getContact(id), api.getAvailability(id), api.listBis()]);
    const pById = byId(profiles);
    history.sort((a, b) => ((b.raid && b.raid.starts_at) || '').localeCompare((a.raid && a.raid.starts_at) || ''));
    if (!p) {
      $('#view').innerHTML = `<div class="panel"><h2>Jugador no encontrado</h2><a href="#/jugadores">Volver a Jugadores</a></div>`;
      return;
    }
    const own = id === S.uid;
    $('#view').innerHTML = `
      <div class="panel">
        <div class="profile-head">
          ${avatarHtml(p, 'lg')}
          <div class="info">
            <h1>${esc(p.display_name)}</h1>
            ${roleBadge(p.role)}
          </div>
          ${own ? `<button class="btn small" data-action="edit-name">✏️ Cambiar nombre</button>` : ''}
        </div>
      </div>

      <div class="panel">
        <div class="panel-head"><h2>Estadísticas</h2></div>
        ${statsHtml(st)}
        <div id="fiab-box" style="margin-top:12px"></div>
      </div>

      ${own ? `<div class="panel">
        <div class="panel-head"><h2>📱 Mi WhatsApp</h2>${contact ? '<span class="badge st-completada">✓ Guardado</span>' : '<span class="badge">Sin número</span>'}</div>
        <p class="muted small" style="margin-top:0">Para que los líderes te pidan confirmar las raids directo a tu WhatsApp. 🔒 Tu número solo lo ves tú: los líderes solo ven que está habilitado.</p>
        <div class="sr-add">
          <input id="my-wa" inputmode="tel" autocomplete="tel" maxlength="22" placeholder="+56 9 1234 5678" value="${contact ? esc(fmtPhone(contact.whatsapp)) : ''}">
          <button class="btn primary" data-action="save-wa">Guardar</button>
          ${contact ? '<button class="btn danger" data-action="del-wa">Quitar</button>' : ''}
        </div>
        <p class="small muted" id="wa-msg" style="margin:6px 0 0">Escríbelo con el código de país (Chile +56, Argentina +54, México +52, Perú +51…).</p>
      </div>
      <div class="panel" id="push-panel"><div class="panel-head"><h2>🔔 Avisos en este dispositivo</h2></div><p class="muted small">Revisando…</p></div>` : isLeader() ? `<div class="panel"><div class="panel-head"><h2>📱 WhatsApp</h2>
        ${contact ? '<span class="badge st-completada">✓ Habilitado</span>' : '<span class="badge">No habilitado</span>'}</div>
        <p class="muted small" style="margin:0">${contact ? 'Puedes pedirle confirmación directo a su WhatsApp desde cada raid (✋ Pedir confirmación).' : 'Todavía no guarda su WhatsApp en su perfil.'}</p></div>` : ''}

      <div class="panel" id="ach-panel"><div class="panel-head"><h2>🏅 Logros</h2></div><p class="muted small">Calculando…</p></div>

      <div class="panel">
        <div class="panel-head">
          <h2>Personajes</h2>
          ${own ? `<button class="btn primary" data-action="new-char">+ Agregar personaje</button>` : ''}
        </div>
        ${chars.length ? `<div class="grid cards">${chars.map((c) => charCard(c, own, bisCount(bisMine.filter((x) => x.character_id === c.id)))).join('')}</div>`
          : `<div class="empty">${own ? 'Todavía no tienes personajes. ¡Agrega el primero!' : 'Este jugador aún no tiene personajes.'}</div>`}
      </div>

      ${availabilityPanel(av, own)}

      <div class="panel">
        <div class="panel-head"><h2>💰 Botín recibido (${loot.length})</h2></div>
        ${loot.length ? lootTableHtml(loot, { cById: byId(allChars), pById, raidsById: byId(allRaids), leader: false })
          : '<p class="muted">Todavía no ha recibido botín registrado.</p>'}
      </div>

      <div class="panel">
        <div class="panel-head"><h2>Historial de asistencia</h2></div>
        ${history.length ? `<div class="table-wrap"><table>
          <thead><tr><th>Fecha</th><th>Raid</th><th>Asistencia</th><th class="num">Puntos</th></tr></thead>
          <tbody>${history.map((h) => {
            const s = ATT_STATUS[h.status];
            const d = h.raid ? new Date(h.raid.starts_at) : null;
            return `<tr>
              <td>${d ? esc(d.toLocaleDateString('es-CL')) : '—'}</td>
              <td>${h.raid ? `<a href="#/raid/${esc(h.raid.id)}">${esc(h.raid.title)}</a>` : '<span class="muted">Raid borrada</span>'}</td>
              <td><span class="att-tag att-${esc(h.status)}">${s.icon} ${s.label}</span></td>
              <td class="num">${fmtPts(s.pts)}</td></tr>`;
          }).join('')}</tbody></table></div>`
          : '<p class="muted">Todavía no hay asistencia marcada.</p>'}
      </div>

      <div class="panel">
        <div class="panel-head"><h2>Ajustes de puntaje</h2>
          ${isLeader() ? `<button class="btn small" data-action="adjust" data-user="${esc(p.id)}">± Ajustar puntaje</button>` : ''}</div>
        ${adjustments.length ? `<div class="table-wrap"><table>
          <thead><tr><th>Fecha</th><th class="num">Puntos</th><th>Motivo</th><th>Por</th>${isLeader() ? '<th></th>' : ''}</tr></thead>
          <tbody>${adjustments.map((a) => `<tr>
            <td>${esc(new Date(a.created_at).toLocaleDateString('es-CL'))}</td>
            <td class="num"><b class="${a.points < 0 ? 'neg' : 'gold'}">${fmtPts(a.points)}</b></td>
            <td class="wrap">${esc(a.reason)}</td>
            <td class="muted">${esc((pById[a.created_by] || {}).display_name || '—')}</td>
            ${isLeader() ? `<td><button class="btn small danger" data-action="del-adj" data-id="${esc(a.id)}" title="Borrar ajuste">✕</button></td>` : ''}
          </tr>`).join('')}</tbody></table></div>`
          : '<p class="muted">Sin ajustes manuales.</p>'}
      </div>`;
    if (own) renderPushPanel();
    api.listReliability().then((rows) => {
      const box = $('#fiab-box');
      if (box) box.innerHTML = reliabilityHtml(rows.find((x) => x.user_id === id));
    });
    loadAchievementData().then((ctx) => {
      const box = $('#ach-panel');
      if (box) box.innerHTML = `<div class="panel-head"><h2>🏅 Logros</h2></div>${achievementsHtml(achievementsFor(id, ctx))}`;
    }).catch(() => {});
  }

  // =================================================================
  //  AVISOS AL CELULAR (Web Push)
  //  Android/PC: funcionan desde el navegador. iPhone: solo con la app
  //  instalada en la pantalla de inicio (iOS 16.4 o más nuevo).
  // =================================================================
  const pushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  const b64ToBytes = (b64) => {
    const s = atob((b64 + '='.repeat((4 - (b64.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/'));
    return Uint8Array.from(s, (c) => c.charCodeAt(0));
  };
  async function currentPushSub() {
    if (!pushSupported()) return null;
    if (DEMO) {   // la demo no tiene servidor de avisos: guarda un dispositivo ficticio
      let ep = null;
      try { ep = localStorage.getItem('raidplanner_demo_push'); } catch (_) { /* sin almacenamiento */ }
      return ep ? { endpoint: ep, unsubscribe: async () => { try { localStorage.removeItem('raidplanner_demo_push'); } catch (_) { /* nada */ } } } : null;
    }
    const reg = await navigator.serviceWorker.getRegistration();
    return reg ? reg.pushManager.getSubscription() : null;
  }
  const PUSH_KINDS = [
    ['want_new', '📅 Raid nueva en el calendario'],
    ['want_remind', '⏰ Recordatorios: 24 horas y 1 hora antes de tus raids'],
    ['want_wait', '✅ Cuando entras desde la lista de espera'],
  ];
  async function renderPushPanel() {
    const el = $('#push-panel');
    if (!el) return;
    const head = (badge) => `<div class="panel-head"><h2>🔔 Avisos en este dispositivo</h2>${badge}</div>`;
    const intro = '<p class="muted small" style="margin-top:0">Te llegan al celular o al computador como cualquier notificación, aunque no tengas la web abierta. Se activan en cada dispositivo por separado.</p>';
    if (!pushSupported()) {
      el.innerHTML = head('<span class="badge">No disponible</span>') + intro + (isIos() && !isStandalone()
        ? `<div class="warnings">📱 En iPhone primero instala la app: en Safari toca <b>Compartir</b> → <b>Agregar a pantalla de inicio</b>, ábrela desde ese ícono y vuelve aquí. (Necesitas iOS 16.4 o más nuevo.)</div>`
        : '<div class="warnings">Este navegador no permite avisos. Prueba con Chrome, Edge, Firefox o Safari actualizados.</div>');
      return;
    }
    if (Notification.permission === 'denied') {
      el.innerHTML = head('<span class="badge">Bloqueados</span>') + intro +
        '<div class="warnings">🚫 Bloqueaste las notificaciones de esta web. Para activarlas: toca el 🔒 junto a la dirección (o abre los ajustes del navegador) → <b>Notificaciones</b> → <b>Permitir</b>, y recarga la página.</div>';
      return;
    }
    const sub = await currentPushSub();
    const row = sub ? await api.getPushSub(sub.endpoint) : null;
    if (!sub || !row) {
      el.innerHTML = head('<span class="badge">Desactivados</span>') + intro +
        `<button class="btn primary" data-action="push-on">🔔 Activar avisos aquí</button>
        <p class="muted small" id="push-msg" style="margin:8px 0 0">El navegador te preguntará si permites las notificaciones: toca <b>Permitir</b>.</p>`;
      return;
    }
    el.innerHTML = head('<span class="badge st-completada">✓ Activados</span>') + intro +
      `<div class="push-prefs">${PUSH_KINDS.map(([k, l]) => `<label class="check"><input type="checkbox" class="push-pref" data-k="${k}" ${row[k] !== false ? 'checked' : ''}> ${l}</label>`).join('')}</div>
      <div class="btn-row" style="margin-top:10px">
        <button class="btn" data-action="push-test">📨 Enviarme una prueba</button>
        <button class="btn danger" data-action="push-off">Desactivar aquí</button>
      </div>
      <p class="muted small" id="push-msg" style="margin:8px 0 0"></p>`;
    el.querySelectorAll('.push-pref').forEach((cb) => cb.addEventListener('change', async () => {
      try { await api.updatePushPrefs(sub.endpoint, { [cb.dataset.k]: cb.checked }); toast('Preferencia guardada.', 'ok'); }
      catch (e) { toast(errMsg(e), 'error'); cb.checked = !cb.checked; }
    }));
  }
  async function pushOn(btn) {
    const msg = $('#push-msg');
    btn.disabled = true;
    try {
      const perm = await Notification.requestPermission();
      if (perm !== 'granted') { renderPushPanel(); return; }
      const reg = await navigator.serviceWorker.register('sw.js');
      await navigator.serviceWorker.ready;
      let sub = await reg.pushManager.getSubscription();
      if (!sub) {
        const key = await api.pushKey();
        if (!key) {   // demo: sin servidor de avisos
          const ep = 'demo-' + Date.now();
          await api.savePushSub({ endpoint: ep, p256dh: 'demo', auth: 'demo', user_agent: navigator.userAgent.slice(0, 200) });
          try { localStorage.setItem('raidplanner_demo_push', ep); } catch (_) { /* sin almacenamiento */ }
          toast('Modo demo: los avisos de prueba se muestran en este navegador.', 'ok');
          renderPushPanel();
          return;
        }
        sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(key) });
      }
      const j = sub.toJSON();
      await api.savePushSub({ endpoint: j.endpoint, p256dh: j.keys.p256dh, auth: j.keys.auth, user_agent: navigator.userAgent.slice(0, 200) });
      toast('🔔 Avisos activados en este dispositivo.', 'ok');
      renderPushPanel();
    } catch (e) {
      if (msg) msg.textContent = '⚠️ ' + errMsg(e);
      btn.disabled = false;
    }
  }
  async function pushOff() {
    const sub = await currentPushSub();
    if (sub) {
      try { await api.deletePushSub(sub.endpoint); } catch (_) { /* ya no estaba */ }
      await sub.unsubscribe().catch(() => {});
    }
    toast('Avisos desactivados en este dispositivo.', 'ok');
    renderPushPanel();
  }
  async function pushTest(btn) {
    const msg = $('#push-msg');
    btn.disabled = true;
    try {
      const r = await api.pushTest();
      if (r && r.demo) {
        const reg = await navigator.serviceWorker.ready;
        await reg.showNotification('🔔 Prueba de avisos', { body: '¡Listo! Así te llegarán los avisos de las raids (demo).', icon: 'icons/icon-192.png', tag: 'test' });
        if (msg) msg.textContent = 'Listo: debería aparecer la notificación.';
      } else if (msg) {
        msg.textContent = r && r.sent ? '✅ Enviado. Debería llegarte en unos segundos.' : '⚠️ No se pudo entregar. Desactiva y vuelve a activar los avisos aquí.';
      }
    } catch (e) { if (msg) msg.textContent = '⚠️ ' + errMsg(e); } finally { btn.disabled = false; }
  }

  function charCard(c, own, bisN = 0) {
    const role = ROLES[c.role] || { icon: '', label: c.role };
    const profs = (c.professions || []).filter(Boolean);
    return `
      <div class="char-card" style="--cls:${classColor(c.class)}">
        <div class="char-top">
          <span class="char-name">${esc(c.name)}${c.surname ? ` <span class="char-surname">${esc(c.surname)}</span>` : ''}</span>
          <span>${c.armory_synced_at ? `<span class="badge" title="Datos del Armory de Blizzard. Se actualizan solos cada 6 horas (última vez: ${esc(new Date(c.armory_synced_at).toLocaleString('es-CL', { dateStyle: 'short', timeStyle: 'short' }))})">🔒 Armory</span> ` : ''}${c.is_main ? `<span class="badge main">★ Principal</span>` : ''}</span>
        </div>
        ${c.guild ? `<div class="char-meta">&lt;${esc(c.guild)}&gt;</div>` : ''}
        <div class="char-meta">Nivel ${esc(c.level)}${c.race ? ' · ' + esc(c.race) : ''} · ${esc(c.class)}${c.spec ? ' ' + esc(c.spec) : ''} · ${role.icon} ${esc(role.label)}</div>
        <div class="char-meta">${c.item_level ? 'Nivel de objeto ' + esc(c.item_level) : 'Nivel de objeto —'}${profs.length ? ' · ' + profs.map(esc).join(', ') : ''}</div>
        ${reqBadges(c)}
        <div class="char-meta">🎯 BiS: ${bisBadge(c, bisN)} <a class="small" href="#/bis/${esc(c.id)}">${(own && !c.bis_locked) || S.me.role === 'admin' ? 'Editar lista' : 'Ver lista'} ›</a></div>
        ${own ? `<div class="char-actions">
          <button class="btn small" data-action="edit-char" data-id="${esc(c.id)}">Editar</button>
          <button class="btn small" data-action="edit-req" data-id="${esc(c.id)}">🗝️ Requisitos</button>
          ${c.is_main ? '' : `<button class="btn small" data-action="main-char" data-id="${esc(c.id)}">★ Marcar principal</button>`}
          <button class="btn small danger" data-action="del-char" data-id="${esc(c.id)}">Borrar</button>
        </div>` : ''}
      </div>`;
  }

  // Insignias de requisitos en la tarjeta del personaje
  function reqBadges(c) {
    const r = reqOf(c);
    const att = REQ_ATTUNE.filter((a) => r.attune.includes(a.id));
    const keys = REQ_KEYS.filter((k) => r.keys.includes(k.id));
    const res = REQ_RESIST.filter((x) => r.resist[x.id] > 0);
    if (!att.length && !keys.length && !res.length) return '';
    return `<div class="req-badges">
      ${att.map((a) => `<span class="req-chip att" title="${esc(a.label)}">🗝️ ${esc(a.short)}</span>`).join('')}
      ${keys.map((k) => `<span class="req-chip key" title="${esc(k.label)}">🔑 ${esc(k.short)}</span>`).join('')}
      ${res.map((x) => `<span class="req-chip res" title="Resistencia a ${x.label}">${x.icon} ${esc(r.resist[x.id])}</span>`).join('')}
    </div>`;
  }

  // Formulario de requisitos (lo llena el dueño del personaje)
  async function openReqForm(charId) {
    const mine = await api.listCharacters(S.uid);
    const c = mine.find((x) => x.id === charId);
    if (!c) return toast('Personaje no encontrado', 'error');
    const r = reqOf(c);
    const check = (group, item, on) => `<label class="req-check"><input type="checkbox" name="${group}" value="${item.id}" ${on ? 'checked' : ''}> ${esc(item.label)}</label>`;
    openModal(`
      <h2>🗝️ Requisitos de ${esc(fullName(c))}</h2>
      <h3 class="req-h">Sintonías</h3>
      <div class="req-grid">${REQ_ATTUNE.map((a) => check('attune', a, r.attune.includes(a.id))).join('')}</div>
      <h3 class="req-h">Llaves y objetos</h3>
      <div class="req-grid">${REQ_KEYS.map((k) => check('keys', k, r.keys.includes(k.id))).join('')}</div>
      <h3 class="req-h">Resistencias (con tu equipo de resistencia puesto)</h3>
      <div class="req-res">${REQ_RESIST.map((x) => `<div class="field"><label for="res-${x.id}">${x.icon} ${x.label}</label>
        <input id="res-${x.id}" name="res-${x.id}" type="number" min="0" max="999" value="${esc(r.resist[x.id] || '')}" placeholder="0"></div>`).join('')}</div>
      <div class="modal-actions">
        <button type="button" class="btn" data-action="close-modal">Cancelar</button>
        <button type="submit" class="btn primary">Guardar</button>
      </div>`,
    async (fd) => {
      const resist = {};
      REQ_RESIST.forEach((x) => { const v = parseInt(fd.get('res-' + x.id), 10); if (v > 0) resist[x.id] = v; });
      await api.saveCharacter({ id: c.id, requirements: { attune: fd.getAll('attune'), keys: fd.getAll('keys'), resist } });
      toast('Requisitos guardados', 'ok');
      route();
    });
  }

  // Tabla de requisitos de los miembros de un core (para el líder y el clan)
  function coreReqHtml(memberChars) {
    if (!memberChars.length) return '';
    const yes = '<span class="req-yes">✓</span>', no = '<span class="req-no">—</span>';
    const count = (fn) => memberChars.filter(fn).length;
    return `<details class="panel core-req">
      <summary><h2>🗝️ Requisitos del core</h2>
        <span class="muted small">${REQ_ATTUNE.map((a) => `${a.short} ${count((c) => reqOf(c).attune.includes(a.id))}/${memberChars.length}`).join(' · ')}</span></summary>
      <div class="table-wrap"><table class="req-table">
        <thead><tr><th>Personaje</th>
          ${REQ_ATTUNE.map((a) => `<th title="${esc(a.label)}">${a.short}</th>`).join('')}
          ${REQ_KEYS.map((k) => `<th title="${esc(k.label)}">🔑 ${k.short}</th>`).join('')}
          ${REQ_RESIST.map((x) => `<th title="Resistencia a ${x.label}">${x.icon}</th>`).join('')}
        </tr></thead>
        <tbody>${memberChars.map((c) => { const r = reqOf(c); return `<tr>
          <td><span class="cls" style="--cls:${classColor(c.class)}">${esc(fullName(c))}</span></td>
          ${REQ_ATTUNE.map((a) => `<td class="c">${r.attune.includes(a.id) ? yes : no}</td>`).join('')}
          ${REQ_KEYS.map((k) => `<td class="c">${r.keys.includes(k.id) ? yes : no}</td>`).join('')}
          ${REQ_RESIST.map((x) => `<td class="c">${r.resist[x.id] || '<span class="muted">·</span>'}</td>`).join('')}
        </tr>`; }).join('')}</tbody>
      </table></div>
      <p class="muted small" style="margin:8px 0 0">Cada jugador marca sus requisitos en su perfil (botón “🗝️ Requisitos” en el personaje).</p>
    </details>`;
  }

  // ---------- Hermandad: todos los personajes del clan (principales y alts) ----------
  const MAX_LEVEL = 60;
  const guildF = { q: '', cls: '', role: '', lvl: '', reg: '', act: '', prof: '', sort: 'level', dir: -1, limit: 50 };
  // "hace 5 min", "hace 3 h", "hace 2 días"…
  const agoText = (ts) => {
    const m = Math.max(0, Math.round((Date.now() - ts) / 60000));
    if (m < 60) return `hace ${m || 1} min`;
    const h = Math.round(m / 60); if (h < 24) return `hace ${h} h`;
    const d = Math.round(h / 24); if (d < 14) return `hace ${d} día${d === 1 ? '' : 's'}`;
    const w = Math.round(d / 7); if (d < 60) return `hace ${w} semanas`;
    return `hace ${Math.round(d / 30)} meses`;
  };

  async function viewGuild() {
    $('#view').innerHTML = '<div class="panel"><p class="muted">Cargando la hermandad desde Blizzard… (puede tardar unos segundos)</p></div>';
    const [profiles, chars, roster] = await Promise.all([api.listProfiles(), api.listCharacters(), api.guildRoster().catch(() => null)]);
    const owner = Object.fromEntries(profiles.map((p) => [p.id, p]));
    const key = (n, sn) => norm(n) + '|' + norm(sn);
    const webBy = {};
    chars.filter((c) => owner[c.user_id]).forEach((c) => { webBy[key(c.name, c.surname)] = c; });
    // Una fila por personaje: los de Blizzard (con lo que haya en la web) y los que solo están en la web
    const all = [];
    const seen = new Set();
    (roster ? roster.members : []).forEach((m) => {
      const k = key(m.name, m.surname); const w = webBy[k]; seen.add(k);
      all.push({ name: m.name, surname: m.surname, level: m.level ?? (w && w.level), class: m.class || (w && w.class), race: m.race || (w && w.race),
        rank: m.rank, last: m.last_login || null, inGuild: true, web: w || null, o: w ? owner[w.user_id] : null });
    });
    Object.entries(webBy).forEach(([k, w]) => {
      if (seen.has(k)) return;
      all.push({ name: w.name, surname: w.surname, level: w.level, class: w.class, race: w.race, rank: null, last: null, inGuild: false, web: w, o: owner[w.user_id] });
    });
    const inGame = all.filter((r) => r.inGuild);
    const registered = inGame.filter((r) => r.web);
    const base = roster ? inGame : all;
    const HOUR = 3600000;
    const since = (r) => (r.last ? Date.now() - r.last : Infinity);
    const hasLast = all.some((r) => r.last);
    const onlineNow = base.filter((r) => since(r) < HOUR).length;
    const today = base.filter((r) => since(r) < 24 * HOUR).length;
    const maxed = base.filter((r) => (r.level || 0) >= MAX_LEVEL);
    const leveling = base.filter((r) => (r.level || 0) < MAX_LEVEL);
    const ilvls = maxed.map((r) => r.web && r.web.item_level).filter((x) => x > 0);
    const avgIlvl = ilvls.length ? Math.round(ilvls.reduce((a, b) => a + b, 0) / ilvls.length) : null;
    const byClass = Object.keys(CLASSES).map((k) => ({ k, n: base.filter((r) => r.class === k).length })).filter((x) => x.n);
    const roleMax = Object.keys(ROLES).map((r) => ({ r, n: maxed.filter((x) => x.web && x.web.role === r).length }));
    const profs = [...new Set(all.flatMap((r) => (r.web && r.web.professions) || []))].sort((a, b) => a.localeCompare(b, 'es'));
    const hasRace = !roster && all.some((r) => r.race);
    const opt = (v, l, cur) => `<option value="${esc(v)}"${cur === v ? ' selected' : ''}>${esc(l)}</option>`;
    let rankNames = [];
    try { rankNames = JSON.parse((S.settings && S.settings.guild_ranks) || '[]'); } catch { rankNames = []; }
    const rankName = (n) => n == null ? '' : (rankNames[n] || (n === 0 ? 'Maestro' : 'Rango ' + n));
    const isAdmin = S.me.role === 'admin';
    const plural = { tanque: ['tanque', 'tanques'], sanador: ['sanador', 'sanadores'], dps: ['DPS', 'DPS'] };

    $('#view').innerHTML = `
      <div class="panel">
        <div class="panel-head"><h2>🏰 ${esc((roster && roster.guild) || CFG.CLAN_NAME || 'Hermandad')}</h2>
          ${roster && isAdmin ? '<button type="button" class="btn small" id="gdRanks">✏️ Nombres de rangos</button>' : ''}
          <span class="muted small">${roster ? `Lista oficial de Blizzard · actualizada ${esc(new Date(roster.fetched_at).toLocaleTimeString('es', { hour: '2-digit', minute: '2-digit' }))}` : 'Personajes cargados en la web (Blizzard no respondió)'}</span></div>
        <div class="grid stats">
          ${roster ? `<div class="stat"><div class="value">${inGame.length}</div><div class="label">Miembros en el juego</div></div>
          <div class="stat"><div class="value">${registered.length}</div><div class="label">Registrados en la web</div></div>`
          : `<div class="stat"><div class="value">${all.length}</div><div class="label">Personajes</div></div>`}
          ${hasLast ? `<div class="stat"><div class="value"><span class="gd-dot on" aria-hidden="true"></span> ${onlineNow}</div><div class="label">Conectados (última hora)</div></div>
          <div class="stat"><div class="value">${today}</div><div class="label">Entraron hoy (24 h)</div></div>` : ''}
          <div class="stat"><div class="value">${maxed.length}</div><div class="label">Nivel ${MAX_LEVEL}</div></div>
          <div class="stat"><div class="value">${leveling.length}</div><div class="label">Subiendo de nivel</div></div>
          <div class="stat"><div class="value">${avgIlvl ?? '—'}</div><div class="label">iLvl medio (nv ${MAX_LEVEL})</div></div>
        </div>
        ${base.length ? `
        <div class="gd-comp">
          <div class="gd-bar" role="img" aria-label="Personajes por clase: ${esc(byClass.map((x) => x.k + ' ' + x.n).join(', '))}">
            ${byClass.map((x) => `<span style="flex:${x.n};--cls:${classColor(x.k)}" title="${esc(x.k)}: ${x.n}"></span>`).join('')}</div>
          <div class="gd-chips">
            ${byClass.map((x) => `<button type="button" class="gd-chip" data-gd-cls="${esc(x.k)}" style="--cls:${classColor(x.k)}" aria-pressed="false">
              <i></i>${esc(x.k)} <b>${x.n}</b></button>`).join('')}
          </div>
          <p class="muted small" style="margin:6px 0 0">Registrados en la web y en nivel ${MAX_LEVEL}: ${roleMax.map((x) => `${ROLES[x.r].icon} ${x.n} ${plural[x.r][x.n === 1 ? 0 : 1]}`).join(' · ')}</p>
        </div>` : ''}
      </div>
      <div class="panel">
        <div class="gd-filters">
          <input type="search" id="gdQ" placeholder="Buscar personaje, jugador o profesión…" value="${esc(guildF.q)}" aria-label="Buscar">
          <select id="gdCls" aria-label="Clase">${opt('', 'Todas las clases', guildF.cls)}${Object.keys(CLASSES).map((k) => opt(k, k, guildF.cls)).join('')}</select>
          <select id="gdLvl" aria-label="Nivel">${opt('', 'Todos los niveles', guildF.lvl)}${opt('max', 'Nivel ' + MAX_LEVEL, guildF.lvl)}${opt('up', 'Subiendo de nivel', guildF.lvl)}</select>
          <select id="gdReg" aria-label="Registro en la web">${opt('', 'Registrados y sin registrar', guildF.reg)}${opt('web', 'Registrados en la web', guildF.reg)}${roster ? opt('noweb', 'Sin registrar en la web', guildF.reg) + opt('out', 'Solo en la web (fuera de la hermandad)', guildF.reg) : ''}</select>
          ${hasLast ? `<select id="gdAct" aria-label="Actividad">${opt('', 'Cualquier actividad', guildF.act)}${opt('1h', 'Conectados (última hora)', guildF.act)}${opt('24h', 'Entraron hoy', guildF.act)}${opt('7d', 'Esta semana', guildF.act)}${opt('14d', 'Inactivos (+14 días)', guildF.act)}</select>` : ''}
          <select id="gdRole" aria-label="Rol">${opt('', 'Todos los roles', guildF.role)}${Object.entries(ROLES).map(([k, r]) => opt(k, r.icon + ' ' + r.label, guildF.role)).join('')}</select>
          <select id="gdProf" aria-label="Profesión">${opt('', 'Todas las profesiones', guildF.prof)}${profs.map((p) => opt(p, p, guildF.prof)).join('')}</select>
        </div>
        <div id="gdList"></div>
        <p class="muted small" style="margin:10px 0 0">${hasLast ? '“Última conexión” la informa Blizzard y puede ir algunas horas atrasada; el punto verde marca a quien entró en la última hora. ' : ''}Rol, iLvl y profesiones solo aparecen para quienes cargaron su personaje en “Mi perfil”.
          ${roster ? 'La lista de miembros la entrega Blizzard; solo ven a quienes tienen el perfil público en Battle.net.' : ''}</p>
      </div>`;

    const draw = () => {
      const q = norm(guildF.q);
      const rows = all.filter((r) => {
        const w = r.web;
        if (guildF.cls && r.class !== guildF.cls) return false;
        if (guildF.role && !(w && w.role === guildF.role)) return false;
        if (guildF.lvl === 'max' && (r.level || 0) < MAX_LEVEL) return false;
        if (guildF.lvl === 'up' && (r.level || 0) >= MAX_LEVEL) return false;
        if (guildF.reg === 'web' && !w) return false;
        if (guildF.reg === 'noweb' && (w || !r.inGuild)) return false;
        if (guildF.reg === 'out' && r.inGuild) return false;
        if (guildF.prof && !(w && (w.professions || []).includes(guildF.prof))) return false;
        if (guildF.act === '1h' && !(since(r) < HOUR)) return false;
        if (guildF.act === '24h' && !(since(r) < 24 * HOUR)) return false;
        if (guildF.act === '7d' && !(since(r) < 7 * 24 * HOUR)) return false;
        if (guildF.act === '14d' && !(r.last && since(r) > 14 * 24 * HOUR)) return false;
        if (q && !norm([r.name, r.surname, r.o && r.o.display_name, r.class, w && w.spec, r.race, rankName(r.rank), ...((w && w.professions) || [])].join(' ')).includes(q)) return false;
        return true;
      });
      const val = (r, k) => {
        switch (k) {
          case 'name': return norm(r.name + ' ' + (r.surname || ''));
          case 'player': return r.o ? norm(r.o.display_name) : '~';
          case 'class': return norm(r.class);
          case 'ilvl': return (r.web && r.web.item_level) || 0;
          case 'rank': return r.rank == null ? 99 : r.rank;
          case 'last': return r.last || 0;
          default: return r.level || 0;
        }
      };
      rows.sort((a, b) => {
        const x = val(a, guildF.sort), y = val(b, guildF.sort);
        return (x < y ? -1 : x > y ? 1 : 0) * guildF.dir || norm(a.name).localeCompare(norm(b.name));
      });
      const shown = rows.slice(0, guildF.limit);
      const th = (k, label, cls = '') => `<th class="sortable ${cls}${guildF.sort === k ? ' sorted' : ''}" data-gd-sort="${k}">${label}${guildF.sort === k ? (guildF.dir < 0 ? ' ▼' : ' ▲') : ''}</th>`;
      $('#gdList').innerHTML = !rows.length
        ? `<p class="muted">${all.length ? 'Ningún personaje coincide con esos filtros.' : 'Todavía no hay personajes.'}</p>`
        : `<p class="muted small" style="margin:0 0 8px">Mostrando ${shown.length} de ${rows.length}${rows.length !== all.length ? ` (hay ${all.length} en total)` : ''}</p>
        <div class="table-wrap"><table class="guild-table">
          <thead><tr>${th('name', 'Personaje')}${th('player', 'Jugador web')}${th('class', 'Clase')}<th>Rol</th>${th('level', 'Nivel', 'num')}${th('ilvl', 'iLvl', 'num')}<th>Profesiones</th>${hasRace ? '<th>Raza</th>' : ''}${roster ? th('rank', 'Rango') : ''}${hasLast ? th('last', 'Conexión') : ''}</tr></thead>
          <tbody>${shown.map((r) => { const w = r.web; const lv = r.level || 0; return `<tr>
            <td><span class="cls" style="--cls:${classColor(r.class)}">${esc(r.name + (r.surname ? ' ' + r.surname : ''))}</span>${w ? (w.is_main ? ' <span class="gd-main" title="Personaje principal">★</span>' : ' <span class="muted small">alt</span>') : ''}${roster && !r.inGuild ? ' <span class="gd-tag" title="Está en la web pero Blizzard no lo muestra en la hermandad">fuera</span>' : ''}</td>
            <td>${r.o ? `<a href="#/perfil/${esc(r.o.id)}">${esc(r.o.display_name)}</a>` : '<span class="gd-tag off">sin registrar</span>'}</td>
            <td>${esc(r.class || '—')}${w && w.spec ? ` <span class="muted small">${esc(w.spec)}</span>` : ''}</td>
            <td>${w && ROLES[w.role] ? `${ROLES[w.role].icon} ${ROLES[w.role].label}` : ''}</td>
            <td class="num">${!lv ? '—' : lv >= MAX_LEVEL ? `<b class="gold">${lv}</b>` : `<span class="gd-lv" title="Le faltan ${MAX_LEVEL - lv} niveles">${lv}<i style="--p:${Math.round((100 * lv) / MAX_LEVEL)}%"></i></span>`}</td>
            <td class="num">${w && w.item_level ? esc(w.item_level) : w ? '<span class="muted">—</span>' : ''}</td>
            <td>${w && (w.professions || []).length ? esc(w.professions.join(', ')) : w ? '<span class="muted">—</span>' : ''}</td>
            ${hasRace ? `<td>${r.race ? esc(r.race) : '<span class="muted">—</span>'}</td>` : ''}
            ${roster ? `<td>${r.rank == null ? '<span class="muted">—</span>' : esc(rankName(r.rank))}</td>` : ''}
            ${hasLast ? `<td>${r.last ? `<span class="gd-last${since(r) < HOUR ? ' on' : since(r) > 14 * 24 * HOUR ? ' old' : ''}" title="${esc(new Date(r.last).toLocaleString('es'))}"><span class="gd-dot" aria-hidden="true"></span>${esc(agoText(r.last))}</span>` : r.inGuild ? '<span class="muted small" title="Perfil privado en Battle.net">privado</span>' : ''}</td>` : ''}
          </tr>`; }).join('')}</tbody>
        </table></div>
        ${rows.length > shown.length ? `<div style="text-align:center;margin-top:12px"><button class="btn" id="gdMore">Mostrar ${Math.min(50, rows.length - shown.length)} más</button></div>` : ''}`;
      document.querySelectorAll('#gdList [data-gd-sort]').forEach((h) => h.addEventListener('click', () => {
        const k = h.dataset.gdSort;
        if (guildF.sort === k) guildF.dir *= -1; else { guildF.sort = k; guildF.dir = ['name', 'player', 'class', 'rank'].includes(k) ? 1 : -1; }
        draw();
      }));
      const more = $('#gdMore'); if (more) more.addEventListener('click', () => { guildF.limit += 50; draw(); });
      document.querySelectorAll('[data-gd-cls]').forEach((b) => { const on = guildF.cls === b.dataset.gdCls; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); });
    };
    const bind = (id, k, ev = 'change') => { const el = $('#' + id); el.addEventListener(ev, () => { guildF[k] = el.value; guildF.limit = 50; draw(); }); };
    bind('gdQ', 'q', 'input'); bind('gdCls', 'cls'); bind('gdRole', 'role'); bind('gdLvl', 'lvl'); bind('gdReg', 'reg'); bind('gdProf', 'prof'); if ($('#gdAct')) bind('gdAct', 'act');
    document.querySelectorAll('[data-gd-cls]').forEach((b) => b.addEventListener('click', () => {
      guildF.cls = guildF.cls === b.dataset.gdCls ? '' : b.dataset.gdCls;
      $('#gdCls').value = guildF.cls; guildF.limit = 50; draw();
    }));
    const rb = $('#gdRanks');
    if (rb) rb.addEventListener('click', () => {
      const counts = {};
      inGame.forEach((r) => { if (r.rank != null) counts[r.rank] = (counts[r.rank] || 0) + 1; });
      const top = Math.max(0, ...Object.keys(counts).map(Number));
      const ids = Array.from({ length: top + 1 }, (_, i) => i);
      openModal(`
        <h2>✏️ Nombres de los rangos</h2>
        <p class="muted small" style="margin-top:0">Blizzard solo dice el número de rango de cada miembro. Escribe cómo se llama cada uno en el juego
          (el 0 es el maestro de la hermandad). Todos verán estos nombres.</p>
        ${ids.map((i) => `<label>Rango ${i} <span class="muted small">· ${counts[i] || 0} miembro${counts[i] === 1 ? '' : 's'}${counts[i] ? ': ' + esc(inGame.filter((r) => r.rank === i).slice(0, 3).map((r) => r.name).join(', ')) + (counts[i] > 3 ? '…' : '') : ''}</span>
          <input name="rank${i}" maxlength="30" value="${esc(rankNames[i] || '')}" placeholder="${i === 0 ? 'Maestro' : 'Rango ' + i}"></label>`).join('')}
        <div class="modal-actions">
          <button type="button" class="btn" data-action="close-modal">Cancelar</button>
          <button type="submit" class="btn primary">Guardar</button>
        </div>`, async (fd) => {
        const names = ids.map((i) => String(fd.get('rank' + i) || '').trim().slice(0, 30));
        while (names.length && !names[names.length - 1]) names.pop();
        await api.saveSetting('guild_ranks', JSON.stringify(names));
        await loadSettings();
        toast('Nombres de rangos guardados', 'ok');
        route();
      });
    });
    guildF.limit = 50;
    draw();
  }

  // ---------- Jugadores: ranking de puntaje y asistencia ----------
  const playersSort = { key: 'score', dir: -1 };

  async function viewPlayers() {
    const [profiles, chars, stats, contacts] = await Promise.all([api.listProfiles(), api.listCharacters(), api.listStats(),
      isLeader() ? api.listContacts() : Promise.resolve([])]);
    const hasWa = new Set(contacts.map((c) => c.user_id));
    const mainOf = {};
    chars.forEach((c) => { if (c.is_main) mainOf[c.user_id] = c; });
    const sBy = Object.fromEntries(stats.map((s) => [s.user_id, s]));
    (await api.listReliability()).forEach((r) => { sBy[r.user_id] = { ...(sBy[r.user_id] || {}), fiab: r.fiabilidad, fiabTot: r.cumplio + r.falto + r.bajas_tarde }; });
    const leader = isLeader();
    const admin = S.me.role === 'admin';

    const rows = profiles.map((p) => ({ p, m: mainOf[p.id] || null, s: sBy[p.id] || {} }));
    const val = (r, k) => {
      switch (k) {
        case 'name': return norm(r.p.display_name);
        case 'char': return r.m ? norm(r.m.name) : '~';
        case 'pct': return r.s.asistencia_pct == null ? -1 : r.s.asistencia_pct;
        case 'fiab': return r.s.fiab == null ? -1 : r.s.fiab;
        default: return r.s[k] || 0;
      }
    };
    rows.sort((a, b) => {
      const x = val(a, playersSort.key), y = val(b, playersSort.key);
      return (x < y ? -1 : x > y ? 1 : 0) * playersSort.dir || norm(a.p.display_name).localeCompare(norm(b.p.display_name));
    });
    // Posición en el ranking (siempre por puntaje)
    const rank = Object.fromEntries([...rows].sort((a, b) => (b.s.score || 0) - (a.s.score || 0)).map((r, i) => [r.p.id, i + 1]));

    const TH_LABEL = { presente: 'Presente', tarde: 'Tarde', falta: 'Falta', justificado: 'Justificado' };
    const th = (k, label, cls = '') => `<th class="sortable ${cls}${playersSort.key === k ? ' sorted' : ''}" data-action="sort-players" data-key="${k}"${TH_LABEL[k] ? ` title="${TH_LABEL[k]}" data-label="${label} ${TH_LABEL[k]}"` : ''}>
      ${label}${playersSort.key === k ? (playersSort.dir < 0 ? ' ▼' : ' ▲') : ''}</th>`;

    $('#view').innerHTML = `
      <div class="panel">
        <div class="panel-head"><h2>Jugadores (${profiles.length})</h2>
          <div class="btn-row">
            <a class="btn small" href="#/hermandad">🏰 Todos los personajes</a>
            <button class="btn small" data-action="csv-ranking">⬇️ Ranking (CSV)</button>
            <button class="btn small" data-action="csv-attendance">⬇️ Asistencia detallada (CSV)</button>
          </div></div>
        <div class="table-wrap"><table class="players">
          <thead><tr>
            <th>#</th>${th('name', 'Jugador')}${th('char', 'Personaje principal')}<th>Rol</th>
            ${th('score', 'Puntaje', 'num')}${dkpOn() ? th('dkp', 'DKP', 'num') : ''}${th('pct', '% Asist.', 'num')}${th('fiab', 'Fiabilidad', 'num')}
            ${th('presente', '✅', 'num')}${th('tarde', '⏰', 'num')}${th('falta', '❌', 'num')}${th('justificado', '📝', 'num')}
            ${leader ? '<th class="c" title="WhatsApp habilitado">📱</th>' : ''}<th>Permiso</th>${leader ? '<th></th>' : ''}
          </tr></thead>
          <tbody>
            ${rows.map(({ p, m, s }) => `<tr>
              <td class="muted">${rank[p.id] <= 3 && (s.score || 0) > 0 ? ['🥇', '🥈', '🥉'][rank[p.id] - 1] : rank[p.id]}</td>
              <td><a class="player-cell" href="#/perfil/${esc(p.id)}">${avatarHtml(p)}<span>${esc(p.display_name)}</span></a></td>
              <td>${m ? `<span class="cls" style="--cls:${classColor(m.class)}">${esc(fullName(m))}</span> <span class="muted small">${esc(m.class)}</span>` : '<span class="muted">—</span>'}</td>
              <td>${m ? `${ROLES[m.role].icon} ${ROLES[m.role].label}` : '<span class="muted">—</span>'}</td>
              <td class="num"><b class="${(s.score || 0) < 0 ? 'neg' : 'gold'}">${esc(s.score ?? 0)}</b></td>
              ${dkpOn() ? `<td class="num">${esc(s.dkp ?? s.score ?? 0)}</td>` : ''}
              <td class="num">${s.asistencia_pct == null ? '<span class="muted">—</span>' : esc(s.asistencia_pct) + '%'}</td>
              <td class="num">${s.fiab == null ? '<span class="muted">—</span>' : `<span class="fiab-pill ${fiabClass(s.fiab)}" title="Cumplió lo que dijo en ${s.fiab}% de ${s.fiabTot} raids">${esc(s.fiab)}%</span>`}</td>
              <td class="num">${esc(s.presente ?? 0)}</td><td class="num">${esc(s.tarde ?? 0)}</td>
              <td class="num">${esc(s.falta ?? 0)}</td><td class="num">${esc(s.justificado ?? 0)}</td>
              ${leader ? `<td class="c">${hasWa.has(p.id) ? '<span class="req-yes" title="WhatsApp habilitado">✓</span>' : '<span class="muted" title="Sin WhatsApp">—</span>'}</td>` : ''}
              <td>${admin && p.id !== S.uid
                ? `<select class="role-sel" data-user="${esc(p.id)}" aria-label="Permiso de ${esc(p.display_name)}">${Object.entries(USER_ROLES).map(([k, l]) =>
                    `<option value="${k}" ${p.role === k ? 'selected' : ''}>${l}</option>`).join('')}</select>`
                : roleBadge(p.role)}</td>
              ${leader ? `<td><button class="btn small" data-action="adjust" data-user="${esc(p.id)}" title="Ajustar puntaje">± Puntos</button></td>` : ''}
            </tr>`).join('')}
          </tbody>
        </table></div>
        <p class="muted small" style="margin-top:12px">
          Puntaje: ✅ Presente +10 · ⏰ Tarde +5 · 📝 Justificado 0 · ❌ Falta −10 · más los ajustes del líder.
          % de asistencia = (presente + tarde) ÷ (presente + tarde + falta); los justificados no cuentan.
          ${admin ? '<br>Como admin puedes cambiar el permiso de cada jugador (no el tuyo).' : ''}
        </p>
      </div>`;
  }

  // =================================================================
  //  FORMULARIOS (ventana modal)
  // =================================================================
  const modal = $('#modal');
  const modalForm = $('#modalForm');
  let onModalSubmit = null;

  function openModal(html, onSubmit) {
    modalForm.innerHTML = html + `<div class="form-error" id="formError"></div>`;
    onModalSubmit = onSubmit;
    if (!modal.open) modal.showModal();
    const first = modalForm.querySelector('input, select');
    if (first) first.focus();
  }
  function closeModal() { modal.close(); onModalSubmit = null; }

  modalForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!onModalSubmit) return;
    const btn = modalForm.querySelector('[type=submit]');
    if (btn) btn.disabled = true;
    try {
      const ok = await onModalSubmit(new FormData(modalForm));
      if (ok !== false) closeModal();
    } catch (err) {
      console.error(err);
      $('#formError').textContent = errMsg(err);
    } finally {
      if (btn) btn.disabled = false;
    }
  });
  modal.addEventListener('click', (e) => { if (e.target === modal) closeModal(); });

  // ---------- Formulario de personaje ----------
  function specOptions(cls, selected) {
    const specs = (CLASSES[cls] && CLASSES[cls].specs) || {};
    return Object.keys(specs).map((s) => `<option ${s === selected ? 'selected' : ''}>${esc(s)}</option>`).join('');
  }
  function profOptions(selected) {
    return `<option value="">— Ninguna —</option>` +
      PROFESSIONS.map((p) => `<option ${p === selected ? 'selected' : ''}>${esc(p)}</option>`).join('');
  }

  // Convierte lo que responde el Armory a un personaje con nuestras clases, especializaciones y profesiones
  const SECONDARY_PROFS = ['Cocina', 'Primeros auxilios', 'Pesca'];
  function armoryToChar(a) {
    const cls = matchOption(a.class, Object.keys(CLASSES));
    if (!cls) return null;
    const spec = matchOption(a.spec, Object.keys(CLASSES[cls].specs));
    const profs = [...new Set((a.professions || []).map((p) => matchOption(p, PROFESSIONS)).filter(Boolean))];
    profs.sort((x, y) => SECONDARY_PROFS.includes(x) - SECONDARY_PROFS.includes(y));
    return {
      name: a.name, surname: a.surname, class: cls, spec, role: spec ? CLASSES[cls].specs[spec] : null,
      level: a.level || null, item_level: a.item_level || null, professions: profs,
      race: a.race || null, guild: a.guild || null, demo: !!a.demo,
    };
  }

  // Tarjeta de vista previa (solo lectura) con los datos del Armory
  function charPreview(c) {
    const role = c.role ? ROLES[c.role] : null;
    return `
      <div class="char-preview" style="--cls:${classColor(c.class)}">
        <div class="cp-head">
          <div class="cp-crest">${esc(c.class.charAt(0))}</div>
          <div>
            <div class="cp-name">${esc(c.name)} <span class="char-surname">${esc(c.surname || '')}</span></div>
            ${c.guild ? `<div class="muted small">&lt;${esc(c.guild)}&gt;</div>` : ''}
          </div>
          <div class="cp-level"><span>${esc(c.level ?? '—')}</span><small>Nivel</small></div>
        </div>
        <div class="cp-grid">
          <div><small>Clase</small><b class="cls">${esc(c.class)}</b></div>
          <div><small>Raza</small><b>${esc(c.race || '—')}</b></div>
          <div><small>Especialización</small><b>${esc(c.spec || '—')}</b></div>
          <div><small>Rol</small><b>${role ? `${role.icon} ${role.label}` : '—'}</b></div>
          <div><small>Nivel de objeto</small><b>${esc(c.item_level ?? '—')}</b></div>
          <div class="cp-full"><small>Profesiones</small>
            <div class="chips">${c.professions && c.professions.length
              ? c.professions.map((p) => `<span class="chip">${esc(p)}</span>`).join('') : '<span class="muted">Ninguna</span>'}</div></div>
        </div>
        <div class="cp-foot">🔒 Datos del Armory de Blizzard${c.armory_synced_at ? ' · actualizado el ' + esc(new Date(c.armory_synced_at).toLocaleDateString('es-CL')) : ''}${c.demo ? ' (ejemplo del modo demo)' : ''}</div>
      </div>`;
  }

  // ---------- Formulario de personaje: buscar → vista previa → guardar (o a mano) ----------
  async function openCharForm(id) {
    let c = null;
    if (id) {
      const mine = await api.listCharacters(S.uid);
      c = mine.find((x) => x.id === id);
      if (!c) return toast('Personaje no encontrado', 'error');
    }
    let mode = !c ? 'search' : (c.armory_synced_at ? 'preview' : 'manual');
    let armory = c && c.armory_synced_at ? { ...c } : null;
    let draft = c ? { ...c } : { name: '', surname: '', class: 'Guerrero', spec: 'Armas', role: 'dps', level: 60, item_level: '', professions: [] };

    const setError = (t) => { const e = $('#formError'); if (e) e.textContent = t || ''; };

    function body() {
      if (mode === 'search') return `
        <p class="muted" style="margin-top:0">Busca tu personaje de WoW Forever por su nombre y apellido.</p>
        <div class="form-grid">
          <div class="field"><label for="f-name">Nombre</label>
            <input id="f-name" name="name" maxlength="24" required autocomplete="off" value="${esc(draft.name)}"></div>
          <div class="field"><label for="f-surname">Apellido</label>
            <input id="f-surname" name="surname" maxlength="24" required autocomplete="off" value="${esc(draft.surname || '')}"></div>
        </div>
        <div class="modal-actions" style="justify-content:space-between">
          <a href="#" class="small" data-mode="manual">¿No aparece? Ingrésalo a mano</a>
          <span style="display:flex;gap:8px">
            <button type="button" class="btn" data-action="close-modal">Cancelar</button>
            <button type="submit" class="btn primary" id="searchBtn">🔍 Buscar</button>
          </span>
        </div>`;

      if (mode === 'preview') return `
        ${charPreview(armory)}
        ${!armory.spec ? `<div class="field" style="margin-top:12px"><label for="f-spec">Especialización (el Armory no la informó)</label>
          <select id="f-spec" name="spec">${specOptions(armory.class)}</select></div>` : ''}
        <div class="modal-actions" style="justify-content:space-between">
          <button type="button" class="btn small" data-mode="${c ? 'refresh' : 'search'}">${c ? '🔄 Actualizar desde el Armory' : '‹ Buscar otro'}</button>
          <span style="display:flex;gap:8px">
            <button type="button" class="btn" data-action="close-modal">Cancelar</button>
            <button type="submit" class="btn primary">${c ? 'Guardar' : 'Agregar personaje'}</button>
          </span>
        </div>`;

      // Manual
      const profs = draft.professions || [];
      return `
        <div class="form-grid">
          <div class="field"><label for="f-name">Nombre</label>
            <input id="f-name" name="name" maxlength="24" required value="${esc(draft.name)}"></div>
          <div class="field"><label for="f-surname">Apellido</label>
            <input id="f-surname" name="surname" maxlength="24" placeholder="Opcional" value="${esc(draft.surname || '')}"></div>
          <div class="field"><label for="f-class">Clase</label>
            <select id="f-class" name="class">${Object.keys(CLASSES).map((k) =>
              `<option ${k === draft.class ? 'selected' : ''}>${esc(k)}</option>`).join('')}</select></div>
          <div class="field"><label for="f-spec">Especialización</label>
            <select id="f-spec" name="spec">${specOptions(draft.class, draft.spec)}</select></div>
          <div class="field"><label for="f-role">Rol</label>
            <select id="f-role" name="role">${Object.entries(ROLES).map(([k, r]) =>
              `<option value="${k}" ${k === draft.role ? 'selected' : ''}>${r.icon} ${r.label}</option>`).join('')}</select></div>
          <div class="field"><label for="f-level">Nivel</label>
            <input id="f-level" name="level" type="number" min="1" max="100" required value="${esc(draft.level)}"></div>
          <div class="field"><label for="f-ilvl">Nivel de objeto</label>
            <input id="f-ilvl" name="item_level" type="number" min="0" max="999" value="${esc(draft.item_level ?? '')}" placeholder="Opcional"></div>
          <div class="field"><label for="f-p1">Profesión 1</label>
            <select id="f-p1" name="prof1">${profOptions(profs[0])}</select></div>
          <div class="field"><label for="f-p2">Profesión 2</label>
            <select id="f-p2" name="prof2">${profOptions(profs[1])}</select></div>
        </div>
        <div class="modal-actions" style="justify-content:space-between">
          ${c ? '<span></span>' : `<a href="#" class="small" data-mode="search">🔍 Mejor buscarlo en el Armory</a>`}
          <span style="display:flex;gap:8px">
            <button type="button" class="btn" data-action="close-modal">Cancelar</button>
            <button type="submit" class="btn primary">Guardar</button>
          </span>
        </div>`;
    }

    function render() {
      const title = c ? 'Editar personaje' : (mode === 'manual' ? 'Nuevo personaje (a mano)' : 'Nuevo personaje');
      modalForm.innerHTML = `<h2>${title}</h2>${body()}<div class="form-error" id="formError"></div>`;
      if (mode === 'manual') {
        const clsSel = $('#f-class'), specSel = $('#f-spec'), roleSel = $('#f-role');
        const syncRole = () => { const r = CLASSES[clsSel.value].specs[specSel.value]; if (r) roleSel.value = r; };
        clsSel.addEventListener('change', () => { specSel.innerHTML = specOptions(clsSel.value); syncRole(); });
        specSel.addEventListener('change', syncRole);
      }
      const first = modalForm.querySelector('input, select');
      if (first && mode !== 'preview') first.focus();
    }

    async function lookup(name, surname) {
      setError('');
      const btn = modalForm.querySelector('#searchBtn, [data-mode=refresh]');
      if (btn) { btn.disabled = true; btn.textContent = 'Buscando…'; }
      try {
        const a = await api.lookupArmory(name, surname);
        const parsed = armoryToChar(a);
        if (!parsed) {
          draft = { ...draft, name: a.name || name, surname: a.surname || surname };
          mode = 'manual'; render();
          setError(`Encontré el personaje, pero no reconozco su clase (“${a.class || '?'}”). Complétalo a mano.`);
          return;
        }
        armory = parsed;
        mode = 'preview'; render();
      } catch (err) {
        if (btn) { btn.disabled = false; btn.textContent = c ? '🔄 Actualizar desde el Armory' : '🔍 Buscar'; }
        setError('⚠️ ' + errMsg(err));
      }
    }

    // Enlaces para cambiar de modo dentro de la ventana
    modalForm.onclick = (e) => {
      const m = e.target.closest('[data-mode]');
      if (!m) return;
      e.preventDefault();
      if (m.dataset.mode === 'refresh') return lookup(armory.name, armory.surname);
      const n = $('#f-name'), s = $('#f-surname');
      if (n) draft.name = n.value.trim();
      if (s) draft.surname = s.value.trim();
      mode = m.dataset.mode;
      render();
    };

    openModal('', async (fd) => {
      if (mode === 'search') {
        const name = String(fd.get('name') || '').trim(), surname = String(fd.get('surname') || '').trim();
        if (!name || !surname) { setError('Escribe el nombre y el apellido.'); return false; }
        draft.name = name; draft.surname = surname;
        await lookup(name, surname);
        return false; // la ventana sigue abierta mostrando la vista previa
      }

      let data;
      if (mode === 'preview') {
        const spec = armory.spec || fd.get('spec');
        data = {
          name: armory.name, surname: armory.surname || null, class: armory.class, spec,
          role: armory.role || CLASSES[armory.class].specs[spec] || 'dps',
          level: armory.level || 60, item_level: armory.item_level || null, professions: armory.professions || [],
          race: armory.race || null, guild: armory.guild || null, armory_synced_at: new Date().toISOString(),
        };
      } else {
        const name = String(fd.get('name') || '').trim();
        const level = parseInt(fd.get('level'), 10);
        const ilvl = String(fd.get('item_level') || '').trim();
        if (!name) { setError('Escribe el nombre del personaje.'); return false; }
        if (!(level >= 1 && level <= 100)) { setError('El nivel debe estar entre 1 y 100.'); return false; }
        data = {
          name, surname: String(fd.get('surname') || '').trim() || null, class: fd.get('class'), spec: fd.get('spec'),
          role: fd.get('role'), level, item_level: ilvl ? parseInt(ilvl, 10) : null,
          professions: [...new Set([fd.get('prof1'), fd.get('prof2')].filter(Boolean))],
        };
      }
      if (c) {
        data.id = c.id;
      } else {
        const mine = await api.listCharacters(S.uid);
        data.is_main = mine.length === 0; // el primero queda como principal
      }
      await api.saveCharacter(data);
      toast(c ? 'Personaje actualizado' : 'Personaje agregado', 'ok');
      route();
    });
    render();
  }


  // ---------- Formulario de raid (solo líder) ----------
  async function openRaidForm(id, dateStr) {
    const cores = await api.listCores();
    let r = { title: '', instance: '', core_id: null, starts_at: null, duration_min: 180, notes: '' };
    if (id) {
      r = await api.getRaid(id);
      if (!r) return toast('Raid no encontrada', 'error');
    }
    const d = r.starts_at ? new Date(r.starts_at) : null;
    const dateVal = d ? ymd(d) : (dateStr || ymd(new Date()));
    const timeVal = d ? hm(d) : '21:00';
    const durations = [60, 90, 120, 150, 180, 210, 240];
    if (!durations.includes(r.duration_min)) durations.push(r.duration_min);
    openModal(`
      <h2>${id ? 'Editar raid' : 'Programar raid'}</h2>
      <div class="form-grid">
        <div class="field full"><label for="r-title">Título</label>
          <input id="r-title" name="title" maxlength="60" required placeholder="Ej: Onyxia semanal" value="${esc(r.title)}"></div>
        <div class="field full"><label for="r-inst">Instancia</label>
          <input id="r-inst" name="instance" maxlength="60" list="instances" placeholder="Elige o escribe" value="${esc(r.instance || '')}">
          <datalist id="instances">${INSTANCES.map((i) => `<option value="${esc(i)}">`).join('')}</datalist></div>
        <div class="field"><label for="r-date">Fecha</label>
          <input id="r-date" name="date" type="date" required value="${dateVal}"></div>
        <div class="field"><label for="r-time">Hora</label>
          <input id="r-time" name="time" type="time" required value="${timeVal}"></div>
        <div class="field"><label for="r-dur">Duración</label>
          <select id="r-dur" name="duration_min">${durations.sort((a, b) => a - b).map((n) =>
            `<option value="${n}" ${n === r.duration_min ? 'selected' : ''}>${fmtDuration(n)}</option>`).join('')}</select></div>
        <div class="field"><label for="r-core">Core</label>
          <select id="r-core" name="core_id"><option value="">Abierta a todos</option>
            ${cores.map((c) => `<option value="${esc(c.id)}" data-inst="${esc(c.instance || '')}" ${c.id === r.core_id ? 'selected' : ''}>${esc(c.name)} (${c.size}${c.instance ? ' · ' + esc(c.instance) : ''})</option>`).join('')}
          </select></div>
        <div class="field full"><label for="r-notes">Notas (opcional)</label>
          <textarea id="r-notes" name="notes" rows="3" maxlength="500" placeholder="Consumibles, punto de encuentro, etc.">${esc(r.notes || '')}</textarea></div>
        ${id ? '' : `<div class="field"><label for="r-repeat">Repetir</label>
          <select id="r-repeat" name="repeat">
            <option value="1">No repetir</option>
            ${[2, 3, 4, 6, 8, 12].map((n) => `<option value="${n}">Cada semana, ${n} veces</option>`).join('')}
          </select></div>
        <div class="field"><label>&nbsp;</label><span class="muted small" id="r-repeat-info" style="padding-top:8px"></span></div>`}
      </div>
      <div class="modal-actions">
        <button type="button" class="btn" data-action="close-modal">Cancelar</button>
        <button type="submit" class="btn primary">${id ? 'Guardar' : 'Programar'}</button>
      </div>`,
    async (fd) => {
      const title = String(fd.get('title') || '').trim();
      const date = fd.get('date'), time = fd.get('time');
      if (!title) { $('#formError').textContent = 'Escribe un título para la raid.'; return false; }
      if (!date || !time) { $('#formError').textContent = 'Elige la fecha y la hora.'; return false; }
      const starts = new Date(`${date}T${time}`);
      if (isNaN(starts)) { $('#formError').textContent = 'La fecha o la hora no son válidas.'; return false; }
      const data = {
        title,
        instance: String(fd.get('instance') || '').trim() || null,
        starts_at: starts.toISOString(),
        duration_min: parseInt(fd.get('duration_min'), 10) || 180,
        core_id: fd.get('core_id') || null,
        notes: String(fd.get('notes') || '').trim() || null,
      };
      if (id) data.id = id;
      const savedId = await api.saveRaid(data);
      // Raids recurrentes: copias cada 7 días (misma hora local)
      const times = id ? 1 : parseInt(fd.get('repeat') || '1', 10);
      for (let i = 1; i < times; i++) {
        const d = new Date(starts);
        d.setDate(d.getDate() + 7 * i);
        await api.saveRaid({ ...data, starts_at: d.toISOString() });
      }
      toast(id ? 'Raid actualizada' : times > 1 ? `Se programaron ${times} raids (una por semana)` : 'Raid programada', 'ok');
      if (location.hash === '#/raid/' + savedId) route(); else location.hash = '#/raid/' + savedId;
      if (!id) setTimeout(() => offerDiscord('💬 ¿Avisar en Discord?', discordNewRaidText(data, savedId, times)), 500);
    });
    // Al elegir una raid de Forever se sugiere su core (si hay uno de esa raid)
    const instIn = $('#r-inst'), coreSel = $('#r-core');
    instIn.addEventListener('change', () => {
      const raid = raidByName(instIn.value);
      if (!raid) return;
      const cur = coreSel.selectedOptions[0];
      if (cur && cur.value && raidByName(cur.dataset.inst) === raid) return; // ya tiene un core de esa raid
      const match = [...coreSel.options].find((o) => o.value && raidByName(o.dataset.inst) === raid);
      coreSel.value = match ? match.value : '';
      if (!$('#r-title').value) $('#r-title').value = raid.name;
    });

    // Muestra las fechas que se van a crear
    const rep = $('#r-repeat');
    if (rep) {
      const info = () => {
        const n = parseInt(rep.value, 10), base = new Date(`${$('#r-date').value}T${$('#r-time').value || '00:00'}`);
        if (n < 2 || isNaN(base)) { $('#r-repeat-info').textContent = ''; return; }
        const last = new Date(base); last.setDate(last.getDate() + 7 * (n - 1));
        $('#r-repeat-info').textContent = `${n} raids: cada ${base.toLocaleDateString('es-CL', { weekday: 'long' })}, hasta el ${last.toLocaleDateString('es-CL', { day: 'numeric', month: 'long' })}.`;
      };
      ['change', 'input'].forEach((ev) => { rep.addEventListener(ev, info); $('#r-date').addEventListener(ev, info); });
    }
  }

  function openNameForm() {
    openModal(`
      <h2>Cambiar nombre</h2>
      <div class="field"><label for="f-dn">Nombre que verá el clan</label>
        <input id="f-dn" name="display_name" maxlength="32" required value="${esc(S.me.display_name)}"></div>
      <div class="modal-actions">
        <button type="button" class="btn" data-action="close-modal">Cancelar</button>
        <button type="submit" class="btn primary">Guardar</button>
      </div>`,
    async (fd) => {
      const display_name = String(fd.get('display_name') || '').trim();
      if (!display_name) { $('#formError').textContent = 'El nombre no puede quedar vacío.'; return false; }
      await api.updateProfile(S.uid, { display_name });
      S.me.display_name = display_name;
      renderUserBox();
      toast('Nombre actualizado', 'ok');
      route();
    });
  }

  // =================================================================
  //  CLICS (todos los botones con data-action)
  // =================================================================
  document.addEventListener('click', async (e) => {
    const el = e.target.closest('[data-action]');
    if (!el) return;
    const action = el.dataset.action;
    const id = el.dataset.id;
    try {
      switch (action) {
        case 'login':
          el.disabled = true;
          await api.signIn();
          break;
        case 'demo-login':
          await api.demoLogin(id);
          location.hash = '#/inicio';
          await boot();
          break;
        case 'demo-reset':
          if (await askConfirm('Se borrarán todos los datos de ejemplo y se empezará de nuevo.', { title: '¿Reiniciar el demo?', ok: 'Reiniciar', danger: true })) { await api.demoReset(); renderLogin(); toast('Datos de ejemplo reiniciados', 'ok'); }
          break;
        case 'logout':
          await api.signOut();
          S.uid = null; S.me = null;
          location.hash = '';
          renderLogin();
          break;
        case 'new-char':   await openCharForm(null); break;
        case 'edit-char':  await openCharForm(id); break;
        case 'edit-req':   await openReqForm(id); break;
        case 'edit-name':  openNameForm(); break;
        case 'close-modal': closeModal(); break;
        case 'wa':         openWhatsApp(el.dataset.kind); break;
        case 'install':    await installApp(); break;
        case 'confirm-req': await openConfirmRequest(id); break;
        // ----- Listas BiS -----
        case 'bis-wh': {
          const slot = el.dataset.slot;
          const input = document.querySelector(`.bis-link[data-slot="${slot}"]`);
          const msg = $('#bis-msg');
          const parsed = parseItemInput(input.value);
          if (!parsed) { msg.textContent = '⚠️ No reconozco el ítem. Pega un link de Wowhead (con “item=”) o su número.'; input.focus(); return; }
          el.disabled = true;
          try {
            msg.textContent = 'Buscando el ítem…';
            let it = null;
            try { it = await api.lookupItem(parsed.id); } catch (_) { it = null; }
            const def = BIS_SLOTS.find((x) => x.id === slot);
            if (it && it.inventory_type && !def.inv.includes(it.inventory_type)) {
              msg.textContent = `⚠️ ${it.name} es para “${INV_LABEL[it.inventory_type] || it.inventory_type}”, no para ${def.label}.`;
              return;
            }
            const name = (it && it.name) || parsed.slugName;
            if (!name) { msg.textContent = `⚠️ No encontré el ítem ${parsed.id}. Copia el link completo de Wowhead (incluye el nombre).`; return; }
            const [chars, items] = await Promise.all([api.listCharacters(), api.listBis(bisUI.charId)]);
            const c = chars.find((x) => x.id === bisUI.charId);
            await saveBisPick(c, items, slot, { item_id: parsed.id, item_name: name, item_quality: (it && it.quality) || null, item_icon: (it && it.icon) || null, source: 'wowhead', item_source: null });
            toast(`${def.label}: ${name}`, 'ok');
            pendingRefresh = false;
            route();
          } catch (err) { msg.textContent = '⚠️ ' + errMsg(err); } finally { el.disabled = false; }
          break;
        }
        case 'bis-del':
          await api.deleteBisItem(bisUI.charId, el.dataset.slot);
          route();
          break;
        case 'cal-token': case 'cal-copy': case 'cal-reset': await calendarAction(action); break;
        case 'app-tab': case 'app-copy': case 'app-comment': case 'app-uncomment': case 'app-decide': case 'app-del':
          await appAction(action, el); break;
        case 'bank-tab': case 'bank-new': case 'bank-edit': case 'bank-del': case 'bank-qty': case 'bank-gold':
        case 'bank-ask': case 'bank-cancel': case 'bank-req': case 'bank-deliver':
          await bankAction(action, el); break;
        case 'push-on': await pushOn(el); break;
        case 'push-off': await pushOff(); break;
        case 'push-test': await pushTest(el); break;
        case 'boss-kill': {
          const on = el.getAttribute('aria-pressed') !== 'true';
          el.disabled = true;
          try {
            await api.setBossKill(el.dataset.id, el.dataset.inst, el.dataset.boss, on);
            if (on) toast(`☠️ ${el.dataset.boss} derrotado`, 'ok');
            pendingRefresh = false;
            route();
          } catch (err) { toast(errMsg(err), 'error'); el.disabled = false; }
          break;
        }
        case 'save-bosses': {
          const all = {};
          document.querySelectorAll('.boss-ta').forEach((ta) => {
            const list = [...new Set(ta.value.split('\n').map((x) => x.trim()).filter(Boolean))].slice(0, 30);
            if (list.length) all[ta.dataset.raid] = list;
          });
          await api.saveSetting('bosses', JSON.stringify(all));
          await loadSettings();
          toast('Jefes guardados.', 'ok');
          route();
          break;
        }
        case 'bis-pick':
          openItemPicker(el);
          break;
        case 'item-lang':
          setItemLang(el.dataset.lang);
          break;
        case 'bis-source': {
          if (el.dataset.src === bisUI.source) return;
          const chars = await api.listCharacters();
          const c = chars.find((x) => x.id === bisUI.charId);
          Object.assign(bisUI, { source: el.dataset.src, list: null, error: '', phase: '', ivImport: null });
          bisUI.spec = specDefault({ ...c, spec: specLabel(c, bisSource(c), bisSpecOf(c)) || c.spec }, bisUI.source);
          try { await api.setBisSpec(c.id, bisUI.spec, bisUI.source); } catch (_) { /* no es grave */ }
          route();
          break;
        }
        case 'iv-cancel':
          bisUI.ivImport = null;
          route();
          break;
        case 'iv-apply': {
          const imp = bisUI.ivImport;
          if (!imp) return;
          const all = el.dataset.all === '1';
          if (all && !(await askConfirm('Se cambiarán tus ranuras por lo que pegaste de Icy Veins. Las ranuras que no aparecieron quedan vacías.',
            { title: '🔄 ¿Usar la lista de Icy Veins?', ok: 'Reemplazar' }))) return;
          const chars = await api.listCharacters();
          const c = chars.find((x) => x.id === bisUI.charId);
          let items = await api.listBis(bisUI.charId);
          el.disabled = true;
          let n = 0;
          for (const sl of BIS_SLOTS) {
            const it = imp.slots[sl.id];
            const has = items.some((x) => x.slot === sl.id);
            if (!all && has) continue;
            if (!it) { if (all && has) await api.deleteBisItem(c.id, sl.id); continue; }
            await api.saveBisItem({ character_id: c.id, slot: sl.id, item_id: it.id, item_name: it.name, item_quality: it.quality || null,
              item_icon: it.icon || null, source: 'icyveins', item_source: null });
            n++;
          }
          bisUI.ivImport = null;
          toast(n ? `Se ${all ? 'pusieron' : 'completaron'} ${n} ranuras con la lista de Icy Veins. Revísalas antes de confirmar.` : 'No había ranuras vacías que rellenar.', 'ok');
          pendingRefresh = false;
          route();
          break;
        }
        case 'bis-fill': {
          const phase = ((bisUI.list && bisUI.list.phases) || []).find((x) => x.key === bisUI.phase);
          if (!phase) return;
          const all = el.dataset.all === '1';
          const srcLabel = BIS_SOURCES[bisUI.source].label;
          if (all && !(await askConfirm(`Se cambiarán todas tus ranuras por los BiS de ${srcLabel}. Las piezas que elegiste a mano se reemplazan.`,
            { title: `🔄 ¿Usar toda la lista de ${srcLabel}?`, ok: 'Reemplazar' }))) return;
          let items = await api.listBis(bisUI.charId);
          const chars = await api.listCharacters();
          const c = chars.find((x) => x.id === bisUI.charId);
          if (all) items = [];
          // Si el arma principal es de dos manos, la mano secundaria queda vacía
          const isTwoHand = (id) => (phase.slots.main || []).some((o) => o.id === id && (o.th || o.slot === 'two-hand'));
          let n = 0;
          for (const sl of BIS_SLOTS) {
            if (items.some((x) => x.slot === sl.id)) continue;
            const opts = phase.slots[sl.id] || [];
            if (sl.id === 'off') {
              const main = items.find((x) => x.slot === 'main');
              if (main && isTwoHand(main.item_id)) { if (all) await api.deleteBisItem(c.id, 'off'); continue; }
            }
            const pair = { finger2: 'finger1', trinket2: 'trinket1', off: 'main' }[sl.id];
            const taken = pair ? (items.find((x) => x.slot === pair) || {}).item_id : null;
            const it = opts.find((o) => o.bis && o.id !== taken) || opts.find((o) => o.id !== taken);
            if (!it) { if (all) await api.deleteBisItem(c.id, sl.id); continue; }
            const row = { character_id: c.id, slot: sl.id, item_id: it.id, item_name: it.name, item_quality: it.quality, item_icon: it.icon || null, source: bisUI.source, item_source: it.source || it.sourceType || null };
            await api.saveBisItem(row);
            items.push(row);
            n++;
          }
          toast(n ? `Se ${all ? 'pusieron' : 'completaron'} ${n} ranuras con los BiS de ${srcLabel}. Revísalas antes de confirmar.` : 'No había ranuras vacías que rellenar.', 'ok');
          route();
          break;
        }
        case 'bis-lock': {
          const ok = await askConfirm('Una vez confirmada no podrás cambiarla. Solo un admin podrá editarla o desbloquearla.\n\nRevisa bien cada pieza antes de confirmar.',
            { title: '✅ ¿Confirmar la lista BiS?', ok: 'Confirmar' });
          if (!ok) return;
          await api.setBisLock(id, true);
          toast('Lista BiS confirmada 🔒', 'ok');
          route();
          break;
        }
        case 'bis-unlock':
          if (!(await askConfirm('El dueño podrá volver a cambiar su lista hasta que la confirme de nuevo.', { title: '🔓 ¿Desbloquear la lista BiS?', ok: 'Desbloquear' }))) return;
          await api.setBisLock(id, false);
          toast('Lista desbloqueada', 'ok');
          route();
          break;
        case 'bis-export-all': {
          const [chars, members] = await Promise.all([api.listCharacters(), api.listAllCoreMembers()]);
          const ids = bisAllUI.core ? members.filter((m) => m.core_id === bisAllUI.core).map((m) => m.character_id) : chars.map((c) => c.id);
          await openBisExport(bisAllUI.core ? 'Core seleccionado' : 'Todo el clan', ids);
          break;
        }
        case 'bis-export-raid': {
          const raid = await api.getRaid(id);
          const [sg, chars] = await Promise.all([api.listSignups(id), api.listCharacters()]);
          const core = raid.core_id ? await api.getCore(raid.core_id) : null;
          const cBy = byId(chars), main = {};
          chars.forEach((c) => { if (c.is_main) main[c.user_id] = c; });
          const { going, waiting } = splitGoing(sg, raidSize(raid, core));
          const ids = [...going, ...waiting].map((s) => (cBy[s.character_id] || main[s.user_id] || {}).id).filter(Boolean);
          await openBisExport(`${raid.title} (inscritos)`, ids);
          break;
        }
        case 'ics': { const raid = await api.getRaid(id); if (raid) downloadIcs(raid); break; }
        case 'save-av': {
          const slots = [...document.querySelectorAll('#disponibilidad input[name=av]:checked')].map((x) => x.value);
          await api.saveAvailability(slots, $('#av-note').value.trim() || null);
          toast(slots.length ? 'Disponibilidad guardada' : 'Disponibilidad guardada (sin horarios marcados)', 'ok');
          pendingRefresh = false;
          route();
          break;
        }
        case 'toggle-auto': {
          const on = S.settings.auto_discord === 'false';
          await api.saveSetting('auto_discord', on ? 'true' : 'false');
          await loadSettings();
          toast(on ? 'Avisos automáticos activados' : 'Avisos automáticos desactivados', 'ok');
          route();
          break;
        }
        case 'armory-sync': {
          el.disabled = true;
          const old = el.textContent;
          el.textContent = '🔄 Actualizando…';
          try {
            const r = await api.syncArmory();
            toast(r.checked === 0 ? 'Los niveles ya estaban al día (se actualizan solos cada 6 horas).'
              : `Armory: ${r.checked} personajes revisados, ${r.updated} con cambios${r.failed ? `, ${r.failed} no encontrados` : ''}.`, 'ok');
            route();
          } finally { el.disabled = false; el.textContent = old; }
          break;
        }
        case 'save-wa': {
          const res = parsePhone($('#my-wa').value);
          if (res.error) { $('#wa-msg').textContent = '⚠️ ' + res.error; return; }
          await api.saveContact(res.digits);
          toast(res.digits ? 'WhatsApp guardado' : 'WhatsApp quitado', 'ok');
          pendingRefresh = false;
          route();
          break;
        }
        case 'del-wa':
          await api.saveContact(null);
          toast('WhatsApp quitado', 'ok');
          route();
          break;
        // ----- Botín -----
        case 'loot-add':    await openLootForm({ raidId: el.dataset.raid || null }); break;
        case 'loot-edit':   await openLootForm({ id }); break;
        case 'loot-import': await openGargulImport(el.dataset.raid); break;
        case 'loot-del':
          if (!(await askConfirm(dkpOn() ? 'Se borrará el registro y el jugador recupera los DKP que gastó.' : 'Se borrará este registro del historial.',
            { title: '¿Borrar este ítem entregado?', ok: 'Borrar', danger: true }))) return;
          await api.deleteLoot(id);
          toast('Registro borrado', 'ok');
          route();
          break;
        case 'csv-loot': {
          const [loot, chars, profiles, raids] = await Promise.all([api.listLoot(), api.listCharacters(), api.listProfiles(),
            api.listRaids('2000-01-01T00:00:00Z', '2100-01-01T00:00:00Z')]);
          const cBy = byId(chars), pBy = byId(profiles), rBy = byId(raids);
          const rows = loot.map((x) => { const d = new Date(x.awarded_at), c = cBy[x.character_id], r = rBy[x.raid_id];
            return [ymd(d), x.item_id, x.item_name, c ? fullName(c) : x.winner, c ? c.class : '', (pBy[x.user_id] || {}).display_name || '',
              r ? r.title : '', x.offspec ? 'Sí' : 'No', x.cost || 0, x.source === 'gargul' ? 'Gargul' : 'Manual']; });
          downloadCsv(`botin-${fileDate()}.csv`, ['Fecha', 'ItemId', 'Ítem', 'Personaje', 'Clase', 'Jugador', 'Raid', 'Offspec', 'DKP', 'Origen'], rows);
          break;
        }
        case 'csv-dkp': {
          const [profiles, chars, stats] = await Promise.all([api.listProfiles(), api.listCharacters(), api.listStats()]);
          const main = {}; chars.forEach((c) => { if (c.is_main) main[c.user_id] = c; });
          const pBy = byId(profiles);
          const rows = stats.filter((s) => pBy[s.user_id]).sort((a, b) => (b.dkp || 0) - (a.dkp || 0))
            .map((s) => [pBy[s.user_id].display_name, main[s.user_id] ? fullName(main[s.user_id]) : '', s.score ?? 0, s.gastado ?? 0, s.dkp ?? 0, s.items ?? 0]);
          downloadCsv(`dkp-${fileDate()}.csv`, ['Jugador', 'Personaje', 'Ganado', 'Gastado', 'DKP', 'Ítems'], rows);
          break;
        }
        // ----- Ajustes (admin) -----
        case 'set-webhook': {
          const url = $('#set-wh').value.trim();
          if (url && !WEBHOOK_RE.test(url)) return toast('Esa no parece una URL de webhook de Discord. Debe empezar con https://discord.com/api/webhooks/', 'error');
          await api.saveSetting('discord_webhook', url || null);
          await loadSettings();
          toast(url ? 'Webhook guardado. Prueba enviar un mensaje.' : 'Webhook quitado', 'ok');
          route();
          break;
        }
        case 'test-webhook':
          el.disabled = true;
          try {
            await sendDiscord(`✅ El Raid Planner de *${CFG.CLAN_NAME || 'el clan'}* ya puede avisar en este canal.\n${SITE_URL()}`);
            toast('Mensaje de prueba enviado. Revisa el canal de Discord.', 'ok');
          } finally { el.disabled = false; }
          break;
        case 'del-webhook':
          if (!(await askConfirm('Los líderes ya no podrán enviar avisos a Discord desde aquí.', { title: '¿Quitar el webhook?', ok: 'Quitar', danger: true }))) return;
          await api.saveSetting('discord_webhook', null);
          await loadSettings();
          toast('Webhook quitado', 'ok');
          route();
          break;
        case 'toggle-bench': {
          const on = !fairBench();
          if (!(await askConfirm(on ? 'En las raids llenas entrará primero quien se quedó más veces en la banca. Puede cambiar quién está confirmado en las raids ya programadas.'
            : 'Las raids volverán al orden de llegada: entra primero quien se anotó antes.', { title: on ? '🪑 ¿Activar la rotación justa?' : '¿Desactivar la rotación justa?', ok: on ? 'Activar' : 'Desactivar' }))) return;
          await api.saveSetting('fair_bench', on ? 'true' : 'false');
          await loadSettings();
          toast(on ? 'Rotación justa activada' : 'Rotación justa desactivada', 'ok');
          route();
          break;
        }
        case 'toggle-dkp': {
          const on = !dkpOn();
          if (!(await askConfirm(on ? 'Se mostrarán los DKP en Botín, Jugadores y los perfiles, y podrás poner costo a los ítems.'
            : 'Se ocultan los DKP. Los costos ya registrados se guardan por si lo vuelves a activar.',
          { title: on ? '🪙 ¿Activar DKP?' : '¿Desactivar DKP?', ok: on ? 'Activar' : 'Desactivar' }))) return;
          await api.saveSetting('dkp_enabled', on ? 'true' : 'false');
          await loadSettings();
          toast(on ? 'DKP activado' : 'DKP desactivado', 'ok');
          route();
          break;
        }
        // ----- Reservas suaves -----
        case 'sr-add': {
          const msg = $('#sr-msg'), nameIn = $('#sr-name');
          const parsed = parseItemInput($('#sr-item').value);
          if (!parsed) { msg.textContent = '⚠️ No reconozco el ítem. Pega un link de Wowhead (con “item=”) o escribe su número.'; return; }
          let itemName = nameIn.hidden ? '' : nameIn.value.trim();
          let quality = null;
          el.disabled = true;
          try {
            if (!itemName) {
              msg.textContent = 'Buscando el ítem…';
              try { const it = await api.lookupItem(parsed.id); itemName = it.name; quality = it.quality; } catch (_) { itemName = parsed.slugName || ''; }
            }
            if (!itemName) {
              nameIn.hidden = false; nameIn.focus();
              msg.textContent = `No encontré el nombre del ítem ${parsed.id}. Escríbelo y presiona “Reservar” otra vez.`;
              return;
            }
            const [sg, myChars] = await Promise.all([api.listSignups(id), api.listCharacters(S.uid)]);
            const s = sg.find((x) => x.user_id === S.uid);
            const charId = (s && s.character_id) || ((myChars.find((c) => c.is_main) || myChars[0] || {}).id) || null;
            await api.addSoftReserve({ raid_id: id, character_id: charId, item_id: parsed.id, item_name: itemName, item_quality: quality });
            toast(`Reservado: ${itemName}`, 'ok');
            pendingRefresh = false;
            route();
          } catch (err) {
            const m = errMsg(err);
            msg.textContent = '⚠️ ' + (/duplicate|unique/i.test(m) ? 'Ya reservaste ese ítem.'
              : /permiso|row-level|policy/i.test(m) ? 'No te quedan reservas o el líder las cerró.' : m);
          } finally { el.disabled = false; }
          break;
        }
        case 'sr-del':
          await api.deleteSoftReserve(id);
          toast('Reserva quitada', 'ok');
          route();
          break;
        case 'sr-lock': {
          const raid = await api.getRaid(id);
          await api.saveRaid({ id, sr_locked: !raid.sr_locked });
          toast(raid.sr_locked ? 'Reservas abiertas' : 'Reservas cerradas: ya nadie puede cambiarlas', 'ok');
          route();
          break;
        }
        case 'sr-export': await openGargulExport(id); break;
        case 'sr-csv': {
          const [raid, res, chars, profiles] = await Promise.all([api.getRaid(id), api.listSoftReserves(id), api.listCharacters(), api.listProfiles()]);
          const cBy = byId(chars), pBy = byId(profiles), main = {};
          chars.forEach((c) => { if (c.is_main) main[c.user_id] = c; });
          const rows = res.map((x) => { const c = cBy[x.character_id] || main[x.user_id];
            return [x.item_id, x.item_name, c ? fullName(c) : '', c ? c.class : '', (pBy[x.user_id] || {}).display_name || '', ymd(new Date(x.created_at)) + ' ' + hm(new Date(x.created_at))]; });
          downloadCsv(`reservas-${ymd(new Date(raid.starts_at))}-${norm(raid.title).replace(/[^a-z0-9]+/g, '-')}.csv`,
            ['ItemId', 'Ítem', 'Personaje', 'Clase', 'Jugador', 'Fecha reserva'], rows);
          break;
        }
        case 'csv-ranking': {
          const [profiles, chars, stats] = await Promise.all([api.listProfiles(), api.listCharacters(), api.listStats()]);
          const main = {}; chars.forEach((c) => { if (c.is_main) main[c.user_id] = c; });
          const sBy = Object.fromEntries(stats.map((s) => [s.user_id, s]));
          const rows = profiles.map((p) => {
            const m = main[p.id], s = sBy[p.id] || {};
            return [p.display_name, m ? m.name : '', m ? m.surname || '' : '', m ? m.class : '', m ? m.spec || '' : '',
              m ? ROLES[m.role].label : '', USER_ROLES[p.role], s.score ?? 0, s.asistencia_pct ?? '',
              s.presente ?? 0, s.tarde ?? 0, s.falta ?? 0, s.justificado ?? 0, ...(dkpOn() ? [s.gastado ?? 0, s.dkp ?? 0] : [])];
          }).sort((a, b) => b[7] - a[7]);
          downloadCsv(`ranking-${fileDate()}.csv`, ['Jugador', 'Personaje', 'Apellido', 'Clase', 'Especialización', 'Rol',
            'Permiso', 'Puntaje', '% Asistencia', 'Presente', 'Tarde', 'Falta', 'Justificado', ...(dkpOn() ? ['DKP gastado', 'DKP'] : [])], rows);
          break;
        }
        case 'csv-attendance':
        case 'csv-raid': {
          const [all, profiles, chars] = await Promise.all([
            action === 'csv-raid' ? api.listAttendance(id) : api.listAllAttendance(), api.listProfiles(), api.listCharacters()]);
          const raid = action === 'csv-raid' ? await api.getRaid(id) : null;
          const pBy = byId(profiles), main = {};
          chars.forEach((c) => { if (c.is_main) main[c.user_id] = c; });
          const rows = all.map((a) => {
            const r = a.raid || raid || {}, d = r.starts_at ? new Date(r.starts_at) : null;
            return [d ? ymd(d) : '', d ? hm(d) : '', r.title || '', r.instance || '', (pBy[a.user_id] || {}).display_name || '',
              fullName(main[a.user_id]), ATT_STATUS[a.status].label, ATT_STATUS[a.status].pts];
          }).sort((x, y) => (y[0] + y[1]).localeCompare(x[0] + x[1]) || x[4].localeCompare(y[4]));
          const name = action === 'csv-raid' ? `asistencia-${(raid && ymd(new Date(raid.starts_at))) || ''}-${norm(raid ? raid.title : '').replace(/[^a-z0-9]+/g, '-')}.csv`
            : `asistencia-${fileDate()}.csv`;
          downloadCsv(name, ['Fecha', 'Hora', 'Raid', 'Instancia', 'Jugador', 'Personaje', 'Asistencia', 'Puntos'], rows);
          break;
        }
        case 'att-set':
          await api.setAttendance([{ raid_id: id, user_id: el.dataset.user, status: el.dataset.status }]);
          route();
          break;
        case 'att-clear':
          await api.clearAttendance(id, el.dataset.user);
          route();
          break;
        case 'att-fill': {
          const ok = await askConfirm('Solo se marcan los que aún no tienen marca: ✅ “Voy” → Presente · ❌ “No puedo” → Justificado · ⏳ miembros del core que no respondieron → Falta. Los “Tal vez” quedan sin marcar para que decidas tú.',
            { title: '🪄 ¿Rellenar desde inscripciones?', ok: 'Rellenar' });
          if (!ok) return;
          const raid = await api.getRaid(id);
          const [sg, att, chars] = await Promise.all([api.listSignups(id), api.listAttendance(id), api.listCharacters()]);
          const members = raid.core_id ? await api.listCoreMembers(raid.core_id) : [];
          const marked = new Set(att.map((a) => a.user_id));
          const rows = [];
          const rcore = raid.core_id ? await api.getCore(raid.core_id) : null;
          const waitingIds = new Set(splitGoing(sg, raidSize(raid, rcore)).waiting.map((s) => s.user_id));
          sg.forEach((s) => {
            if (marked.has(s.user_id) || waitingIds.has(s.user_id)) return; // los de la lista de espera los marca el líder
            if (s.status === 'voy') rows.push({ raid_id: id, user_id: s.user_id, status: 'presente' });
            if (s.status === 'no_puedo') rows.push({ raid_id: id, user_id: s.user_id, status: 'justificado' });
          });
          const answered = new Set(sg.map((s) => s.user_id));
          const cById = byId(chars);
          [...new Set(members.map((m) => cById[m.character_id] && cById[m.character_id].user_id).filter(Boolean))]
            .forEach((u) => { if (!marked.has(u) && !answered.has(u)) rows.push({ raid_id: id, user_id: u, status: 'falta' }); });
          if (rows.length) await api.setAttendance(rows);
          toast(rows.length ? `Se marcaron ${rows.length} jugadores` : 'No había nada que rellenar', 'ok');
          route();
          break;
        }
        case 'adjust':     openAdjustForm(el.dataset.user); break;
        case 'del-adj':
          if (!(await askConfirm('El puntaje del jugador se recalculará sin este ajuste.', { title: '¿Borrar este ajuste?', ok: 'Borrar', danger: true }))) return;
          await api.deleteAdjustment(id);
          toast('Ajuste borrado', 'ok');
          route();
          break;
        case 'sort-players': {
          const k = el.dataset.key;
          playersSort.dir = playersSort.key === k ? -playersSort.dir : (k === 'name' || k === 'char' ? 1 : -1);
          playersSort.key = k;
          route();
          break;
        }
        case 'new-core':   await openCoreForm(null, el.dataset.raid); break;
        case 'edit-core':  await openCoreForm(id); break;
        case 'core-publish': {
          const core = await api.getCore(id);
          const pub = !core.published;
          if (!(await askConfirm(pub ? 'Todos los jugadores podrán ver los grupos de este core.' : 'Solo los líderes podrán ver este core.',
            { title: pub ? '📢 ¿Publicar el core?' : '🔒 ¿Ocultar el core?', ok: pub ? 'Publicar' : 'Ocultar' }))) return;
          await api.saveCore({ id, published: pub });
          toast(pub ? 'Core publicado' : 'Core oculto', 'ok');
          await route();
          if (pub && await askConfirm(`Se abrirá el mensaje con los grupos para enviarlo ${discordOn() ? 'por WhatsApp o Discord' : 'al grupo del clan'}.`,
            { title: discordOn() ? '📣 ¿Avisar al clan?' : '📲 ¿Avisar por WhatsApp?', ok: 'Sí, avisar' })) openWhatsApp('core');
          break;
        }
        case 'del-core': {
          if (!(await askConfirm('Se borrarán el core y sus grupos. Las raids que lo usaban quedarán “abiertas a todos”. No se puede deshacer.',
            { title: '¿Borrar este core?', ok: 'Borrar', danger: true }))) return;
          await api.deleteCore(id);
          toast('Core borrado', 'ok');
          location.hash = '#/cores';
          break;
        }
        case 'new-raid':   await openRaidForm(null, el.dataset.date); break;
        case 'edit-raid':  await openRaidForm(id); break;
        case 'raid-status': {
          const status = el.dataset.status;
          const msg = { completada: '¿Marcar esta raid como completada?', cancelada: '¿Cancelar esta raid? Los jugadores la verán como cancelada.', programada: '¿Volver a dejar la raid como programada?' }[status];
          if (!(await askConfirm(msg, { title: RAID_STATUS[status].icon + ' ' + RAID_STATUS[status].label, ok: 'Sí', danger: status === 'cancelada' }))) return;
          await api.saveRaid({ id, status });
          toast('Raid ' + RAID_STATUS[status].label.toLowerCase(), 'ok');
          await route();
          if (status === 'cancelada') {
            const raid = await api.getRaid(id);
            await offerDiscord('💬 ¿Avisar la cancelación en Discord?', `❌ Raid cancelada: *${raid.title}*
🗓️ Era el ${discordTime(raid.starts_at)}
${SITE_URL()}#/raid/${id}`);
          }
          break;
        }
        case 'del-raid': {
          if (!(await askConfirm('Se borrarán la raid y todas sus inscripciones. No se puede deshacer.', { title: '¿Borrar esta raid?', ok: 'Borrar', danger: true }))) return;
          const raid = await api.getRaid(id);
          await api.deleteRaid(id);
          toast('Raid borrada', 'ok');
          location.hash = '#/calendario/' + (raid ? ymKey(new Date(raid.starts_at)) : '');
          break;
        }
        case 'signup': {
          const charSel = $('#su-char');
          const signup = { raid_id: id, character_id: charSel ? charSel.value : null, status: el.dataset.status };
          if ($('#su-comment')) signup.comment = $('#su-comment').value.trim() || null; // en el dashboard no hay comentario: se conserva
          await api.saveSignup(signup);
          let msg = 'Respuesta guardada: ' + SIGNUP_STATUS[el.dataset.status].label;
          if (signup.status === 'voy') {
            const [raid, sg] = await Promise.all([api.getRaid(id), api.listSignups(id)]);
            const core = raid && raid.core_id ? await api.getCore(raid.core_id) : null;
            const pos = splitGoing(sg, raidSize(raid, core)).waiting.findIndex((x) => x.user_id === S.uid);
            if (pos >= 0) msg = `La raid está llena: quedaste #${pos + 1} en la lista de espera. Si alguien se baja, entras.`;
          }
          toast(msg, 'ok');
          pendingRefresh = false;
          route();
          break;
        }
        case 'main-char':
          await api.setMain(S.uid, id);
          toast('Personaje principal actualizado', 'ok');
          route();
          break;
        case 'del-char':
          if (!(await askConfirm('Se borrará el personaje de tu perfil. No se puede deshacer.', { title: '¿Borrar este personaje?', ok: 'Borrar', danger: true }))) return;
          {
            const before = await api.listCharacters(S.uid);
            const wasMain = (before.find((c) => c.id === id) || {}).is_main;
            await api.deleteCharacter(id);
            const rest = before.filter((c) => c.id !== id);
            if (wasMain && rest.length) await api.setMain(S.uid, rest[0].id); // el siguiente queda como principal
          }
          toast('Personaje borrado', 'ok');
          route();
          break;
      }
    } catch (err) {
      console.error(err);
      toast(errMsg(err), 'error');
      if (action === 'login') el.disabled = false;
    }
  });

  // Menús: "Más" y cuenta (escritorio), hoja "Más" (celular)
  $('#navMoreBtn').addEventListener('click', (e) => { e.stopPropagation(); toggleMenu('#navMore', '#navMoreBtn'); });
  $('#userChip').addEventListener('click', (e) => { e.stopPropagation(); toggleMenu('#userMenu', '#userChip'); });
  $('#sheetBtn').addEventListener('click', () => { const open = $('#sheet').hidden; closeMenus('#sheet'); toggleSheet(open); });
  $('#sheet').addEventListener('click', (e) => { if (e.target.closest('[data-sheet-close]')) toggleSheet(false); });
  document.addEventListener('click', (e) => {
    if (e.target.closest('#navMore a, #userMenu a, #userMenu button[data-action], #sheet a')) closeMenus();
    else if (!e.target.closest('#navMore') && !e.target.closest('#userMenu')) closeMenus('#sheet');
  });
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if ($('#navMore').classList.contains('open')) { closeMenus(); $('#navMoreBtn').focus(); }
    else if ($('#userMenu').classList.contains('open')) { closeMenus(); $('#userChip').focus(); }
    else if (!$('#sheet').hidden) { toggleSheet(false); $('#sheetBtn').focus(); }
  });

  // =================================================================
  //  TOOLTIP DE ÍTEMS (ficha oficial de Blizzard, en español)
  //  Mouse: aparece al pasar por encima. Celular: el primer toque
  //  muestra la ficha y el segundo abre el ítem en Wowhead.
  // =================================================================
  const TIP_KEY = 'raidplanner_tips_v1';
  const tipMem = {};
  const tipPending = {};
  const touchOnly = () => window.matchMedia('(hover: none)').matches;

  function tipCacheGet(id) {
    if (tipMem[id]) return tipMem[id];
    try {
      const x = (JSON.parse(localStorage.getItem(TIP_KEY) || '{}'))[id];
      if (x && Date.now() - x.at < 7 * 86400000) return (tipMem[id] = x.data);
    } catch (_) { /* sin almacenamiento */ }
    return null;
  }
  function tipCacheSet(id, data) {
    tipMem[id] = data;
    try {
      const all = JSON.parse(localStorage.getItem(TIP_KEY) || '{}');
      all[id] = { at: Date.now(), data };
      const keys = Object.keys(all);
      if (keys.length > 400) keys.sort((a, b) => all[a].at - all[b].at).slice(0, keys.length - 400).forEach((k) => delete all[k]);
      localStorage.setItem(TIP_KEY, JSON.stringify(all));
    } catch (_) { /* sin almacenamiento */ }
  }
  function getTooltip(id) {
    const c = tipCacheGet(id);
    if (c) return Promise.resolve(c);
    if (!tipPending[id]) {
      tipPending[id] = api.itemTooltip(id)
        .then((d) => { if (!d.error || d.status === 404) tipCacheSet(id, d); return d; })
        .catch((e) => ({ id, error: errMsg(e) }))
        .finally(() => { delete tipPending[id]; });
    }
    return tipPending[id];
  }

  let tipEl = null, tipFor = null, tipTimer = null, tipPos = [0, 0];
  function tipHtml(d, a) {
    const icon = a.querySelector('img') ? a.querySelector('img').src : '';
    const color = QUALITY_COLOR[d.quality || a.dataset.q] || '#ffffff';
    return `<div class="tt-head">${icon ? `<img src="${esc(icon)}" alt="" class="tt-icon">` : ''}
        <div class="tt-name" style="color:${color}">${esc(itemDisplayName(d.id || a.dataset.item, itemLang === 'es' ? (d.name || a.dataset.name) : (a.dataset.name || d.name)))}</div></div>
      ${d.level ? `<div class="tt-line tt-level">${esc(d.level)}</div>` : ''}
      ${(d.lines || []).map((x) => (x.l === '' ? '<div class="tt-gap"></div>'
        : `<div class="tt-line"${x.c ? ` style="color:${esc(x.c)}"` : ''}><span>${esc(x.l)}</span>${x.r ? `<span class="tt-r">${esc(x.r)}</span>` : ''}</div>`)).join('')}
      ${d.error ? `<div class="tt-line tt-muted">${esc(d.error)}</div>` : ''}
      <div class="tt-foot">#${esc(d.id || a.dataset.item)} · ${touchOnly() ? 'toca otra vez para abrir en Wowhead' : 'clic para abrir en Wowhead'}</div>`;
  }
  function placeTip() {
    if (!tipEl || tipEl.hidden) return;
    const [x, y] = tipPos, w = tipEl.offsetWidth, h = tipEl.offsetHeight, m = 8;
    let left = x + 16, top = y + 16;
    if (left + w > innerWidth - m) left = Math.max(m, x - w - 16);
    if (top + h > innerHeight - m) top = Math.max(m, y - h - 16);
    tipEl.style.left = left + 'px';
    tipEl.style.top = top + 'px';
  }
  async function showTip(a) {
    const id = parseInt(a.dataset.item, 10);
    if (!id) return;
    tipFor = a;
    if (!tipEl) {
      tipEl = document.createElement('div');
      tipEl.className = 'item-tip';
      tipEl.setAttribute('role', 'tooltip');
      document.body.appendChild(tipEl);
    }
    const cached = tipCacheGet(id);
    tipEl.innerHTML = tipHtml(cached || { id, lines: [{ l: 'Cargando ficha…', c: '#9d9d9d' }] }, a);
    tipEl.hidden = false;
    placeTip();
    if (cached) return;
    const d = await getTooltip(id);
    if (tipFor === a) { tipEl.innerHTML = tipHtml(d, a); placeTip(); }
  }
  function hideTip() {
    tipFor = null;
    clearTimeout(tipTimer);
    if (tipEl) tipEl.hidden = true;
  }
  document.addEventListener('mouseover', (e) => {
    if (touchOnly()) return;
    const a = e.target.closest('.item-link[data-item]');
    if (!a || a === tipFor) return;
    tipPos = [e.clientX, e.clientY];
    clearTimeout(tipTimer);
    tipTimer = setTimeout(() => showTip(a), 120);
  });
  document.addEventListener('mousemove', (e) => {
    if (!tipFor && !tipTimer) return;
    tipPos = [e.clientX, e.clientY];
    placeTip();
  });
  document.addEventListener('mouseout', (e) => {
    const a = e.target.closest('.item-link[data-item]');
    if (a && !a.contains(e.relatedTarget)) { hideTip(); tipTimer = null; }
  });
  document.addEventListener('click', (e) => {
    if (!touchOnly()) return;
    const a = e.target.closest('.item-link[data-item]');
    if (!a) { hideTip(); return; }
    if (tipFor !== a) {
      e.preventDefault();
      const r = a.getBoundingClientRect();
      tipPos = [Math.min(r.left, innerWidth - 300), r.bottom];
      showTip(a);
    }
  }, true);
  window.addEventListener('scroll', hideTip, { passive: true });
  window.addEventListener('hashchange', hideTip);

  // App instalable: el service worker guarda la web para abrirla rápido (siempre busca la versión nueva primero)
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
    window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch((e) => console.warn('Service worker:', e)));
  }

  boot();
})();
