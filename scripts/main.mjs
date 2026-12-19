/**
 * Devil Fruit Automation — Foundry v13 / dnd5e 5 / MidiQOL 13 / DAE 13 (the v13 branch; main targets Foundry 14).
 * Automates Ankylosaurus, Nika (Mythical Zoan + EHB rubber), Kato Kato (Lumberjack), Mero Mero (Love), Kopi Kopi (Copycat)
 * Moku Moku (Smoke), Raki Raki (Luck), Yomi Yomi (Resurrection), Hira Hira (Flag), Yuki Yuki (Snow), Hoya Hoya (Genie Lamp) and the Boxu Boxu Mystery Box
 * from Dungeons & Devilfruits Expanded.
 */
import { MODULE, ITEM_PACK, notify, rollData, registerSocket, registerOp, isAwakened, fruitFlag, scaling, esc, registerExpiry } from "./common.mjs";
import { buildCompendiums, refreshActorFruits, buildStamp, featureActivityIds } from "./build.mjs";
import * as Z from "./zoan.mjs";
import * as F from "./features.mjs";
import { playFor, playSpell, registerFxHooks } from "./fx.mjs";
import * as L from "./linked.mjs";
import * as K from "./copycat.mjs";
import * as M from "./smoke.mjs";
import { registerNpcHooks } from "./npcs.mjs";
import * as P from "./paramecia.mjs";
import * as SN from "./snow.mjs";
import * as MB from "./mystery.mjs";
import * as GI from "./giant.mjs";
import * as GE from "./genie.mjs";
import { registerSpellTextHooks } from "./spelltext.mjs";
registerSpellTextHooks(); // before "ready", so it also fills spells already on sheets

/* Handlers by name. Signature: (actor, item, activity, workflow?) */
const HANDLERS = {
  beastForm: (a, i) => Z.beastForm(a, i),
  hybridForm: async (a, i, act) => { if (await Z.hybridForm(a, i) === false) await refundUse(act); },
  awakenedForm: async (a, i, act) => { if (await Z.awakenedForm(a, i) === false) await refundUse(act); },
  revertForm: a => Z.revertForm(a),
  humanBoost: (a, i) => Z.humanBoost(a, i),
  gearFourth: (a, i) => Z.gearFourth(a, i),
  gearFifth: (a, i) => Z.gearFifth(a, i),
  gearSecond: F.gearSecond, gearThird: F.gearThird, elasticDefense: F.elasticDefense,
  treeSurge: F.treeSurge, fellTree: F.fellTree, treeWalk: F.treeWalk, forestFrenzy: F.forestFrenzy, rootLash: F.rootLash,
  gazeResult: F.gazeResult, loveBeamResult: F.loveBeamResult, arrowStormResult: F.arrowStormResult,
  loveArrowStorm: F.loveArrowStorm, endPetrification: F.endPetrification,
  copyCurse: (a, i) => K.copyCurse(a, i), dispelCopy: a => K.dispelCopy(a),
  elementalForm: (a, i) => M.elementalForm(a, i), endElementalForm: a => M.endElementalForm(a), smokePrisonResult: M.smokePrisonResult,
  ...P.HANDLERS,
  ...SN.HANDLERS, ...MB.HANDLERS, ...GI.HANDLERS, ...GE.HANDLERS,
  async toggleAwaken(actor, item) {
    if (!game.user.isGM) return notify("Only the GM can toggle awakening.", "warn");
    const v = !item.getFlag(MODULE, "awakened");
    await item.setFlag(MODULE, "awakened", v);
    notify(`${item.name}: awakening ${v ? "unlocked" : "locked"} for ${actor.name}.`);
  }
};

const SOURCE = { override: "GM-set level", level: "character level", class: "NPC class levels (player rules)", cr: "challenge rating (CR tables)", none: "nothing set — counts as level 1" };
const warned = new Set();
function warnUnscaled(actor) {
  if (scaling(actor).source !== "none" || warned.has(actor.uuid)) return;
  warned.add(actor.uuid);
  notify(`${actor.name} has no CR or class levels, so its devil fruit scales as level 1. Set a CR on the sheet, or run game.devilFruits.setLevel(actor, level).`, "warn");
}
function scalingReport() {
  const seen = new Set(), rows = [];
  const all = [...game.actors, ...(canvas.tokens?.placeables.filter(t => !t.document.actorLink).map(t => t.actor) ?? [])];
  for (const a of all) {
    if (!a || seen.has(a.uuid)) continue; seen.add(a.uuid);
    const fruit = a.items.find(i => fruitFlag(i)?.fruit); if (!fruit) continue;
    const s = scaling(a), d = a.getRollData().devilfruit ?? {};
    rows.push(`<tr><td>${esc(a.name)}</td><td>${esc(fruit.name.replace(/ [Automated]$/, ""))}</td><td>${s.level}</td><td>${SOURCE[s.source]}</td><td>${d.dc}</td><td>${d.charges}</td></tr>`);
  }
  ChatMessage.create({ whisper: ChatMessage.getWhisperRecipients("GM"), content: rows.length
    ? `<table><tr><th>Actor</th><th>Fruit</th><th>Lvl</th><th>Scales by</th><th>DC</th><th>Charges</th></tr>${rows.join("")}</table>`
    : "<p>No actors hold an automated devil fruit.</p>" });
}

async function refundUse(activity) {
  if (activity?.uses?.max) await activity.update({ "uses.spent": Math.max(0, (activity.uses.spent ?? 0) - 1) });
}

/* Pre-use checks. Return false to block the activity before anything is consumed. */
const PRE = {
  requireAwakened(actor, item) {
    if (isAwakened(actor, item)) return true;
    notify("This needs an awakened Devil Fruit (add an Awakening advancement, or the GM uses Toggle Awakening).", "warn");
    return false;
  },
  notCursed(actor) {
    if (!Z.isCursed(actor)) return true;
    notify("Your Cursed Awakening took away your Human, Beast and Hybrid Forms.", "warn");
    return false;
  },
  copyTarget: actor => K.copyTargetCheck(actor),
  notWhileCopied: actor => K.notWhileCopied(actor),
  ...P.PRE,
  ...SN.PRE, ...MB.PRE, ...GI.PRE, ...GE.PRE,
  requireFrenzy(actor) {
    if (actor.effects.find(e => e.flags?.[MODULE]?.frenzy && !e.disabled)) return true;
    notify("Root Lash only works while Forest Frenzy is active.", "warn");
    return false;
  }
};
const TARGETING = { gazeTargets: F.gazeTargets, gazeCharmedTargets: F.gazeCharmedTargets, beamTargets: F.beamTargets, smokePrisonTargets: M.smokePrisonTargets };

Hooks.once("init", () => {
  const S = (key, data) => game.settings.register(MODULE, key, { scope: "world", config: true, ...data });
  S("autoBuild", { name: "Build compendiums automatically", hint: "On first load and after module updates, (re)build 'Devil Fruits — Automated' and 'Devil Fruits — Forms' from the installed D&DF modules.", type: Boolean, default: true });
  S("rebuild", { name: "Rebuild compendiums now", hint: "Tick and save to rebuild both compendiums.", type: Boolean, default: false,
    onChange: v => { if (v && game.user.isGM) buildCompendiums().finally(() => game.settings.set(MODULE, "rebuild", false)); } });
  S("zoanRules", { name: "Zoan scaling rules", hint: "Encyclopedia (Chapter 6 Zoan Rules): every Zoan beast has 8 × level HP and 1d10 (1d6) attack dice, healing features heal 1d12 + 2 × level, your ASIs carry over to the beast. D&DF module text: 6/7/8 × level and d8/d10/d12 by fruit rarity, raised by Zoan Evolution. NPCs use the NPC table either way.", type: String, default: "encyclopedia",
    choices: { encyclopedia: "Encyclopedia (flat 8 × level, 1d10)", rarity: "D&DF module text (by rarity)" } });
  S("gear5Minutes", { name: "Gear Fifth duration (minutes)", hint: "The fruit doesn't give one; this follows True Zoan Awakening (1 minute, extendable with exhaustion).", type: Number, default: 1 });
  game.settings.register(MODULE, "animations", { name: "Animations", hint: "Play JB2A animations through Sequencer (needs Sequencer and a JB2A module). Fruit spells are animated by Automated Animations if it's on; scripted abilities use this module's recipes unless you enable Automated Animations for that activity in its menu. Tree growth works without either.", scope: "client", config: true, type: Boolean, default: true });
  S("sheetLinks", { name: "Fruit abilities on the Features and Spells tabs", hint: "Each fruit ability gets a linked entry in a 'Devil Fruit' section of the Features tab, and fruit spells appear on the Spells tab, so players don't have to open the fruit item. Using an entry uses the fruit (same charges and automation).", type: Boolean, default: true,
    onChange: () => L.syncAll() });
  game.settings.register(MODULE, "builtVersion", { scope: "world", config: false, type: String, default: "" });
});

/* @devilfruit.dc / .attack / .charges / .level / .maxSpellLevel / .rubber on every actor.
 * Installed at "setup" so it wraps everything added during init. It also repairs `getRollData({ roll })`:
 * the One Piece Supplement's wrapper drops that argument, which breaks dnd5e saving throws and checks. */
Hooks.once("setup", () => {
  const proto = CONFIG.Actor.documentClass.prototype;
  const orig = proto.getRollData;
  proto.getRollData = function (options = {}, ...rest) {
    const data = orig.call(this, options, ...rest);
    if (options?.roll) data.roll ??= {};
    try { data.devilfruit = rollData(this); } catch (err) { /* actor not prepared yet */ }
    return data;
  };
});

// Transformations run on the GM (players usually can't create actors).
registerOp("transform", Z.gmTransform);
registerOp("revert", Z.gmRevert);
Hooks.once("socketlib.ready", () => registerSocket());

Hooks.once("ready", async () => {
  // A fruit spell above the holder's highest Devil Fruit spell level: refuse before dnd5e opens any dialog for it.
  const Cast = CONFIG.DND5E.activityTypes?.cast?.documentClass;
  if (Cast?.prototype?.use) {
    const use = Cast.prototype.use;
    Cast.prototype.use = function (...args) {
      if (fruitFlag(this.item)?.fruit && L.tooHigh(this.item, this)) {
        notify(`${this.name} is above your highest Devil Fruit spell level.`, "warn");
        return Promise.resolve();
      }
      return use.apply(this, args);
    };
  }
  registerExpiry();
  Z.registerZoanHooks();
  L.registerLinkHooks();
  K.registerCopycatHooks();
  M.registerSmokeHooks();
  registerNpcHooks();
  P.registerParameciaHooks();
  SN.registerSnowHooks();
  MB.registerMysteryHooks();
  GE.registerGenieHooks();
  GI.registerGiantHooks();
  F.registerFeatureHooks();
  registerFxHooks();
  // Actors are first prepared before @devilfruit data can resolve, which leaves charges at 0; prepare fruit holders again.
  const refresh = actors => { for (const a of actors) if (a?.items.some(i => fruitFlag(i)?.fruit)) { a.reset(); a.sheet?.rendered && a.sheet.render(); } };
  refresh(game.actors);
  Hooks.on("canvasReady", () => refresh(canvas.tokens.placeables.filter(t => !t.document.actorLink).map(t => t.actor)));
  refresh(canvas.tokens?.placeables.filter(t => !t.document.actorLink).map(t => t.actor) ?? []);
  L.syncAll().catch(err => console.error(MODULE, err));
  for (const id of ["midi-qol", "dae", "socketlib"]) if (!game.modules.get(id)?.active) notify(`${id} is not active — automation is reduced.`, "warn");

  game.devilFruits = {
    build: buildCompendiums, refreshActorFruits,
    /** Activity ids of an automated fruit for one of its features (used by D&DF Class Automation for Devilforged infusions). */
    featureActivityIds,
    setAwakened: (actor, v = true) => actor.setFlag(MODULE, "awakened", v),
    /** Fixed fruit level for an actor (e.g. an NPC built without CR or class levels). Pass 0/null to clear. */
    setLevel: (actor, level) => (Number(level) > 0 ? actor.setFlag(MODULE, "level", Number(level)) : actor.unsetFlag(MODULE, "level")),
    scaling,
    /** GM report: how every fruit holder in the world and on this scene scales. */
    scalingReport,
    revert: actor => Z.revertForm(actor ?? canvas.tokens.controlled[0]?.actor),
    /** Escape a Smoke Prison (Strength (Athletics) check) for the selected token or the given actor. */
    escape: actor => M.escapeSmoke(actor)
  };

  if (game.user.isGM && game.settings.get(MODULE, "autoBuild")) {
    const v = game.modules.get(MODULE).version;
    if (!game.packs.get(`world.${ITEM_PACK}`) || game.settings.get(MODULE, "builtVersion") !== buildStamp()) {
      try { await buildCompendiums(); } catch (err) { console.error(MODULE, err); notify(`Build failed: ${err.message}`, "error"); }
    }
  }
});

/* ---------------------------------------------------------------- */
/*  Dispatch                                                         */
/* ---------------------------------------------------------------- */

const handlerFor = (activity, phase) => fruitFlag(activity?.item)?.[phase]?.[activity.id];

/* Linked abilities (Features tab) run the fruit's own activity. Midi asks for targets before dnd5e's pre-use hook, so
 * catch them there first; the mark stops the dnd5e hook forwarding the same use twice. */
const forwarded = new Map();
function forward(activity, usage, dialog) {
  if (!activity?.item?.flags?.[MODULE]?.linked) return false;
  const now = Date.now();
  if ((forwarded.get(activity.uuid) ?? 0) > now - 300) return true;
  forwarded.set(activity.uuid, now);
  return L.forwardUse(activity, usage, dialog);
}
Hooks.on("dnd5e.preUseActivity", (activity, usage, dialog) => {
  if (forward(activity, usage, dialog)) return false;
  if (activity?.item?.flags?.[MODULE]?.special === "ankylopogo" && activity.type === "save" && !usage?.dfaPogo && !usage?.midiOptions?.dfaPogo) {
    Z.ankylopogo(activity).catch(err => { console.error(MODULE, err); notify(err.message, "error"); });
    return false;
  }
  if (fruitFlag(activity?.item)?.fruit && activity.actor) warnUnscaled(activity.actor);
  // A fruit spell cast from the Spells tab runs the checks of the fruit's cast activity it came from.
  const owner = activity?.item?.getFlag?.("dnd5e", "cachedFor") ? (activity.item.system.linkedActivity ?? activity) : activity;
  // A fruit spell above the holder's highest Devil Fruit spell level can't be cast.
  if (owner?.type === "cast" && fruitFlag(owner.item)?.fruit && L.tooHigh(owner.item, owner)) {
    notify(`${owner.name} is above your highest Devil Fruit spell level.`, "warn");
    return false;
  }
  const name = handlerFor(owner, "pre");
  if (!name || !activity.actor) return;
  if (PRE[name]?.(activity.actor, owner.item, owner) === false) return false;
});

Hooks.on("midi-qol.preTargeting", ({ activity, config, dialog } = {}) => {
  if (forward(activity, config, dialog)) return false;
  const name = handlerFor(activity, "targeting");
  if (!name || !activity.actor) return;
  return TARGETING[name]?.(activity.actor, activity.item);
});

const recent = new Map();
Hooks.on("dnd5e.postUseActivity", (activity) => {
  const name = handlerFor(activity, "post");
  if (!name || !activity.actor) return;
  const now = Date.now();
  if ((recent.get(activity.uuid) ?? 0) > now - 1500) return;
  recent.set(activity.uuid, now);
  playFor("post", activity);
  Promise.resolve(HANDLERS[name]?.(activity.actor, activity.item, activity)).catch(err => { console.error(MODULE, err); notify(err.message, "error"); });
});

Hooks.on("midi-qol.RollComplete", (workflow) => {
  const activity = workflow?.activity;
  if (activity?.item?.flags?.[MODULE]?.proneOnFail) Z.proneOnFail(workflow).catch(err => console.error(MODULE, err));
  if (fruitFlag(activity?.item)) playFor("complete", activity, workflow);
  else if (activity?.item?.flags?.dnd5e?.cachedFor?.includes(".Activity.dfa")) playSpell(activity.item, workflow);
  const name = handlerFor(activity, "complete");
  if (!name || !activity.actor) return;
  Promise.resolve(HANDLERS[name]?.(activity.actor, activity.item, activity, workflow)).catch(err => { console.error(MODULE, err); notify(err.message, "error"); });
});
