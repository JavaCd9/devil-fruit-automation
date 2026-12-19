/*
 * Sheet links: every usable fruit ability gets its own small feature item ("linked ability") on the actor, so it shows on
 * the Features tab and can be rolled from there; fruit spells show on the Spells tab (dnd5e's "cast" activity spellbook
 * option). A linked ability holds no logic: using it runs the real activity on the fruit, so charges, Midi workflows,
 * animations and handlers all stay on the fruit item. Its uses mirror the fruit's (or the activity's own) and edits
 * made to them on the sheet are written back.
 */
import { MODULE, OP_MODULE, fruitFlag, notify, isAwakened, dfDC, dfAttack, maxSpellLevel, logiaMaxSpellLevel } from "./common.mjs";
import { abilityText } from "./build.mjs";

export const enabled = () => { try { return game.settings.get(MODULE, "sheetLinks"); } catch { return true; } };
const isFruit = i => !!fruitFlag(i)?.fruit;
const linkOf = i => i?.flags?.[MODULE]?.linked;
const SKIP_HANDLERS = new Set(["toggleAwaken"]);
/** Devil Fruit advancements shown with the fruit in the sheet's Devil Fruit section. */
/** Items that awaken a fruit (same names isAwakened looks for). */
const AWAKENING_ITEM = /^(paramecia awakening|true zoan awakening|cursed zoan awakening|devil fruit awakening|awaken fruit)/i;
const ADVANCEMENT = /^(greater hybrid|greater beast evolution|zoan evolution|true zoan awakening|cursed zoan awakening|paramecia awakening|devil fruit awakening)\b/i;

/** Awakening abilities (and the ones only an awakening unlocks) stay off the sheet until the fruit is awakened. */
const AWAKENING_CHECKS = new Set(["requireAwakened", "requireFrenzy"]);
const isAwakeningAct = (fruit, act) => AWAKENING_CHECKS.has(fruitFlag(fruit)?.pre?.[act.id]);
const locked = (fruit, act) => isAwakeningAct(fruit, act) && !isAwakened(fruit.actor, fruit);

/** A fruit spell's level: from its upcast formula ("…MaxSpellLevel - N"), else the spell copy dnd5e made. */
const spellLevelOf = act => {
  const m = /MaxSpellLevel\s*-\s*(\d+)/i.exec(String(act.consumption?.scaling?.max ?? ""));
  return m ? Number(m[1]) : Number(act.cachedSpell?.system?.level ?? 0);
};
/** A fruit spell above the holder's highest Devil Fruit spell level (Logia fruits use the Logia scale). Awakening spells
 *  are gated by the awakening instead. */
export function tooHigh(fruit, act) {
  if (act?.type !== "cast" || !fruit?.actor || isAwakeningAct(fruit, act)) return false;
  if (fruitFlag(fruit)?.pre?.[act.id] === "genieCast") return false; // the genie casts these (Hoya Hoya), limited only by its charges
  const logia = /logiaMaxSpellLevel/.test(String(act.consumption?.scaling?.max ?? ""));
  return spellLevelOf(act) > (logia ? logiaMaxSpellLevel(fruit.actor) : maxSpellLevel(fruit.actor));
}
/** Kopi Kopi's own spells while a copied fruit is active. */
const pausedByCopy = (fruit, act) => fruitFlag(fruit)?.pre?.[act.id] === "notWhileCopied" && !!fruit.actor?.items.some(i => fruitFlag(i)?.copiedFrom);

/** Which fruit activities get a linked ability: everything a player uses directly, except spells, GM tools and locked awakenings. */
function shown(fruit, act) {
  if (act.type === "cast") return false;
  if (act.midiProperties?.automationOnly) return false;
  if (locked(fruit, act)) return false;
  const f = fruitFlag(fruit);
  return !["pre", "post", "complete"].some(p => SKIP_HANDLERS.has(f?.[p]?.[act.id]));
}

const proxyId = act => ("dfl" + act.id.slice(3) + "0000000000000000").slice(0, 16);

/** Uses shown on the linked ability: the activity's own uses if it has them, else the fruit charges it spends. */
function usesFor(fruit, act) {
  if (act.uses?.max) return { source: "activity", max: String(act.uses.max), spent: act.uses.spent ?? 0, recovery: foundry.utils.deepClone(act.uses.recovery ?? []) };
  // The fruit's own charges, or another item's (a Copy Curse copy spends the Kopi Kopi fruit's).
  const t = act.consumption?.targets?.find(t => t.type === "itemUses");
  const pool = t && (!t.target || t.target === fruit.id ? fruit : fruit.actor?.items.get(t.target));
  if (pool?.system.uses?.max) {
    const u = pool.system._source?.uses ?? pool.system.uses;
    return { source: "fruit", pool: pool.id, max: String(u.max), spent: pool.system.uses.spent ?? 0, recovery: foundry.utils.deepClone(u.recovery ?? []) };
  }
  return { source: "", max: "", spent: 0, recovery: [] };
}

function proxyData(fruit, act) {
  const src = act.toObject();
  const uses = usesFor(fruit, act);
  const fruitName = fruit.name.replace(/\s*\[Automated\]$/, "");
  // A utility activity with the same activation/range/target/duration: the sheet filters (action, bonus, reaction)
  // and the row's tooltip read right, and using it never starts a workflow of its own.
  const a = {
    _id: src._id, type: "utility", name: src.name, img: src.img || "", sort: 0,
    activation: src.activation, duration: src.duration, range: src.range, target: src.target,
    description: { chatFlavor: "" },
    consumption: { targets: [], scaling: { allowed: false, max: "" }, spellSlot: false },
    uses: { spent: 0, max: "", recovery: [] },
    flags: { autoanimations: { version: 5, isEnabled: false } }
  };
  const desc = String(src.flags?.[MODULE]?.desc || abilityText(fruit, act.id) || `<p>${src.name}</p>`);
  const data = {
    _id: proxyId(act), name: src.name, type: "feat", img: src.img || fruit.img,
    sort: (fruit.sort ?? 0) + 1 + (src.sort ?? 0),
    system: {
      description: { value: `${desc}<p><em>${fruitName}</em> ability: using it here uses the fruit.</p>`, chat: "" },
      activities: { [a._id]: a },
      uses: { max: uses.max, spent: uses.spent, recovery: uses.recovery },
      type: { value: "", subtype: "" }
    },
    flags: { [MODULE]: { linked: { fruit: fruitFlag(fruit).fruit, activity: act.id, uses: uses.source, pool: uses.pool ?? null } } }
  };
  // Change detector for everything but the spent count (synced separately, cheaply).
  data.flags[MODULE].linked.sig = JSON.stringify([data.name, data.img, data.system.description.value, a.activation, a.range, a.target, a.duration, uses.max, uses.recovery, uses.source]);
  return data;
}

/* One sync at a time per actor, so overlapping updates can't create duplicates. */
const queues = new Map();
export function syncLinked(actor) {
  if (!actor?.isOwner) return Promise.resolve();
  const key = actor.uuid;
  const run = (queues.get(key) ?? Promise.resolve()).then(() => doSync(actor)).catch(err => console.error(MODULE, "sheet links", err));
  queues.set(key, run);
  return run;
}

async function doSync(actor) {
  if (!actor.items) return;
  const on = enabled();
  const fruits = actor.items.filter(isFruit);
  const want = new Map();
  if (on) for (const f of fruits) for (const act of f.system.activities ?? []) if (shown(f, act)) want.set(`${fruitFlag(f).fruit}.${act.id}`, proxyData(f, act));

  const create = [], update = [], del = [];
  for (const p of actor.items.filter(linkOf)) {
    const l = linkOf(p), k = `${l.fruit}.${l.activity}`, d = want.get(k);
    if (!d) { del.push(p.id); continue; }
    want.delete(k);
    if (l.sig !== d.flags[MODULE].linked.sig) {
      update.push({ _id: p.id, name: d.name, img: d.img, system: d.system, [`flags.${MODULE}.linked`]: d.flags[MODULE].linked });
    } else if ((p.system.uses?.spent ?? 0) !== d.system.uses.spent) {
      update.push({ _id: p.id, "system.uses.spent": d.system.uses.spent });
    }
  }
  for (const d of want.values()) if (!actor.items.has(d._id)) create.push(d);
  const opts = { dfaLink: true, render: false };
  if (del.length) await actor.deleteEmbeddedDocuments("Item", del, opts);
  if (update.length) await actor.updateEmbeddedDocuments("Item", update, opts);
  if (create.length) await actor.createEmbeddedDocuments("Item", create, { ...opts, keepId: true });

  // Fruit spells on the Spells tab (an awakening spell only once the fruit is awakened), cast with this holder's
  // Devil Fruit DC and attack bonus (dnd5e 5 stores them as fixed numbers on the cast activity).
  const dc = dfDC(actor), attack = dfAttack(actor);
  for (const f of fruits) {
    // dnd5e creates the cached spells in the background when the fruit is added; updating the cast activities before
    // that finishes makes it create a second set. Wait for them, then clear any duplicates.
    await cachedSpellsReady(f);
    await dedupeCachedSpells(actor, f);
    const changes = {};
    for (const act of f.system.activities ?? []) {
      if (act.type !== "cast") continue;
      const want = on && !locked(f, act) && !tooHigh(f, act) && !pausedByCopy(f, act);
      if (act.spell?.spellbook !== want) changes[`system.activities.${act.id}.spell.spellbook`] = want;
      const ch = act.spell?.challenge ?? {};
      if (ch.save !== dc || ch.attack !== attack || !ch.override) changes[`system.activities.${act.id}.spell.challenge`] = { attack, save: dc, override: true };
    }
    if (Object.keys(changes).length) await f.update(changes, { dfaLink: true });
  }
  if (create.length || update.length || del.length) actor.sheet?.rendered && actor.sheet.render();
}

const casts = f => (f.system.activities ?? []).filter(a => a.type === "cast");
async function cachedSpellsReady(fruit, ms = 3000) {
  for (let t = 0; t < ms && casts(fruit).some(a => a.spell?.spellbook && !a.cachedSpell); t += 100) await new Promise(r => setTimeout(r, 100));
}
/** Keep one cached spell per fruit cast activity. */
async function dedupeCachedSpells(actor, fruit) {
  const extra = [], refresh = [];
  for (const act of casts(fruit)) {
    const keep = act.cachedSpell;
    const same = actor.items.filter(i => i.getFlag("dnd5e", "cachedFor") === act.relativeUUID);
    for (const i of same) if (i !== keep) extra.push(i.id);
    if (keep && same.length > 1) refresh.push([keep, act]);
  }
  if (extra.length) await actor.deleteEmbeddedDocuments("Item", extra, { dfaLink: true });
  // The copy kept may be the older one: bring its spell changes (DC, attack, level) up to date.
  for (const [spell, act] of refresh) await spell.effects.get(act.constructor.ENCHANTMENT_ID)?.update({ changes: act.getSpellChanges() });
}

/** The fruit and the activity a linked ability stands for. */
export function resolveLink(item) {
  const l = linkOf(item), actor = item?.actor;
  if (!l || !actor) return null;
  const fruit = actor.items.find(i => fruitFlag(i)?.fruit === l.fruit);
  const activity = fruit?.system.activities.get(l.activity);
  return activity ? { fruit, activity } : null;
}

/** dnd5e.preUseActivity: run the fruit's activity instead of the linked ability. Returns true when handled. */
export function forwardUse(activity, usage = {}, dialog = {}) {
  if (!linkOf(activity?.item)) return false;
  const r = resolveLink(activity.item);
  if (!r) { notify(`${activity.item.name}: the devil fruit it belongs to isn't on this actor any more.`, "warn"); return true; }
  const u = usage?.event ? { event: usage.event } : {};
  const d = dialog?.configure === false ? { configure: false } : {};
  // Start it once the linked ability's own (cancelled) use has unwound; midi refuses a second use started inside the first.
  setTimeout(() => Promise.resolve(r.activity.use(u, d)).catch(err => { console.error(MODULE, err); notify(err.message, "error"); }), 50);
  return true;
}

/** Uses edited on a linked ability's row: write them to the fruit (or its activity). */
async function writeBack(item, changes) {
  const spent = foundry.utils.getProperty(changes, "system.uses.spent");
  if (spent === undefined) return;
  const r = resolveLink(item), src = linkOf(item)?.uses;
  if (!r) return;
  if (src === "activity") await r.activity.update({ "uses.spent": spent });
  else if (src === "fruit") await (item.actor.items.get(linkOf(item).pool) ?? r.fruit).update({ "system.uses.spent": spent });
}

/** Character sheet: a "Devil Fruit" section on the Features tab holding the fruit and its linked abilities. */
function patchSheet() {
  const Sheet = globalThis.dnd5e?.applications?.actor?.CharacterActorSheet;
  if (!Sheet?.prototype?._prepareItemFeature || !Sheet.prototype._prepareFeaturesContext) return;
  const origItem = Sheet.prototype._prepareItemFeature;
  Sheet.prototype._prepareItemFeature = async function (item, ctx) {
    const out = await origItem.call(this, item, ctx);
    if (enabled() && ctx?.groups && (isFruit(item) || linkOf(item) || (item.type === "feat" && ADVANCEMENT.test(item.name)))) ctx.groups.origin = "devilfruit";
    return out;
  };
  const origCtx = Sheet.prototype._prepareFeaturesContext;
  Sheet.prototype._prepareFeaturesContext = async function (context, options) {
    const out = (await origCtx.call(this, context, options)) ?? context;
    try {
      const fruit = enabled() && this.actor.items.find(isFruit);
      const Inventory = customElements.get(this.options.elements?.inventory);
      if (fruit && Inventory && Array.isArray(out.sections) && !out.sections.some(s => s.id === "devilfruit")) {
        const columns = Inventory.mapColumns([{ id: "uses", order: 200 }, "recovery", "controls"]);
        const [s] = Inventory.prepareSections([{ columns, id: "devilfruit", order: 2500, groups: { origin: "devilfruit" },
          label: `Devil Fruit: ${fruit.name.replace(/\s*\[Automated\]$/, "")}` }]);
        out.sections.push(s);
        out.sections.sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
      }
    } catch (err) { console.warn(MODULE, "could not add the Devil Fruit section", err); }
    return out;
  };
}

export function registerLinkHooks() {
  patchSheet();
  const mine = (userId) => userId === game.user.id;
  Hooks.on("createItem", (item, opts, userId) => { if (mine(userId) && item.actor && isFruit(item)) syncLinked(item.actor); });
  Hooks.on("deleteItem", (item, opts, userId) => { if (mine(userId) && item.actor && isFruit(item)) syncLinked(item.actor); });
  Hooks.on("updateItem", (item, changes, opts, userId) => {
    if (!mine(userId) || !item.actor || opts?.dfaLink) return;
    if (isFruit(item)) syncLinked(item.actor);
    else if (linkOf(item)) writeBack(item, changes).catch(err => console.error(MODULE, err));
  });
  // Resting and other actor-level updates recover the fruit through item updates, which the hook above catches.

  // Awakening unlocked or locked another way: an Awakening advancement added or removed, the actor-level awakened flag,
  // or an NPC's CR crossing 16. Show or hide the awakening entries to match.
  const hasFruit = a => a?.items?.some(isFruit);
  const awakeningItem = i => AWAKENING_ITEM.test(i?.name ?? "");
  Hooks.on("createItem", (item, opts, userId) => { if (mine(userId) && awakeningItem(item) && hasFruit(item.actor)) syncLinked(item.actor); });
  Hooks.on("deleteItem", (item, opts, userId) => { if (mine(userId) && awakeningItem(item) && hasFruit(item.actor)) syncLinked(item.actor); });
  Hooks.on("updateActor", (actor, changes, opts, userId) => {
    if (!mine(userId) || !hasFruit(actor)) return;
    const f = foundry.utils.flattenObject(changes);
    if (Object.keys(f).some(k => k.startsWith(`flags.${MODULE}.awakened`) || k.startsWith(`flags.${MODULE}.-=awakened`) || k.startsWith("system.details.cr") || k.startsWith("system.details.level") || k.startsWith(`flags.${MODULE}.level`) || k.startsWith(`flags.${OP_MODULE}`))) syncLinked(actor);
  });
  // Class levels change the Devil Fruit DC and attack bonus stored on the fruit spells.
  const classItem = i => i?.type === "class" || i?.type === "subclass";
  for (const h of ["createItem", "deleteItem"]) Hooks.on(h, (item, opts, userId) => { if (mine(userId) && classItem(item) && hasFruit(item.actor)) syncLinked(item.actor); });
  Hooks.on("updateItem", (item, changes, opts, userId) => { if (mine(userId) && classItem(item) && hasFruit(item.actor) && foundry.utils.hasProperty(changes, "system.levels")) syncLinked(item.actor); });
}

/** Bring every owned fruit holder up to date (on ready and when the setting changes). */
export async function syncAll() {
  const seen = new Set();
  const actors = [...game.actors, ...(canvas?.tokens?.placeables.filter(t => !t.document.actorLink).map(t => t.actor) ?? [])];
  for (const a of actors) {
    if (!a || seen.has(a.uuid) || !a.isOwner) continue;
    seen.add(a.uuid);
    if (!a.items.some(i => isFruit(i) || linkOf(i))) continue;
    // Owned by a player and the GM: let the GM do it only when no owning player is online.
    if (game.user.isGM && game.users.some(u => u.active && !u.isGM && a.testUserPermission(u, "OWNER"))) continue;
    await syncLinked(a);
  }
}
