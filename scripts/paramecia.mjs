/*
 * Raki Raki no Mi (Luck), Yomi Yomi no Mi (Resurrection) and Hira Hira no Mi (Flag), from Dungeons & Devilfruits.
 *
 * Luck: Luck Die (d20 kept for an hour, replaces a roll once per turn), Luck Thief (WIS save; then once a round the
 *   victim's next roll is at disadvantage and yours at advantage), Wheel of Fortune (allies get a Fortune Die each turn).
 *   A replaced roll is armed before it's made: the next attack roll, saving throw or ability check of that creature
 *   uses the recorded number.
 * Resurrection: Rebirth (back after 1 minute at half HP, conditions purged), Spectral Form, +1d8 cold on melee weapon
 *   attacks, Underworld Release (revives dead creatures of your choice within 30 ft at the start of your turns).
 * Flag: Flag Human, Fluttering Attack (15 ft reach), Billowing Tempest (Investiture of Wind on up to five creatures).
 */
import {
  MODULE, C, eff, notify, gm, esc, chat, dfDC, isResponsibleGM, registerOp,
  tokenOf, tokensWithin, distance, formDialog, selectField, checkField
} from "./common.mjs";
import { aid } from "./build.mjs";

const fruitOf = (actor, key) => actor?.items.find(i => i.flags?.[MODULE]?.fruit === key && !i.flags[MODULE].copiedFrom);
const flagOf = (e, k) => e?.flags?.[MODULE]?.[k];
const effectsWith = (actor, k) => actor?.effects.filter(e => flagOf(e, k) !== undefined && !e.disabled) ?? [];
const turnKey = () => (game.combat?.started ? `${game.combat.id}-${game.combat.round}-${game.combat.turn}` : null);
const roundKey = () => (game.combat?.started ? `${game.combat.id}-${game.combat.round}` : null);
/** One minute: 10 rounds in combat, 60 seconds of game time otherwise. */
const minute = n => (game.combat?.started ? { rounds: 10 * n } : { seconds: 60 * n });
/** dnd5e 6 keeps speeds under movement.speeds; older data has them on movement itself. */
const speedKey = (actor, k) => (actor.system.attributes.movement?.speeds ? `system.attributes.movement.speeds.${k}` : `system.attributes.movement.${k}`);
const speedOf = (actor, k) => Number(actor.system.attributes.movement?.speeds?.[k] ?? actor.system.attributes.movement?.[k]) || 0;
const allTokens = () => canvas.tokens?.placeables.filter(t => t.actor && !t.document.hidden) ?? [];

/** The client that answers prompts for an actor: an active non-GM owner, otherwise the responsible GM. */
function isActingClient(actor) {
  const player = game.users.find(u => u.active && !u.isGM && actor.testUserPermission(u, "OWNER"));
  return player ? player.id === game.user.id : isResponsibleGM();
}

async function rollD20(actor, flavor) {
  const r = await new Roll("1d20").evaluate();
  await r.toMessage({ speaker: ChatMessage.getSpeaker({ actor }), flavor });
  return r.total;
}

/* GM ops: items and effects on creatures the player doesn't own. */
registerOp("createItems", async (actorUuid, items) => { const a = await fromUuid(actorUuid); return a ? (await a.createEmbeddedDocuments("Item", items)).map(i => i.id) : []; });
registerOp("deleteItems", async (actorUuid, ids) => { const a = await fromUuid(actorUuid); const keep = ids.filter(id => a?.items.has(id)); return keep.length ? a.deleteEmbeddedDocuments("Item", keep) : null; });
registerOp("updateItem2", async (itemUuid, update) => (await fromUuid(itemUuid))?.update(update));
registerOp("resurrect", (actorUuid, mode) => resurrect(actorUuid, mode));

/* ================================================================ */
/*  One-shot d20 effects (Luck Die, Fortune Die, Luck Thief)         */
/* ================================================================ */

/** flags.<module>.d20 = { set: N } | { mode: "advantage" | "disadvantage" }: applied to the creature's next d20 test. */
function d20Effect(name, img, d20, desc, origin) {
  return eff({ name, img, desc, seconds: 3600, flags: { d20, origin } });
}

function onD20Test(config) {
  const names = config.hookNames ?? [];
  if (!names.includes("d20Test")) return;
  const actor = config.subject?.actor ?? config.subject;
  if (!(actor instanceof Actor)) return;
  const armed = effectsWith(actor, "d20");
  if (!armed.length) return;
  const set = armed.find(e => flagOf(e, "d20").set);
  const used = [];
  if (set) {
    const n = flagOf(set, "d20").set;
    for (const r of config.rolls ?? []) { r.options ??= {}; r.options.minimum = n; r.options.maximum = n; }
    used.push(set);
  }
  for (const e of armed.filter(e => flagOf(e, "d20").mode)) {
    const mode = flagOf(e, "d20").mode;
    if (mode === "advantage") config.advantage = true; else config.disadvantage = true;
    used.push(e);
  }
  if (used.length) gm("deleteEffects", actor.uuid, used.map(e => e.id)).catch(err => console.error(MODULE, err));
}

/** MidiQOL decides attack advantage from its own tracker; add ours there too. */
function onMidiAttack(workflow) {
  const actor = workflow?.actor;
  for (const e of effectsWith(actor, "d20")) {
    const mode = flagOf(e, "d20").mode;
    const tracker = workflow.attackRollModifierTracker;
    if (!mode || !tracker) continue;
    tracker[mode]?.add?.(MODULE, e.name);
  }
}

/** Pick a creature you can see (targets first, then everyone visible). */
async function pickCreature(actor, title, { within, origin } = {}) {
  const self = tokenOf(actor);
  let pool = allTokens().filter(t => t.visible || t.actor === actor);
  if (within && origin) pool = pool.filter(t => distance(origin, t) <= within);
  if (!pool.length) return actor;
  const targeted = [...game.user.targets].find(t => pool.includes(t));
  const opts = pool.map(t => ({ value: t.document.uuid, label: t === self ? `${t.name} (you)` : t.name }));
  const res = await formDialog(title, selectField("who", "Creature", opts, (targeted ?? self ?? pool[0]).document.uuid), { ok: "Choose" });
  if (!res) return null;
  return (await fromUuid(res.who))?.actor ?? null;
}

async function armSet(holder, target, n, source) {
  const e = d20Effect(`${source}: next d20 is ${n}`, "icons/magic/control/buff-luck-fortune-green.webp", { set: n },
    `<p>The next attack roll, saving throw or ability check this creature makes uses <b>${n}</b> on the d20 (${esc(source)} from ${esc(holder.name)}).</p>`, holder.uuid);
  // One armed replacement at a time per creature.
  const old = effectsWith(target, "d20").filter(x => flagOf(x, "d20").set).map(x => x.id);
  if (old.length) await gm("deleteEffects", target.uuid, old);
  await gm("createEffects", target.uuid, [e]);
  await chat(holder, source, `<p><b>${esc(target.name)}</b>'s next attack roll, saving throw or ability check will use <b>${n}</b> on the d20.</p>`);
}

/* ---------------- Raki Raki: Luck Control ---------------- */

export async function luckDie(actor) {
  const old = effectsWith(actor, "luckDie").map(e => e.id);
  if (old.length) await actor.deleteEmbeddedDocuments("ActiveEffect", old);
  const n = await rollD20(actor, "Luck Control: Luck Die");
  await actor.createEmbeddedDocuments("ActiveEffect", [eff({
    name: `Luck Die: ${n}`, img: "icons/magic/control/buff-luck-fortune-rainbow.webp", seconds: 3600, flags: { luckDie: n },
    desc: `<p>For the next hour, once per turn, use <b>Luck Die: Replace the Next Roll</b> before you or a creature you can see makes an attack roll, saving throw or ability check: that roll uses ${n}.</p>`
  })]);
}

export async function useLuckDie(actor) {
  const die = effectsWith(actor, "luckDie")[0];
  if (!die) return notify("You aren't holding a Luck Die.", "warn");
  const key = turnKey();
  if (key && flagOf(die, "usedTurn") === key) return notify("You've already replaced a roll this turn.", "warn");
  const target = await pickCreature(actor, "Luck Die: whose roll?");
  if (!target) return;
  await armSet(actor, target, flagOf(die, "luckDie"), "Luck Die");
  if (key) await die.setFlag(MODULE, "usedTurn", key);
}

/* ---------------- Raki Raki: Luck Thief ---------------- */

export async function luckThiefResult(actor, item, activity, workflow) {
  const failed = [...(workflow?.failedSaves ?? [])].map(t => (t.object ?? t).actor).filter(Boolean);
  if (!failed.length) return;
  const rounds = (await new Roll("1d4").evaluate()).total;
  const dc = dfDC(actor);
  for (const victim of failed) {
    await gm("createEffects", victim.uuid, [eff({
      name: "Luck Thief (cursed)", img: "icons/magic/control/debuff-energy-hold-levitate-pink.webp", rounds, origin: item.uuid,
      flags: { luckThief: { role: "victim", thief: actor.uuid } },
      changes: [C("flags.midi-qol.OverTime", "override", `turn=end,saveAbility=wis,saveDC=${dc},label=Luck Thief,saveRemove=true`)],
      desc: `<p>Once per round ${esc(actor.name)} can give you disadvantage on one roll. WIS save (DC ${dc}) at the end of each of your turns ends it.</p>`
    })]);
  }
  const old = effectsWith(actor, "luckThief").filter(e => flagOf(e, "luckThief").role === "thief").map(e => e.id);
  if (old.length) await actor.deleteEmbeddedDocuments("ActiveEffect", old);
  await actor.createEmbeddedDocuments("ActiveEffect", [eff({
    name: "Luck Thief", img: "icons/magic/control/buff-luck-fortune-green.webp", rounds, origin: item.uuid,
    flags: { luckThief: { role: "thief", victims: failed.map(v => v.uuid) } },
    desc: "<p>Once per round: <b>Luck Thief: Jinx</b> (a victim's next roll at disadvantage) and <b>Luck Thief: Stolen Luck</b> (your next roll at advantage).</p>"
  })]);
  await chat(actor, "Luck Thief", `<p>Luck stolen from <b>${failed.map(v => esc(v.name)).join(", ")}</b> for ${rounds} round(s).</p>`);
}

const thiefEffect = actor => effectsWith(actor, "luckThief").find(e => flagOf(e, "luckThief").role === "thief");

export async function jinx(actor) {
  const t = thiefEffect(actor);
  if (!t) return notify("Luck Thief isn't active.", "warn");
  const key = roundKey();
  if (key && flagOf(t, "jinxRound") === key) return notify("You've already jinxed a roll this round.", "warn");
  const victims = [];
  for (const uuid of flagOf(t, "luckThief").victims ?? []) {
    const v = await fromUuid(uuid);
    const a = v?.actor ?? v;
    if (a && effectsWith(a, "luckThief").some(e => flagOf(e, "luckThief").thief === actor.uuid)) victims.push(a);
  }
  if (!victims.length) return notify("None of your Luck Thief victims are still affected.", "warn");
  let victim = victims[0];
  if (victims.length > 1) {
    const res = await formDialog("Jinx", selectField("who", "Victim", victims.map(v => ({ value: v.uuid, label: v.name })), victim.uuid), { ok: "Jinx" });
    if (!res) return;
    victim = victims.find(v => v.uuid === res.who);
  }
  await gm("createEffects", victim.uuid, [d20Effect("Jinxed", "icons/magic/control/debuff-energy-hold-levitate-pink.webp", { mode: "disadvantage" },
    `<p>The next attack roll, saving throw or ability check is made at disadvantage (Luck Thief).</p>`, actor.uuid)]);
  if (key) await t.setFlag(MODULE, "jinxRound", key);
  await chat(actor, "Luck Thief: Jinx", `<p><b>${esc(victim.name)}</b>'s next roll is at disadvantage.</p>`);
}

export async function stolenLuck(actor) {
  const t = thiefEffect(actor);
  if (!t) return notify("Luck Thief isn't active.", "warn");
  const key = roundKey();
  if (key && flagOf(t, "luckRound") === key) return notify("You've already used your stolen luck this round.", "warn");
  await actor.createEmbeddedDocuments("ActiveEffect", [d20Effect("Stolen Luck", "icons/magic/control/buff-luck-fortune-green.webp", { mode: "advantage" },
    "<p>Your next attack roll, saving throw or ability check is made at advantage (Luck Thief).</p>", actor.uuid)]);
  if (key) await t.setFlag(MODULE, "luckRound", key);
}

/* ---------------- Raki Raki: Wheel of Fortune (awakening) ---------------- */

const FORTUNE_IMG = "icons/magic/control/buff-luck-fortune-rainbow.webp";
function fortuneItem(source) {
  return {
    name: "Fortune Die (Wheel of Fortune)", type: "feat", img: FORTUNE_IMG,
    system: {
      description: { value: "<p>Wheel of Fortune: at the start of your turn you roll a d20. Until your next turn, once, you can use it in place of an attack roll, saving throw or ability check made by you or a creature you can see inside the zone. Use this before the roll.</p>" },
      type: { value: "", subtype: "" },
      activities: { [aid("fortunedie")]: {
        _id: aid("fortunedie"), type: "utility", name: "Use Fortune Die", img: FORTUNE_IMG, sort: 1,
        activation: { type: "none", value: null, condition: "", override: false },
        consumption: { targets: [], scaling: { allowed: false, max: "" }, spellSlot: true },
        flags: { autoanimations: { version: 5, isEnabled: false } }
      } }
    },
    flags: { [MODULE]: { fortuneDie: { source }, post: { [aid("fortunedie")]: "useFortuneDie" } } }
  };
}

export async function wheelOfFortune(actor, item) {
  const self = tokenOf(actor);
  const disp = self?.document.disposition;
  const allies = self ? tokensWithin(self, 30, { exclude: [self] }).filter(t => t.document.disposition === disp) : [];
  let chosen = [];
  if (allies.length) {
    const targeted = new Set([...game.user.targets].map(t => t.id));
    const res = await formDialog("Wheel of Fortune", checkField("who", "Up to four allies within 30 ft", allies.map(t => ({ value: t.document.uuid, label: t.name, checked: targeted.has(t.id) }))),
      { ok: "Spin", validate: d => ((d.who?.length ?? 0) > 4 ? "Choose at most four allies." : "") });
    if (!res) return;
    chosen = await Promise.all((res.who ?? []).map(async u => (await fromUuid(u))?.actor));
  }
  const members = [actor, ...chosen.filter(Boolean)];
  for (const m of members) {
    const old = m.items.filter(i => i.flags?.[MODULE]?.fortuneDie).map(i => i.id);
    if (old.length) await gm("deleteItems", m.uuid, old);
    await gm("createEffects", m.uuid, [eff({ name: "Wheel of Fortune", img: FORTUNE_IMG, ...minute(1), origin: item.uuid,
      flags: { wheel: { source: actor.uuid } }, desc: "<p>Roll a Fortune Die (d20) at the start of each of your turns; use it from your Fortune Die feature.</p>" })]);
    await gm("createItems", m.uuid, [fortuneItem(actor.uuid)]);
  }
  await chat(actor, "Wheel of Fortune", `<p>A zone of fortune surrounds ${esc(actor.name)} (30 ft, 1 minute): ${members.map(m => esc(m.name)).join(", ")}.</p>`);
  for (const m of members) await rollFortune(m);
}

async function rollFortune(actor) {
  const it = actor.items.find(i => i.flags?.[MODULE]?.fortuneDie);
  if (!it) return;
  const n = await rollD20(actor, "Wheel of Fortune: Fortune Die");
  await gm("updateItem2", it.uuid, { [`flags.${MODULE}.fortuneDie.value`]: n, [`flags.${MODULE}.fortuneDie.used`]: false, name: `Fortune Die: ${n}` });
}

export async function useFortuneDie(actor, item) {
  const f = item?.flags?.[MODULE]?.fortuneDie;
  if (!f?.value) return notify("No Fortune Die rolled yet (it's rolled at the start of your turn).", "warn");
  if (f.used) return notify("You've already used this Fortune Die; you roll a new one at the start of your turn.", "warn");
  const src = await fromUuid(f.source);
  const center = tokenOf(src?.actor ?? src);
  const target = await pickCreature(actor, "Fortune Die: whose roll?", { within: 30, origin: center });
  if (!target) return;
  await armSet(actor, target, f.value, "Fortune Die");
  await item.update({ [`flags.${MODULE}.fortuneDie.used`]: true });
}

/* ================================================================ */
/*  Yomi Yomi: Rebirth, Spectral Form, Underworld Release            */
/* ================================================================ */

const YOMI = "yomi";
const pendingRebirth = new Set();

async function startRebirth(actor) {
  if (!fruitOf(actor, YOMI) || pendingRebirth.has(actor.uuid) || effectsWith(actor, "rebirth").length) return;
  pendingRebirth.add(actor.uuid);
  try {
    await actor.createEmbeddedDocuments("ActiveEffect", [eff({
      name: "Rebirth (soul returning)", img: "icons/magic/death/undead-ghost-strike-white.webp", ...minute(1), flags: { rebirth: true },
      desc: "<p>Your soul returns after 1 minute: you come back with half your maximum hit points and every poison, disease and condition purged. Delete this effect if your body was completely destroyed.</p>"
    })]);
    await chat(actor, "Rebirth", `<p>${esc(actor.name)}'s soul does not pass on. They will rise again in 1 minute (or use <b>Rebirth: Return Now</b> when the minute has passed).</p>`);
  } finally { pendingRebirth.delete(actor.uuid); }
}

/** mode "rebirth": half max HP, conditions and exhaustion purged. "revive": 1 HP, dead/unconscious removed (Revivify). */
async function resurrect(actorUuid, mode) {
  const a = await fromUuid(actorUuid);
  const actor = a?.actor ?? a;
  if (!actor) return;
  const hp = actor.system.attributes.hp;
  const update = { "system.attributes.hp.value": mode === "rebirth" ? Math.max(1, Math.floor(hp.max / 2)) : 1,
    "system.attributes.death.success": 0, "system.attributes.death.failure": 0 };
  if (mode === "rebirth") update["system.attributes.exhaustion"] = 0;
  await actor.update(update);
  // Bloodied and exhaustion are managed by dnd5e from HP and the exhaustion level; leave those effects to it.
  const managed = new Set(["bloodied", "exhaustion"]);
  const statuses = (mode === "rebirth" ? [...actor.statuses] : ["dead", "unconscious"].filter(s => actor.statuses.has(s))).filter(s => !managed.has(s));
  const ids = actor.effects.filter(e => (e.statuses.size && statuses.some(s => e.statuses.has(s)) && ![...e.statuses].some(s => managed.has(s)) && !flagOf(e, "spectral"))
    || (mode === "rebirth" && flagOf(e, "rebirth"))).map(e => e.id);
  for (const id of ids) { try { if (actor.effects.has(id)) await actor.deleteEmbeddedDocuments("ActiveEffect", [id]); } catch (err) { console.warn(MODULE, err); } }
  for (const s of statuses) if (actor.statuses.has(s)) await actor.toggleStatusEffect(s, { active: false }).catch(err => console.warn(MODULE, err));
}

const isDead = a => a && (a.statuses.has("dead") || (a.system.attributes?.hp?.value <= 0 && (a.type === "npc" || (a.system.attributes.death?.failure ?? 0) >= 3)));

export async function rebirthNow(actor) {
  const pending = effectsWith(actor, "rebirth")[0];
  if (!pending) return notify("Rebirth only works after you die.", "warn");
  await gm("resurrect", actor.uuid, "rebirth");
  await chat(actor, "Rebirth", `<p>${esc(actor.name)}'s soul returns: back with half their hit points, all poisons, diseases and conditions purged.</p>`);
}

export async function spectralForm(actor, item) {
  await endSpectral(actor, true);
  await actor.createEmbeddedDocuments("ActiveEffect", [eff({
    name: "Spectral Form", img: "icons/magic/death/undead-ghost-scream-teal.webp", seconds: 600, origin: item.uuid, flags: { spectral: true },
    changes: [
      C("flags.midi-qol.grants.disadvantage.attack.all", "override", "1"),
      C("system.traits.di.value", "add", "bludgeoning"), C("system.traits.di.value", "add", "piercing"), C("system.traits.di.value", "add", "slashing"),
      C("system.traits.di.bypasses", "add", "mgc"),
      // You float: a fly speed equal to your walking speed.
      C(speedKey(actor, "fly"), "upgrade", speedOf(actor, "walk") || 30)
    ],
    desc: "<p>Ghostly and intangible: move through creatures and objects as difficult terrain (1d10 force if you end inside an object), attacks against you have disadvantage, immune to non-magical damage, you hover. You can't talk, manipulate objects, attack or cast spells. Your body stays behind, incapacitated; you share hit points.</p>"
  })]);
}

export async function endSpectral(actor, quiet = false) {
  const ids = effectsWith(actor, "spectral").map(e => e.id);
  if (ids.length) await actor.deleteEmbeddedDocuments("ActiveEffect", ids);
  else if (!quiet) notify("You aren't in Spectral Form.", "warn");
}

export async function underworldRelease(actor, item) {
  await actor.createEmbeddedDocuments("ActiveEffect", [eff({
    name: "Underworld Release", img: "icons/magic/death/skull-energy-light-purple.webp", ...minute(1), origin: item.uuid, flags: { underworld: true },
    desc: "<p>At the start of each of your turns, dead creatures of your choice within 30 feet return to life with 1 hit point (as Revivify). Ends after 1 minute or if you fall unconscious.</p>"
  })]);
}

async function underworldPulse(actor) {
  const self = tokenOf(actor);
  if (!self) return;
  const dead = tokensWithin(self, 30, { exclude: [self] }).filter(t => isDead(t.actor));
  if (!dead.length) return;
  const res = await formDialog("Underworld Release", checkField("who", "Revive these creatures (1 hit point)", dead.map(t => ({ value: t.document.uuid, label: t.name, checked: t.document.disposition === self.document.disposition }))), { ok: "Revive" });
  const chosen = res?.who ?? [];
  for (const u of chosen) await gm("resurrect", u, "revive");
  if (chosen.length) await chat(actor, "Underworld Release", `<p>Revived: ${dead.filter(t => chosen.includes(t.document.uuid)).map(t => esc(t.name)).join(", ")}.</p>`);
}

/* ================================================================ */
/*  Hira Hira: Flag Human, Fluttering Attack, Billowing Tempest      */
/* ================================================================ */

const FLAG_IMG = "icons/sundries/flags/banner-flag-white.webp";
const flagChanges = () => [
  C("flags.midi-qol.advantage.save.dex", "override", "1"), C("flags.midi-qol.advantage.ability.save.dex", "override", "1"),
  C("flags.midi-qol.advantage.skill.acr", "override", "1")
];
const FLAG_DESC = "Flat and flexible: move through spaces 1 inch wide without squeezing, no fall damage (as Feather Fall), advantage on Dexterity (Acrobatics) checks and Dexterity saving throws.";

export async function flagHuman(actor, item) {
  await endFlag(actor, true);
  await actor.createEmbeddedDocuments("ActiveEffect", [eff({ name: "Flag Human", img: FLAG_IMG, seconds: 60, origin: item.uuid, flags: { flagForm: true },
    changes: flagChanges(), desc: `<p>${FLAG_DESC} Revert as a bonus action.</p>` })]);
}

export async function endFlag(actor, quiet = false) {
  const ids = effectsWith(actor, "flagForm").map(e => e.id);
  if (ids.length) await actor.deleteEmbeddedDocuments("ActiveEffect", ids);
  else if (!quiet) notify("You aren't in your flag form.", "warn");
}

const reachOf = "(item.range?.value || item.range?.reach || 5)";
export async function flutteringAttack(actor, item) {
  const melee = actor.items.filter(i => i.type === "weapon" && ["simpleM", "martialM"].includes(i.system.type?.value) && i.system.equipped !== false && !/unarmed/i.test(i.name));
  const unarmed = actor.items.find(i => i.type === "weapon" && (/unarmed/i.test(i.name) || i.system.identifier === "unarmed-strike"));
  const opts = [...melee.map(i => ({ value: i.id, label: i.name })), { value: "unarmed", label: "Unarmed strikes" }];
  const res = await formDialog("Fluttering Attack", selectField("weapon", "Weapon (reach becomes 15 ft for 1 minute)", opts, opts[0].value), { ok: "Flutter" });
  if (!res) return;
  const w = res.weapon === "unarmed" ? unarmed : actor.items.get(res.weapon);
  const ident = (w?.system.identifier ?? "unarmed-strike").replace(/'/g, "");
  const label = res.weapon === "unarmed" ? "unarmed strikes" : w.name;
  const old = effectsWith(actor, "flutter").map(e => e.id);
  if (old.length) await actor.deleteEmbeddedDocuments("ActiveEffect", old);
  await actor.createEmbeddedDocuments("ActiveEffect", [eff({
    name: `Fluttering Attack (${label})`, img: "icons/sundries/flags/banner-flag-red.webp", seconds: 60, origin: item.uuid, flags: { flutter: res.weapon },
    // MidiQOL adds this to the attack's own reach in its range check: tops that weapon up to 15 ft.
    changes: [C("flags.midi-qol.range.mwak", "override", `((item.identifier ?? '') === '${ident}' && ${reachOf} < 15 ? 15 - ${reachOf} : 0)`)],
    desc: `<p>${esc(label)} reach 15 feet, fabric-like and flexible.</p>`
  })]);
}

export async function billowingTempest(actor, item) {
  const self = tokenOf(actor);
  const near = self ? tokensWithin(self, 30, { exclude: [self] }) : [];
  let chosen = [];
  if (near.length) {
    const targeted = new Set([...game.user.targets].map(t => t.id));
    const res = await formDialog("Billowing Tempest", checkField("who", "Up to four other creatures within 30 ft", near.map(t => ({ value: t.document.uuid, label: t.name, checked: targeted.has(t.id) }))),
      { ok: "Unleash", validate: d => ((d.who?.length ?? 0) > 4 ? "Choose at most four creatures." : "") });
    if (!res) return;
    chosen = await Promise.all((res.who ?? []).map(async u => (await fromUuid(u))?.actor));
  }
  const members = [actor, ...chosen.filter(Boolean)];
  for (const m of members) {
    await gm("createEffects", m.uuid, [eff({
      name: "Billowing Tempest", img: "icons/magic/air/wind-tornado-funnel-blue.webp", ...minute(1), origin: item.uuid, flags: { tempest: { source: actor.uuid }, flagForm: true },
      changes: [...flagChanges(), C(speedKey(m, "fly"), "upgrade", "60"), C("flags.midi-qol.grants.disadvantage.attack.rwak", "override", "1")],
      desc: `<p>Investiture of Wind: ranged weapon attacks against you have disadvantage and you have a 60 ft flying speed.${m === actor ? " Use <b>Billowing Tempest: Wind Blast</b> as an action." : ""} Flag Human: ${FLAG_DESC}</p>`
    })]);
  }
  await chat(actor, "Billowing Tempest", `<p>Wind billows around ${members.map(m => esc(m.name)).join(", ")} for 1 minute.</p>`);
}

/* ================================================================ */
/*  Pre-use checks, handlers, hooks                                  */
/* ================================================================ */

export const PRE = {
  requireLuckDie(actor) { if (effectsWith(actor, "luckDie").length) return true; notify("Roll a Luck Die first (Luck Control).", "warn"); return false; },
  requireLuckThief(actor) { if (thiefEffect(actor)) return true; notify("Luck Thief isn't active.", "warn"); return false; },
  requireRebirth(actor) { if (effectsWith(actor, "rebirth").length) return true; notify("Rebirth only works after you die.", "warn"); return false; },
  requireTempest(actor) {
    if (effectsWith(actor, "tempest").some(e => flagOf(e, "tempest").source === actor.uuid)) return true;
    notify("Wind Blast needs your Billowing Tempest to be active.", "warn"); return false;
  }
};

export const HANDLERS = {
  luckDie: a => luckDie(a), useLuckDie: a => useLuckDie(a), luckThiefResult, jinx: a => jinx(a), stolenLuck: a => stolenLuck(a),
  wheelOfFortune, useFortuneDie,
  rebirthNow: a => rebirthNow(a), spectralForm, endSpectral: a => endSpectral(a), underworldRelease,
  flagHuman, endFlag: a => endFlag(a), flutteringAttack, billowingTempest
};

export function registerParameciaHooks() {
  Hooks.on("dnd5e.preRollD20TestV2", config => { try { onD20Test(config); } catch (err) { console.error(MODULE, err); } });
  Hooks.on("midi-qol.preAttackRollConfig", workflow => { try { onMidiAttack(workflow); } catch (err) { console.error(MODULE, err); } });

  // Spectral Form: no attacks or spells.
  Hooks.on("dnd5e.preUseActivity", activity => {
    const actor = activity?.actor;
    if (!effectsWith(actor, "spectral").length) return;
    if (activity.type === "attack" || activity.type === "cast" || activity.item?.type === "spell") {
      notify("You can't attack or cast spells in Spectral Form.", "warn");
      return false;
    }
  });

  // Rebirth: a Yomi Yomi user who dies (3 failed death saves, or the Dead condition, or an NPC dropping to 0 HP).
  Hooks.on("updateActor", (actor, changes) => {
    if (!isResponsibleGM() || !fruitOf(actor, YOMI)) return;
    const fails = foundry.utils.getProperty(changes, "system.attributes.death.failure");
    const hp = foundry.utils.getProperty(changes, "system.attributes.hp.value");
    if (fails >= 3 || (hp !== undefined && hp <= 0 && actor.type === "npc")) startRebirth(actor).catch(err => console.error(MODULE, err));
  });
  Hooks.on("createActiveEffect", effect => {
    const actor = effect.parent;
    if (!isResponsibleGM() || !(actor instanceof Actor) || !effect.statuses?.has("dead") || !fruitOf(actor, YOMI)) return;
    startRebirth(actor).catch(err => console.error(MODULE, err));
  });
  // v14 native expiry suppresses timed-out effects instead of deleting them: Rebirth brings you back, the rest are
  // deleted so their clean-up below runs.
  const OURS = ["rebirth", "luckDie", "luckThief", "d20", "wheel", "spectral", "underworld", "flagForm", "flutter", "tempest"];
  Hooks.on("updateActiveEffect", async (effect, changes) => {
    if (!isResponsibleGM() || changes?.duration?.expired !== true || !OURS.some(k => flagOf(effect, k) !== undefined)) return;
    const actor = effect.parent;
    if (flagOf(effect, "rebirth") && actor instanceof Actor && actor.system.attributes.hp.value <= 0) {
      await resurrect(actor.uuid, "rebirth");
      await chat(actor, "Rebirth", `<p>${esc(actor.name)}'s soul returns: back with half their hit points, all poisons, diseases and conditions purged.</p>`);
    }
    if (effect.parent?.effects.has(effect.id)) await effect.delete();
  });

  // Times Up (needed by Cauldron of Plentiful Resources) may delete expired effects itself.
  Hooks.on("deleteActiveEffect", async (effect, options) => {
    if (!isResponsibleGM() || !flagOf(effect, "rebirth") || !String(options?.["expiry-reason"] ?? "").startsWith("times-up")) return;
    const actor = effect.parent;
    if (!(actor instanceof Actor) || actor.system.attributes.hp.value > 0) return;
    await resurrect(actor.uuid, "rebirth");
    await chat(actor, "Rebirth", `<p>${esc(actor.name)}'s soul returns: back with half their hit points, all poisons, diseases and conditions purged.</p>`);
  });

  // Underworld Release and Wheel of Fortune end if their user falls unconscious.
  Hooks.on("updateActor", async (actor, changes) => {
    if (!isResponsibleGM()) return;
    const hp = foundry.utils.getProperty(changes, "system.attributes.hp.value");
    if (hp === undefined || hp > 0) return;
    const own = effectsWith(actor, "underworld").map(e => e.id);
    if (own.length) await actor.deleteEmbeddedDocuments("ActiveEffect", own);
    for (const t of allTokens()) {
      const ids = effectsWith(t.actor, "wheel").filter(e => flagOf(e, "wheel").source === actor.uuid).map(e => e.id);
      if (ids.length) await t.actor.deleteEmbeddedDocuments("ActiveEffect", ids);
    }
  });

  Hooks.on("deleteActiveEffect", async effect => {
    const actor = effect.parent;
    if (!isResponsibleGM() || !(actor instanceof Actor)) return;
    // Wheel of Fortune over: the Fortune Die goes with it.
    if (flagOf(effect, "wheel")) {
      const ids = actor.items.filter(i => i.flags?.[MODULE]?.fortuneDie?.source === flagOf(effect, "wheel").source).map(i => i.id);
      if (ids.length) await actor.deleteEmbeddedDocuments("Item", ids);
    }
    // A Luck Thief victim shakes it off: the thief's advantage ends with the last victim.
    const lt = flagOf(effect, "luckThief");
    if (lt?.role === "victim") {
      const thief = await fromUuid(lt.thief);
      const ta = thief?.actor ?? thief;
      const t = thiefEffect(ta);
      if (!t) return;
      const left = [];
      for (const u of flagOf(t, "luckThief").victims ?? []) {
        if (u === actor.uuid) continue;
        const v = await fromUuid(u); const va = v?.actor ?? v;
        if (va && effectsWith(va, "luckThief").some(e => flagOf(e, "luckThief").thief === ta.uuid)) left.push(u);
      }
      if (!left.length) await t.delete();
      else await t.setFlag(MODULE, "luckThief", { role: "thief", victims: left });
    }
  });

  // Start of a turn: Fortune Dice are rolled, Underworld Release revives.
  Hooks.on("updateCombat", (combat, changed) => {
    if (!combat.started || !(("turn" in changed) || ("round" in changed))) return;
    const actor = combat.combatant?.actor;
    if (!actor) return;
    if (actor.items.some(i => i.flags?.[MODULE]?.fortuneDie) && isActingClient(actor)) rollFortune(actor).catch(err => console.error(MODULE, err));
    if (effectsWith(actor, "underworld").length && isActingClient(actor)) underworldPulse(actor).catch(err => console.error(MODULE, err));
  });
}

