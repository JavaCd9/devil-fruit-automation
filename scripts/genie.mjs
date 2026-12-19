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
import { MODULE, C, eff, notify, gm, esc, chat, isResponsibleGM, registerOp, tokenOf, distance, pickPoint, dfDC, isAwakened } from "./common.mjs";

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

/** The Djinni stat block, as the fruit describes it. */
async function genieData(actor) {
  const src = (await fromUuid(DJINNI))?.toObject();
  if (!src) throw new Error("The Djinni isn't in the dnd5e Monsters compendium.");
  delete src._id; delete src.folder;
  src.name = `${actor.name}'s Genie`;
  src.items = src.items.filter(i => i.type !== "spell" && !/^(Innate Spellcasting|Elemental Demise)$/i.test(i.name));
  const hp = actor.system.attributes.hp;
  foundry.utils.mergeObject(src, {
    "system.attributes.hp": { value: Math.max(1, hp.value ?? hp.max), max: hp.max, formula: "" },
    "prototypeToken.name": src.name,
    [`flags.${MODULE}.genieOf`]: actor.uuid
  });
  src.ownership = { ...(src.ownership ?? {}), default: 0 };
  for (const u of game.users.filter(u => !u.isGM && actor.testUserPermission(u, "OWNER"))) src.ownership[u.id] = 3;
  return src;
}

export async function genieManifest(actor, item, activity) {
  if (genieEffect(actor)) return notify("Your genie is already out.", "warn");
  if (!canvas.scene) return notify("Open a scene to summon the genie.", "warn");
  const self = tokenOf(actor);
  let pt = await pickPoint("Click an unoccupied space within 30 feet for the genie");
  if (pt && self && distance(self, pt) > 30) { notify("That's more than 30 feet away; the genie appears beside you.", "warn"); pt = null; }
  const g = canvas.grid.size;
  if (!pt) pt = self ? { x: self.center.x + g * 1.5, y: self.center.y } : { x: canvas.dimensions.width / 2, y: canvas.dimensions.height / 2 };
  const s = await gm("genieSummon", await genieData(actor), canvas.scene.id, pt.x - g, pt.y - g, self?.document.disposition ?? 1);
  // The genie regains expended charges when it is re-summoned.
  if (item.system.uses?.spent) await item.update({ "system.uses.spent": 0 });
  const [e] = await actor.createEmbeddedDocuments("ActiveEffect", [eff({
    name: "Genie Manifestation", img: IMG, origin: item.uuid, flags: { genie: s }, seconds: 12 * 3600,
    desc: "<p>Your genie is out (concentration, up to 12 hours). It obeys your commands; otherwise it only defends itself. Its spells use this fruit's charges.</p>"
  })]);
  // Ends with your concentration.
  const conc = actor.effects.find(c => c.statuses?.has?.("concentrating") && c.getFlag?.("dnd5e", "item")?.data?._id === item.id)
    ?? actor.effects.filter(c => c.statuses?.has?.("concentrating")).at(-1);
  try { if (conc && e) await conc.addDependent?.(e); } catch (err) { console.warn(MODULE, err); }
  await chat(actor, "Genie Manifestation", `<p>${esc(actor.name)} rubs their body like a lamp and a Djinni bursts out (${actor.system.attributes.hp.value} hit points). Charges restored.</p>`);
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

export const PRE = {
  requireGenie(actor) { if (genieActor(actor)) return true; notify("Summon your genie first (Genie Manifestation).", "warn"); return false; },
  requireNoGenie(actor) { if (!genieEffect(actor)) return true; notify("Your genie is already out.", "warn"); return false; },
  requireUnleash(actor, item) {
    if (!isAwakened(actor, item)) { notify("This needs an awakened Devil Fruit (add an Awakening advancement, or the GM uses Toggle Awakening).", "warn"); return false; }
    return PRE.requireGenie(actor);
  },
  requireUnleashed(actor) { if (genieActor(actor)?.flags?.[MODULE]?.unleashed) return true; notify("Unleash your genie first (Awakening: Genie Unleashed).", "warn"); return false; }
};
export const HANDLERS = { genieManifest, dismissGenie: a => dismissGenie(a), genieUnleashed: a => genieUnleashed(a) };

export function registerGenieHooks() {
  // Concentration ended, dismissed, or timed out: the genie returns into its user.
  Hooks.on("deleteActiveEffect", effect => {
    const f = flagOf(effect, "genie");
    if (!f || !isResponsibleGM()) return;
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
