/*
 * Fruit spell descriptions.
 * Cauldron of Plentiful Resources ships its spells with no description text, so fruit spells swapped to CPR versions show
 * an empty description. When a fruit's spell copy on a sheet has no text, copy it from a spell of the same name that has
 * some: world items first, then Yaisoula's Book of Spells, the dnd5e spell compendiums, then any other spell compendium
 * (CPR's own packs are skipped).
 */
import { MODULE, isResponsibleGM } from "./common.mjs";

const PRIORITY = ["yaisoulas-book-of-spells.yaisoulas-book-of-spells", "dnd5e.spells", "dnd5e.spells24"];
const text = html => String(html ?? "").replace(/<[^>]+>/g, "").trim();
const hasText = html => text(html).length >= 20;
const isFruitSpell = item => item?.type === "spell" && String(item.flags?.dnd5e?.cachedFor ?? "").includes(".Activity.dfa");

let table = null;
/** name (lower case) → description HTML, built once from the world and the spell compendiums. */
async function lookupTable() {
  if (table) return table;
  const t = new Map();
  const add = (name, html) => { const k = String(name ?? "").toLowerCase(); if (k && hasText(html) && !t.has(k)) t.set(k, html); };
  for (const i of game.items) if (i.type === "spell") add(i.name, i.system.description?.value);
  const packs = game.packs.filter(p => p.documentName === "Item" && p.metadata.packageName !== "chris-premades");
  packs.sort((a, b) => ((PRIORITY.indexOf(a.collection) + 1) || 99) - ((PRIORITY.indexOf(b.collection) + 1) || 99));
  for (const p of packs) {
    try {
      const idx = await p.getIndex({ fields: ["system.description.value"] });
      for (const e of idx) if (e.type === "spell") add(e.name, foundry.utils.getProperty(e, "system.description.value"));
    } catch (err) { console.warn(MODULE, `spell text: couldn't read ${p.collection}`, err); }
  }
  return (table = t);
}

/** Give fruit spell copies on this actor that have no description the text of a same-named spell. */
export async function fillSpellText(actor) {
  const empty = (actor?.items ?? []).filter(i => isFruitSpell(i) && !hasText(i.system.description?.value));
  if (!empty.length) return 0;
  const t = await lookupTable();
  const updates = empty.map(i => ({ _id: i.id, html: t.get(i.name.toLowerCase()) })).filter(u => u.html)
    .map(u => ({ _id: u._id, "system.description.value": u.html }));
  if (updates.length) await actor.updateEmbeddedDocuments("Item", updates, { dfaLink: true });
  return updates.length;
}

const run = actor => fillSpellText(actor).catch(err => console.error(MODULE, err));

export function registerSpellTextHooks() {
  Hooks.on("createItem", item => {
    if (isResponsibleGM() && item.parent instanceof Actor && isFruitSpell(item) && !hasText(item.system.description?.value)) run(item.parent);
  });
  // Spells already on sheets: world actors, then unlinked tokens on each scene as it loads.
  Hooks.once("ready", () => {
    if (!isResponsibleGM()) return;
    (async () => { for (const a of game.actors) await run(a); })();
  });
  Hooks.on("canvasReady", () => {
    if (!isResponsibleGM()) return;
    (async () => { for (const t of canvas.tokens?.placeables ?? []) if (t.actor && !t.document.actorLink) await run(t.actor); })();
  });
}
