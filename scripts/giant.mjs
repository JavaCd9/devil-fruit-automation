/*
 * Elbaf Snow Giant (CR 10), built into "D&DF NPCs (Automated)".
 * It carries the automated Yuki Yuki no Mi (Snow) and a Sack of Mystery Presents (no daily limit, up to 4 unopened
 * presents), so Snow Storm, Snow Tunnels, Snow Demon, Crippling Frost and the presents run on the same code as for players.
 *   Spear / Bite (+ Predictive Strike reactions and legendary versions)   Bite only in Snow Demon form, Spear only outside it
 *   Shield Bash                                                            DC 16 STR save or prone on a hit
 *   Soul Ravage (Recharge 6)                                               DC 15 CON: no fruit use until the end of its next turn
 *   Roar of the Monarch, Lord's Demand, Command the Battlefield            save effects / hostile DEX-save disadvantage
 *   Snow Demon (Phase 2)                                                   the GM is asked the first time it drops to 95 HP or fewer
 *   Legendary actions                                                      Spear/Bite, Present Toss, Unwrap, Snow Tunnel, Blizzard
 */
import { MODULE, C, eff, notify, gm, esc, chat, isResponsibleGM, tokenOf, distance, fruitFlag, confirm } from "./common.mjs";
import { A, aid } from "./build.mjs";
import { ID, feat, fromPack, P } from "./npcs.mjs";
import { snowDemon } from "./snow.mjs";

const part = (formula, types) => ({ number: null, denomination: null, bonus: "", types, custom: { enabled: true, formula }, scaling: { mode: "", number: null, formula: "" } });
const flagOf = (e, k) => e?.flags?.[MODULE]?.[k];
const feature = (actor, key) => actor?.items.find(i => i.system?.identifier === ID(key));
const itemUses = (target = "", value = "1") => ({ type: "itemUses", target, value: String(value), scaling: { mode: "", formula: "" } });
const legendary = (a, cost) => { a.activation = { type: "legendary", value: cost, condition: "", override: true }; return a; };
const reaction = (a, cond) => { a.activation = { type: "reaction", value: 1, condition: cond, override: true }; return a; };
const clone = (a, key, name) => ({ ...foundry.utils.deepClone(a), _id: aid(key), name });
const withFlags = (item, flags) => { foundry.utils.mergeObject(item, { flags: { [MODULE]: flags } }); return item; };
const PREDICT = "When a creature misses the giant with a melee attack";

/* ================================================================ */
/*  Stat block                                                       */
/* ================================================================ */

export async function snowGiant(fruitItems) {
  const fruitSrc = fruitItems.find(i => i.flags?.[MODULE]?.fruit === "yuki");
  const sackSrc = fruitItems.find(i => i.flags?.[MODULE]?.mysteryItem);
  if (!fruitSrc || !sackSrc) return null; // needs the Yuki Yuki fruit and the sack (D&DF Expanded installed)

  // Yuki Yuki no Mi: the giant's own Bite replaces the fruit's Snow Demon bite.
  const fruit = foundry.utils.deepClone(fruitSrc);
  fruit._id ??= foundry.utils.randomID();
  delete fruit.system.activities[aid("demonbite")];
  for (const ph of ["post", "complete", "pre"]) delete fruit.flags[MODULE][ph]?.[aid("demonbite")];

  // Santa's Sack: no daily limit, up to 4 unopened presents, plus the legendary Present Toss and Unwrap.
  const sack = foundry.utils.deepClone(sackSrc);
  const place = sack.system.activities[aid("mboxplace")], clap = sack.system.activities[aid("mboxclap")];
  place.uses = { spent: 0, max: "", recovery: [] };
  place.consumption.targets = [];
  const toss = legendary(clone(place, "mboxtoss", "Present Toss (Legendary)"), 1);
  const unwrap = legendary(clone(clap, "mboxunwrap", "Unwrap (Legendary)"), 1);
  toss.sort = 6; unwrap.sort = 7;
  sack.system.activities[toss._id] = toss; sack.system.activities[unwrap._id] = unwrap;
  Object.assign(sack.flags[MODULE].post, { [toss._id]: "placeBox", [unwrap._id]: "clapBox" });
  Object.assign(sack.flags[MODULE].pre, { [unwrap._id]: "requireBox" });
  sack.flags[MODULE].presentLimit = 4;
  sack.system.description.value = P("<strong>Santa's Sack.</strong> The giant can pull presents from its Sack of Mystery Presents without limit. It can have up to 4 unopened presents on the battlefield at once. Each present has AC 11 and 20 hit points.") +
    P("<em>Automation:</em> with more than one present out, target the present's token before clapping (or pick it from the list).") + sack.system.description.value;

  // Spear: 3d6 + STR, reach 15 ft; Predictive Strike and the legendary Spear use the same numbers.
  const spear = await fromPack("dnd5e.items", "Spear");
  spear.system.damage.base = { ...spear.system.damage.base, number: 3, denomination: 6 };
  spear.system.properties = (spear.system.properties ?? []).filter(p => p !== "ver");
  spear.system.range = { ...(spear.system.range ?? {}), reach: 15 };
  Object.assign(spear.system, { equipped: true, proficient: 1, mastery: "" });
  const spearAct = Object.values(spear.system.activities)[0];
  const spearReact = reaction(clone(spearAct, "spearreact", "Predictive Strike (Spear)"), PREDICT);
  const spearLeg = legendary(clone(spearAct, "spearleg", "Spear (Legendary)"), 1);
  spear.system.activities[spearReact._id] = spearReact; spear.system.activities[spearLeg._id] = spearLeg;
  withFlags(spear, { pre: Object.fromEntries([spearAct._id, spearReact._id, spearLeg._id].map(id => [id, "requireNoDemon"])) });

  // Bite (Snow Demon only): 4d6 + STR piercing + 4d6 cold, grapples on a failed DC 15 CON save.
  const biteAct = A("bite", "attack", "Bite (Snow Demon Only)", { range: 15, affects: ["creature", 1], classification: "weapon",
    img: "icons/creatures/abilities/mouth-teeth-sharp.webp", damage: [part("4d6 + @mod", ["piercing"]), part("4d6", ["cold"])], sort: 1 });
  const biteReact = reaction(clone(biteAct, "bitereact", "Predictive Strike (Bite)"), PREDICT);
  const biteLeg = legendary(clone(biteAct, "biteleg", "Bite (Legendary)"), 1);
  const biteIds = [biteAct._id, biteReact._id, biteLeg._id];
  const bite = withFlags(feat("giantbite", "Bite (Snow Demon Only)",
    P("<em>Melee Weapon Attack:</em> +12 to hit, reach 15 ft., one target. <em>Hit:</em> 22 (4d6 + 8) piercing damage plus 14 (4d6) cold damage. The target must succeed on a DC 15 Constitution saving throw or be grappled (escape DC 16).") +
    P("<em>Automation:</em> usable only in Snow Demon form; the save and grapple are rolled on a hit."),
    { img: "icons/creatures/abilities/mouth-teeth-sharp.webp", act: "action", activities: [biteAct, biteReact, biteLeg] }),
    { complete: Object.fromEntries(biteIds.map(id => [id, "biteResult"])), pre: Object.fromEntries(biteIds.map(id => [id, "requireDemon"])) });

  const bashAct = A("shieldbash", "attack", "Shield Bash", { range: 10, affects: ["creature", 1], classification: "weapon",
    img: "icons/equipment/shield/heater-embossed-gold.webp", damage: [part("2d6 + @mod", ["bludgeoning"])] });
  const bash = withFlags(feat("shieldbash", "Shield Bash",
    P("<em>Melee Weapon Attack:</em> +12 to hit, reach 10 ft., one target. <em>Hit:</em> 15 (2d6 + 8) bludgeoning damage. The target must succeed on a DC 16 Strength saving throw or be knocked prone."),
    { img: "icons/equipment/shield/heater-embossed-gold.webp", act: "action", activities: [bashAct] }), { complete: { [bashAct._id]: "shieldBash" } });

  const ravAct = A("soulravage", "save", "Soul Ravage", { act: "special", range: 15, affects: ["creature", 1], save: "con", img: "icons/magic/unholy/strike-body-explode-disintegrate.webp" });
  ravAct.save.dc = { calculation: "", formula: "15" };
  ravAct.consumption.targets.push(itemUses());
  const ravage = withFlags(feat("soulravage", "Soul Ravage (Recharge 6)",
    P("When the giant hits a Devil Fruit user with a melee attack, it can force the target to make a DC 15 Constitution saving throw. On a failure, the target can't use Devil Fruit abilities, spells, or forms until the end of its next turn, and any active Devil Fruit forms, abilities, and concentration spells end.") +
    P("<em>Automation:</em> use it after a melee hit with the target targeted. On a failure its fruit forms, fruit effects and concentration end, and its fruit can't be used until the end of its next turn."),
    { img: "icons/magic/unholy/strike-body-explode-disintegrate.webp", act: "special", activities: [ravAct] }), { complete: { [ravAct._id]: "soulRavage" } });
  ravage.system.uses = { spent: 0, max: "1", recovery: [{ period: "recharge", type: "recoverAll", formula: "6" }] };

  const roarFx = aid("roarfx");
  const roarAct = A("roar", "save", "Roar of the Monarch", { act: "bonus", template: ["cone", 45], affects: ["creature"], save: "con", effects: [roarFx], minutes: 1, img: "icons/magic/sonic/explosion-shock-sound-wave.webp" });
  roarAct.save.dc = { calculation: "", formula: "15" };
  roarAct.consumption.targets.push(itemUses());
  const roar = feat("roar", "Roar of the Monarch (1/Day)",
    P("Each hostile creature in a 45-foot cone must succeed on a DC 15 Constitution saving throw or be deafened and frightened for 1 minute. A creature can repeat the saving throw at the end of each of its turns."),
    { img: "icons/magic/sonic/explosion-shock-sound-wave.webp", act: "bonus", uses: [1, "day"], activities: [roarAct],
      effects: [eff({ id: roarFx, name: "Roar of the Monarch", img: "icons/magic/sonic/explosion-shock-sound-wave.webp", statuses: ["deafened", "frightened"], seconds: 60,
        changes: [C("flags.midi-qol.OverTime", "custom", "turn=end,saveAbility=con,saveDC=15,label=Roar of the Monarch,saveRemove=true")],
        desc: "Deafened and frightened. Repeat the DC 15 Constitution save at the end of each turn." })] });

  const demandFx = aid("demandfx");
  const demandAct = A("demand", "save", "Lord's Demand", { act: "bonus", range: 60, affects: ["creature", 1], save: "wis", effects: [demandFx], img: "icons/skills/social/intimidation-impressing.webp" });
  demandAct.save.dc = { calculation: "", formula: "15" };
  demandAct.consumption.targets.push(itemUses());
  const demand = feat("demand", "Lord's Demand (3/Day)",
    P("The giant speaks a command of no more than ten words to a creature it can see within 60 ft. The target must succeed on a DC 15 Wisdom saving throw or follow the command on its next turn to the best of its ability."),
    { img: "icons/skills/social/intimidation-impressing.webp", act: "bonus", uses: [3, "day"], activities: [demandAct],
      effects: [eff({ id: demandFx, name: "Lord's Demand", img: "icons/skills/social/intimidation-impressing.webp", rounds: 1, special: ["turnEnd"],
        desc: "Must follow the giant's command (ten words or fewer) on its next turn." })] });

  const cmdAct = A("battlefield", "utility", "Command the Battlefield", { act: "bonus", range: 120, minutes: 1, img: "icons/environment/settlement/watchtower-cliff.webp" });
  cmdAct.consumption.targets.push(itemUses());
  const command = withFlags(feat("battlefield", "Command the Battlefield (Recharge 5–6)",
    P("For 1 minute, the terrain in a 120-foot radius centered on the giant is difficult terrain for hostile creatures, hostile creatures have disadvantage on Dexterity saving throws, and the giant has half cover against ranged attacks.") +
    P("<em>Automation:</em> hostile creatures within 120 ft get disadvantage on DEX saves for 1 minute. Difficult terrain and half cover are left to the table."),
    { img: "icons/environment/settlement/watchtower-cliff.webp", act: "bonus", activities: [cmdAct] }), { post: { [cmdAct._id]: "commandBattlefield" } });
  command.system.uses = { spent: 0, max: "1", recovery: [{ period: "recharge", type: "recoverAll", formula: "5" }] };

  // Legendary Snow Tunnel and Blizzard (Snow Storm, 1 fruit charge).
  const tunnel = legendary(A("legtunnel", "utility", "Snow Tunnel (Legendary)", { img: "icons/magic/water/wave-water-blue.webp", sort: 1 }), 1);
  const blizzard = legendary(A("blizzard", "utility", "Blizzard (Legendary, 2 actions)", { range: 60, template: ["circle", 30], minutes: 10, img: "icons/magic/water/snowflake-ice-snow-white.webp", sort: 2 }), 2);
  blizzard.consumption.targets.push(itemUses(fruit._id, 1));
  const legend = withFlags(feat("legendary", "Legendary Actions",
    P("The giant can take 3 legendary actions, choosing from the options below. Only one legendary action can be used at a time and only at the end of another creature's turn. The giant regains spent legendary actions at the start of its turn.") +
    P("<strong>Spear (Costs 1 Action).</strong> The giant makes one Spear (or Bite) attack.") +
    P("<strong>Present Toss (Costs 1 Action).</strong> The giant uses Mystery Present.") +
    P("<strong>Unwrap (Costs 1 Action).</strong> The giant claps and triggers one of its presents, rolling a d10 on the Boxu Boxu no Mi's Mystery Box table (DC 15, +7). Effects last 1 minute, then the present is destroyed.") +
    P("<strong>Snow Tunnel (Costs 1 Action).</strong> While standing on snow, the giant sinks into it and reappears in an unoccupied snow-covered space. A creature it is grappling travels with it.") +
    P("<strong>Blizzard (Costs 2 Actions).</strong> The giant uses Snow Storm.") +
    P("<em>Automation:</em> Spear and Bite have legendary versions on their entries, Present Toss and Unwrap are on the sack; Snow Tunnel and Blizzard are here. Moving a grappled creature with the giant is left to the table."),
    { img: "icons/magic/control/buff-flight-wings-runes-purple.webp", activities: [tunnel, blizzard] }),
    { post: { [tunnel._id]: "snowTunnel" }, complete: { [blizzard._id]: "snowStormPlaced" } });

  const text = (key, name, html, img) => feat(key, name, P(html), { img });
  const items = [
    fruit, sack, spear, bite, bash, ravage, roar, demand, command, legend,
    text("yukinpc", "Yuki Yuki no Mi (Snow)", "The giant has 15 Devil Fruit charges. Devil Fruit save DC 15, Devil Fruit attack +7. It can move across difficult terrain created by ice or snow without spending extra movement.", "icons/magic/water/snowflake-ice-blue-white.webp"),
    text("haki", "Haki Knowledge (Rare)", "Haki save DC 15. The giant has advantage on saving throws against Devil Fruit effects of Rare rarity or lower, and Uncommon or lower Devil Fruits can't impose conditions on it, reduce its speed, move it against its will, or prevent it from teleporting.", "icons/magic/perception/eye-ringed-glow-angry-red.webp"),
    text("legres", "Legendary Resistance (2/Day)", "If the giant fails a saving throw, it can choose to succeed instead.", "icons/magic/defensive/shield-barrier-glowing-triangle-blue.webp"),
    text("seaweak", "Sea Weakness", "The giant is weak to water and seastone. When it makes a saving throw against seastone, it rolls 1d20 + its Constitution modifier.", "icons/magic/water/wave-water-blue.webp"),
    text("frost", "Crippling Frost", "A creature that takes cold damage from the giant's Devil Fruit has its speed reduced by 10 ft. until the start of the giant's next turn.", "icons/magic/water/snowflake-ice-blue-white.webp"),
    feat("snowphase2", "Snow Demon (Phase 2)",
      P("The first time the giant drops to 95 hit points or fewer, it immediately spends 3 charges to become a snow demon for 1 minute. It gains 80 temporary hit points and replaces its Spear attacks with Bite. The form ends when the temporary hit points are gone.") +
      P("<em>Automation:</em> the GM is asked when it first drops to 95 HP or fewer; yes spends 3 charges and starts the Snow Demon form, shrinking the giant to Large (2×2) until it ends."),
      { img: "icons/creatures/abilities/fang-tooth-blood-red.webp" }),
    text("multiattack", "Multiattack", "The giant makes one Spear (or Bite) attack and one Shield Bash attack. It can replace the Shield Bash with Mystery Present.", "icons/skills/melee/blade-tips-triple-steel.webp"),
    text("predictive", "Predictive Strike (Reaction)", "When a creature misses the giant with a melee attack, the giant makes one Spear (or Bite) attack against that creature. <em>Automation:</em> use \"Predictive Strike\" on the Spear or Bite entry.", "icons/skills/melee/strike-sword-steel-yellow.webp")
  ];
  // Save-effect templates live on their features and are applied by MidiQOL, not worn by the giant.
  for (const it of [roar, demand]) for (const e of it.effects) e.transfer = false;

  return {
    name: "Elbaf Snow Giant", img: "icons/creatures/magical/humanoid-giant-forest-blue.webp",
    abilities: { str: 26, dex: 12, con: 18, int: 10, wis: 12, cha: 14 }, saves: ["con", "wis"],
    skills: ["ath", "itm", "prc"], cr: 10, hp: [189, "13d20 + 52"], subtype: "", alignment: "Chaotic Neutral", languages: "",
    items,
    extra: {
      prototypeToken: { name: "Elbaf Snow Giant", width: 4, height: 4 },
      system: {
        attributes: { ac: { calc: "natural", flat: 17 }, movement: { walk: 40 } }, // natural: AC bonuses (Elemental Form, spells) apply
        details: { type: { value: "giant", subtype: "" }, biography: { value: "<p>AC 17 (studded leather, shield). Carries the Yuki Yuki no Mi and a Sack of Mystery Presents.</p>" } },
        traits: { size: "grg", languages: { value: ["common", "giant"], custom: "" },
          di: { value: ["cold", "bludgeoning", "piercing", "slashing"], bypasses: ["mgc"] } },
        resources: { legact: { max: 3, spent: 0 }, legres: { max: 2, spent: 0 } }
      }
    }
  };
}

/* ================================================================ */
/*  Automation                                                       */
/* ================================================================ */

const inDemon = actor => actor?.effects.some(e => flagOf(e, "snowDemon") && !e.disabled);

async function shieldBash(actor, item, activity, workflow) {
  for (const t of workflow?.hitTargets ?? []) {
    const target = (t.object ?? t).actor;
    if (!target) continue;
    const res = await gm("rollSave", target.uuid, "str", 16, "Shield Bash: Strength save (DC 16) or be knocked prone");
    if (res && !res.success) {
      await gm("addStatus", target.uuid, "prone");
      await chat(actor, "Shield Bash", P(`<b>${esc(target.name)}</b> is knocked prone.`));
    }
  }
}

const isFruitUser = a => a.items.some(i => fruitFlag(i)?.fruit || (/\bno mi\b/i.test(i.name) && !fruitFlag(i)?.linked));
const isFruitThing = i => !!(fruitFlag(i)?.fruit || fruitFlag(i)?.linked || i.getFlag?.("dnd5e", "cachedFor")?.includes(".Activity.dfa") || /\bno mi\b/i.test(i.name));
const FORM_FLAGS = ["elemental", "snowDemon", "spectral", "flagForm", "tempest", "form", "beastForm", "hybridForm", "gear"];

async function soulRavage(actor, item, activity, workflow) {
  for (const t of workflow?.failedSaves ?? []) {
    const target = (t.object ?? t).actor;
    if (!target) continue;
    if (!isFruitUser(target)) { await chat(actor, "Soul Ravage", P(`${esc(target.name)} isn't a Devil Fruit user: no effect.`)); continue; }
    const fruitIds = target.items.filter(isFruitThing).map(i => i.id);
    const end = target.effects.filter(e => e.statuses?.has("concentrating")
      || fruitIds.some(id => String(e.origin ?? "").includes(`Item.${id}`))
      || Object.keys(e.flags?.[MODULE] ?? {}).some(k => FORM_FLAGS.includes(k)));
    if (end.length) await gm("deleteEffects", target.uuid, end.map(e => e.id));
    await gm("createEffects", target.uuid, [eff({ name: "Soul Ravaged", img: "icons/magic/unholy/strike-body-explode-disintegrate.webp",
      rounds: 1, special: ["turnEnd"], flags: { soulRavaged: actor.uuid },
      desc: "Can't use Devil Fruit abilities, spells, or forms until the end of its next turn." })]);
    await chat(actor, "Soul Ravage", P(`<b>${esc(target.name)}</b>'s soul is ravaged: no Devil Fruit until the end of its next turn.${end.length ? ` Ended: ${end.map(e => esc(e.name)).join(", ")}.` : ""}`));
  }
}

async function commandBattlefield(actor, item) {
  const self = tokenOf(actor);
  if (!self) return notify("Place the giant's token on the scene first.", "warn");
  const hostile = canvas.tokens.placeables.filter(t => t.actor && !t.document.hidden && t !== self
    && t.document.disposition !== self.document.disposition && t.document.disposition !== 0 && distance(self, t) <= 120);
  const dur = game.combat?.started ? { rounds: 10 } : { seconds: 60 };
  for (const t of hostile) {
    await gm("createEffects", t.actor.uuid, [eff({ name: "Commanded Battlefield", img: item.img, ...dur, flags: { battlefield: actor.uuid },
      changes: [C("flags.midi-qol.disadvantage.save.dex", "override", "1"), C("flags.midi-qol.disadvantage.ability.save.dex", "override", "1")],
      desc: "Disadvantage on Dexterity saving throws; the ground within 120 ft of the giant is difficult terrain." })]);
  }
  await actor.createEmbeddedDocuments("ActiveEffect", [eff({ name: "Command the Battlefield", img: item.img, ...dur, origin: item.uuid, flags: { battlefieldSelf: true },
    desc: "Half cover against ranged attacks; the terrain within 120 ft is difficult for hostile creatures." })]);
  await chat(actor, "Command the Battlefield", P(`For 1 minute the ground within 120 ft is difficult terrain for hostile creatures and the giant has half cover against ranged attacks. Disadvantage on DEX saves: ${hostile.map(t => esc(t.name)).join(", ") || "none in range"}.`));
}

/** Phase 2: ask the GM the first time the giant drops to 95 HP or fewer. */
async function phaseTwo(actor) {
  await actor.setFlag(MODULE, "phase2", true);
  const fruit = actor.items.find(i => fruitFlag(i)?.fruit === "yuki");
  if (!fruit) return;
  const yes = await confirm("Snow Demon (Phase 2)", P(`<b>${esc(actor.name)}</b> has dropped to ${actor.system.attributes.hp.value} HP. Spend 3 charges and become a snow demon (80 temporary HP, Bite replaces Spear)?`));
  if (!yes) return;
  const left = (fruit.system.uses.max ?? 0) - (fruit.system.uses.spent ?? 0);
  if (left < 3) return notify(`${actor.name} has only ${left} charges left.`, "warn");
  await fruit.update({ "system.uses.spent": (fruit.system.uses.spent ?? 0) + 3 });
  await snowDemon(actor, fruit);
  await chat(actor, "Snow Demon (Phase 2)", P(`${esc(actor.name)} erupts into a snow demon for 1 minute: 80 temporary hit points, and Bite replaces its Spear.`));
}

export const PRE = {
  requireNoDemon(actor) { if (!inDemon(actor)) return true; notify("In Snow Demon form the giant bites instead of using its Spear.", "warn"); return false; }
};
export const HANDLERS = { shieldBash, soulRavage, commandBattlefield };

export function registerGiantHooks() {
  Hooks.on("updateActor", (actor, changes) => {
    if (!isResponsibleGM()) return;
    const hp = foundry.utils.getProperty(changes, "system.attributes.hp.value");
    if (hp === undefined || Number(hp) > 95 || Number(hp) <= 0 || !feature(actor, "snowphase2") || actor.getFlag(MODULE, "phase2")) return;
    phaseTwo(actor).catch(err => console.error(MODULE, err));
  });
  // Soul Ravaged: no devil fruit use until the effect ends.
  Hooks.on("dnd5e.preUseActivity", activity => {
    const actor = activity?.actor;
    if (!actor?.effects.some(e => flagOf(e, "soulRavaged") && !e.disabled) || !isFruitThing(activity.item)) return;
    notify(`${actor.name}'s soul is ravaged: no Devil Fruit abilities until the end of its next turn.`, "warn");
    return false;
  });
  // Foundry 14 suppresses timed-out effects instead of deleting them.
  Hooks.on("updateActiveEffect", (effect, changes) => {
    if (!isResponsibleGM() || changes?.duration?.expired !== true) return;
    if (["soulRavaged", "battlefield", "battlefieldSelf"].some(k => flagOf(effect, k) !== undefined)) effect.delete().catch(() => null);
  });
}
