/*
 * Builds the world compendiums "Devil Fruits — Automated" (items) and "Devil Fruits — Forms" (beast stat blocks)
 * from the installed D&DF modules. Descriptions and stat blocks are copied from your installed packs;
 * this file only adds activities, effects and automation flags.
 */
import { MODULE, EXP_PACK, BASE_PACK, ITEM_PACK, ACTOR_PACK, C, eff, notify } from "./common.mjs";
import { kopiItemData } from "./copycat.mjs";
import { SMOKE_STRIKE, LOGIA_IGNORE_RESISTANCE } from "./smoke.mjs";
import { buildNpcs } from "./npcs.mjs";
import { mysteryBoxItem } from "./mystery.mjs";

/* ---------------------------------------------------------------- */
/*  Activity builder (dnd5e 6 schema; omitted fields use defaults)   */
/* ---------------------------------------------------------------- */

export const aid = key => ("dfa" + key.replace(/[^A-Za-z0-9]/g, "") + "0000000000000000").slice(0, 16);
const part = (formula, types) => ({ number: null, denomination: null, bonus: "", types, custom: { enabled: true, formula }, scaling: { mode: "", number: null, formula: "" } });

export function A(key, type, name, o = {}) {
  const a = {
    _id: aid(key), type, name, img: o.img ?? "", sort: o.sort ?? 0,
    activation: { type: o.act ?? "action", value: ["none", "special"].includes(o.act) ? null : 1, condition: o.cond ?? "", override: false },
    consumption: { targets: [], scaling: { allowed: false, max: "" }, spellSlot: true },
    description: { chatFlavor: o.flavor ?? "" },
    duration: { units: "inst", value: "", special: "", concentration: false, override: false },
    range: { units: "self", value: "", special: "", override: false },
    target: { template: { count: "", contiguous: false, type: "", size: "", width: "", height: "", units: "ft" }, affects: { count: "", type: "", choice: false, special: "" }, prompt: true, override: false },
    uses: { spent: 0, max: "", recovery: [] },
    useConditionText: o.useCond ?? "",
    midiProperties: { confirmTargets: "default", automationOnly: !!o.hidden, ...(o.midi ?? {}) }
  };
  if (type !== "cast") a.effects = (o.effects ?? []).map(id => ({ _id: id, onSave: false }));
  // Scripted abilities animate through fx.mjs; Automated Animations stays off for them unless the user enables it in AA's
  // menu for that activity. Cast activities create real spell items, which AA recognises by name.
  if (type !== "cast") a.flags = { autoanimations: { version: 5, isEnabled: false } };
  if (o.charges) a.consumption.targets.push({ type: "itemUses", target: "", value: String(o.charges), scaling: { mode: o.upcast ? "amount" : "", formula: "" } });
  if (o.upcast) a.consumption.scaling = { allowed: true, max: o.upcast };
  if (o.uses) {
    a.uses = { spent: 0, max: String(o.uses[0]), recovery: [{ period: o.uses[1], type: "recoverAll" }] };
    a.consumption.targets.push({ type: "activityUses", target: "", value: "1", scaling: { mode: "", formula: "" } });
  }
  if (o.range) a.range = { units: "ft", value: String(o.range), special: "", override: false };
  if (o.template) Object.assign(a.target.template, { type: o.template[0], size: String(o.template[1]), width: String(o.template[2] ?? "") });
  if (o.affects) Object.assign(a.target.affects, { type: o.affects[0] ?? "creature", count: String(o.affects[1] ?? "") });
  if (o.minutes) a.duration = { units: "minute", value: String(o.minutes), special: "", concentration: false, override: false };
  if (type === "attack") {
    a.attack = { ability: o.ability ?? "str", bonus: "", critical: { threshold: null }, flat: false, type: { value: "melee", classification: o.classification ?? "unarmed" } };
    a.damage = { critical: { bonus: "" }, includeBase: false, parts: o.damage };
  } else if (type === "save") {
    a.save = { ability: [o.save], dc: { calculation: "", formula: "@devilfruit.dc" } };
    a.damage = { onSave: o.half ? "half" : "none", parts: o.damage ?? [] };
  } else if (type === "damage") {
    a.damage = { critical: { allow: false, bonus: "" }, parts: o.damage };
  } else if (type === "cast") {
    a.spell = { uuid: o.spell, ability: "", challenge: { attack: null, save: null, override: true } /* set per holder by the sheet sync (dnd5e 5 takes numbers only) */, level: null, properties: ["material"], spellbook: true };
  }
  return a;
}

/** A cast activity costing `cost` charges, upcastable by +1 charge per level up to your highest devil fruit spell level. */
const cast = (key, name, uuid, cost, spellLevel, sort) =>
  A(key, "cast", name, { charges: cost, upcast: `max(0, @devilfruit.maxSpellLevel - ${spellLevel})`, spell: uuid, sort });

/** Same for a Logia fruit (Logia Charge Scaling: one spell level higher). */
const castL = (key, name, uuid, cost, spellLevel, sort) =>
  A(key, "cast", name, { charges: String(cost), upcast: `max(0, @devilfruit.logiaMaxSpellLevel - ${spellLevel})`, spell: uuid, sort });

const YAI = "Compendium.yaisoulas-book-of-spells.yaisoulas-book-of-spells.Item.";
const gmAwaken = sort => A("gmawaken", "utility", "Toggle Awakening (GM)", { act: "none", sort, img: "icons/magic/light/explosion-star-glow-orange.webp" });

/* ---------------------------------------------------------------- */
/*  Fruit specs                                                      */
/* ---------------------------------------------------------------- */

const ICON = {
  beast: "icons/creatures/abilities/paw-print-orange.webp",
  hybrid: "icons/creatures/abilities/dragon-breath-purple.webp",
  awaken: "icons/magic/light/explosion-star-glow-orange.webp",
  revert: "icons/magic/control/silhouette-hold-change-blue.webp",
  fist: "icons/skills/melee/unarmed-punch-fist.webp",
  tree: "icons/environment/wilderness/tree-oak.webp",
  love: "icons/magic/life/heart-pink.webp",
  gaze: "icons/magic/perception/eye-ringed-glow-angry-red.webp"
};

/** Activities shared by every Zoan fruit (Beast / Hybrid / Awakened / Revert). */
function zoanActivities(beastLabel) {
  return [
    A("beastform", "utility", `Beast Form: ${beastLabel}`, { uses: ["@prof", "dawn"], img: ICON.beast, sort: 1 }),
    A("hybridform", "utility", "Hybrid Form", { uses: ["@prof", "dawn"], img: ICON.hybrid, sort: 2 }),
    A("awakenform", "utility", "Awakened Form", { uses: [1, "lr"], img: ICON.awaken, sort: 3 }),
    A("revertform", "utility", "Revert to Human Form", { act: "bonus", img: ICON.revert, sort: 4 }),
    A("humanboost", "utility", "Human Form: Zoan Ability Boost (once)", { act: "none", img: "icons/magic/life/heart-glowing-red.webp", sort: 8 }),
    gmAwaken(9)
  ];
}
const zoanHandlers = { post: { [aid("beastform")]: "beastForm", [aid("hybridform")]: "hybridForm", [aid("awakenform")]: "awakenedForm", [aid("revertform")]: "revertForm", [aid("gmawaken")]: "toggleAwaken", [aid("humanboost")]: "humanBoost" },
  pre: { [aid("beastform")]: "notCursed", [aid("hybridform")]: "notCursed", [aid("awakenform")]: "requireAwakened" } };

/* Expanded Handbook (EHB) versions only. Lumberjack and Love have a single version. */
export const SPECS = [
  {
    key: "ankylosaurus-ehb", src: [EXP_PACK, "ej7AAUi2aCmjZzuP"], beast: [EXP_PACK, "hx9EonKp3lvYVKDK"], rarity: "veryRare",
    activities: () => zoanActivities("Ankylosaurus"), handlers: zoanHandlers, charges: false
  },
  {
    key: "nika-ehb", src: [EXP_PACK, "ufp1hrthYkgMj6aw"], rarity: "legendary", charges: true,
    gear4: [[EXP_PACK, "C1cO8DxkroOKezIR"], [EXP_PACK, "NSZ5wpFu80y7Nd6E"], [EXP_PACK, "knfaMxaJUP3Gwl6e"]],
    gear5: [EXP_PACK, "zp4udJq2pTlcQePi"],
    effects: [
      eff({ id: aid("rubberbody"), name: "Rubber Body", img: "icons/magic/lightning/bolt-strike-blue.webp", transfer: true,
        desc: "Immune to lightning damage and to bludgeoning damage from non-magical sources. Limbs stretch up to 30 feet: melee attacks reach 30 ft.",
        changes: [C("system.traits.di.value", "add", "lightning"), C("system.traits.di.value", "add", "bludgeoning"), C("system.traits.di.bypasses", "add", "mgc"),
          // Stretching limbs: every melee weapon attack (unarmed strikes included) reaches 30 ft. MidiQOL adds this to the
          // attack's own range/reach in its range check, so it tops each weapon up to exactly 30 ft (its evaluator has no Math). The fruit's own
          // abilities (Rubber Punch, Gear 3rd) already have their range.
          C("flags.midi-qol.range.mwak", "override", "((item.identifier ?? '').startsWith('dfa-') || (item.range?.value || item.range?.reach || 5) >= 30 ? 0 : 30 - (item.range?.value || item.range?.reach || 5))")] })
    ],
    activities: () => [
      A("rubberpunch", "attack", "Rubber Punch (Unarmed Strike)", { range: 30, affects: ["creature", 1], img: ICON.fist, sort: 1,
        damage: [part("(@devilfruit.rubber)d6 + @mod", ["bludgeoning"])] }),
      A("elastic", "utility", "Elastic Defense", { act: "reaction", img: "icons/magic/defensive/shield-barrier-deflect-teal.webp", sort: 2,
        useCond: `reaction === "isDamaged" && ["rwak","rsak"].includes(workflow?.activity?.actionType)` }),
      A("gear2", "utility", "Gear Second", { charges: 5, minutes: 1, img: "icons/magic/fire/flame-burning-skeleton-explosion.webp", sort: 3 }),
      A("gear3", "attack", "Gear Third", { charges: 5, template: ["line", 60, 10], affects: ["creature"], img: "icons/skills/melee/unarmed-punch-fist-yellow-red.webp", sort: 4,
        damage: [part("(@devilfruit.rubber)d6 + 6d6 + @mod", ["bludgeoning"])] }),
      A("gear4", "utility", "Gear Fourth", { charges: 11, img: "icons/creatures/abilities/bull-head-horned-glowing-red.webp", sort: 5 }),
      A("gear5", "utility", "Awakening: Gear Fifth (Nika)", { uses: [1, "day"], img: "icons/magic/light/explosion-star-glow-silhouette.webp", sort: 6 }),
      A("revertform", "utility", "Revert to Normal Form", { act: "bonus", img: ICON.revert, sort: 7 }),
      gmAwaken(9)
    ],
    handlers: {
      post: { [aid("elastic")]: "elasticDefense", [aid("gear2")]: "gearSecond", [aid("gear4")]: "gearFourth", [aid("gear5")]: "gearFifth", [aid("revertform")]: "revertForm", [aid("gmawaken")]: "toggleAwaken" },
      complete: { [aid("gear3")]: "gearThird" },
      pre: { [aid("gear5")]: "requireAwakened" }
    }
  },
  {
    key: "lumberjack", src: [EXP_PACK, "Prh3WRTQEcikPB2O"], charges: true, felling: true,
    effects: [
      eff({ id: aid("rootrestrain"), name: "Restrained by Tree Roots", img: "icons/magic/nature/root-vine-entangle-foot-green.webp", statuses: ["restrained"], rounds: 10 })
    ],
    activities: () => [
      A("treesurge", "utility", "Tree Surge", { charges: 1, range: 30, img: ICON.tree, sort: 1 }),
      A("felltree", "damage", "Fell Tree (Thrown Trunk)", { act: "bonus", template: ["line", 15, 5], affects: ["creature"], img: "icons/environment/wilderness/tree-spruce.webp", sort: 2,
        damage: [part("2d8", ["bludgeoning"])] }),
      A("treewalk", "utility", "Tree Walk", { act: "bonus", range: 30, img: "icons/magic/nature/tree-spirit-green.webp", sort: 3 }),
      cast("entangle", "Entangle (Tree Roots)", "Compendium.yaisoulas-book-of-spells.yaisoulas-book-of-spells.Item.A07DIDGtC31KisXy", 1, 1, 4),
      cast("barkskin", "Barkskin", "Compendium.dnd5e.spells.Item.JPwIEfgUPVebr5AH", 2, 2, 5),
      cast("heatmetal", "Heat Metal", "Compendium.dnd5e.spells.Item.2yHXEcrRbadZDr5M", 2, 2, 6),
      cast("ironwood", "Ironwood (Stoneskin)", "Compendium.yaisoulas-book-of-spells.yaisoulas-book-of-spells.Item.vfjPORNlbrS8hgs0", 3, 4, 7),
      cast("wallofpines", "Wall of Pines (Wall of Thorns)", "Compendium.dnd5e.spells.Item.AQsBc94ES7W7s7iG", 5, 6, 8),
      A("forestfrenzy", "utility", "Awakening: Forest Frenzy", { uses: [1, "day"], minutes: 1, img: "icons/magic/nature/trees-forest-glow-green.webp", sort: 9 }),
      A("rootlash", "utility", "Forest Frenzy: Root Lash", { act: "special", img: "icons/magic/nature/root-vine-entangle-foot-green.webp", sort: 10 }),
      A("rootlashsave", "save", "Root Lash (save)", { act: "special", save: "dex", affects: ["creature"], hidden: true, effects: [aid("rootrestrain")], sort: 11,
        damage: [part("2d8", ["bludgeoning"])] }),
      gmAwaken(12)
    ],
    handlers: {
      post: { [aid("treesurge")]: "treeSurge", [aid("felltree")]: "fellTree", [aid("treewalk")]: "treeWalk", [aid("forestfrenzy")]: "forestFrenzy", [aid("rootlash")]: "rootLash", [aid("gmawaken")]: "toggleAwaken" },
      pre: { [aid("forestfrenzy")]: "requireAwakened", [aid("rootlash")]: "requireFrenzy" }
    }
  },
  {
    key: "love", src: [EXP_PACK, "CJ22KuWG5nNgg8Qn"], charges: true,
    activities: () => [
      A("gaze", "save", "Petrifying Gaze", { save: "wis", range: 30, affects: ["creature", 1], img: ICON.gaze, sort: 1 }),
      A("gazecharmed", "save", "Petrifying Gaze (Love-Struck target)", { act: "bonus", save: "wis", range: 30, affects: ["creature", 1], img: ICON.gaze, sort: 2 }),
      A("release", "utility", "End Petrification", { act: "none", img: "icons/magic/control/debuff-chains-shackle-movement-red.webp", sort: 3 }),
      A("lovebeam", "save", "Love Beam", { charges: 3, save: "wis", template: ["cone", 30], affects: ["creature"], minutes: 1, img: ICON.love, sort: 4 }),
      cast("charmperson", "Charm Person", "Compendium.yaisoulas-book-of-spells.yaisoulas-book-of-spells.Item.1izvLz12eN8JNt21", 1, 1, 5),
      cast("enthrall", "Enthrall", "Compendium.dnd5e.spells.Item.30ZgXtijJVCxQk5N", 2, 2, 6),
      cast("holdperson", "Hold Person", "Compendium.yaisoulas-book-of-spells.yaisoulas-book-of-spells.Item.uB6I1mf7yDte4NbE", 2, 2, 7),
      cast("compulsion", "Compulsion", "Compendium.dnd5e.spells.Item.P6f1PPKPd9BCb742", 4, 4, 8),
      cast("dominate", "Dominate Person", "Compendium.yaisoulas-book-of-spells.yaisoulas-book-of-spells.Item.UEV2nl8TRREypURk", 5, 5, 9),
      A("arrowstorm", "utility", "Awakening: Love Arrow Storm", { uses: [1, "day"], img: "icons/magic/life/heart-cross-strong-flame-purple-orange.webp", sort: 10 }),
      A("arrowstormsave", "save", "Love Arrow Storm (save)", { act: "special", save: "dex", affects: ["creature"], hidden: true, sort: 11 }),
      gmAwaken(12)
    ],
    handlers: {
      post: { [aid("release")]: "endPetrification", [aid("arrowstorm")]: "loveArrowStorm", [aid("gmawaken")]: "toggleAwaken" },
      complete: { [aid("gaze")]: "gazeResult", [aid("gazecharmed")]: "gazeResult", [aid("lovebeam")]: "loveBeamResult", [aid("arrowstormsave")]: "arrowStormResult" },
      pre: { [aid("arrowstorm")]: "requireAwakened" },
      targeting: { [aid("gaze")]: "gazeTargets", [aid("gazecharmed")]: "gazeCharmedTargets", [aid("lovebeam")]: "beamTargets" }
    }
  },
  {
    // Not in any D&DF pack: the item text ships with this module (copycat.mjs).
    key: "kopi", data: kopiItemData, charges: true,
    activities: () => [
      A("copycurse", "utility", "Copy Curse", { range: 5, affects: ["creature", 1], minutes: 1, img: "icons/magic/control/mouth-smile-deception-purple.webp", sort: 1 }),
      A("dispelcopy", "utility", "Dispel Copied Fruit", { act: "bonus", img: "icons/magic/control/debuff-energy-snare-purple-pink.webp", sort: 2 }),
      cast("enhance", "Enhance Ability", "Compendium.yaisoulas-book-of-spells.yaisoulas-book-of-spells.Item.QUCMZWzBPQchplRi", 1, 2, 3),
      cast("mirrorimage", "Mirror Image", "Compendium.dnd5e.spells.Item.X4c8xCkmF8U9HUMz", 2, 2, 4),
      cast("bestowcurse", "Bestow Curse", "Compendium.dnd5e.spells.Item.pO4zGe5LmFIYqJiL", 3, 3, 5),
      cast("polymorph", "Polymorph", "Compendium.dnd5e.spells.Item.04nMsTWkIFvkbXlY", 4, 4, 6),
      cast("skillemp", "Skill Empowerment", "Compendium.yaisoulas-book-of-spells.yaisoulas-book-of-spells.Item.Ee9DvYWH7clTsq5t", 5, 5, 7),
      cast("truepoly", "True Polymorph", "Compendium.dnd5e.spells.Item.QbQZKoXOgHWN06aa", 6, 9, 8),
      gmAwaken(9)
    ],
    handlers: {
      post: { [aid("copycurse")]: "copyCurse", [aid("dispelcopy")]: "dispelCopy", [aid("gmawaken")]: "toggleAwaken" },
      pre: { [aid("copycurse")]: "copyTarget",
        ...Object.fromEntries(["enhance", "mirrorimage", "bestowcurse", "polymorph", "skillemp", "truepoly"].map(k => [aid(k), "notWhileCopied"])) }
    }
  },
  {
    // Moku Moku no Mi (Smoke): Very Rare Gaseous Logia, Logia Charge Scaling.
    key: "moku", src: [EXP_PACK, "xYdfqRzTJfD7EMvJ"], rarity: "veryRare", charges: "@devilfruit.logiaCharges",
    effects: [
      eff({ id: aid("logiaimmunity"), name: "Logia Immunity (Smoke)", img: "icons/magic/air/fog-gas-smoke-swirling-gray.webp", transfer: true,
        desc: "Immune to nonmagical bludgeoning, piercing and slashing damage. You see normally through smoke, cloud and fog obscurement. Your devil fruit spells and features ignore damage resistances (the GM decides counter-properties, like rubber against lightning).",
        changes: [LOGIA_IGNORE_RESISTANCE, C("system.traits.di.value", "add", "bludgeoning"), C("system.traits.di.value", "add", "piercing"), C("system.traits.di.value", "add", "slashing"),
          C("system.traits.di.bypasses", "add", "mgc")] }),
      eff({ id: aid("smokestrike"), name: "Smoke Strike", img: "icons/magic/air/air-smoke-casting.webp", transfer: true,
        desc: "Melee weapon attacks on your turn reach 30 ft.",
        // Same top-up as Nika's Rubber Body: MidiQOL adds this to the weapon's own reach.
        changes: [C("flags.midi-qol.range.mwak", "override", SMOKE_STRIKE)] })
    ],
    activities: () => {
      const acts = [
        A("elemental", "utility", "Elemental Form (Gaseous)", { uses: ["@prof", "lr"], img: "icons/magic/air/fog-gas-smoke-swirling-gray.webp", sort: 1 }),
        A("endelemental", "utility", "End Elemental Form", { act: "none", img: ICON.revert, sort: 2 }),
        A("magehand", "cast", "Smoke Strike: Mage Hand", { spell: "Compendium.dnd5e.spells.Item.Utk1OQRwYkMkFRD3", sort: 3 }),
        // At will at 1st level; each level above 1st costs 1 charge.
        A("fogcloud", "cast", "Smoke Screen (Fog Cloud)", { charges: "0", upcast: "max(0, @devilfruit.logiaMaxSpellLevel - 1)", spell: "Compendium.dnd5e.spells.Item.IBJmWjzbQGu7M4UX", sort: 4 }),
        A("smokeprison", "save", "Smoke Prison", { save: "str", affects: ["creature"], img: "icons/magic/air/fog-gas-smoke-dense-gray.webp", sort: 5 }),
        castL("mistystep", "Misty Step", "Compendium.yaisoulas-book-of-spells.yaisoulas-book-of-spells.Item.4K4JyFoHMvNibFb0", 2, 2, 6),
        castL("gaseousform", "Gaseous Form", "Compendium.dnd5e.spells.Item.2IWiZAJtOGDoKjiz", 3, 3, 7),
        castL("stinkingcloud", "Stinking Cloud", "Compendium.dnd5e.spells.Item.TwlD4PLcltv7Xh7j", 3, 3, 8),
        castL("cloudkill", "Cloudkill", "Compendium.dnd5e.spells.Item.LkvI11Uue774QBKZ", 5, 5, 9),
        castL("investwind", "Investiture of Wind", "Compendium.yaisoulas-book-of-spells.yaisoulas-book-of-spells.Item.xqD7D0jWrTymeurO", 6, 6, 10),
        castL("windwalk", "Wind Walk", "Compendium.dnd5e.spells.Item.8PJAsHmbu6UgDHC0", 6, 6, 11),
        A("explosiveplume", "cast", "Awakening: Explosive Plume (Incendiary Cloud)", { uses: [1, "day"], spell: "Compendium.dnd5e.spells.Item.pV04y1iXoWiom6bp", sort: 12 }),
        gmAwaken(13)
      ];
      // dnd5e only scales non-zero costs; spell it out: +1 charge per level above 1st.
      acts.find(a => a._id === aid("fogcloud")).consumption.targets[0].scaling.formula = "1";
      // Smoke Prison reaches wherever your smoke is.
      acts.find(a => a._id === aid("smokeprison")).range = { units: "any", value: "", special: "Creatures inside your smoke", override: false };
      acts.find(a => a._id === aid("elemental")).duration = { units: "minute", value: "ceil(@devilfruit.level / 2)", special: "", concentration: false, override: false };
      return acts;
    },
    handlers: {
      post: { [aid("elemental")]: "elementalForm", [aid("endelemental")]: "endElementalForm", [aid("gmawaken")]: "toggleAwaken" },
      complete: { [aid("smokeprison")]: "smokePrisonResult" },
      pre: { [aid("explosiveplume")]: "requireAwakened" },
      targeting: { [aid("smokeprison")]: "smokePrisonTargets" }
    }
  },
  {
    // Raki Raki no Mi (Luck): Rare Environment Altering Paramecia.
    key: "raki", src: [EXP_PACK, "LuXAKsOtG7aHPGnP"], rarity: "rare", charges: true,
    activities: () => [
      A("guidance", "cast", "Luck Control: Guidance", { spell: "Compendium.dnd5e.spells.Item.P7mF2MxSuVJwHRRY", sort: 1 }),
      A("luckdie", "utility", "Luck Control: Roll a Luck Die", { act: "bonus", charges: 3, img: "icons/magic/control/buff-luck-fortune-rainbow.webp", sort: 2 }),
      A("useluck", "utility", "Luck Die: Replace the Next Roll", { act: "none", img: "icons/magic/control/buff-luck-fortune-green.webp", sort: 3 }),
      A("luckthief", "save", "Luck Thief", { charges: 1, save: "wis", range: 5, affects: ["creature", 1], img: "icons/magic/control/debuff-energy-hold-levitate-pink.webp", sort: 4 }),
      A("jinx", "utility", "Luck Thief: Jinx (their next roll at disadvantage)", { act: "none", img: "icons/magic/control/debuff-energy-hold-levitate-pink.webp", sort: 5 }),
      A("stealluck", "utility", "Luck Thief: Stolen Luck (your next roll at advantage)", { act: "none", img: "icons/magic/control/buff-luck-fortune-green.webp", sort: 6 }),
      cast("bane", "Bane", `${YAI}H1YsfxNsl3ZxQpAX`, 1, 1, 7),
      cast("bless", "Bless", `${YAI}6GLUFvAPXPh37KK7`, 1, 1, 8),
      A("fortunesfavor", "cast", "Fortune's Favor", { charges: 2, spell: `${YAI}23gvJS98kOeyej7n`, sort: 9 }),
      A("bestowcurse", "cast", "Bestow Curse", { charges: 3, spell: "Compendium.dnd5e.spells.Item.pO4zGe5LmFIYqJiL", sort: 10 }),
      A("circleofpower", "cast", "Circle of Power", { charges: 5, spell: `${YAI}MryN2Kep8pht2bmy`, sort: 11 }),
      A("contagion", "cast", "Deadly Misfortune (Contagion)", { charges: 5, spell: `${YAI}affCQ6x7lcJYpq6g`, sort: 12 }),
      A("wheel", "utility", "Awakening: Wheel of Fortune", { uses: [1, "day"], minutes: 1, img: "icons/magic/control/buff-luck-fortune-rainbow.webp", sort: 13 }),
      gmAwaken(14)
    ],
    handlers: {
      post: { [aid("luckdie")]: "luckDie", [aid("useluck")]: "useLuckDie", [aid("jinx")]: "jinx", [aid("stealluck")]: "stolenLuck", [aid("wheel")]: "wheelOfFortune", [aid("gmawaken")]: "toggleAwaken" },
      complete: { [aid("luckthief")]: "luckThiefResult" },
      pre: { [aid("useluck")]: "requireLuckDie", [aid("jinx")]: "requireLuckThief", [aid("stealluck")]: "requireLuckThief", [aid("wheel")]: "requireAwakened" }
    }
  },
  {
    // Yomi Yomi no Mi (Resurrection): Rare Body Enhancer Paramecia.
    key: "yomi", src: [EXP_PACK, "tJztnUF9EYC2yID6"], rarity: "rare", charges: true,
    effects: [
      eff({ id: aid("underworldgift"), name: "Gift of the Underworld", img: "icons/magic/water/snowflake-ice-blue-white.webp", transfer: true,
        desc: "Your melee weapon attacks deal an extra 1d8 cold damage.",
        changes: [C("system.bonuses.mwak.damage", "add", "1d8[cold]")] })
    ],
    activities: () => [
      A("rebirth", "utility", "Rebirth: Return Now", { act: "none", img: "icons/magic/death/undead-ghost-strike-white.webp", sort: 1 }),
      A("spectral", "utility", "Spectral Form", { act: "bonus", img: "icons/magic/death/undead-ghost-scream-teal.webp", sort: 2 }),
      A("endspectral", "utility", "Spectral Form: Return to Your Body", { act: "bonus", img: ICON.revert, sort: 3 }),
      A("chilltouch", "cast", "Gift of the Underworld: Chill Touch", { spell: "Compendium.dnd5e.spells.Item.vrN18tbTw7io5MWd", sort: 4 }),
      A("reattach", "utility", "Gift of the Underworld: Re-attach Limbs", { img: "icons/magic/life/cross-beam-green.webp", sort: 5 }),
      cast("iceknife", "Ice Slash (Ice Knife)", `${YAI}mx2F6Ht8mqMKGF1Z`, 1, 1, 6),
      A("hungerofhadar", "cast", "Hunger of Hadar", { charges: 3, spell: `${YAI}eqCSo62XYzf6FvqU`, sort: 7 }),
      A("fear", "cast", "Fear", { charges: 3, spell: `${YAI}RNVjzOaY8FMUtBd6`, sort: 8 }),
      A("icestorm", "cast", "Underworld Barrage (Ice Storm)", { charges: 4, spell: "Compendium.dnd5e.spells.Item.WN2LWEljYU6QqnRH", sort: 9 }),
      A("coneofcold", "cast", "Soul Parade (Cone of Cold)", { charges: 5, spell: "Compendium.dnd5e.spells.Item.RpKjTlYASrfqUPVA", sort: 10 }),
      A("greaterresto", "cast", "Greater Restoration (Self)", { charges: 5, spell: "Compendium.dnd5e.spells.Item.WzvJ7G3cqvIubsLk", sort: 11 }),
      A("underworld", "utility", "Awakening: Underworld Release", { uses: [1, "day"], minutes: 1, img: "icons/magic/death/skull-energy-light-purple.webp", sort: 12 }),
      gmAwaken(13)
    ],
    handlers: {
      post: { [aid("rebirth")]: "rebirthNow", [aid("spectral")]: "spectralForm", [aid("endspectral")]: "endSpectral", [aid("underworld")]: "underworldRelease", [aid("gmawaken")]: "toggleAwaken" },
      pre: { [aid("rebirth")]: "requireRebirth", [aid("underworld")]: "requireAwakened" }
    }
  },
  {
    // Yuki Yuki no Mi (Snow): Very Rare Solid Logia, Logia Charge Scaling.
    key: "yuki", src: [EXP_PACK, "Jnsp9k1Gdvhtm121"], rarity: "veryRare", charges: "@devilfruit.logiaCharges",
    effects: [
      eff({ id: aid("logiaimmunity"), name: "Logia Immunity (Snow)", img: "icons/magic/water/snowflake-ice-blue-white.webp", transfer: true,
        desc: "Immune to cold damage and to nonmagical bludgeoning, piercing and slashing damage. You cross ice and snow difficult terrain without extra movement. Your devil fruit spells and features ignore damage resistances (the GM decides counter-properties).",
        changes: [LOGIA_IGNORE_RESISTANCE, C("system.traits.di.value", "add", "cold"), C("system.traits.di.value", "add", "bludgeoning"), C("system.traits.di.value", "add", "piercing"),
          C("system.traits.di.value", "add", "slashing"), C("system.traits.di.bypasses", "add", "mgc")] })
    ],
    activities: () => {
      const acts = [
        A("elemental", "utility", "Elemental Form (Solid)", { uses: ["@prof", "lr"], img: "icons/magic/water/snowflake-ice-blue-white.webp", sort: 1 }),
        A("endelemental", "utility", "End Elemental Form", { act: "none", img: ICON.revert, sort: 2 }),
        A("reform", "utility", "Solid Form: Shatter and Reform", { act: "bonus", range: 30, img: "icons/magic/water/ice-crystal-white.webp", sort: 3 }),
        A("frostbite", "cast", "Crippling Frost: Frostbite", { spell: `${YAI}HyW99xK8anTGOpc9`, sort: 4 }),
        A("snowstorm", "utility", "Snow Storm", { charges: 1, range: 60, template: ["circle", 30], minutes: 10, img: "icons/magic/water/snowflake-ice-snow-white.webp", sort: 5 }),
        A("endstorm", "utility", "Snow Storm: Dismiss", { act: "bonus", img: ICON.revert, sort: 6 }),
        A("snowtunnel", "utility", "Snow Tunnels", { img: "icons/magic/water/wave-water-blue.webp", sort: 7 }),
        A("snowdemon", "utility", "Snow Demon", { charges: 3, minutes: 1, img: "icons/creatures/abilities/fang-tooth-blood-red.webp", sort: 8 }),
        A("demonbite", "attack", "Snow Demon: Bite", { range: 5, affects: ["creature", 1], classification: "weapon", img: "icons/creatures/abilities/mouth-teeth-sharp.webp", sort: 9,
          damage: [part("4d6", ["piercing"]), part("4d6", ["cold"])] }),
        A("enddemon", "utility", "Snow Demon: Revert", { act: "bonus", img: ICON.revert, sort: 10 }),
        castL("agathys", "Armor of Agathys", `${YAI}PpkV9ZRj1aghq0ns`, 1, 1, 11),
        castL("snowball", "Snilloc's Snowball Swarm", `${YAI}EDtJRjk8TNhpelBS`, 2, 2, 12),
        castL("elementalweapon", "Elemental Weapon (cold)", `${YAI}npCiLVQU4DPijC3J`, 3, 3, 13),
        castL("icestorm", "Ice Storm", "Compendium.dnd5e.spells.Item.WN2LWEljYU6QqnRH", 4, 4, 14),
        castL("coneofcold", "Cone of Cold", "Compendium.dnd5e.spells.Item.RpKjTlYASrfqUPVA", 5, 5, 15),
        castL("investice", "Investiture of Ice", `${YAI}ezAOg7YnT9aPwgTO`, 6, 6, 16),
        castL("wallofice", "Wall of Ice", "Compendium.dnd5e.spells.Item.fzZnVKLmBMo2f5up", 6, 6, 17),
        A("igloo", "cast", "Awakening: Ten-Layer Igloo (Prismatic Wall, all blue)", { uses: [1, "day"], spell: "Compendium.dnd5e.spells.Item.jmfu8zj4zjjzUbeh", sort: 18 }),
        gmAwaken(19)
      ];
      acts.find(a => a._id === aid("elemental")).duration = { units: "minute", value: "ceil(@devilfruit.level / 2)", special: "", concentration: false, override: false };
      return acts;
    },
    handlers: {
      post: { [aid("elemental")]: "solidForm", [aid("endelemental")]: "endElementalForm", [aid("reform")]: "shatterReform", [aid("endstorm")]: "dismissStorm",
        [aid("snowtunnel")]: "snowTunnel", [aid("snowdemon")]: "snowDemon", [aid("enddemon")]: "endDemon", [aid("gmawaken")]: "toggleAwaken" },
      complete: { [aid("snowstorm")]: "snowStormPlaced", [aid("demonbite")]: "biteResult" },
      pre: { [aid("reform")]: "requireSolid", [aid("endstorm")]: "requireStorm", [aid("demonbite")]: "requireDemon", [aid("igloo")]: "requireAwakened" }
    }
  },
  {
    // Hira Hira no Mi (Flag): Uncommon Body Enhancer Paramecia.
    key: "hira", src: [EXP_PACK, "Cha6psoWYtCQylRd"], rarity: "uncommon", charges: true,
    activities: () => {
      const acts = [
        A("flaghuman", "utility", "Flag Human", { charges: 1, minutes: 1, img: "icons/sundries/flags/banner-flag-white.webp", sort: 1 }),
        A("endflag", "utility", "Flag Human: Revert", { act: "bonus", img: ICON.revert, sort: 2 }),
        A("flutterobject", "utility", "Fluttering Object", { range: 5, minutes: 1, img: "icons/sundries/flags/banner-flag-blue.webp", sort: 3 }),
        A("flutterattack", "utility", "Fluttering Attack", { act: "bonus", minutes: 1, img: "icons/sundries/flags/banner-flag-red.webp", sort: 4 }),
        cast("earthtremor", "Earth Ripple (Earth Tremor)", `${YAI}iJtynw0j6HAXeOni`, 1, 1, 5),
        A("gustofwind", "cast", "Wind Ripple (Gust of Wind)", { charges: 2, spell: "Compendium.dnd5e.spells.Item.FSMy6VAjDnXY9vWz", sort: 6 }),
        A("levitate", "cast", "Levitate (self or object only)", { charges: 2, spell: `${YAI}RNj4DvU35HpCoNPT`, sort: 7 }),
        A("kineticjaunt", "cast", "Flutter Dance (Kinetic Jaunt)", { charges: 2, spell: `${YAI}wpdlUhfApSyyOWsC`, sort: 8 }),
        A("conjurebarrage", "cast", "Rippling Release (Conjure Barrage)", { charges: 3, spell: `${YAI}CDY36Z2tmcskCDCU`, sort: 9 }),
        A("tempest", "utility", "Awakening: Billowing Tempest", { uses: [1, "day"], minutes: 1, range: 30, img: "icons/magic/air/wind-tornado-funnel-blue.webp", sort: 10 }),
        A("windblast", "save", "Billowing Tempest: Wind Blast", { save: "con", half: true, range: 60, template: ["cube", 15], affects: ["creature"], img: "icons/magic/air/wind-vortex-swirl-blue.webp", sort: 11,
          damage: [part("2d10", ["bludgeoning"])] }),
        gmAwaken(12)
      ];
      acts.find(a => a._id === aid("flutterobject")).range.special = "Touch: one object no larger than Large";
      return acts;
    },
    handlers: {
      post: { [aid("flaghuman")]: "flagHuman", [aid("endflag")]: "endFlag", [aid("flutterattack")]: "flutteringAttack", [aid("tempest")]: "billowingTempest", [aid("gmawaken")]: "toggleAwaken" },
      pre: { [aid("tempest")]: "requireAwakened", [aid("windblast")]: "requireTempest" }
    }
  },
  {
    // Hoya Hoya no Mi (Genie Lamp): Rare Substance Generator Paramecia, Paramecia Scaling Rules.
    key: "hoya", src: [EXP_PACK, "62MnTYQ70ziorb4d"], rarity: "rare", charges: true,
    effects: [
      eff({ id: aid("hoyafright"), name: "Frightened (Genie Unleashed)", img: "icons/magic/control/fear-fright-monster-grin-red-orange.webp", statuses: ["frightened"], rounds: 1, special: ["turnEnd"],
        desc: "<p>Frightened by the unleashed genie until the end of your next turn.</p>" })
    ],
    activities: () => {
      const spell = (key, name, uuid, cost, sort) => A(key, "cast", name, { charges: cost, spell: uuid, sort });
      const acts = [
        A("genie", "utility", "Genie Manifestation", { uses: [1, "dawn"], range: 30, img: "icons/magic/air/wind-vortex-swirl-blue.webp", sort: 1 }),
        A("dismissgenie", "utility", "Genie Manifestation: Dismiss", { act: "none", img: ICON.revert, sort: 2 }),
        cast("thunderwave", "Genie: Thunderwave", "Compendium.dnd5e.spells.Item.WTbOQBsarsL1LuXJ", 1, 1, 3),
        spell("detectevil", "Genie: Detect Evil and Good", "Compendium.dnd5e.spells.Item.Mzh95utKDPIrjiH8", 1, 4),
        spell("gustofwind", "Genie: Gust of Wind", "Compendium.dnd5e.spells.Item.FSMy6VAjDnXY9vWz", 2, 5),
        spell("invisibility", "Genie: Invisibility", "Compendium.dnd5e.spells.Item.1N8dDMMgZ1h1YJ3B", 2, 6),
        spell("gaseousform", "Genie: Gaseous Form", "Compendium.dnd5e.spells.Item.2IWiZAJtOGDoKjiz", 3, 7),
        spell("windwall", "Genie: Wind Wall", "Compendium.dnd5e.spells.Item.ew6GA8dJy2spQmFW", 3, 8),
        spell("majorimage", "Genie: Major Image", "Compendium.dnd5e.spells.Item.nslx2nT3p4lNkmdp", 3, 9),
        spell("creation", "Genie: Creation", "Compendium.dnd5e.spells.Item.lnaGnxMzpYnbw1uU", 5, 10),
        A("genieunleash", "utility", "Awakening: Genie Unleashed", { uses: [1, "day"], img: "icons/magic/light/explosion-star-glow-orange.webp", sort: 11 }),
        A("genieaura", "save", "Genie Unleashed: Frightening Aura", { save: "wis", template: ["radius", 20], affects: ["creature"], effects: [aid("hoyafright")], img: "icons/magic/control/fear-fright-monster-grin-red-orange.webp", sort: 12 }),
        gmAwaken(13)
      ];
      acts.find(a => a._id === aid("genie")).duration = { units: "hour", value: "12", special: "", concentration: true, override: false };
      return acts;
    },
    handlers: {
      post: { [aid("genie")]: "genieManifest", [aid("dismissgenie")]: "dismissGenie", [aid("genieunleash")]: "genieUnleashed", [aid("gmawaken")]: "toggleAwaken" },
      pre: { [aid("genie")]: "requireNoGenie", [aid("dismissgenie")]: "requireGenie", [aid("genieunleash")]: "requireUnleash", [aid("genieaura")]: "requireUnleashed",
        ...Object.fromEntries(["thunderwave", "detectevil", "gustofwind", "invisibility", "gaseousform", "windwall", "majorimage", "creation"].map(k => [aid(k), "genieCast"])) }
    }
  }
];

/* ---------------------------------------------------------------- */
/*  Per-activity chat text                                           */
/* ---------------------------------------------------------------- */

/* Which paragraph of the fruit's own description each activity shows in chat (matched on the bold label). */
const SECTION = {
  beastform: "Beast Form", hybridform: "Hybrid Form", awakenform: "Awakening",
  rubberpunch: "Rubber Body", elastic: "Elastic Defense", gear2: "Gear 2nd", gear3: "Gear 3rd", gear4: "Gear 4th", gear5: "Awakening",
  treesurge: "Tree Surge", felltree: "Tree Surge", treewalk: "Tree Walk", forestfrenzy: "Awakening", rootlash: "Awakening", rootlashsave: "Awakening",
  gaze: "Petrifying Gaze", gazecharmed: "Love Beam", lovebeam: "Love Beam", arrowstorm: "Awakening", arrowstormsave: "Awakening",
  copycurse: "Copy Curse", dispelcopy: "Copy Curse",
  elemental: "Elemental Form", endelemental: "Elemental Form", smokeprison: "Smoke Prison",
  luckdie: "Luck Control", useluck: "Luck Control", luckthief: "Luck Thief", jinx: "Luck Thief", stealluck: "Luck Thief", wheel: "Awakening",
  rebirth: "Rebirth", spectral: "Spectral Form", endspectral: "Spectral Form", reattach: "Gift of the Underworld", underworld: "Awakening",
  flaghuman: "Flag Human", endflag: "Flag Human", flutterobject: "Fluttering Object", flutterattack: "Fluttering Attack", tempest: "Awakening", windblast: "Awakening",
  genie: "Genie Manifestation", dismissgenie: "Genie Manifestation", genieunleash: "Awakening", genieaura: "Awakening",
  reform: "Elemental Form", snowstorm: "Snow Storm", endstorm: "Snow Storm", snowtunnel: "Snow Tunnels", snowdemon: "Snow Demon", demonbite: "Snow Demon", enddemon: "Snow Demon"
};
const FIXED = {
  revertform: "<p>Return to your normal form (bonus action). Hit points return to what you had before transforming.</p>",
  release: "<p>You end the petrification you caused on the targeted creatures (or on every creature you petrified, if nothing is targeted).</p>",
  gmawaken: "<p>GM only: unlock or lock this fruit's Awakening abilities for this character.</p>",
  humanboost: "<p><b>Human Form.</b> Once, when you gain your Zoan powers: take the highest ability score of your Beast Shape (including ASIs you've transferred to it) and increase your matching score by half of that ability's modifier, rounded up (maximum 20). Ties let you choose.</p>"
};

/** Split a description into { "label": html } sections, each starting at a bold "Label." paragraph. */
/** The rule paragraph for one of a fruit's activities, read from the fruit's own description (null if none). */
export function abilityText(fruit, activityId) {
  const key = Object.keys({ ...SECTION, ...FIXED }).find(k => aid(k) === activityId);
  return key ? activityDescription(key, sectionsOf(fruit?.system?.description?.value)) : null;
}

function sectionsOf(html) {
  const root = new DOMParser().parseFromString(`<div>${html ?? ""}</div>`, "text/html").body.firstElementChild;
  // Top-level blocks at any depth of wrapper <div>s (the source nests them).
  const blocks = [...root.querySelectorAll("p, ul, ol, table, h1, h2, h3, h4")].filter(el => el.parentElement?.tagName === "DIV");
  const out = {};
  let cur = null;
  for (const el of blocks) {
    const label = el.tagName === "P" ? el.querySelector("strong")?.textContent.trim() : null;
    if (label && el.textContent.trim().startsWith(label)) { cur = label.replace(/\.$/, ""); out[cur] = ""; }
    if (cur) out[cur] += el.outerHTML;
  }
  return out;
}

function activityDescription(key, sections) {
  if (FIXED[key]) return FIXED[key];
  const want = SECTION[key];
  if (!want) return null;
  const hit = Object.keys(sections).find(k => k.toLowerCase().startsWith(want.toLowerCase()));
  return hit ? sections[hit] : null;
}

/* ---------------------------------------------------------------- */
/*  Source loading                                                   */
/* ---------------------------------------------------------------- */

const advCache = new Map();
async function adventures(packId) {
  if (advCache.has(packId)) return advCache.get(packId);
  const pack = game.packs.get(packId);
  if (!pack) throw new Error(`Compendium ${packId} not found — is its module enabled?`);
  const docs = await pack.getDocuments();
  advCache.set(packId, docs);
  return docs;
}
/** The D&DF data was exported from The Forge: point its image URLs at the same files in the local install. */
function localImages(data) {
  return JSON.parse(JSON.stringify(data)
    .replace(/https:\/\/assets\.forge-vtt\.com\/[0-9a-f]+\/((?:modules|systems|worlds)\/)/g, "$1")
    .replace(/https:\/\/assets\.forge-vtt\.com\/bazaar\/core\//g, ""));
}

export async function findIn([packId, id], coll) {
  for (const adv of await adventures(packId)) {
    const d = adv[coll]?.find(x => (x._id ?? x.id) === id);
    if (d) return d.toObject ? d.toObject() : foundry.utils.deepClone(d);
  }
  throw new Error(`${coll} ${id} not found in ${packId}`);
}

/* ---------------------------------------------------------------- */
/*  Cauldron of Plentiful Resources (chris-premades)                 */
/* ---------------------------------------------------------------- */

const CPR = "chris-premades";
/** 2014 packs first (the fruits use 2014 spells), then 2024 for spells CPR only has there. */
const CPR_PACKS = ["CPRSpells", "CPRThirdPartySpells", "CPRSpells2024", "CPRThirdPartySpells2024"];
const cprActive = () => !!game.modules.get(CPR)?.active;
/** What the compendiums were built with; a change (module update, CPR turned on or off) triggers a rebuild. */
export const buildStamp = () => `${game.modules.get(MODULE).version}${cprActive() ? "+cpr" : ""}`;

async function cprLookup() {
  if (!cprActive()) return null;
  const byName = new Map();
  for (const id of CPR_PACKS) {
    const pack = game.packs.get(`${CPR}.${id}`);
    if (!pack) continue;
    for (const e of await pack.getIndex()) {
      const k = e.name.toLowerCase();
      if (e.type === "spell" && !byName.has(k)) byName.set(k, `Compendium.${pack.collection}.Item.${e._id}`);
    }
  }
  return byName;
}

/** Point a fruit's cast activities at CPR's automated copy of the same spell, when CPR has one. */
async function useCprSpells(acts, cpr) {
  let n = 0;
  if (!cpr?.size) return n;
  for (const a of acts) {
    if (a.type !== "cast" || !a.spell?.uuid) continue;
    const name = (await fromUuid(a.spell.uuid).catch(() => null))?.name;
    const hit = name && cpr.get(name.toLowerCase());
    if (hit) { a.spell.uuid = hit; n++; }
  }
  return n;
}

async function ensurePack(name, type, label) {
  const id = `world.${name}`;
  let pack = game.packs.get(id);
  if (!pack) pack = await foundry.documents.collections.CompendiumCollection.createCompendium({ name, label, type, packageType: "world" });
  else {
    const ids = (await pack.getIndex()).map(i => i._id);
    if (ids.length) await (type === "Item" ? Item : Actor).implementation.deleteDocuments(ids, { pack: id });
  }
  return pack;
}

/* ---------------------------------------------------------------- */
/*  Build                                                            */
/* ---------------------------------------------------------------- */

export async function buildCompendiums() {
  if (!game.user.isGM) return;
  notify("Building the automated fruit compendiums…");
  advCache.clear();
  const actorPack = await ensurePack(ACTOR_PACK, "Actor", "Devil Fruits — Forms (Automated)");
  const itemPack = await ensurePack(ITEM_PACK, "Item", "Devil Fruits — Automated");
  const actorUuid = id => `Compendium.${actorPack.collection}.Actor.${id}`;

  // Beast / Gear forms.
  const formRefs = new Map();
  for (const s of SPECS) for (const ref of [s.beast, s.gear5, ...(s.gear4 ?? [])].filter(Boolean)) formRefs.set(ref[1], ref);
  const actors = [];
  for (const ref of formRefs.values()) {
    const a = localImages(await findIn(ref, "actors"));
    a.folder = null;
    foundry.utils.setProperty(a, `flags.${MODULE}.form`, true);
    actors.push(a);
  }
  await Actor.implementation.createDocuments(actors, { pack: actorPack.collection, keepId: true });
  const formName = id => actors.find(a => a._id === id)?.name ?? id;

  const items = [];
  const cpr = await cprLookup().catch(err => { console.error(MODULE, err); return null; });
  let cprSpells = 0;
  for (const s of SPECS) {
    const it = s.data ? s.data() : localImages(await findIn(s.src, "items"));
    it.folder = null;
    const acts = s.activities();
    cprSpells += await useCprSpells(acts, cpr);
    // Each activity's chat card shows only its own rule paragraph instead of the whole fruit description.
    const sections = sectionsOf(it.system.description?.value);
    const keyOf = id => Object.keys({ ...SECTION, ...FIXED }).find(k => aid(k) === id);
    for (const a of acts) {
      if (a.type === "cast") continue; // shows the spell's own text
      const html = activityDescription(keyOf(a._id), sections) ?? `<p>${a.name}</p>`;
      // dnd5e activities have no description field (only chat flavor): keep the text in the activity's flags.
      a.flags = { ...(a.flags ?? {}), [MODULE]: { ...(a.flags?.[MODULE] ?? {}), desc: html } };
    }
    it.system.description.chat = `<p><em>${it.name.replace(/\s*\[Automated\]$/, "")}</em> — Devil Fruit ability.</p>`;
    it.system.activities = Object.fromEntries(acts.map(a => [a._id, a]));
    it.effects = s.effects ?? [];
    it.system.uses = s.charges
      ? { max: typeof s.charges === "string" ? s.charges : "@devilfruit.charges", spent: 0, recovery: [{ period: "dawn", type: "recoverAll" }] }
      : { max: "", spent: 0, recovery: [] };
    it.system.identifier = `dfa-${s.key}`;
    it.name = it.name.replace(/\s*$/, "") + " [Automated]";
    const flags = { fruit: s.key, version: game.modules.get(MODULE).version, ...s.handlers };
    if (s.rarity) flags.rarity = s.rarity;
    if (s.beast) flags.beastUuid = actorUuid(s.beast[1]);
    if (s.noCursed) flags.noCursed = true;
    if (s.felling) flags.felling = true;
    if (s.gear4) flags.gear4 = s.gear4.map(r => ({ uuid: actorUuid(r[1]), label: formName(r[1]) }));
    if (s.gear5) flags.gear5Uuid = actorUuid(s.gear5[1]);
    it.flags = { ...(it.flags ?? {}), [MODULE]: flags };
    it._stats = { ...(it._stats ?? {}), compendiumSource: null, duplicateSource: null };
    items.push(it);
  }
  // The Sack of Mystery Presents (Boxu Boxu Mystery Box) (text from the installed fruit when found).
  try {
    let text = null;
    try { const boxu = await findIn([EXP_PACK, "aatjqsOtxS41HZy0"], "items"); const s = sectionsOf(boxu?.system?.description?.value); text = s["Mystery Box"] ?? null; } catch { /* fruit not installed */ }
    items.push(mysteryBoxItem(A, text));
  } catch (err) { console.error(MODULE, err); }
  await Item.implementation.createDocuments(items, { pack: itemPack.collection, keepId: true });
  let npcs = 0;
  try { npcs = await buildNpcs(ensurePack, items); } catch (err) { console.error(MODULE, err); notify(`Couldn't build the NPC compendium: ${err.message}`, "error"); }
  await game.settings.set(MODULE, "builtVersion", buildStamp());
  notify(`Built ${items.filter(i => i.flags?.[MODULE]?.fruit).length} automated fruits${items.some(i => i.flags?.[MODULE]?.mysteryItem) ? " and the Sack of Mystery Presents" : ""} in "${itemPack.title}"${npcs ? ` and ${npcs} NPCs in "D&DF NPCs (Automated)"` : ""}${cprSpells ? ` (${cprSpells} fruit spells use Cauldron of Plentiful Resources automation)` : ""}.`);
}

/** Replace an actor's existing copy of an automated fruit with the latest compendium version (keeps charges spent). */
/** Older automated fruits that now map to their Expanded Handbook version. */
const REPLACED = { ankylosaurus: "ankylosaurus-ehb" };

export async function refreshActorFruits(actor) {
  const pack = game.packs.get(`world.${ITEM_PACK}`);
  if (!pack || !actor) return;
  const docs = await pack.getDocuments();
  for (const item of actor.items.filter(i => i.flags?.[MODULE]?.fruit && !i.flags[MODULE].copiedFrom)) {
    const key = REPLACED[item.flags[MODULE].fruit] ?? item.flags[MODULE].fruit;
    const src = docs.find(d => d.flags[MODULE]?.fruit === key);
    if (!src) { notify(`${actor.name}: "${item.name}" is no longer built (only the Expanded Handbook versions are). Remove it or give the actor an [Automated] EHB fruit.`, "warn"); continue; }
    const data = src.toObject();
    data._id = item.id;
    data.system.uses.spent = item.system.uses.spent;
    data.flags[MODULE].awakened = item.flags[MODULE].awakened;
    await item.delete();
    await actor.createEmbeddedDocuments("Item", [data], { keepId: true });
  }
}

/** Ids of an automated fruit's activities that belong to one of its features (matched on the feature's bold label; no Awakenings). */
export function featureActivityIds(item, featureName) {
  const want = String(featureName ?? "").toLowerCase().trim();
  if (!want) return [];
  return [...(item?.system?.activities ?? [])].filter(a => {
    const key = Object.keys(SECTION).find(k => aid(k) === a.id);
    const label = key && SECTION[key].toLowerCase();
    return !!label && label !== "awakening" && (want.startsWith(label) || label.startsWith(want));
  }).map(a => a.id);
}
