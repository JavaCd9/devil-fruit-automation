/*
 * Moku Moku no Mi (Smoke), a Gaseous Logia.
 * Elemental Form (Gaseous): flying, +10 ft melee reach, advantage on DEX saves and Stealth, ranged attacks against you at
 * disadvantage, immune to grapples and restraints, and fruit spells cost 1 charge less while it lasts.
 * Smoke Prison: creatures inside your smoke / fog / cloud spells make a STR save or are restrained until the smoke goes.
 */
import { MODULE, C, eff, moveKey, notify, gm, esc, chat, dfDC, dfLevel, fruitFlag, tokenOf, setTargets, isResponsibleGM } from "./common.mjs";

export const MOKU = "moku";
/** Spells whose area counts as your smoke (Fog Cloud, Stinking Cloud, Cloudkill, Incendiary Cloud, …). */
const SMOKE_SPELL = /fog|cloud|smoke|mist|plume|vapou?r|steam/i;
const reach = "(item.range?.value || item.range?.reach || 5)";
/** Smoke Strike: melee weapon attacks reach 30 ft (the fruit's own abilities keep their range). */
export const SMOKE_STRIKE = `((item.identifier ?? '').startsWith('dfa-') || ${reach} >= 30 ? 0 : 30 - ${reach})`;
/** Gaseous Elemental Form: melee attack range +10 ft, on top of Smoke Strike's 30 ft. */
const ELEMENTAL_REACH = `((item.identifier ?? '').startsWith('dfa-') || ${reach} >= 30 ? 10 : 40 - ${reach})`;

/** Logia: devil fruit spells and features ignore damage resistances (a flag on the holder; applied through MidiQOL below). */
export const LOGIA_IGNORE_RESISTANCE = C(`flags.${MODULE}.logia`, "override", "1");
/* MidiQOL's per-activity "ignore traits": idr = ignore resistance, ddi = treat immunity as resistance. */
const OUR_TRAITS = ["idr", "ddi"];
const isFruitDamage = item => String(item?.flags?.dnd5e?.cachedFor ?? "").includes(".Activity.dfa") || String(item?.system?.identifier ?? "").startsWith("dfa-");

/** midi DamageRollComplete: a Logia's fruit spells ignore resistance; in Elemental Form, immunity only halves the damage. */
function logiaTraits(workflow) {
  const activity = workflow?.activity, actor = workflow?.actor;
  const traits = activity?.midiProperties?.ignoreTraits;
  if (!(traits instanceof Set) || !isFruitDamage(activity.item)) return;
  for (const k of OUR_TRAITS) traits.delete(k);
  if (!actor?.flags?.[MODULE]?.logia) return;
  traits.add("idr");
  if (inElementalForm(actor)) traits.add("ddi");
}
/** Statuses that end Elemental Form (incapacitated, or any condition that includes it). */
const ENDS_FORM = new Set(["incapacitated", "unconscious", "paralyzed", "petrified", "stunned", "dead"]);

const isElemental = e => !!e.flags?.[MODULE]?.elemental && !e.disabled;
export const inElementalForm = actor => !!actor?.effects.some(isElemental);

/* ---------------------------------------------------------------- */
/*  Elemental Form                                                   */
/* ---------------------------------------------------------------- */

export async function elementalForm(actor, item) {
  const oldEffects = actor.effects.filter(e => e.flags?.[MODULE]?.elemental);
  // Did the form turn hover on (so it should turn it off again)? Carried over when the form is re-entered.
  const hoverSet = oldEffects.some(e => e.flags[MODULE].hoverSet) || !actor._source.system.attributes?.movement?.hover;
  const old = oldEffects.map(e => e.id);
  if (old.length) await actor.deleteEmbeddedDocuments("ActiveEffect", old, { dfaKeepHover: true });
  const mv = actor.system.attributes.movement ?? {};
  const walk = Number(mv.speeds?.walk ?? mv.walk) || 30;
  const flyKey = moveKey("fly");
  const minutes = Math.max(1, Math.ceil(dfLevel(actor) / 2));
  if (!actor._source.system.attributes?.movement?.hover) await actor.update({ "system.attributes.movement.hover": true });
  await actor.createEmbeddedDocuments("ActiveEffect", [eff({
    name: "Gaseous Elemental Form", img: "icons/magic/air/fog-gas-smoke-swirling-gray.webp", seconds: minutes * 60, origin: item.uuid,
    // DAE 13 can't set the hover flag through an effect, so it's set here and cleared when the effect ends.
    flags: { elemental: "gaseous", fruitItem: item.id, hoverSet },
    changes: [
      C(flyKey, "upgrade", walk, 30),
      C("flags.midi-qol.range.mwak", "override", ELEMENTAL_REACH, 40),
      C("flags.midi-qol.advantage.save.dex", "override", "1"), C("flags.midi-qol.advantage.ability.save.dex", "override", "1"),
      C("flags.midi-qol.advantage.skill.ste", "override", "1"),
      C("flags.midi-qol.grants.disadvantage.attack.rwak", "override", "1"),
      C("system.traits.ci.value", "add", "grappled"),
      C("system.traits.ci.value", "add", "restrained")
    ],
    desc: `Smoke body for ${minutes} minute(s): fly ${walk} ft (hover), melee attack range +10 ft, advantage on DEX saves and Stealth, ranged weapon attacks against you have disadvantage, immune to nonmagical grapples and restraints, move through creatures' spaces (ending your turn in one: shunted back, 1d8 force). Fruit spells cost 1 charge less and ignore damage immunities (half damage instead). Ends if you are incapacitated, fall unconscious, touch seastone or are submerged in water.`
  })]);
  await chat(actor, "Gaseous Elemental Form", `<p><b>${esc(actor.name)}</b> dissolves into smoke for ${minutes} minute(s). Fruit spells cost 1 charge less while it lasts.</p>`);
}

export async function endElementalForm(actor) {
  const ids = actor.effects.filter(e => e.flags?.[MODULE]?.elemental).map(e => e.id);
  if (!ids.length) return notify(`${actor.name} isn't in Elemental Form.`, "info");
  await actor.deleteEmbeddedDocuments("ActiveEffect", ids);
}

/** dnd5e.activityConsumption: while in Elemental Form, devil fruit spells cost 1 charge less. */
function elementalDiscount(activity, usage, message, updates) {
  const actor = activity?.actor;
  if (!inElementalForm(actor)) return;
  const cast = activity.item?.getFlag?.("dnd5e", "cachedFor") ? activity.item.system.linkedActivity : (activity.type === "cast" ? activity : null);
  const fruit = cast?.item;
  if (!fruitFlag(fruit)?.fruit || fruit.actor !== actor) return;
  const before = fruit.system.uses?.spent ?? 0;
  for (const u of updates?.item ?? []) {
    if (u._id !== fruit.id) continue;
    const flat = foundry.utils.flattenObject(u);
    const now = Number(flat["system.uses.spent"]);
    if (!Number.isFinite(now) || now <= before) continue;
    const v = Math.max(before, now - 1);
    if ("system.uses.spent" in u) u["system.uses.spent"] = v; else foundry.utils.setProperty(u, "system.uses.spent", v);
  }
}

/* ---------------------------------------------------------------- */
/*  Smoke Prison                                                     */
/* ---------------------------------------------------------------- */

/** The item an area (template or region) was made by, if it belongs to this actor. */
function areaItem(doc, actor) {
  const f = doc.flags ?? {};
  const uuids = [f.dnd5e?.origin, f.dnd5e?.item, f["midi-qol"]?.originUuid, f["midi-qol"]?.itemUuid, doc.origin].filter(u => typeof u === "string");
  for (const u of uuids) {
    let d; try { d = fromUuidSync(u, { strict: false }); } catch { d = null; }
    const item = d?.documentName === "Item" ? d : d?.item ?? d?.parent?.item ?? null;
    if (item?.actor && (item.actor === actor || item.actor.id === actor.id)) return item;
  }
  return null;
}

/** Your smoke on the current scene: areas of your smoke, fog and cloud spells (templates or regions). */
export function smokeAreas(actor) {
  const scene = canvas.scene;
  if (!scene) return [];
  const out = [];
  const mine = doc => {
    const item = areaItem(doc, actor);
    return item && (SMOKE_SPELL.test(item.name) || fruitFlag(item)?.fruit === MOKU) ? item : null;
  };
  for (const doc of scene.templates ?? []) {
    const item = mine(doc);
    if (!item) continue;
    out.push({ doc, item, contains: t => {
      const shape = doc.object?.shape;
      if (!shape) return false;
      const c = t.center;
      return shape.contains(c.x - doc.x, c.y - doc.y);
    } });
  }
  // Foundry v14 backs each template with a region of the same id: count that area once.
  for (const doc of scene.regions ?? []) {
    if (out.some(a => a.doc.id === doc.id)) continue;
    const item = mine(doc);
    if (!item) continue;
    out.push({ doc, item, contains: t => {
      if (t.document.regions?.has?.(doc)) return true;
      try { const c = t.center; return !!doc.testPoint?.({ x: c.x, y: c.y, elevation: t.document.elevation ?? 0 }); } catch { return false; }
    } });
  }
  return out;
}

const insideSmoke = (actor, areas = smokeAreas(actor)) => {
  const self = tokenOf(actor);
  return canvas.tokens.placeables.filter(t => t !== self && t.actor && !t.document.hidden && areas.some(a => a.contains(t)));
};

/** midi preTargeting: Smoke Prison targets creatures inside your smoke (your targets among them, or all of them). */
export function smokePrisonTargets(actor) {
  const areas = smokeAreas(actor);
  if (!areas.length) { notify("Smoke Prison: none of your smoke, fog or cloud spells is on this scene.", "warn"); return false; }
  const inside = insideSmoke(actor, areas);
  const targeted = [...game.user.targets];
  const chosen = targeted.length ? targeted.filter(t => inside.includes(t)) : inside;
  const dropped = targeted.filter(t => !chosen.includes(t));
  if (dropped.length) notify(`Smoke Prison: ${dropped.map(t => t.name).join(", ")} ${dropped.length > 1 ? "aren't" : "isn't"} inside your smoke.`, "info");
  if (!chosen.length) { notify("Smoke Prison: no creatures are inside your smoke.", "warn"); return false; }
  setTargets(chosen);
  return true;
}

/** midi RollComplete: restrain every creature that failed, for as long as its smoke lasts. */
export async function smokePrisonResult(actor, item, activity, workflow) {
  const dc = dfDC(actor);
  const areas = smokeAreas(actor);
  const names = [];
  for (const t of workflow.failedSaves ?? []) {
    const tok = t.object ?? t; const a = tok?.actor; if (!a) continue;
    const area = areas.find(x => x.contains(tok));
    const label = area?.item?.name ?? "smoke";
    await gm("createEffects", a.uuid, [eff({
      name: `Smoke Prison (${actor.name})`, img: "icons/magic/air/fog-gas-smoke-dense-gray.webp", statuses: ["restrained"],
      seconds: 3600, stackable: "multi", origin: item.uuid,
      flags: { smokePrison: { source: actor.uuid, area: area?.doc.uuid ?? null, dc } },
      desc: `Restrained by ${esc(actor.name)}'s smoke until the ${esc(label)} disappears. Escape: use an action and succeed on a DC ${dc} Strength (Athletics) check (run game.devilFruits.escape() with the token selected).`
    })]);
    names.push(tok.name);
  }
  if (names.length) await chat(actor, "Smoke Prison", `<p>${names.map(esc).join(", ")} ${names.length > 1 ? "are" : "is"} restrained by the smoke (escape DC ${dc}).</p>`);
}

/** Escape a Smoke Prison: Strength (Athletics) check against the smoke user's DC. */
export async function escapeSmoke(actor) {
  actor ??= canvas.tokens.controlled[0]?.actor ?? game.user.character;
  const prisons = actor?.effects.filter(e => e.flags?.[MODULE]?.smokePrison) ?? [];
  if (!prisons.length) return notify(`${actor?.name ?? "That creature"} isn't held by a Smoke Prison.`, "info");
  const dc = Math.max(...prisons.map(e => Number(e.flags[MODULE].smokePrison.dc) || 10));
  const rolls = await actor.rollSkill({ skill: "ath", target: dc }, { configure: false }, { data: { flavor: `Escape Smoke Prison (DC ${dc})` } });
  const r = rolls?.[0];
  if (r && r.total >= dc) {
    await gm("deleteEffects", actor.uuid, prisons.map(e => e.id));
    notify(`${actor.name} escapes the smoke.`);
  }
  return r?.total >= dc;
}

/* ---------------------------------------------------------------- */
/*  Hooks                                                            */
/* ---------------------------------------------------------------- */

/** The smoke is gone: free everyone it held (responsible GM only). */
async function releaseArea(doc) {
  if (!isResponsibleGM()) return;
  // A template and the region behind it share an id.
  const same = area => typeof area === "string" && area.split(".").pop() === doc.id && area.startsWith(doc.parent?.uuid ?? "-");
  const actors = new Set([...game.actors, ...(canvas.tokens?.placeables.map(t => t.actor) ?? [])]);
  for (const a of actors) {
    const ids = a?.effects.filter(e => same(e.flags?.[MODULE]?.smokePrison?.area)).map(e => e.id) ?? [];
    if (ids.length) await a.deleteEmbeddedDocuments("ActiveEffect", ids);
  }
}

export function registerSmokeHooks() {
  Hooks.on("dnd5e.activityConsumption", elementalDiscount);
  Hooks.on("midi-qol.DamageRollComplete", workflow => { try { logiaTraits(workflow); } catch (err) { console.error(MODULE, err); } });
  // Elemental Form ends when you are incapacitated or fall unconscious (responsible GM).
  const endIfDown = actor => {
    if (!isResponsibleGM() || !(actor instanceof Actor) || !inElementalForm(actor)) return;
    const hp = actor.system.attributes?.hp;
    const dropped = typeof hp?.value === "number" && hp.value <= 0 && (Number(hp.max) || 0) > 0;
    if (![...ENDS_FORM].some(s => actor.statuses.has(s)) && !dropped) return;
    const ids = actor.effects.filter(e => e.flags?.[MODULE]?.elemental).map(e => e.id);
    if (ids.length) actor.deleteEmbeddedDocuments("ActiveEffect", ids).then(() => notify(`${actor.name}'s Elemental Form ends.`)).catch(() => null);
  };
  Hooks.on("createActiveEffect", e => endIfDown(e.parent));
  Hooks.on("updateActiveEffect", e => endIfDown(e.parent));
  Hooks.on("updateActor", a => endIfDown(a));
  // Elemental Form over: stop hovering (if the form turned it on).
  Hooks.on("deleteActiveEffect", (effect, opts, userId) => {
    const f = effect.flags?.[MODULE];
    const actor = effect.parent;
    if (userId !== game.user.id || opts?.dfaKeepHover || !f?.elemental || !f.hoverSet || !(actor instanceof Actor)) return;
    if (!actor.effects.some(e => e.id !== effect.id && e.flags?.[MODULE]?.elemental)) actor.update({ "system.attributes.movement.hover": false }).catch(() => null);
  });
  Hooks.on("deleteMeasuredTemplate", doc => releaseArea(doc).catch(err => console.error(MODULE, err)));
  Hooks.on("deleteRegion", doc => releaseArea(doc).catch(err => console.error(MODULE, err)));
}
