/*
 * Hoya Hoya no Mi (Genie Lamp), from Dungeons & Devilfruits Expanded.
 *
 * Genie Manifestation: an action (concentration, up to 12 hours, once per dawn) summons a Djinni (dnd5e Monster Manual
 *   stat block, without Innate Spellcasting and Elemental Demise) with hit points equal to yours, within 30 ft. It
 *   returns into you when your concentration ends, when it drops to 0 hit points, or when you dismiss it. Summoning it
 *   restores the fruit's charges ("the genie regains expended charges when it is re-summoned").
 * Genie Abilities: the fruit's spells, cast with its charges while the genie is out.
 * Genie Unleashed (Awakening): double hit points, Huge, +PB damage on its attacks, and a 20 ft frightening aura.
 */
import { MODULE, C, eff, notify, gm, esc, chat, isResponsibleGM, registerOp, tokenOf, distance, pickPoint, dfDC, isAwakened, dfAttack, maxSpellLevel } from "./common.mjs";
import { A, aid } from "./build.mjs";

export const DJINNI = "Compendium.dnd5e.monsters.Actor.5P1VGAZQwOilwZQf";
const IMG = "icons/magic/air/wind-vortex-swirl-blue.webp";
const flagOf = (e, k) => e?.flags?.[MODULE]?.[k];
const genieEffect = actor => actor?.effects.find(e => flagOf(e, "genie") && !e.disabled) ?? null;
const genieActor = actor => game.actors.get(flagOf(genieEffect(actor), "genie")?.actor ?? "") ?? null;

/* GM ops: players usually can't create actors or tokens. */
registerOp("genieSummon", async (data, sceneId, x, y, disposition) => {
  const scene = game.scenes.get(sceneId);
  const actor = await Actor.implementation.create(data);
  const td = await actor.getTokenDocument({ x, y, disposition, actorLink: true });
  const [tok] = await scene.createEmbeddedDocuments("Token", [td]);
  return { actor: actor.id, token: tok.uuid };
});
registerOp("genieDismiss", async (actorId, tokenUuid) => {
  try { await (await fromUuid(tokenUuid ?? ""))?.delete(); } catch { /* already gone */ }
  try { await game.actors.get(actorId ?? "")?.delete(); } catch { /* already gone */ }
});
registerOp("genieUnleash", async (actorId, tokenUuid, pb) => {
  const g = game.actors.get(actorId);
  if (!g) return;
  const hp = g.system.attributes.hp;
  await g.update({ "system.attributes.hp.max": hp.max * 2, "system.attributes.hp.value": hp.value * 2, "system.traits.size": "huge", [`flags.${MODULE}.unleashed`]: true });
  await g.createEmbeddedDocuments("ActiveEffect", [eff({
    name: "Genie Unleashed", img: "icons/magic/light/explosion-star-glow-orange.webp", flags: { unleashed: true },
    changes: [C("system.bonuses.mwak.damage", "add", `+ ${pb}`), C("system.bonuses.rwak.damage", "add", `+ ${pb}`), C("system.bonuses.msak.damage", "add", `+ ${pb}`), C("system.bonuses.rsak.damage", "add", `+ ${pb}`)],
    desc: `<p>Huge, double hit points, its attacks deal ${pb} extra damage, and it radiates a 20-foot frightening aura.</p>`
  })]);
  const tok = await fromUuid(tokenUuid ?? "");
  if (tok) await tok.update({ width: 3, height: 3 });
});

registerOp("genieSpend", async (uuid, spent) => (await fromUuid(uuid))?.update({ "system.uses.spent": spent }));

/** The Djinni stat block, as the fruit describes it. */
async function genieData(actor, item) {
  const src = (await fromUuid(DJINNI))?.toObject();
  if (!src) throw new Error("The Djinni isn't in the dnd5e Monsters compendium.");
  delete src._id; delete src.folder;
  src.name = `${actor.name}'s Genie`;
  src.items = src.items.filter(i => i.type !== "spell" && !/^(Innate Spellcasting|Elemental Demise)$/i.test(i.name));
  src.items.push(genieAbilities(actor, item));
  const hp = actor.system.attributes.hp;
  foundry.utils.mergeObject(src, {
    "system.attributes.hp": { value: Math.max(1, hp.value ?? hp.max), max: hp.max, formula: "" },
    "prototypeToken.name": src.name,
    [`flags.${MODULE}.genieOf`]: actor.uuid,
    [`flags.${MODULE}.geniePool`]: chargePool(actor, item)?.uuid ?? null
  });
  src.ownership = { ...(src.ownership ?? {}), default: 0 };
  for (const u of game.users.filter(u => !u.isGM && actor.testUserPermission(u, "OWNER"))) src.ownership[u.id] = 3;
  return src;
}

export async function genieManifest(actor, item, activity) {
  if (genieActor(actor)) return notify("Your genie is already out.", "warn");
  for (const e of actor.effects.filter(x => flagOf(x, "genie"))) await e.delete({ dfaQuiet: true }).catch(() => null);
  if (!canvas.scene) return notify("Open a scene to summon the genie.", "warn");
  const self = tokenOf(actor);
  let pt = await pickPoint("Click an unoccupied space within 30 feet for the genie");
  if (pt && self && distance(self, pt) > 30) { notify("That's more than 30 feet away; the genie appears beside you.", "warn"); pt = null; }
  const g = canvas.grid.size;
  if (!pt) pt = self ? { x: self.center.x + g * 1.5, y: self.center.y } : { x: canvas.dimensions.width / 2, y: canvas.dimensions.height / 2 };
  const s = await gm("genieSummon", await genieData(actor, item), canvas.scene.id, pt.x - g, pt.y - g, self?.document.disposition ?? 1);
  const [e] = await actor.createEmbeddedDocuments("ActiveEffect", [eff({
    name: "Genie Manifestation", img: IMG, origin: item.uuid, flags: { genie: s }, seconds: 12 * 3600,
    desc: "<p>Your genie is out (concentration, up to 12 hours). It obeys your commands; otherwise it only defends itself. Its spells use this fruit's charges.</p>"
  })]);
  // Ends with your concentration.
  const conc = actor.effects.find(c => c.statuses?.has?.("concentrating") && c.getFlag?.("dnd5e", "item")?.data?._id === item.id)
    ?? actor.effects.filter(c => c.statuses?.has?.("concentrating")).at(-1);
  try { if (conc && e) await conc.addDependent?.(e); } catch (err) { console.warn(MODULE, err); }
  await chat(actor, "Genie Manifestation", `<p>${esc(actor.name)} rubs their body like a lamp and a Djinni bursts out (${actor.system.attributes.hp.value} hit points). It casts the fruit's spells with your charges.</p>`);
}

export async function dismissGenie(actor) {
  const e = genieEffect(actor);
  if (!e) return notify("Your genie isn't out.", "warn");
  await e.delete();
}

export async function genieUnleashed(actor) {
  const e = genieEffect(actor), f = flagOf(e, "genie");
  if (!game.actors.get(f?.actor ?? "")) return notify("Summon your genie first.", "warn");
  await gm("genieUnleash", f.actor, f.token, actor.system.attributes.prof);
  await chat(actor, "Genie Unleashed", `<p>${esc(actor.name)}'s genie swells to a Huge, even more formidable form: double hit points, +${actor.system.attributes.prof} damage on its attacks. Enemies within 20 feet make a DC ${dfDC(actor)} Wisdom save or are frightened until the end of their next turn (use <b>Genie Unleashed: Frightening Aura</b>).</p>`);
}

/** The genie's spells (Spells (Genie Abilities)): [key, name, spell uuid, charges]. */
export const GENIE_SPELLS = [
  ["thunderwave", "Thunderwave", "Compendium.dnd5e.spells.Item.WTbOQBsarsL1LuXJ", 1],
  ["detectevil", "Detect Evil and Good", "Compendium.dnd5e.spells.Item.Mzh95utKDPIrjiH8", 1],
  ["gustofwind", "Gust of Wind", "Compendium.dnd5e.spells.Item.FSMy6VAjDnXY9vWz", 2],
  ["invisibility", "Invisibility", "Compendium.dnd5e.spells.Item.1N8dDMMgZ1h1YJ3B", 2],
  ["gaseousform", "Gaseous Form", "Compendium.dnd5e.spells.Item.2IWiZAJtOGDoKjiz", 3],
  ["windwall", "Wind Wall", "Compendium.dnd5e.spells.Item.ew6GA8dJy2spQmFW", 3],
  ["majorimage", "Major Image", "Compendium.dnd5e.spells.Item.nslx2nT3p4lNkmdp", 3],
  ["creation", "Creation", "Compendium.dnd5e.spells.Item.lnaGnxMzpYnbw1uU", 5]
];

/** Where the genie's spells take their charges from: the fruit's own charges, or a Devilforged's Infusion Charges. */
function chargePool(actor, item) {
  if (item?.system?.uses?.max) return item;
  return actor.items.find(i => i.name === "Infuse Devil Fruit" && i.system.uses?.max) ?? null;
}
const costOf = id => GENIE_SPELLS.find(([k]) => aid(k) === id)?.[3] ?? 0;

/**
 * The genie's "Genie Abilities": it casts the fruit's spells (and concentrates on them), paying with its summoner's
 * charges, using the summoner's Devil Fruit attack bonus and save DC. Thunderwave can be cast at higher levels for
 * one more charge per level.
 */
function genieAbilities(actor, item) {
  const acts = GENIE_SPELLS.map(([key, name, uuid, cost], i) => {
    const a = A(key, "cast", `${name} (${cost} charge${cost > 1 ? "s" : ""})`, { spell: uuid, sort: i + 1 });
    if (key === "thunderwave") a.consumption.scaling = { allowed: true, max: String(Math.max(0, maxSpellLevel(actor) - 1)) };
    a.spell.challenge = { attack: dfAttack(actor), save: dfDC(actor), override: true };
    return a;
  });
  return {
    name: "Genie Abilities", type: "feat", img: IMG,
    system: {
      description: { value: `<p>The genie casts these spells, without material components, using ${esc(actor.name)}'s Devil Fruit charges. Attack +${dfAttack(actor)}, save DC ${dfDC(actor)}.</p>` },
      activities: Object.fromEntries(acts.map(a => [a._id, a]))
    },
    flags: { [MODULE]: { genieAbilities: true } }
  };
}

/** A genie spell used from the fruit (or the Spells tab): the genie casts it instead. */
function genieCast(actor, item, activity) {
  const g = genieActor(actor);
  if (!g) { notify("Summon your genie first (Genie Manifestation); the genie casts these spells.", "warn"); return false; }
  const act = g.items.find(i => i.flags?.[MODULE]?.genieAbilities)?.system.activities.get(activity?.id);
  if (!act) { notify("Your genie has no Genie Abilities; dismiss and re-summon it.", "warn"); return false; }
  const tok = g.getActiveTokens()[0];
  if (tok && !tok.controlled) tok.control({ releaseOthers: true });
  setTimeout(() => Promise.resolve(act.use()).catch(err => console.error(MODULE, err)), 50);
  return false;
}

export const PRE = {
  genieCast,
  requireGenie(actor) { if (genieActor(actor)) return true; notify("Summon your genie first (Genie Manifestation).", "warn"); return false; },
  requireNoGenie(actor) {
    const e = genieEffect(actor);
    if (!e) return true;
    // Left over from a genie that no longer exists (deleted by hand, or another scene): clear it and summon.
    if (!genieActor(actor)) { e.delete({ dfaQuiet: true }).catch(() => null); return true; }
    notify("Your genie is already out.", "warn"); return false;
  },
  requireUnleash(actor, item) {
    if (!isAwakened(actor, item)) { notify("This needs an awakened Devil Fruit (add an Awakening advancement, or the GM uses Toggle Awakening).", "warn"); return false; }
    return PRE.requireGenie(actor);
  },
  requireUnleashed(actor) { if (genieActor(actor)?.flags?.[MODULE]?.unleashed) return true; notify("Unleash your genie first (Awakening: Genie Unleashed).", "warn"); return false; }
};
export const HANDLERS = { genieManifest, dismissGenie: a => dismissGenie(a), genieUnleashed: a => genieUnleashed(a) };

export function registerGenieHooks() {
  // The genie casts; its summoner pays the charges.
  // A genie spell runs as a cached spell item made by the Genie Abilities cast activity: find that activity.
  const ownerOf = activity => {
    if (activity?.item?.flags?.[MODULE]?.genieAbilities) return activity;
    const owner = activity?.item?.getFlag?.("dnd5e", "cachedFor") ? activity.item.system.linkedActivity : null;
    return owner?.item?.flags?.[MODULE]?.genieAbilities ? owner : null;
  };
  const poolOf = owner => (owner ? fromUuidSync(owner.actor?.flags?.[MODULE]?.geniePool ?? "") : null);
  const charged = new Map();
  Hooks.on("dnd5e.preUseActivity", activity => {
    const owner = ownerOf(activity);
    if (!owner) return;
    const pool = poolOf(owner), cost = costOf(owner.id);
    if (!pool) { notify("Couldn't find the summoner's Devil Fruit charges.", "warn"); return false; }
    if ((pool.system.uses.value ?? 0) < cost) { notify(`Not enough charges: ${activity.name} needs ${cost}, ${pool.name} has ${pool.system.uses.value ?? 0}.`, "warn"); return false; }
  });
  Hooks.on("dnd5e.postUseActivity", (activity, usage) => {
    const owner = ownerOf(activity), pool = poolOf(owner);
    if (!pool) return;
    // Once per cast (the cast activity and its spell can both report).
    if (Date.now() - (charged.get(owner.uuid) ?? 0) < 1500) return;
    charged.set(owner.uuid, Date.now());
    // Thunderwave at a higher level: one more charge per level.
    const base = Number(activity.item?.system?.level) || 0;
    const cast = Number(String(usage?.spell?.slot ?? "").replace(/\D/g, "")) || base;
    const cost = costOf(owner.id) + Math.max(Number(usage?.scaling) || 0, cast - base);
    const spent = Math.min(Number(pool.system.uses.max) || 0, (pool.system.uses.spent ?? 0) + cost);
    gm("genieSpend", pool.uuid, spent).catch(err => console.error(MODULE, err));
  });
  // Concentration ended, dismissed, or timed out: the genie returns into its user.
  Hooks.on("deleteActiveEffect", (effect, options) => {
    const f = flagOf(effect, "genie");
    if (!f || !isResponsibleGM() || options?.dfaQuiet) return;
    gm("genieDismiss", f.actor, f.token).catch(err => console.error(MODULE, err));
    const owner = effect.parent;
    if (owner) chat(owner, "Genie Manifestation", `<p>The genie returns into ${esc(owner.name)}.</p>`);
  });
  // At 0 hit points it returns into you.
  Hooks.on("updateActor", (genie, changes) => {
    if (!isResponsibleGM() || foundry.utils.getProperty(changes, "system.attributes.hp.value") !== 0) return;
    const ownerUuid = genie.flags?.[MODULE]?.genieOf;
    if (!ownerUuid) return;
    fromUuid(ownerUuid).then(o => genieEffect(o)?.delete()).catch(err => console.error(MODULE, err));
  });
}
