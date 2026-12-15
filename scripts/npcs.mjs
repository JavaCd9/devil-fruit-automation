/*
 * Pirate NPCs by CoolG: Tinkerer [Rookie], Pirate Elite [Officer], Pirate Tank [Rookie], Pirate Medic [Rookie]; plus the
 * Elbaf Snow Giant (giant.mjs).
 *
 * Built into the world compendium "D&DF NPCs (Automated)". Every number on the sheet comes from the actor's own
 * abilities, proficiency bonus and equipped items, so swapping a weapon or changing a score keeps working. The special
 * features are found by their identifier (dfa-npc-…), so they also work if you drag one onto another creature.
 *
 *   Tinker / Gadget Barrage / Arcane Overcharge   trinkets that store a spell; barrage damage; +2d6 once per short rest
 *   Pirate Raid                                   melee advantage when an ally is next to the target
 *   Dirty Fighting                                bonus-action shove or disarm (STR or DEX save)
 *   Suave Defense                                 + CHA to AC in light or no armor and no shield
 *   Variant: Devil Fruit User                     CR +2 while it holds a devil fruit
 *   Reckless Courage / Gritty Resilience / Brute  tank features
 *   Battlefield Medic / Extra Bandage             group heal and temp HP on every heal
 */
import { MODULE, C, eff, notify, esc, chat, gm, registerOp, tokenOf, distance, formDialog, selectField, confirm, fruitFlag } from "./common.mjs";
import { A } from "./build.mjs";
import { snowGiant } from "./giant.mjs";

export const NPC_PACK = "ddf-automated-npcs";
export const ID = key => `dfa-npc-${key}`;
export const iid = key => ("dfn" + key.replace(/[^A-Za-z0-9]/g, "") + "0000000000000000").slice(0, 16);
const npcKey = item => item?.flags?.[MODULE]?.npc;
const feature = (actor, key) => actor?.items.find(i => i.system?.identifier === ID(key));
const isAlly = (a, b) => a.document.disposition === b.document.disposition && a !== b;
const incapacitated = a => ["incapacitated", "unconscious", "paralyzed", "petrified", "stunned", "dead"].some(s => a?.statuses?.has(s));

/* ================================================================ */
/*  Data                                                             */
/* ================================================================ */

const SPELLS = {
  "Acid Splash": "dnd5e.spells24", "Fire Bolt": "dnd5e.spells24", "Mage Hand": "dnd5e.spells24", "Ray of Frost": "dnd5e.spells24",
  "Shocking Grasp": "dnd5e.spells24", "Magic Missile": "dnd5e.spells24", "Shield": "dnd5e.spells24", "Scorching Ray": "dnd5e.spells24",
  "Mirror Image": "dnd5e.spells24", "Misty Step": "dnd5e.spells24",
  "Catapult": "yaisoulas-book-of-spells.yaisoulas-book-of-spells", "Tasha's Caustic Brew": "yaisoulas-book-of-spells.yaisoulas-book-of-spells"
};

export async function fromPack(pack, name) {
  const p = game.packs.get(pack);
  const e = p && (await p.getIndex()).find(i => i.name === name);
  if (!e) throw new Error(`${name} not found in ${pack}`);
  const d = (await p.getDocument(e._id)).toObject();
  delete d._id; delete d.folder;
  d._stats = { ...(d._stats ?? {}), compendiumSource: p.getUuid(e._id) };
  return d;
}

async function weapon(kind) {
  let w;
  if (kind === "saber") {
    w = await fromPack("dnd5e.equipment24", "Scimitar");
    Object.assign(w, { name: "Saber" });
    w.system.damage.base.denomination = 8;
    w.system.properties = (w.system.properties ?? []).filter(p => p !== "lgt");
    w.system.identifier = "saber";
  } else if (kind === "pistol") w = await fromPack("dnd5e.equipment24", "Pistol");
  else if (kind === "greatclub") w = await fromPack("dnd5e.items", "Greatclub");
  w.system.equipped = true;
  w.system.proficient = 1;
  w.system.mastery = "";
  if (kind === "pistol") w.system.properties = (w.system.properties ?? []).filter(p => p !== "amm"); // no bullets to track on NPCs
  return w;
}

const armor = (name, ac) => ({
  name, type: "equipment", img: "icons/equipment/chest/shirt-collared-brown.webp",
  system: { type: { value: "light", baseItem: "" }, armor: { value: ac, dex: null, magicalBonus: null }, equipped: true, proficient: 1,
    description: { value: `<p>Light armor: AC ${ac} + Dexterity modifier.</p>` } }
});

/** A monster feature. `o.uses` [max, period]; `o.activities` from A(); `o.effects` transfer effects. */
export function feat(key, name, html, o = {}) {
  return {
    _id: iid(key), name, type: "feat", img: o.img ?? "icons/svg/book.svg",
    system: {
      identifier: ID(key), description: { value: html }, type: { value: "monster", subtype: "" },
      activation: { type: o.act ?? "", value: null, condition: "" },
      uses: o.uses ? { spent: 0, max: String(o.uses[0]), recovery: [{ period: o.uses[1], type: "recoverAll" }] } : { spent: 0, max: "", recovery: [] },
      activities: Object.fromEntries((o.activities ?? []).map(a => [a._id, a]))
    },
    effects: (o.effects ?? []).map(e => ({ ...e, transfer: true })),
    flags: { [MODULE]: { npc: key } }
  };
}

/** Save activity whose DC is 8 + the ability's modifier + proficiency (changes with the actor). */
function saveAct(key, name, abilities, dcAbility, o = {}) {
  const a = A(key, "save", name, { act: o.act ?? "action", range: o.range ?? 5, affects: ["creature", 1], img: o.img, sort: o.sort });
  a._id = iid(key);
  a.save = { ability: abilities, dc: { calculation: dcAbility, formula: "" } };
  a.damage = { onSave: "none", parts: [] };
  return a;
}
function useAct(key, name, o = {}) {
  const a = A(key, "utility", name, o);
  a._id = iid(key);
  return a;
}

export const P = s => `<p>${s}</p>`;

const SUAVE = () => feat("suave", "Suave Defense",
  P("While wearing light or no armor and wielding no shield, its AC includes its Charisma modifier."),
  { img: "icons/equipment/chest/shirt-collared-brown.webp",
    effects: [eff({ name: "Suave Defense", img: "icons/equipment/chest/shirt-collared-brown.webp",
      changes: [C("system.attributes.ac.bonus", "add", "+ @abilities.cha.mod")], flags: { suave: true },
      desc: "+ CHA modifier to AC (switched off automatically in medium or heavy armor or with a shield)." })] });

/** Yaisoula's Catapult and Tasha's Caustic Brew have no damage set up; give the Tinkerer's copies working activities. */
function automateSpell(s) {
  const dice = (number, denomination, type, scale) => ({ number, denomination, bonus: "", types: [type], custom: { enabled: false, formula: "" },
    scaling: { mode: scale ? "whole" : "", number: scale ? 1 : null, formula: "" } });
  const spellSave = (key, o) => {
    const a = A(key, "save", s.name, o);
    a._id = iid(key);
    a.save = { ability: ["dex"], dc: { calculation: "spellcasting", formula: "" } };
    a.consumption.spellSlot = true;
    a.midiProperties = { confirmTargets: "default" };
    return a;
  };
  if (s.name === "Catapult") {
    const a = spellSave("catapult", { range: 60, affects: ["creature", 1], img: s.img });
    a.damage = { onSave: "none", parts: [dice(3, 8, "bludgeoning", true)] };
    s.system.activities = { [a._id]: a };
  } else if (s.name === "Tasha's Caustic Brew") {
    const effId = iid("causticfx");
    const a = spellSave("causticbrew", { template: ["line", 30, 5], affects: ["creature"], img: s.img, minutes: 1, effects: [effId] });
    a.duration.concentration = true;
    a.damage = { onSave: "none", parts: [] };
    s.system.activities = { [a._id]: a };
    s.effects = [eff({ id: effId, name: "Caustic Brew", img: s.img, seconds: 60,
      changes: [C("flags.midi-qol.OverTime", "custom", "turn=start,damageRoll=2d4,damageType=acid,label=Caustic Brew (acid)")],
      desc: "Covered in acid: 2d4 acid damage at the start of each of its turns until it (or a creature next to it) uses an action to scrape it off." })];
    foundry.utils.setProperty(s, `flags.${MODULE}.damageType`, "acid");
  }
}

async function tinkerer() {
  const spells = [];
  for (const n of Object.keys(SPELLS)) {
    const s = await fromPack(SPELLS[n], n);
    s.system.method = "spell"; s.system.prepared = 1;
    automateSpell(s);
    spells.push(s);
  }
  return {
    name: "Tinkerer [Rookie]", img: "icons/svg/mystery-man.svg",
    abilities: { str: 12, dex: 14, con: 12, int: 16, wis: 12, cha: 12 }, saves: ["dex", "int"],
    skills: ["arc", "inv", "prc"], cr: 5, hp: [58, "12d8 + 4"], subtype: "Marine or Pirate", alignment: "Any alignment",
    languages: "Common (plus Pirate Cipher if applicable)", spellcasting: "int", spellLevel: 5, slots: { spell1: 4, spell2: 3, spell3: 0 },
    items: [
      armor("Thick Shirt", 11),
      feat("tinker", "Tinker",
        P("The Tinkerer can create 1 trinket per short rest that stores a single spell of 1st or 2nd level. The spell can be released as a ranged attack within 60 ft.") +
        P("<em>Automation:</em> pick one of its 1st- or 2nd-level spells; a Trinket item appears on the sheet. Use the trinket to release the spell (no slot spent)."),
        { img: "icons/tools/hand/screwdriver-steel-grey.webp", uses: [1, "sr"], act: "action",
          activities: [useAct("tinker", "Create Trinket", { charges: 1, img: "icons/tools/hand/screwdriver-steel-grey.webp" })] }),
      feat("gadgetbarrage", "Gadget Barrage",
        P("As an action, the Tinkerer can unleash all active trinkets targeting creatures within 30 feet. Each gadget deals 1d6 + INT modifier of the chosen spell's damage type.") +
        P("<em>Automation:</em> target creatures within 30 ft first; the trinkets are shared out between them in turn and used up."),
        { img: "icons/weapons/thrown/bomb-fuse-black-grey.webp", act: "action",
          activities: [useAct("gadgetbarrage", "Gadget Barrage", { range: 30, img: "icons/weapons/thrown/bomb-fuse-black-grey.webp" })] }),
      feat("overcharge", "Arcane Overcharge",
        P("Once per short rest, when the Tinkerer hits with a spell or gadget, add +2d6 damage of the spell's type.") +
        P("<em>Automation:</em> MidiQOL offers the +2d6 on spell attack hits; Gadget Barrage asks before it rolls."),
        { img: "icons/magic/lightning/bolt-strike-blue.webp", uses: [1, "sr"],
          effects: [eff({ name: "Arcane Overcharge", img: "icons/magic/lightning/bolt-strike-blue.webp", flags: { overcharge: true },
            changes: [
              C("flags.midi-qol.optional.overcharge.label", "override", "Arcane Overcharge (+2d6)"),
              C("flags.midi-qol.optional.overcharge.damage.msak", "override", "2d6"),
              C("flags.midi-qol.optional.overcharge.damage.rsak", "override", "2d6"),
              C("flags.midi-qol.optional.overcharge.count", "override", `ItemUses.identifier.${ID("overcharge")}`)
            ] })] }),
      ...spells
    ]
  };
}

async function elite() {
  return {
    name: "Pirate Elite [Officer]", img: "icons/svg/mystery-man.svg",
    abilities: { str: 14, dex: 16, con: 16, int: 10, wis: 11, cha: 12 }, saves: ["dex", "con"],
    skills: ["ath", "itm"], cr: 5, hp: [75, "10d8 + 30"], subtype: "any race", alignment: "Any non-lawful alignment", languages: "Common",
    items: [
      armor("Thick Shirt", 11), await weapon("saber"), await weapon("pistol"),
      feat("multiattack", "Multiattack", P("The officer makes two melee attacks."), { img: "icons/skills/melee/blade-tips-triple-steel.webp", act: "action" }),
      feat("raid", "Pirate Raid",
        P("The Pirate Elite has advantage on melee attack rolls if one or more of the Pirate's allies are within 5 ft. of the Pirate Elite's target and the ally isn't incapacitated.") +
        P("<em>Automation:</em> allies are tokens with the same disposition; MidiQOL adds the advantage."),
        { img: "icons/skills/social/diplomacy-handshake-yellow.webp" }),
      feat("dirty", "Dirty Fighting",
        P("As a bonus action, the officer can attempt to shove or disarm a creature.") +
        P("<em>Automation:</em> the target makes a Strength or Dexterity save (DC 8 + STR + proficiency). Shove: prone or pushed 5 ft. Disarm: its weapon is unequipped."),
        { img: "icons/skills/melee/unarmed-punch-fist.webp", act: "bonus",
          activities: [
            saveAct("shove", "Dirty Fighting: Shove", ["str", "dex"], "str", { act: "bonus", img: "icons/skills/melee/unarmed-punch-fist.webp", sort: 1 }),
            saveAct("disarm", "Dirty Fighting: Disarm", ["str", "dex"], "str", { act: "bonus", img: "icons/weapons/swords/sword-broken-steel.webp", sort: 2 })
          ] }),
      SUAVE(),
      feat("dfuser", "Variant: Devil Fruit User",
        P("If the Pirate Elite has consumed a Devil Fruit, it gains an Uncommon or Rare Fruit power, granting the Pirate Elite any weaknesses, abilities, and spells it gives. Its CR also increases by 2.") +
        P("<em>Automation:</em> drop a devil fruit on it and its CR goes up by 2 (back down when the fruit is removed)."),
        { img: "icons/consumables/fruit/pomegranate-red.webp" })
    ]
  };
}

async function tank() {
  return {
    name: "Pirate Tank [Rookie]", img: "icons/svg/mystery-man.svg",
    abilities: { str: 16, dex: 14, con: 14, int: 10, wis: 11, cha: 10 }, saves: ["str", "con"],
    skills: ["ath", "itm"], cr: 3, hp: [55, "7d10 + 14"], subtype: "any race", alignment: "Any non-lawful alignment", languages: "Common, Thieves' Cant",
    items: [
      armor("Light Bulletproof Shirt", 12), await weapon("greatclub"),
      feat("reckless", "Reckless Courage",
        P("The pirate can give itself advantage on melee attack rolls during its turn, but attack rolls against it have advantage until the start of its next turn."),
        { img: "icons/skills/melee/strike-axe-blood-red.webp", act: "special",
          activities: [useAct("reckless", "Reckless Courage", { act: "special", img: "icons/skills/melee/strike-axe-blood-red.webp" })] }),
      feat("gritty", "Gritty Resilience",
        P("When the pirate takes damage from a single source of 10 or less, it reduces that damage by 2."),
        { img: "icons/magic/defensive/shield-barrier-blue.webp" }),
      feat("brute", "Brute",
        P("A melee weapon attack deals one extra die of its damage when the pirate hits with it.") +
        P("<em>Automation:</em> added to every melee weapon damage roll, using that weapon's own die."),
        { img: "icons/skills/melee/hand-grip-staff-yellow-brown.webp" })
    ]
  };
}

async function medic() {
  return {
    name: "Pirate Medic [Rookie]", img: "icons/svg/mystery-man.svg",
    abilities: { str: 10, dex: 14, con: 18, int: 12, wis: 14, cha: 10 }, saves: ["con", "wis"],
    skills: ["med", "slt", "itm"], cr: 4, hp: [68, "8d8 + 32"], subtype: "any race", alignment: "Any non-lawful alignment", languages: "Common",
    items: [
      armor("Thick Shirt", 11), await weapon("saber"), await weapon("pistol"), SUAVE(),
      feat("bandage", "Extra Bandage", P("Any ally healed by the Pirate Medic gains 1d6 temporary hit points."), { img: "icons/commodities/cloth/bandage-roll-white.webp" }),
      feat("medic", "Battlefield Medic",
        P("As a bonus action, the sawbones can restore 9 (2d8) HP to all allies within 30 ft. (3/day).") +
        P("<em>Automation:</em> one 2d8 roll heals every allied token (same disposition) within 30 ft."),
        { img: "icons/magic/life/cross-worn-green.webp", act: "bonus", uses: [3, "day"],
          activities: [useAct("medic", "Battlefield Medic", { act: "bonus", charges: 1, range: 30, img: "icons/magic/life/cross-worn-green.webp" })] })
    ]
  };
}

function actorData(s) {
  const abilities = {};
  for (const [k, v] of Object.entries(s.abilities)) abilities[k] = { value: v, proficient: s.saves.includes(k) ? 1 : 0 };
  const skills = Object.fromEntries(s.skills.map(k => [k, { value: 1, ability: CONFIG.DND5E.skills[k]?.ability ?? "" }]));
  const spells = Object.fromEntries(Object.entries(s.slots ?? {}).map(([k, v]) => [k, { value: v, override: v }]));
  const data = {
    name: s.name, type: "npc", img: s.img,
    prototypeToken: { name: s.name.replace(/\s*\[.*\]$/, ""), actorLink: false, disposition: -1, texture: { src: s.img } },
    system: {
      abilities, skills, spells,
      attributes: { hp: { value: s.hp[0], max: s.hp[0], formula: s.hp[1] }, ac: { calc: "default" }, movement: { walk: 30, units: "ft" },
        spellcasting: s.spellcasting ?? "" },
      details: { cr: s.cr, type: { value: "humanoid", subtype: s.subtype }, alignment: s.alignment, spellLevel: s.spellLevel ?? 0,
        biography: { value: "<p><em>Created by CoolG.</em></p>" } },
      traits: { languages: { value: [], custom: s.languages } }
    },
    items: s.items,
    flags: { [MODULE]: { npcSheet: true } }
  };
  if (s.extra) foundry.utils.mergeObject(data, s.extra);
  return data;
}

export async function buildNpcs(ensurePack, fruitItems = []) {
  const pack = await ensurePack(NPC_PACK, "Actor", "D&DF NPCs (Automated)");
  const specs = [await tinkerer(), await elite(), await tank(), await medic()];
  try { const g = await snowGiant(fruitItems); if (g) specs.push(g); } catch (err) { console.error(MODULE, err); notify(`Couldn't build the Elbaf Snow Giant: ${err.message}`, "warn"); }
  await Actor.implementation.createDocuments(specs.map(actorData), { pack: pack.collection });
  return specs.length;
}

/* ================================================================ */
/*  Tinkerer                                                         */
/* ================================================================ */

const spellDamageType = spell => {
  if (spell?.flags?.[MODULE]?.damageType) return spell.flags[MODULE].damageType;
  for (const a of spell?.system.activities ?? []) for (const p of a.damage?.parts ?? []) { const t = [...(p.types ?? [])][0]; if (t && t !== "healing") return t; }
  return "force";
};
const trinkets = actor => actor.items.filter(i => i.flags?.[MODULE]?.trinket);

async function createTrinket(actor, item, activity) {
  const spells = actor.items.filter(i => i.type === "spell" && [1, 2].includes(i.system.level));
  const refund = () => item.update({ "system.uses.spent": Math.max(0, (item.system.uses.spent ?? 0) - 1) });
  if (!spells.length) { notify(`${actor.name} has no 1st- or 2nd-level spells to store.`, "warn"); return refund(); }
  const res = await formDialog("Tinker", selectField("spell", "Store which spell in the trinket?",
    spells.map(s => ({ value: s.id, label: `${s.name} (level ${s.system.level})` })), spells[0].id));
  if (!res) return refund();
  const spell = actor.items.get(res.spell);
  const type = spellDamageType(spell);
  const release = useAct("release", "Release Trinket", { range: 60, img: spell.img });
  await actor.createEmbeddedDocuments("Item", [{
    name: `Trinket (${spell.name})`, type: "consumable", img: "icons/tools/hand/screwdriver-steel-grey.webp",
    system: { type: { value: "trinket" }, quantity: 1, identifier: "dfa-npc-trinket",
      description: { value: `<p>Stores <b>${esc(spell.name)}</b> (${esc(CONFIG.DND5E.damageTypes[type]?.label ?? type)}). Use it to release the spell at a target within 60 ft; Gadget Barrage uses it up for 1d6 + INT modifier ${esc(type)} damage.</p>` },
      activities: { [release._id]: release } },
    flags: { [MODULE]: { trinket: { spellId: spell.id, spellName: spell.name, level: spell.system.level, type } } }
  }]);
  chat(actor, "Tinker", P(`${esc(actor.name)} builds a trinket holding <b>${esc(spell.name)}</b>.`));
}

async function releaseTrinket(actor, trinket) {
  const t = trinket.flags[MODULE].trinket;
  const spell = actor.items.get(t.spellId) ?? actor.items.find(i => i.type === "spell" && i.name === t.spellName);
  if (!spell) return notify(`The trinket's spell (${t.spellName}) is no longer on ${actor.name}.`, "warn");
  const act = spell.system.activities.find(a => a.type !== "utility") ?? spell.system.activities.contents[0];
  await trinket.delete();
  await act.use({ consume: { spellSlot: false, resources: false }, spell: { slot: `spell${t.level}` } }, { configure: false });
}

async function gadgetBarrage(actor) {
  const gadgets = trinkets(actor);
  if (!gadgets.length) return notify(`${actor.name} has no active trinkets.`, "warn");
  const self = tokenOf(actor);
  const targets = [...game.user.targets].filter(t => t.actor && (!self || distance(self, t) <= 30));
  if (!targets.length) return notify("Gadget Barrage: target one or more creatures within 30 ft first.", "warn");
  const oc = feature(actor, "overcharge");
  const useOc = oc && (oc.system.uses.value ?? 0) > 0 &&
    await confirm("Arcane Overcharge", `<p>Add <b>+2d6</b> to the first gadget (${esc(gadgets[0].flags[MODULE].trinket.type)})? Once per short rest.</p>`);
  if (useOc) await oc.update({ "system.uses.spent": (oc.system.uses.spent ?? 0) + 1 });
  const rows = [], data = actor.getRollData();
  for (const [i, g] of gadgets.entries()) {
    const t = g.flags[MODULE].trinket, target = targets[i % targets.length];
    const roll = await new Roll(`1d6 + @abilities.int.mod${i === 0 && useOc ? " + 2d6" : ""}`, data).evaluate();
    await gm("applyDamage", target.actor.uuid, [{ value: roll.total, type: t.type }]);
    rows.push(`<li>${esc(t.spellName)} → <b>${esc(target.name)}</b>: ${roll.total} ${esc(t.type)} <span class="dfa-muted">(${esc(roll.result)})</span></li>`);
  }
  await actor.deleteEmbeddedDocuments("Item", gadgets.map(g => g.id));
  chat(actor, "Gadget Barrage", `<ul>${rows.join("")}</ul>`);
}

/* ================================================================ */
/*  Elite / Medic / Tank                                             */
/* ================================================================ */

registerOp("updateItem", async (itemUuid, update) => (await fromUuid(itemUuid))?.update(update));

async function dirtyFighting(actor, activity, workflow) {
  const failed = [...(workflow.failedSaves ?? [])].map(t => t.object ?? t).filter(t => t?.actor);
  const self = tokenOf(actor);
  for (const t of failed) {
    if (activity.id === iid("shove")) {
      const res = await formDialog("Dirty Fighting: Shove", selectField("how", `${t.name} failed the save. Shove it:`,
        [{ value: "prone", label: "Knock prone" }, { value: "push", label: "Push 5 ft away" }], "prone"));
      if (!res) continue;
      let text = `${esc(t.name)} is knocked prone.`;
      if (res.how === "prone") await gm("addStatus", t.actor.uuid, "prone");
      else if (self) {
        const dx = Math.sign(Math.round(t.center.x - self.center.x)), dy = Math.sign(Math.round(t.center.y - self.center.y));
        const g = canvas.grid.size, x = t.document.x + dx * g, y = t.document.y + dy * g;
        const cx = x + t.w / 2, cy = y + t.h / 2;
        const blocker = canvas.tokens.placeables.find(o => o !== t && o.actor && !o.document.hidden && o.bounds.contains(cx, cy));
        if (blocker) text = `${esc(t.name)} can't be pushed: ${esc(blocker.name)} is in the way.`;
        else { await gm("moveToken", t.document.uuid, x, y); text = `${esc(t.name)} is pushed 5 ft.`; }
      }
      chat(actor, "Dirty Fighting", P(text));
    } else {
      const w = t.actor.items.find(i => i.type === "weapon" && i.system.equipped);
      if (w) await gm("updateItem", w.uuid, { "system.equipped": false });
      chat(actor, "Dirty Fighting", P(w ? `${esc(t.name)} is disarmed: <b>${esc(w.name)}</b> drops (unequipped).` : `${esc(t.name)} holds no equipped weapon.`));
    }
  }
}

async function reckless(actor, item) {
  const old = actor.effects.filter(e => e.flags?.[MODULE]?.reckless).map(e => e.id);
  if (old.length) await actor.deleteEmbeddedDocuments("ActiveEffect", old);
  await actor.createEmbeddedDocuments("ActiveEffect", [eff({
    name: "Reckless Courage", img: "icons/skills/melee/strike-axe-blood-red.webp", origin: item.uuid,
    rounds: game.combat?.started ? 1 : undefined, seconds: game.combat?.started ? undefined : 6, flags: { reckless: true },
    changes: [C("flags.midi-qol.advantage.attack.mwak", "override", "1"), C("flags.midi-qol.grants.advantage.attack.all", "override", "1")],
    desc: "Advantage on melee attacks this turn; attacks against it have advantage until the start of its next turn."
  })]);
}

const allyTokensWithin = (actor, feet) => {
  const self = tokenOf(actor);
  if (!self) return [];
  return canvas.tokens.placeables.filter(t => t.actor && !t.document.hidden && isAlly(self, t) && distance(self, t) <= feet
    && t.actor.system.attributes?.hp && !t.actor.statuses.has("dead"));
};

async function bandage(actor, targets) {
  if (!feature(actor, "bandage")) return [];
  const out = [];
  for (const a of targets) {
    const r = await new Roll("1d6").evaluate();
    await gm("applyDamage", a.uuid, [{ value: r.total, type: "temphp" }]);
    out.push(`${esc(a.name)} +${r.total} temp HP`);
  }
  return out;
}

async function battlefieldMedic(actor) {
  const allies = allyTokensWithin(actor, 30);
  if (!allies.length) return notify("Battlefield Medic: no allies within 30 ft.", "info");
  const roll = await new Roll("2d8").evaluate();
  for (const t of allies) await gm("applyDamage", t.actor.uuid, [{ value: roll.total, type: "healing" }]);
  const temp = await bandage(actor, allies.map(t => t.actor));
  chat(actor, "Battlefield Medic", P(`Restores <b>${roll.total}</b> HP (2d8: ${roll.dice[0].results.map(x => x.result).join(" + ")}) to ${allies.map(t => esc(t.name)).join(", ")}.`) +
    (temp.length ? P(`Extra Bandage: ${temp.join(", ")}.`) : ""));
}

/* ================================================================ */
/*  Hooks                                                            */
/* ================================================================ */

const recent = new Map();
const once = uuid => { const now = Date.now(); if ((recent.get(uuid) ?? 0) > now - 1500) return false; recent.set(uuid, now); return true; };
const run = p => Promise.resolve(p).catch(err => { console.error(MODULE, err); notify(err.message, "error"); });

/** Suave Defense is on only in light or no armor and without a shield. */
async function syncSuave(actor) {
  // The effect lives on the feature item (transferred to the actor), so look there.
  const e = feature(actor, "suave")?.effects.find(x => x.flags?.[MODULE]?.suave);
  if (!e) return;
  const worn = actor.items.filter(i => i.type === "equipment" && i.system.equipped);
  const blocked = worn.some(i => ["medium", "heavy", "shield"].includes(i.system.type?.value));
  if (e.disabled !== blocked) await e.update({ disabled: blocked });
}

const isFruitItem = i => !!fruitFlag(i)?.fruit || (i.type === "feat" && /\bno mi\b/i.test(i.name) && !npcKey(i));
async function syncFruitCR(actor) {
  if (!feature(actor, "dfuser")) return;
  const has = actor.items.some(isFruitItem);
  const bumped = actor.getFlag(MODULE, "dfUserCR");
  const cr = Number(actor.system.details.cr) || 0;
  if (has && bumped === undefined) await actor.update({ "system.details.cr": cr + 2, [`flags.${MODULE}.dfUserCR`]: cr });
  else if (!has && bumped !== undefined) await actor.update({ "system.details.cr": bumped, [`flags.${MODULE}.-=dfUserCR`]: null });
}

export function registerNpcHooks() {
  Hooks.on("dnd5e.postUseActivity", activity => {
    const actor = activity.actor, item = activity.item;
    if (!actor || !once(activity.uuid)) return;
    if (item.flags?.[MODULE]?.trinket) return run(releaseTrinket(actor, item));
    const id = activity.id;
    if (id === iid("tinker")) run(createTrinket(actor, item, activity));
    else if (id === iid("gadgetbarrage")) run(gadgetBarrage(actor));
    else if (id === iid("reckless")) run(reckless(actor, item));
    else if (id === iid("medic")) run(battlefieldMedic(actor));
  });

  Hooks.on("midi-qol.RollComplete", workflow => {
    const activity = workflow.activity, actor = workflow.actor;
    if (!activity || !actor) return;
    if ([iid("shove"), iid("disarm")].includes(activity.id)) return run(dirtyFighting(actor, activity, workflow));
    // Extra Bandage: any other healing this actor does.
    if (feature(actor, "bandage") && activity.id !== iid("medic") && (activity.type === "heal" || activity.damage?.parts?.some(p => p.types?.has?.("healing")))) {
      const healed = [...(workflow.targets ?? [])].map(t => (t.object ?? t).actor).filter(a => a && a !== actor);
      if (healed.length) run(bandage(actor, healed).then(r => r.length && chat(actor, "Extra Bandage", P(r.join(", ") + "."))));
    }
  });

  // Pirate Raid: advantage on melee attacks when a conscious ally is next to the target.
  Hooks.on("midi-qol.preAttackRollConfig", workflow => {
    const actor = workflow.actor, activity = workflow.activity;
    if (!feature(actor, "raid") || activity?.attack?.type?.value !== "melee") return;
    const self = tokenOf(actor);
    const target = [...(workflow.targets ?? [])].map(t => t.object ?? t)[0];
    if (!self || !target) return;
    const helper = canvas.tokens.placeables.find(t => t !== self && t !== target && t.actor && isAlly(self, t) && !incapacitated(t.actor) && distance(t, target) <= 5);
    if (helper) workflow.attackRollModifierTracker.advantage.add("pirate-raid", `Pirate Raid (${helper.name})`);
  });

  // Brute: one extra die of the weapon's damage on melee weapon hits.
  Hooks.on("dnd5e.preRollDamageV2", config => {
    const activity = config.subject, item = activity?.item;
    if (item?.type !== "weapon" || activity?.attack?.type?.value !== "melee" || !feature(item.actor, "brute")) return;
    const base = item.system.damage?.base;
    const die = base?.denomination || Number(/d(\d+)/.exec(base?.custom?.formula ?? "")?.[1]) || 0;
    if (die && config.rolls?.[0]?.parts) config.rolls[0].parts.push(`1d${die}`);
  });

  // Gritty Resilience: a single source of 10 or less is reduced by 2.
  // Both dnd5e and MidiQOL work damage out through actor.calculateDamage; MidiQOL calls it again on results it already
  // calculated, so reduced entries are tagged and never reduced twice.
  const NOT_DAMAGE = new Set(["healing", "temphp", "maximum", "vitality", "midi-none", "none"]);
  Hooks.on("dnd5e.calculateDamage", (actor, damages) => {
    if (!feature(actor, "gritty") || !Array.isArray(damages) || damages.some(d => d.dfaGritty)) return;
    const hurt = damages.filter(d => !NOT_DAMAGE.has(d.type) && d.value > 0);
    const total = hurt.reduce((s, d) => s + d.value, 0);
    if (!(total > 0) || total > 10) return;
    let cut = Math.min(2, total);
    for (const d of hurt.sort((a, b) => b.value - a.value)) { const c = Math.min(cut, d.value); d.value -= c; cut -= c; if (!cut) break; }
    for (const d of damages) d.dfaGritty = true;
    if (typeof damages.amount === "number") damages.amount = Math.max(0, damages.amount - Math.min(2, total));
  });

  for (const h of ["createItem", "updateItem", "deleteItem"]) Hooks.on(h, (item, changes, opts, userId) => {
    if (typeof opts === "string") userId = opts; // delete/create hooks: (item, options, userId)
    if (userId !== game.user.id || !(item.parent instanceof Actor)) return;
    run(syncSuave(item.parent));
    run(syncFruitCR(item.parent));
  });
}
