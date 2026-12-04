/*
 * Kopi Kopi no Mi (Copycat).
 * Copy Curse: touch a creature and, for 1 minute, your fruit becomes a copy of its devil fruit (the base fruit item: its
 * activities, passive effects and spells, scaled to you). The copy spends the Kopi Kopi fruit's charges, so there is one
 * charge pool. Copy Curse and Double Trouble stay available; Copycat Techniques (the Kopi spells) don't while a copy is
 * active. Double Trouble (awakened): up to two copies at once. Dispel ends a copy as a bonus action.
 */
import { MODULE, eff, notify, esc, chat, formDialog, selectField, isAwakened, tokenOf, distance } from "./common.mjs";

export const KOPI = "kopi";
const COPY_SECONDS = 60;
const flagOf = i => i?.flags?.[MODULE];
export const isCopy = i => !!flagOf(i)?.copiedFrom;
const kopiOf = actor => actor?.items.find(i => flagOf(i)?.fruit === KOPI && !isCopy(i));
export const copiesOf = actor => actor?.items.filter(isCopy) ?? [];
const plain = html => String(html ?? "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
const shortName = n => String(n).replace(/\s*\[Automated\]$/, "");

/** Devil fruits a creature holds: automated fruits, and D&DF fruit items ("… no Mi" / text starting "Devil Fruit,"). */
export function fruitsOf(actor) {
  return (actor?.items ?? []).filter(i => {
    const f = flagOf(i);
    if (isCopy(i) || f?.linked) return false;
    if (f?.fruit) return f.fruit !== KOPI;
    if (i.type !== "feat" || /kopi kopi/i.test(i.name)) return false;
    return /\bno mi\b/i.test(i.name) || /^devil fruit,/i.test(plain(i.system.description?.value));
  });
}

function touchedTarget(actor) {
  const self = tokenOf(actor);
  if (!self) return { error: "Place your token on the scene to touch a creature." };
  const targets = [...game.user.targets].filter(t => t.actor && t !== self);
  if (targets.length !== 1) return { error: "Target the one creature you touch." };
  const t = targets[0];
  if (distance(self, t) > 5) return { error: `${t.name} is more than 5 ft away.` };
  if (!fruitsOf(t.actor).length) return { error: `${t.name} has no devil fruit to copy.` };
  return { token: t };
}

/** Pre-use check for Copy Curse: one touched creature that has a devil fruit. */
export function copyTargetCheck(actor) {
  const r = touchedTarget(actor);
  if (r.error) { notify(r.error, "warn"); return false; }
  return true;
}

/** Pre-use check for the Kopi spells: the fruit has turned into the copied fruit. */
export function notWhileCopied(actor) {
  if (!copiesOf(actor).length) return true;
  notify("Your fruit is a copied devil fruit right now. Dispel the copy to use Copycat Techniques.", "warn");
  return false;
}

/** Copy Curse (after use). */
export async function copyCurse(actor, kopi) {
  const r = touchedTarget(actor);
  if (r.error) return notify(r.error, "warn");
  const target = r.token.actor;
  const fruits = fruitsOf(target);
  let src = fruits[0];
  if (fruits.length > 1) {
    const res = await formDialog("Copy Curse", selectField("fruit", "Fruit to copy", fruits.map(f => ({ value: f.id, label: shortName(f.name) })), src.id), { ok: "Copy" });
    if (!res) return;
    src = fruits.find(f => f.id === res.fruit) ?? src;
  }
  const existing = copiesOf(actor);
  if (existing.some(c => flagOf(c).copiedFrom.name === src.name)) return notify(`You already have a copy of ${shortName(src.name)}.`, "warn");
  const max = isAwakened(actor, kopi) ? 2 : 1;
  // Over the limit: the oldest copy ends.
  for (const old of existing.slice(0, Math.max(0, existing.length - max + 1))) await endCopy(actor, old, { quiet: true });

  const data = copyData(src, kopi, target);
  const [copy] = await actor.createEmbeddedDocuments("Item", [data]);
  await actor.createEmbeddedDocuments("ActiveEffect", [eff({
    name: `Copy Curse: ${shortName(src.name)}`, img: src.img || kopi.img, seconds: COPY_SECONDS, origin: kopi.uuid,
    flags: { copyCurse: { item: copy.id } },
    desc: `Your devil fruit is a copy of ${esc(shortName(src.name))} (from ${esc(target.name)}) for 1 minute.`
  })]);
  await chat(actor, "Copy Curse", `<p><b>${esc(actor.name)}</b> copies <b>${esc(target.name)}</b>'s <b>${esc(shortName(src.name))}</b> for 1 minute
    (base fruit, no surges or awakening; it uses your Kopi Kopi charges).${max > 1 ? ` Double Trouble: ${copiesOf(actor).length}/2 copies.` : ""}</p>`);
}

/** Item data for the copied fruit: the base fruit, spending the Kopi fruit's charges, never awakened. */
function copyData(src, kopi, target) {
  const data = src.toObject();
  delete data._id;
  data.name = `${shortName(src.name)} (Copied)${/\[Automated\]$/.test(src.name) ? " [Automated]" : ""}`;
  data.sort = (kopi.sort ?? 0) + 1;
  data.folder = null;
  foundry.utils.setProperty(data, `flags.${MODULE}.copiedFrom`, { name: src.name, actor: target.name, uuid: src.uuid });
  foundry.utils.setProperty(data, `flags.${MODULE}.awakened`, false);
  // One charge pool: anything the fruit spends from its own uses comes out of the Kopi Kopi fruit instead.
  data.system.uses = { max: "", spent: 0, recovery: [] };
  for (const a of Object.values(data.system.activities ?? {})) {
    if (a.uses) a.uses.spent = 0;
    for (const t of a.consumption?.targets ?? []) if (t.type === "itemUses" && (!t.target || t.target === src.id)) t.target = kopi.id;
  }
  return data;
}

/** End a copy: remove the copied fruit and its timer. */
export async function endCopy(actor, copy, { quiet = false } = {}) {
  if (!copy) return;
  const timers = actor.effects.filter(e => e.flags?.[MODULE]?.copyCurse?.item === copy.id).map(e => e.id);
  const name = shortName(flagOf(copy)?.copiedFrom?.name ?? copy.name);
  const left = timers.filter(id => actor.effects.has(id));
  if (left.length) await actor.deleteEmbeddedDocuments("ActiveEffect", left, { dfaCopyEnd: true });
  if (actor.items.has(copy.id)) await copy.delete({ dfaCopyEnd: true });
  if (!quiet) await chat(actor, "Copy Curse ends", `<p>${esc(actor.name)}'s copy of <b>${esc(name)}</b> fades; the Kopi Kopi fruit returns.</p>`);
}

/** Dispel Copied Fruit (bonus action). */
export async function dispelCopy(actor) {
  const copies = copiesOf(actor);
  if (!copies.length) return notify("You don't have a copied devil fruit.", "warn");
  let chosen = copies;
  if (copies.length > 1) {
    const opts = [{ value: "all", label: "Both" }, ...copies.map(c => ({ value: c.id, label: shortName(flagOf(c).copiedFrom.name) }))];
    const res = await formDialog("Dispel copied fruit", selectField("which", "Dispel", opts, "all"), { ok: "Dispel" });
    if (!res) return;
    if (res.which !== "all") chosen = copies.filter(c => c.id === res.which);
  }
  for (const c of chosen) await endCopy(actor, c);
}

export function registerCopycatHooks() {
  // Timer ran out or was deleted: remove the copied fruit (on the client that deleted it).
  Hooks.on("deleteActiveEffect", (effect, opts, userId) => {
    const c = effect.flags?.[MODULE]?.copyCurse;
    if (!c || userId !== game.user.id || opts?.dfaCopyEnd) return;
    const actor = effect.parent;
    const copy = actor?.items?.get(c.item);
    if (copy) endCopy(actor, copy).catch(err => console.error(MODULE, err));
  });
  // Copied fruit deleted by hand: remove its timer.
  Hooks.on("deleteItem", (item, opts, userId) => {
    if (!isCopy(item) || userId !== game.user.id || !item.actor || opts?.dfaCopyEnd) return;
    const ids = item.actor.effects.filter(e => e.flags?.[MODULE]?.copyCurse?.item === item.id).map(e => e.id);
    if (ids.length) item.actor.deleteEmbeddedDocuments("ActiveEffect", ids, { dfaCopyEnd: true }).catch(() => null);
  });
}

/** The Kopi Kopi no Mi item text (no D&DF pack ships it, so the module carries it). */
export function kopiItemData() {
  const p = (label, text) => `<p><strong>${label}.</strong> ${text}</p>`;
  return {
    name: "Kopi Kopi no Mi (Copycat)", type: "feat", img: "icons/consumables/fruit/black-currant-leaf-purple.webp",
    system: {
      description: { value: [
        "<p><em>Devil Fruit, Very Rare</em></p>",
        p("Type", "Body Enhancer Paramecia"),
        p("Fruit appearance", "This devil fruit appears as a black fruit with pointy triangle ears. Its stem is shaped like a question mark."),
        p("Description", "Grants the user the ability to copy the abilities of other creatures."),
        p("Sea Weakness", "You are weak to water and seastone."),
        p("Copy Curse", "As an action, touch a creature within 5 ft. of you. For 1 minute, this devil fruit turns into the devil fruit of the copied creature but keeps this feature and your Double Trouble awakening if it is available. The copied devil fruit uses the base statblock of the fruit without any surges put into the fruit. You may dispel the copied devil fruit with a bonus action."),
        p("Spells (Copycat Techniques)", "You can expend 1 or more of its charges to cast one of the following spells from it without needing to expend material components: Enhance Ability (1 charge), Mirror Image (2 charges), Bestow Curse (3 charges), Polymorph (4 charges), Skill Empowerment (5 charges), and True Polymorph (6 charges). The devil fruit regains expended charges daily at dawn."),
        p("Awakening (Double Trouble)", "Once you've awakened your power, you may copy 2 devil fruits at once using the Copy Curse ability.")
      ].join("") },
      type: { value: "", subtype: "" }
    },
    flags: {}
  };
}
