/*
 * Yuki Yuki no Mi (Snow), a Solid Logia.
 * Solid Elemental Form (+4 AC, advantage on STR checks and saves, magical melee attacks with +½ level damage, Shatter and
 * Reform within 30 ft once per turn), Crippling Frost (cold damage from your fruit spells slows by 10 ft), Snow Storm
 * clouds (1d6 cold at the start of other creatures' turns beneath them), Snow Tunnels, Snow Demon (Large, 80 temp HP,
 * 4d6 + 4d6 bite that grapples on a failed CON save).
 * Logia immunity, the -1 charge discount and "ignore resistance" come from smoke.mjs (shared Logia rules).
 */
import { MODULE, C, eff, notify, gm, esc, chat, dfDC, dfLevel, isResponsibleGM, tokenOf, distance, pickPoint, confirm } from "./common.mjs";
import { teleport } from "./fx.mjs";

export const YUKI = "yuki";
const fruitOf = (actor, key) => actor?.items.find(i => i.flags?.[MODULE]?.fruit === key && !i.flags[MODULE].copiedFrom);
const flagOf = (e, k) => e?.flags?.[MODULE]?.[k];
const effectsWith = (actor, k) => actor?.effects.filter(e => flagOf(e, k) !== undefined && !e.disabled) ?? [];
const turnKey = () => (game.combat?.started ? `${game.combat.id}-${game.combat.round}-${game.combat.turn}` : null);
/** dnd5e 6 keeps speeds under movement.speeds; dnd5e 5 on movement itself. */
const speedKey = (actor, k) => (actor.system.attributes.movement?.speeds ? `system.attributes.movement.speeds.${k}` : `system.attributes.movement.${k}`);
const SNOW_IMG = "icons/magic/water/snowflake-ice-blue-white.webp";

/* ---------------- Solid Elemental Form ---------------- */

const isSolid = a => effectsWith(a, "elemental").some(e => flagOf(e, "elemental") === "solid");

export async function solidForm(actor, item) {
  const old = actor.effects.filter(e => flagOf(e, "elemental")).map(e => e.id);
  if (old.length) await actor.deleteEmbeddedDocuments("ActiveEffect", old);
  const L = dfLevel(actor), minutes = Math.max(1, Math.ceil(L / 2)), bonus = Math.floor(L / 2);
  const changes = [
    // dnd5e ignores AC bonuses on a flat AC (common on NPCs), so raise the flat value there instead.
    actor.system.attributes.ac.calc === "flat" ? C("system.attributes.ac.flat", "add", "4") : C("system.attributes.ac.bonus", "add", "+4"),
    C("flags.midi-qol.advantage.check.str", "override", "1"), C("flags.midi-qol.advantage.ability.check.str", "override", "1"),
    C("flags.midi-qol.advantage.save.str", "override", "1"), C("flags.midi-qol.advantage.ability.save.str", "override", "1")
  ];
  if (bonus > 0) changes.push(C("system.bonuses.mwak.damage", "add", String(bonus)));
  await actor.createEmbeddedDocuments("ActiveEffect", [eff({
    name: "Solid Elemental Form (Snow)", img: SNOW_IMG, seconds: minutes * 60, origin: item.uuid, flags: { elemental: "solid", fruitItem: item.id },
    changes,
    desc: `<p>Packed snow body for ${minutes} minute(s): +4 AC, advantage on Strength checks and saving throws, melee attacks are magical and deal +${bonus} damage, Shatter and Reform within 30 ft once per turn (bonus action or reaction to damage), move through snow and ice. Fruit spells cost 1 charge less and treat immunity as resistance. Ends if you are incapacitated, fall unconscious, touch seastone or are submerged in water.</p>`
  })]);
  await chat(actor, "Solid Elemental Form", `<p><b>${esc(actor.name)}</b> becomes packed snow for ${minutes} minute(s).</p>`);
}

export async function shatterReform(actor) {
  const form = effectsWith(actor, "elemental").find(e => flagOf(e, "elemental") === "solid");
  if (!form) return notify("Shatter and Reform needs your Solid Elemental Form.", "warn");
  const key = turnKey();
  if (key && flagOf(form, "reformTurn") === key) return notify("You've already reformed this turn.", "warn");
  const self = tokenOf(actor);
  if (!self) return notify("Place your token on the scene first.", "warn");
  const p = await pickPoint("Click where you reform (within 30 ft)");
  if (!p) return;
  if (distance(self, p) > 30) return notify("That's more than 30 ft away.", "warn");
  const w = self.document.width * canvas.grid.size, h = self.document.height * canvas.grid.size;
  await teleport(self.document, p.x - w / 2, p.y - h / 2);
  if (key) await form.setFlag(MODULE, "reformTurn", key);
}

/** Solid form: melee attacks count as magical (they get past non-magical resistance and immunity). */
async function magicalMelee(workflow) {
  const actor = workflow?.actor, act = workflow?.activity;
  if (!isSolid(actor) || !["mwak", "msak"].includes(act?.actionType) || !workflow.damageRolls?.length) return;
  for (const r of workflow.damageRolls) r.options.properties = [...new Set([...(r.options.properties ?? []), "mgc"])];
  await workflow.setDamageRolls(workflow.damageRolls);
}

/* ---------------- Crippling Frost ---------------- */

const isFruitSpell = item => String(item?.flags?.dnd5e?.cachedFor ?? "").includes(".Activity.dfa");

async function cripplingFrost(workflow) {
  const actor = workflow?.actor;
  if (!fruitOf(actor, YUKI) || !isFruitSpell(workflow.item)) return;
  const cold = (workflow.damageRolls ?? []).some(r => r.options?.type === "cold" || [...(r.options?.types ?? [])].includes("cold"));
  if (!cold) return;
  const hurt = [];
  for (const d of workflow.damageList ?? []) {
    const taken = (Number(d.hpDamage) || 0) + (Number(d.tempDamage) || 0);
    const uuid = d.actorUuid ?? d.targetUuid;
    if (taken > 0 && uuid) hurt.push(uuid);
  }
  for (const uuid of hurt) {
    const doc = await fromUuid(uuid); const target = doc?.actor ?? doc;
    if (!target || target === actor) continue;
    const old = effectsWith(target, "frost").map(e => e.id);
    if (old.length) await gm("deleteEffects", target.uuid, old);
    const walk = Number(target.system.attributes.movement?.speeds?.walk ?? target.system.attributes.movement?.walk) || 0;
    await gm("createEffects", target.uuid, [eff({
      name: "Crippling Frost", img: SNOW_IMG, ...(game.combat?.started ? { rounds: 1 } : { seconds: 6 }), flags: { frost: actor.uuid },
      changes: [C(speedKey(target, "walk"), "add", -Math.min(10, walk))],
      desc: `<p>Speed reduced by 10 feet until the start of ${esc(actor.name)}'s next turn.</p>`
    })]);
  }
}

/* ---------------- Snow Storm and Snow Tunnels ---------------- */

const stormsOf = actor => (canvas.scene?.templates ?? []).filter(t => flagOf(t, "snowStorm")?.actor === actor.uuid);
const allStorms = () => (canvas.scene?.templates ?? []).filter(t => flagOf(t, "snowStorm"));
const inStorm = (point, t) => {
  const c = point.center ?? point;
  return canvas.grid.measurePath([{ x: t.x, y: t.y }, c]).distance <= (Number(t.distance) || 30);
};

/** Midi RollComplete for Snow Storm: mark the cloud's template as yours, for 10 minutes. */
export async function snowStormPlaced(actor, item, activity, workflow) {
  let t = workflow?.template?.document ?? workflow?.template;
  if (!(t instanceof foundry.abstract.Document)) t = [...(canvas.scene?.templates ?? [])].reverse().find(x => x.flags?.dnd5e?.origin === activity.uuid);
  if (!t) return notify("Place the Snow Storm's area to create the cloud.", "warn");
  await t.update({ fillColor: "#dff3ff", borderColor: "#9ccfff",
    [`flags.${MODULE}.snowStorm`]: { actor: actor.uuid, until: game.time.worldTime + 600, combat: game.combat?.id ?? null, round: game.combat?.round ?? 0 } });
  await chat(actor, "Snow Storm", `<p>A swirling snow cloud covers a 30-foot radius for 10 minutes. Creatures other than ${esc(actor.name)} that start their turn beneath it take 1d6 cold damage and are pushed 5 feet.</p>`);
}

export async function dismissStorm(actor) {
  const ids = stormsOf(actor).map(t => t.id);
  if (!ids.length) return notify("You have no Snow Storm on this scene.", "warn");
  await canvas.scene.deleteEmbeddedDocuments("MeasuredTemplate", ids);
}

const stormOver = t => {
  const s = flagOf(t, "snowStorm");
  if (game.time.worldTime >= (s.until ?? 0) && game.time.worldTime > 0 && s.until) return true;
  const c = game.combats.get(s.combat);
  return !!(c && c.round - (s.round ?? 0) >= 100);
};

async function stormTurn(combat) {
  const victim = combat.combatant?.token?.object ?? combat.combatant?.token;
  const actor = combat.combatant?.actor;
  if (!victim || !actor) return;
  const over = allStorms().filter(stormOver);
  if (over.length) await canvas.scene.deleteEmbeddedDocuments("MeasuredTemplate", over.map(t => t.id));
  const hit = allStorms().find(t => flagOf(t, "snowStorm").actor !== actor.uuid && inStorm(victim.center ?? victim, t));
  if (!hit) return;
  const owner = await fromUuid(flagOf(hit, "snowStorm").actor);
  const r = await new Roll("1d6").evaluate();
  await r.toMessage({ speaker: ChatMessage.getSpeaker({ actor: owner?.actor ?? owner }), flavor: `Snow Storm: ${esc(actor.name)} starts its turn beneath the cloud (cold)` });
  await actor.applyDamage([{ value: r.total, type: "cold", properties: new Set(["mgc"]) }]);
  await ChatMessage.create({ speaker: ChatMessage.getSpeaker({ actor: owner?.actor ?? owner }),
    content: `<p><b>${esc(actor.name)}</b> takes ${r.total} cold damage and is pushed 5 feet in a direction of ${esc((owner?.actor ?? owner)?.name ?? "the snow user")}'s choice.</p>` });
}

export async function snowTunnel(actor) {
  const self = tokenOf(actor);
  if (!self) return notify("Place your token on the scene first.", "warn");
  // Snow Storms count as snow automatically; anywhere else (a snowy map, ice, drifts) the user confirms it.
  if (!allStorms().some(t => inStorm(self, t))
    && !await confirm("Snow Tunnels", `<p>Is <b>${esc(actor.name)}</b> standing on snow? Snow Tunnels moves you through snow to another snow-covered space connected to it.</p>`)) return;
  const p = await pickPoint("Click an unoccupied snow-covered space connected to your snow");
  if (!p) return;
  if (canvas.tokens.placeables.some(t => t !== self && t.bounds?.contains(p.x, p.y))) return notify("That space is occupied.", "warn");
  const w = self.document.width * canvas.grid.size, h = self.document.height * canvas.grid.size;
  await teleport(self.document, p.x - w / 2, p.y - h / 2);
}

/* ---------------- Snow Demon ---------------- */

export async function snowDemon(actor, item) {
  await endDemon(actor, true);
  const tok = tokenOf(actor);
  const prev = tok ? { w: tok.document.width, h: tok.document.height } : null;
  const temp = Math.max(Number(actor.system.attributes.hp.temp) || 0, 80);
  await actor.update({ "system.attributes.hp.temp": temp });
  await actor.createEmbeddedDocuments("ActiveEffect", [eff({
    name: "Snow Demon", img: "icons/creatures/abilities/fang-tooth-blood-red.webp", seconds: 60, origin: item.uuid, flags: { snowDemon: { prev } },
    changes: [C("system.traits.size", "override", "lg")],
    desc: "<p>Large, 80 temporary hit points and an icy maw: <b>Snow Demon: Bite</b> deals 4d6 piercing + 4d6 cold and grapples on a failed CON save. Ends when the temporary hit points are gone or you revert (bonus action).</p>"
  })]);
  // Large (2×2): a smaller user grows, a Huge or Gargantuan one shrinks; the old size comes back when the form ends.
  if (tok && (tok.document.width !== 2 || tok.document.height !== 2)) await tok.document.update({ width: 2, height: 2 });
}

export async function endDemon(actor, quiet = false) {
  const effs = effectsWith(actor, "snowDemon");
  if (!effs.length) { if (!quiet) notify("You aren't in your Snow Demon form.", "warn"); return; }
  await actor.deleteEmbeddedDocuments("ActiveEffect", effs.map(e => e.id));
}

async function demonEnded(effect) {
  const actor = effect.parent;
  const prev = flagOf(effect, "snowDemon")?.prev;
  const tok = tokenOf(actor);
  if (tok && prev) await tok.document.update({ width: prev.w, height: prev.h });
  if ((Number(actor.system.attributes.hp.temp) || 0) > 0) await actor.update({ "system.attributes.hp.temp": 0 });
}

export async function biteResult(actor, item, activity, workflow) {
  const dc = dfDC(actor);
  for (const t of workflow?.hitTargets ?? []) {
    const target = (t.object ?? t).actor;
    if (!target) continue;
    const res = await gm("rollSave", target.uuid, "con", dc, `Snow Demon bite: Constitution save (DC ${dc}) or be grappled`);
    if (res && !res.success) {
      await gm("addStatus", target.uuid, "grappled");
      await chat(actor, "Snow Demon: Bite", `<p><b>${esc(target.name)}</b> is grappled in the icy maw.</p>`);
    }
  }
}

/* ---------------- Checks, handlers, hooks ---------------- */

export const PRE = {
  requireSolid(actor) { if (isSolid(actor)) return true; notify("This needs your Solid Elemental Form.", "warn"); return false; },
  requireDemon(actor) { if (effectsWith(actor, "snowDemon").length) return true; notify("The bite needs your Snow Demon form.", "warn"); return false; },
  requireStorm(actor) { if (stormsOf(actor).length) return true; notify("You have no Snow Storm on this scene.", "warn"); return false; }
};

export const HANDLERS = {
  solidForm, shatterReform: a => shatterReform(a), snowStormPlaced, dismissStorm: a => dismissStorm(a), snowTunnel: a => snowTunnel(a),
  snowDemon, endDemon: a => endDemon(a), biteResult
};

export function registerSnowHooks() {
  Hooks.on("midi-qol.DamageRollComplete", wf => { magicalMelee(wf).catch(err => console.error(MODULE, err)); });
  Hooks.on("midi-qol.RollComplete", wf => { cripplingFrost(wf).catch(err => console.error(MODULE, err)); });
  Hooks.on("updateCombat", (combat, changed) => {
    if (!isResponsibleGM() || !combat.started || !(("turn" in changed) || ("round" in changed))) return;
    stormTurn(combat).catch(err => console.error(MODULE, err));
  });
  // Snow Demon ends when its temporary hit points are gone.
  Hooks.on("updateActor", (actor, changes) => {
    if (!isResponsibleGM()) return;
    const temp = foundry.utils.getProperty(changes, "system.attributes.hp.temp");
    if (temp === undefined || Number(temp) > 0) return;
    const ids = effectsWith(actor, "snowDemon").map(e => e.id);
    if (ids.length) actor.deleteEmbeddedDocuments("ActiveEffect", ids).then(() => notify(`${actor.name}'s Snow Demon form shatters.`)).catch(() => null);
  });
  Hooks.on("deleteActiveEffect", effect => {
    if (!isResponsibleGM() || !flagOf(effect, "snowDemon") || !(effect.parent instanceof Actor)) return;
    demonEnded(effect).catch(err => console.error(MODULE, err));
  });
  // Foundry 14 suppresses timed-out effects instead of deleting them: delete ours so the clean-up above runs.
  Hooks.on("updateActiveEffect", (effect, changes) => {
    if (!isResponsibleGM() || changes?.duration?.expired !== true) return;
    if (["snowDemon", "frost"].some(k => flagOf(effect, k) !== undefined) || flagOf(effect, "elemental") === "solid") effect.delete().catch(() => null);
  });
}
