/* Shared helpers: devil fruit numbers, effects (Foundry v14 shape), GM socket, dialogs, canvas picking. */
export const MODULE = "devil-fruit-automation";
export const EXP_PACK = "dungeons-and-devilfruits-expanded-module.dungeons-and-devilfruits-expanded";
export const BASE_PACK = "dungeons-and-devilfruits-converted.dungeons-and-devilfruits-extended";
export const ITEM_PACK = "ddf-automated-fruits";
export const ACTOR_PACK = "ddf-automated-forms";
export const OP_MODULE = "one-piece-supplement-module";

export const notify = (msg, type = "info") => ui.notifications?.[type]?.(`Devil Fruits: ${msg}`);
export const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
export const fruitFlag = item => item?.flags?.[MODULE];

/* ---------------------------------------------------------------- */
/*  Devil fruit numbers                                              */
/* ---------------------------------------------------------------- */

const NPC_CHARGES = [[2, 5], [5, 10], [10, 15], [15, 20], [20, 25], [25, 30], [Infinity, 40]];
/** While transformed (Beast Form, Gear 4th/5th) the numbers come from the original actor, not the beast stat block. */
const base = a => baseActor(a);
export const baseActor = a => {
  const id = a?.flags?.dnd5e?.originalActor;
  return (id && game.actors?.get(id)) || a;
};
const crOf = a => Number(a.system.details?.cr ?? 0) || 0;
const classLevels = a => a.items?.reduce((n, i) => n + (i.type === "class" ? Number(i.system.levels) || 0 : 0), 0) ?? 0;

/**
 * How an actor scales. Order: GM override (`flags.devil-fruit-automation.level`), character level,
 * NPC class levels (player rules, Willpower = level), then NPC challenge rating (the book's CR tables).
 */
export function scaling(actor) {
  const a = base(actor);
  if (!a) return { level: 1, byLevel: false, cr: 0, source: "none" };
  const ov = Number(a.flags?.[MODULE]?.level) || 0;
  if (ov > 0) return { level: ov, byLevel: true, cr: crOf(a), source: "override" };
  if (a.type === "character") return { level: Math.max(1, Number(a.system.details?.level) || 1), byLevel: true, cr: 0, source: "level" };
  const cl = classLevels(a);
  if (cl > 0) return { level: cl, byLevel: true, cr: crOf(a), source: "class" };
  const cr = crOf(a);
  return { level: Math.max(1, Math.ceil(cr)), byLevel: false, cr, source: cr > 0 ? "cr" : "none" };
}
/** True when the actor scales by CR (an NPC with no class levels or override). */
export const isNPC = a => !scaling(a).byLevel;

/** Level used where a fruit says "your level" (CR for CR-scaled NPCs). */
export const dfLevel = a => (a ? scaling(a).level : 1);

export function willpower(a) {
  const s = scaling(a);
  if (!s.byLevel) return 0;
  return s.level + (Number(base(a).flags?.[OP_MODULE]?.willpowerBonus) || 0);
}

export function dfDC(a) {
  const s = scaling(a);
  if (!s.byLevel) return 10 + Math.max(1, Math.ceil(s.cr / 2));
  return 10 + Math.ceil(willpower(a) / 2);
}
export function dfAttack(a) {
  const s = scaling(a);
  if (!s.byLevel) return 2 + Math.max(1, Math.ceil(s.cr / 2));
  return 2 + Math.ceil(willpower(a) / 2);
}
export function dfCharges(a) {
  const s = scaling(a);
  if (!s.byLevel) return NPC_CHARGES.find(([max]) => s.cr <= max)[1];
  return Math.max(2, s.level);
}
export const maxSpellLevel = a => Math.min(9, Math.ceil(dfLevel(a) / 2));
/* Logia Charge Scaling: 2/2/3/3/4/4/5 charges at levels 1–7, then level − 2 (18 at 20th); highest spell level is one
 * above Paramecia's (2nd at 1st level, 9th from 15th). NPCs use the NPC charge table. */
export function logiaCharges(a) {
  const s = scaling(a);
  if (!s.byLevel) return NPC_CHARGES.find(([max]) => s.cr <= max)[1];
  const L = Math.max(1, s.level);
  return L <= 7 ? Math.ceil(L / 2) + 1 : L - 2;
}
export const logiaMaxSpellLevel = a => Math.min(9, Math.ceil(dfLevel(a) / 2) + 1);
/** Rubber Body unarmed dice: 1d6, 2d6 at 5th, 3d6 at 10th. */
export const rubberDice = a => { const L = dfLevel(a); return L >= 10 ? 3 : L >= 5 ? 2 : 1; };
/** Beast Form attack dice count by level (player table). */
export const beastDiceCount = L => (L >= 16 ? 4 : L >= 11 ? 3 : L >= 6 ? 2 : 1);
export const hybridOptionCount = L => (L >= 20 ? 6 : L >= 15 ? 5 : L >= 10 ? 4 : L >= 5 ? 3 : 2);

/* Zoan rules, "Beast Form HP and Damage Scaling" and "Beast Form CR and Attack Dice Scaling". */
const ZOAN_TIERS = [ // Uncommon & Rare, Very Rare, Legendary & Infernal
  { hp: 6, die: 8, small: 4 }, { hp: 7, die: 10, small: 6 }, { hp: 8, die: 12, small: 6 }];
const RARITY_TIER = { uncommon: 0, rare: 0, veryRare: 1, "very rare": 1, legendary: 2, infernal: 2, artifact: 2 };
// Encyclopedia (Chapter 6 "Zoan Rules"): every Zoan uses one row.
const ZOAN_FLAT = { hp: 8, die: 10, small: 6 };
// Player level 1–20 → beast shape CR and proficiency bonus. The module text lists +2 at 5th, the Encyclopedia +3.
const BEAST_CR = [0.125, 0.5, 1, 3, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 20, 25];
const BEAST_PB = [2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 6, 6, 6, 8];
const BEAST_PB_MODULE = [2, 2, 2, 2, 2, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 6, 6, 6, 8];
/** "encyclopedia" (flat 8× level, 1d10) or "rarity" (D&DF module text: 6/7/8× by rarity, Zoan Evolution). */
export const zoanRules = () => { try { return game.settings.get(MODULE, "zoanRules"); } catch { return "encyclopedia"; } };

/**
 * Ability score improvements the holder has gained (class / feat ASI advancements), which the Encyclopedia
 * transfers to the Beast Form ("Transfer Ability Score Improvements"). Background and species bonuses are starting
 * scores, not improvements, and aren't counted.
 */
export function gainedASI(actor) {
  const out = {};
  for (const it of baseActor(actor)?.items ?? []) {
    if (!["class", "subclass", "feat"].includes(it.type)) continue;
    for (const adv of it.system.advancement ?? []) {
      if (adv.type !== "AbilityScoreImprovement") continue;
      const lvl = adv.level ?? 0;
      if (it.type === "class" && lvl > (Number(it.system.levels) || 0)) continue;
      for (const [k, v] of Object.entries(adv.value?.assignments ?? {})) out[k] = (out[k] ?? 0) + (Number(v) || 0);
    }
  }
  return out;
}
// NPC: actual CR bracket → beast shape CR, proficiency bonus, attack dice.
const NPC_BEAST = [[5, 5, 3, 1], [10, 10, 4, 2], [15, 15, 5, 3], [20, 20, 6, 4], [25, 25, 8, 5], [Infinity, 30, 9, 6]];

const countItems = (a, re) => a?.items?.filter(i => re.test(i.name)).length ?? 0;
/** Fruit rarity after Zoan Evolution advancements (each one steps Uncommon/Rare → Very Rare → Legendary). */
export function zoanTier(actor, rarity) {
  const base = RARITY_TIER[rarity] ?? RARITY_TIER[String(rarity).toLowerCase()] ?? 1;
  return Math.min(2, base + countItems(baseActor(actor), /^zoan evolution\b/i));
}
/**
 * Extra Hybrid Form Options from Devil Fruit advancements (Encyclopedia, Chapter 6):
 * - Greater Hybrid: +1 each, can be taken multiple times (one item per pick, or one item named e.g. "Greater Hybrid (x2)").
 * - Greater Beast Evolution: +2, taken once, stacks with Greater Hybrid.
 */
export function hybridAdvancements(actor) {
  const items = baseActor(actor)?.items ?? [];
  let greater = 0, evolution = 0;
  for (const i of items) {
    const name = String(i.name).replace(/\s*\[Automated\]$/, "");
    if (/^greater hybrid\b/i.test(name)) {
      const n = Number(name.match(/(?:x|×)\s*(\d+)\s*\)?$/i)?.[1] ?? name.match(/\((\d+)\)$/)?.[1] ?? 1);
      greater += Math.max(1, n || 1);
    } else if (/^greater beast evolution\b/i.test(name)) evolution = 1;
  }
  return { greater, evolution, total: greater + 2 * evolution };
}
/** Total extra Hybrid Form Options from advancements. */
export const greaterHybrid = actor => hybridAdvancements(actor).total;

/**
 * Everything the Beast Form tables give an actor: HP, damage dice, beast CR / proficiency bonus, ability DC.
 * Player rules for characters and level-scaled NPCs; the NPC table for CR-scaled NPCs.
 */
export function beastScaling(actor, rarity) {
  const s = scaling(actor), L = s.level;
  if (!s.byLevel) {
    const [, cr, pb, dice] = NPC_BEAST.find(([max]) => s.cr <= max);
    return { npc: true, level: L, hp: 12 * L, die: 12, small: 8, dice, cr, pb, dc: 8 + pb + 4 };
  }
  const enc = zoanRules() !== "rarity";
  const t = enc ? ZOAN_FLAT : ZOAN_TIERS[zoanTier(actor, rarity)], i = Math.min(20, Math.max(1, L)) - 1;
  return { npc: false, level: L, rules: enc ? "encyclopedia" : "rarity", hp: t.hp * L, die: t.die, small: t.small,
    dice: beastDiceCount(L), cr: BEAST_CR[i], pb: (enc ? BEAST_PB : BEAST_PB_MODULE)[i], dc: dfDC(actor),
    heal: enc ? `1d12 + ${2 * L}` : null, asi: enc ? gainedASI(actor) : {} };
}

/** Roll data exposed as @devilfruit.* on every actor. */
export function rollData(a) {
  return {
    dc: dfDC(a), attack: dfAttack(a), charges: dfCharges(a), level: dfLevel(a),
    willpower: willpower(a), maxSpellLevel: maxSpellLevel(a), rubber: rubberDice(a),
    logiaCharges: logiaCharges(a), logiaMaxSpellLevel: logiaMaxSpellLevel(a),
    elastic: Number(a.flags?.[MODULE]?.elastic?.half) || 0
  };
}

export function isAwakened(actor, item) {
  // A Copy Curse copy is the base fruit: its awakening can't be used.
  if (item?.flags?.[MODULE]?.copiedFrom) return false;
  if (item?.getFlag?.(MODULE, "awakened")) return true;
  if (actor?.getFlag?.(MODULE, "awakened")) return true;
  const s = scaling(actor);
  if (!s.byLevel && s.cr >= 16) return true;
  if (base(actor) !== actor && isAwakened(base(actor), null)) return true;
  return !!actor?.items.find(i => /^(paramecia awakening|true zoan awakening|cursed zoan awakening|devil fruit awakening|awaken fruit)/i.test(i.name));
}

/* ---------------------------------------------------------------- */
/*  Active effects (Foundry v13 / dnd5e 5 shape)                     */
/* ---------------------------------------------------------------- */

/* Change modes by name (CONST.ACTIVE_EFFECT_MODES: custom 0, multiply 1, add 2, downgrade 3, upgrade 4, override 5). */
const MODES = { custom: 0, multiply: 1, add: 2, downgrade: 3, upgrade: 4, override: 5 };
export const C = (key, type, value, priority = 20) => ({ key, mode: MODES[type] ?? MODES.add, value: String(value), priority });

/** Actor movement key (dnd5e 5: system.attributes.movement.walk). */
export const moveKey = k => `system.attributes.movement.${k}`;

/**
 * eff({ id?, name, img, changes, statuses, seconds|rounds, transfer, flags, special, desc, origin })
 * `special` are DAE special durations (e.g. "isDamaged"). Foundry 13 doesn't expire effects by itself; this module's
 * timed effects are ended by its own expiry check (see registerExpiry).
 */
export function eff(o) {
  const duration = { startTime: globalThis.game?.time?.worldTime ?? 0 };
  if (o.rounds) {
    const combat = globalThis.game?.combat;
    Object.assign(duration, { rounds: o.rounds, combat: combat?.id ?? null, startRound: combat?.round ?? 0, startTurn: combat?.turn ?? 0 });
  } else if (o.seconds) duration.seconds = o.seconds;
  const e = {
    name: o.name, img: o.img ?? "icons/svg/aura.svg", transfer: !!o.transfer, disabled: false,
    statuses: o.statuses ?? [], description: o.desc ?? "",
    changes: o.changes ?? [], duration,
    flags: { dae: { specialDuration: o.special ?? [], stackable: o.stackable ?? "noneName", showIcon: true }, [MODULE]: o.flags ?? {} }
  };
  if (o.id) e._id = o.id;
  if (o.origin) e.origin = o.origin;
  return e;
}

/* ---------------------------------------------------------------- */
/*  Effect expiry (Foundry 13 has none built in)                     */
/* ---------------------------------------------------------------- */

const expiryHandlers = [];
/** Register `fn(effect)` to run when one of this module's effects runs out; return true to keep the effect (handled). */
export const onEffectExpired = fn => expiryHandlers.push(fn);

const ending = new Set();
function timedOut(e) {
  const d = e._source?.duration ?? e.duration;
  if (!d || e.disabled || !(MODULE in (e.flags ?? {}))) return false;
  // Computed here: Foundry's duration.remaining is only refreshed when the effect is prepared again.
  if (d.seconds) return game.time.worldTime >= (d.startTime ?? 0) + d.seconds;
  if (d.rounds) {
    const combat = game.combats.get(d.combat) ?? game.combat;
    if (!combat) return false;
    const now = combat.round + (combat.turn ?? 0) / Math.max(1, combat.turns.length);
    const end = (d.startRound ?? 0) + d.rounds + (d.startTurn ?? 0) / Math.max(1, combat.turns.length);
    return now >= end;
  }
  return false;
}
async function sweepExpired() {
  if (!isResponsibleGM()) return;
  const actors = new Set([...game.actors, ...(canvas?.tokens?.placeables.filter(t => !t.document.actorLink).map(t => t.actor) ?? [])]);
  for (const a of actors) for (const e of a?.effects ?? []) {
    if (ending.has(e.uuid) || !timedOut(e)) continue;
    ending.add(e.uuid);
    try {
      let kept = false;
      for (const fn of expiryHandlers) if (await fn(e)) { kept = true; break; }
      if (!kept && a.effects.has(e.id)) await e.delete();
    } catch (err) { console.error(MODULE, "effect expiry", err); }
    finally { ending.delete(e.uuid); }
  }
}
/** End this module's timed effects when game time passes or combat turns advance. */
export function registerExpiry() {
  let queued = null;
  const sweep = () => { clearTimeout(queued); queued = setTimeout(() => sweepExpired().catch(err => console.error(MODULE, err)), 100); };
  Hooks.on("updateWorldTime", sweep);
  Hooks.on("updateCombat", sweep);
  Hooks.on("deleteCombat", sweep);
}

/* ---------------------------------------------------------------- */
/*  GM executor (socketlib)                                          */
/* ---------------------------------------------------------------- */

let socket;
const OPS = {
  async createEffects(actorUuid, effects) { const a = await fromUuid(actorUuid); return a ? (await a.createEmbeddedDocuments("ActiveEffect", effects)).map(e => e.id) : []; },
  async deleteEffects(actorUuid, ids) { const a = await fromUuid(actorUuid); const keep = ids.filter(id => a?.effects.has(id)); return keep.length ? a.deleteEmbeddedDocuments("ActiveEffect", keep) : null; },
  async updateEffect(effectUuid, update) { const e = await fromUuid(effectUuid); return e?.update(update); },
  async applyDamage(actorUuid, damages) { const a = await fromUuid(actorUuid); return a?.applyDamage(damages); },
  async updateActor(actorUuid, update) { const a = await fromUuid(actorUuid); return a?.update(update); },
  async createTiles(sceneId, tiles) { const s = game.scenes.get(sceneId); return s ? (await s.createEmbeddedDocuments("Tile", tiles)).map(t => t.id) : []; },
  async deleteTiles(sceneId, ids) { const s = game.scenes.get(sceneId); const keep = ids.filter(id => s?.tiles.has(id)); return keep.length ? s.deleteEmbeddedDocuments("Tile", keep) : null; },
  async addStatus(actorUuid, status) { const a = await fromUuid(actorUuid); if (a && !a.statuses.has(status)) await a.toggleStatusEffect(status, { active: true }); },
  async moveToken(tokenUuid, x, y) { const t = await fromUuid(tokenUuid); return t?.update({ x, y }, { animate: true }); },
  async rollSave(actorUuid, ability, dc, flavor) {
    const a = await fromUuid(actorUuid); if (!a) return null;
    const rolls = await a.rollSavingThrow({ ability, target: dc }, { configure: false }, { create: true, data: { flavor } });
    const r = rolls?.[0]; return r ? { total: r.total, success: r.total >= dc } : null;
  }
};

export function registerSocket() {
  socket = globalThis.socketlib?.registerModule(MODULE);
  for (const [k, fn] of Object.entries(OPS)) socket?.register(k, fn);
}
/** Add a GM op from another file (works before or after socketlib is ready). */
export function registerOp(name, fn) {
  OPS[name] = fn;
  socket?.register(name, fn);
}
/** Run an op as the active GM (locally when we are allowed to do it ourselves). */
export async function gm(op, ...args) {
  if (game.user.isGM || !socket) return OPS[op](...args);
  return socket.executeAsGM(op, ...args);
}

export const activeGM = () => game.users.activeGM ?? game.users.find(u => u.isGM && u.active) ?? null;
export const isResponsibleGM = () => game.user.id === activeGM()?.id;

/* ---------------------------------------------------------------- */
/*  Dialogs                                                          */
/* ---------------------------------------------------------------- */

const DialogV2 = () => foundry.applications.api.DialogV2;

function readForm(form) {
  const out = {};
  for (const el of form.elements) {
    if (!el.name) continue;
    if (el.type === "checkbox") { out[el.name] ??= []; if (el.checked) out[el.name].push(el.value); }
    else if (el.type === "radio") { if (el.checked) out[el.name] = el.value; }
    else out[el.name] = el.value;
  }
  return out;
}

/**
 * `validate(data, form)` (optional) runs on every change: return an error string to grey out the OK button and show the
 * message, or "" when the choice is legal. `onChange(form)` can adjust the form (disable inputs, update counters).
 */
export async function formDialog(title, content, { ok = "Confirm", width = 460, validate, onChange } = {}) {
  try {
    return await DialogV2().wait({
      window: { title }, position: { width }, rejectClose: false,
      content: `<div class="dfa-dialog">${content}${validate ? `<p class="dfa-error" hidden></p>` : ""}</div>`,
      buttons: [
        { action: "ok", label: ok, default: true, callback: (ev, button) => {
          const data = readForm(button.form);
          const err = validate?.(data, button.form);
          if (err) { notify(err, "warn"); return null; }
          return data;
        } },
        { action: "cancel", label: "Cancel", callback: () => null }
      ],
      render: (ev, dialog) => {
        const el = dialog.element ?? dialog;
        const form = el.querySelector("form") ?? el;
        const okBtn = el.querySelector('button[data-action="ok"]');
        const msg = el.querySelector(".dfa-error");
        const check = () => {
          onChange?.(form);
          if (!validate) return;
          const err = validate(readForm(form), form);
          if (okBtn) okBtn.disabled = !!err;
          if (msg) { msg.hidden = !err; msg.textContent = err ?? ""; }
        };
        form.addEventListener("change", check);
        check();
      }
    }) ?? null;
  } catch (err) { console.warn(MODULE, err); return null; }
}

export async function confirm(title, content) {
  try { return !!(await DialogV2().confirm({ window: { title }, content: `<div class="dfa-dialog">${content}</div>`, rejectClose: false })); }
  catch { return false; }
}

export const selectField = (name, label, options, selected) =>
  `<div class="form-group"><label>${esc(label)}</label><div class="form-fields"><select name="${name}">${options.map(o =>
    `<option value="${esc(o.value)}" ${o.value === selected ? "selected" : ""}>${esc(o.label)}</option>`).join("")}</select></div></div>`;

export const checkField = (name, label, options) =>
  `<fieldset><legend>${esc(label)}</legend>${options.map(o =>
    `<label class="dfa-check"><input type="checkbox" name="${name}" value="${esc(o.value)}" ${o.checked ? "checked" : ""}> ${esc(o.label)}</label>`).join("")}</fieldset>`;

export async function chat(actor, title, body) {
  return ChatMessage.create({
    speaker: ChatMessage.getSpeaker({ actor }),
    content: `<div class="dfa-card"><h3>${esc(title)}</h3>${body}</div>`
  });
}

/* ---------------------------------------------------------------- */
/*  Canvas helpers                                                   */
/* ---------------------------------------------------------------- */

export const tokenOf = actor => actor?.token?.object ?? actor?.getActiveTokens?.()[0] ?? null;

/** Grid distance (ft) between two tokens or points, edge-to-edge for tokens. */
export function distance(a, b) {
  const ca = a.center ?? a, cb = b.center ?? b;
  const d = canvas.grid.measurePath([ca, cb]).distance;
  const pad = t => (t?.document ? (Math.max(t.document.width, t.document.height) * canvas.grid.distance) / 2 - canvas.grid.distance / 2 : 0);
  return Math.max(0, d - pad(a) - pad(b));
}

export function tokensWithin(origin, feet, { exclude = [] } = {}) {
  return canvas.tokens.placeables.filter(t => t.actor && !exclude.includes(t) && !t.document.hidden && distance(origin, t) <= feet);
}

export function setTargets(tokens) {
  const ids = tokens.map(t => t.id);
  if (game.user.updateTokenTargets) game.user.updateTokenTargets(ids);
  else { game.user.targets.forEach(t => t.setTarget(false, { releaseOthers: false })); tokens.forEach(t => t.setTarget(true, { releaseOthers: false })); }
}

/** Let the user click a point on the canvas. Resolves {x,y} (snapped to grid centre) or null on right-click / Esc. */
export function pickPoint(hint) {
  if (!canvas.ready) return Promise.resolve(null);
  notify(`${hint} (right-click or Esc to cancel)`);
  return new Promise(resolve => {
    const done = v => {
      canvas.stage.off("pointerdown", onDown); canvas.stage.off("rightdown", onCancel);
      document.removeEventListener("keydown", onKey, true);
      resolve(v);
    };
    const onDown = ev => {
      if (ev.button !== 0) return;
      const p = ev.getLocalPosition(canvas.stage);
      const snapped = canvas.grid.getCenterPoint ? canvas.grid.getCenterPoint(p) : p;
      done({ x: snapped.x, y: snapped.y });
    };
    const onCancel = () => done(null);
    const onKey = ev => { if (ev.key === "Escape") { ev.stopPropagation(); done(null); } };
    canvas.stage.on("pointerdown", onDown);
    canvas.stage.on("rightdown", onCancel);
    document.addEventListener("keydown", onKey, true);
  });
}

/** Line of sight from one token to another (walls only). */
export function hasLineOfSight(from, to) {
  try {
    const backend = CONFIG.Canvas.polygonBackends.sight;
    return !backend.testCollision(from.center, to.center, { type: "sight", mode: "any" });
  } catch { return true; }
}
