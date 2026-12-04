/* Handlers for Nika (EHB rubber), Lumberjack and Love fruits, plus the save trackers they rely on. */
import {
  MODULE, C, eff, notify, gm, esc, chat, confirm, dfDC, dfLevel, isAwakened, isResponsibleGM,
  tokenOf, tokensWithin, distance, setTargets, pickPoint, hasLineOfSight
} from "./common.mjs";
import { aid } from "./build.mjs";
import { FX, teleport } from "./fx.mjs";

const DAY = 86400;
const fruitOf = (actor, key) => actor?.items.find(i => i.flags?.[MODULE]?.fruit === key);
const myEffects = (actor, kind, sourceUuid) => actor?.effects.filter(e => {
  const t = e.flags?.[MODULE]?.tracker;
  return t?.kind === kind && (!sourceUuid || t.source === sourceUuid);
}) ?? [];

/* ================================================================ */
/*  Nika (EHB): Gear Second / Third, Elastic Defense                 */
/* ================================================================ */

export async function gearSecond(actor, item) {
  const mv = actor.system.attributes.movement ?? {};
  const changes = [];
  for (const k of ["walk", "fly", "swim", "climb", "burrow"]) {
    const v = Number(mv.speeds?.[k] ?? mv[k]) || 0;
    if (v > 0) changes.push(C(`system.attributes.movement.speeds.${k}`, "override", v * 3, 60));
  }
  await actor.createEmbeddedDocuments("ActiveEffect", [eff({
    name: "Gear Second", img: "icons/magic/fire/flame-burning-skeleton-explosion.webp", seconds: 60, changes,
    flags: { gear2: true, fruitItem: item.id },
    desc: "Speed tripled; one additional unarmed strike when you take the Attack action; unarmed strikes deal +1d6 fire (added automatically)."
  })]);
}

export async function gearThird(actor, item, activity, workflow) {
  const self = tokenOf(actor);
  if (!actor.getFlag(MODULE, "gear4Unlocked")) {
    await actor.createEmbeddedDocuments("ActiveEffect", [eff({
      name: "Gear Third Recoil", img: "icons/magic/control/debuff-energy-hold-levitate-yellow.webp", seconds: 60,
      changes: ["walk", "fly", "swim", "climb", "burrow"].map(k => {
        const v = Number(actor.system.attributes.movement?.speeds?.[k] ?? actor.system.attributes.movement?.[k]) || 0;
        return v ? C(`system.attributes.movement.speeds.${k}`, "override", Math.floor(v / 2), 60) : null;
      }).filter(Boolean),
      flags: { gear3Recoil: true }, desc: "Attack damage and speed halved for 1 minute."
    })]);
  }
  if (!self || !workflow) return;
  const targets = [...(workflow.targets ?? [])].map(t => t.object ?? t).filter(t => t?.center);
  if (!targets.length) return;
  // Direction of the line: from you toward the farthest target.
  const far = targets.reduce((a, b) => (distance(self, a) >= distance(self, b) ? a : b));
  const dx = far.center.x - self.center.x, dy = far.center.y - self.center.y;
  const len = Math.hypot(dx, dy) || 1;
  const ux = dx / len, uy = dy / len;
  const px = 60 / canvas.grid.distance * canvas.grid.size;
  const hits = new Set([...(workflow.hitTargets ?? [])].map(t => (t.object ?? t).id));
  let step = 0;
  for (const t of targets.sort((a, b) => distance(self, b) - distance(self, a))) {
    const w = t.document.width * canvas.grid.size, h = t.document.height * canvas.grid.size;
    let cx, cy;
    if (hits.has(t.id)) {
      const back = step++ * canvas.grid.size;
      cx = self.center.x + ux * (px - back); cy = self.center.y + uy * (px - back);
    } else {
      // Shove to the side of the line.
      const vx = t.center.x - self.center.x, vy = t.center.y - self.center.y;
      const side = Math.sign(ux * vy - uy * vx) || 1;
      const proj = vx * ux + vy * uy;
      const off = canvas.grid.size + Math.max(w, h) / 2;
      cx = self.center.x + ux * proj - uy * off * side; cy = self.center.y + uy * proj + ux * off * side;
    }
    const snapped = canvas.grid.getTopLeftPoint ? canvas.grid.getTopLeftPoint({ x: cx - w / 2 + canvas.grid.size / 2, y: cy - h / 2 + canvas.grid.size / 2 }) : { x: cx - w / 2, y: cy - h / 2 };
    await gm("moveToken", t.document.uuid, snapped.x, snapped.y);
    // Hits are knocked prone: the standard condition (an item effect carrying it made DAE add a second Prone).
    if (hits.has(t.id) && t.actor) await gm("addStatus", t.actor.uuid, "prone");
  }
}

export async function elasticDefense(actor, item) {
  const e = actor.getFlag(MODULE, "elastic");
  if (!e?.half || Date.now() - (e.time ?? 0) > 120000) return notify("No recent ranged attack to bounce back.", "warn");
  const attacker = await fromUuid(e.attackerUuid);
  if (!attacker) return;
  const dc = dfDC(actor);
  const res = await gm("rollSave", attacker.uuid, "dex", dc, `Elastic Defense (DC ${dc})`);
  if (res && !res.success) await gm("applyDamage", attacker.uuid, [{ value: e.half, type: "bludgeoning" }]);
  await actor.unsetFlag(MODULE, "elastic");
  chat(actor, "Elastic Defense", `<p>The attack bounces back at <b>${esc(attacker.name)}</b>: ${res?.success ? "saved, no damage" : `${e.half} bludgeoning damage`}.</p>`);
}

/* ================================================================ */
/*  Lumberjack                                                       */
/* ================================================================ */

const TREE_IMGS = ["tree-oak.svg", "tree-oak-2.svg", "tree-pine.svg"].map(f => `modules/${MODULE}/assets/${f}`);
const treesOf = (actor, scene = canvas.scene) => scene?.tiles.filter(t => t.flags?.[MODULE]?.tree?.actorUuid === actor.uuid) ?? [];
const frenzy = actor => actor.effects.find(e => e.flags?.[MODULE]?.frenzy && !e.disabled);

async function placeTrees(actor, { count = 1, range = 30, frenzyTree = false } = {}) {
  const self = tokenOf(actor);
  if (!self || !canvas.ready) { notify("Place your token on the scene first.", "warn"); return []; }
  const placed = [];
  while (placed.length < count) {
    const p = await pickPoint(`Click where tree ${placed.length + 1}${count > 1 ? `/${count}` : ""} grows (within ${range} ft)`);
    if (!p) break;
    if (distance(self, p) > range) { notify(`That's more than ${range} ft away.`, "warn"); continue; }
    const size = Math.round(canvas.grid.size * 2 * (0.9 + Math.random() * 0.25));
    const [id] = await gm("createTiles", canvas.scene.id, [{
      texture: { src: TREE_IMGS[Math.floor(Math.random() * TREE_IMGS.length)] }, rotation: Math.floor(Math.random() * 360),
      x: p.x - size / 2, y: p.y - size / 2, width: size, height: size,
      flags: { [MODULE]: { tree: { actorUuid: actor.uuid, frenzy: frenzyTree } } }
    }]);
    placed.push(id);
  }
  return placed;
}

export async function treeSurge(actor, item) {
  if (frenzy(actor)) await item.update({ "system.uses.spent": Math.max(0, item.system.uses.spent - 1) }); // free during Forest Frenzy
  const placed = await placeTrees(actor, { count: 1, range: 30 });
  if (!placed.length && !frenzy(actor)) await item.update({ "system.uses.spent": Math.max(0, item.system.uses.spent - 1) });
}

export async function fellTree(actor) {
  const self = tokenOf(actor);
  const trees = treesOf(actor);
  if (!trees.length) return notify("You have no grown trees on this scene to fell.", "warn");
  const nearest = trees.reduce((a, b) => (distance(self, { x: a.x + a.width / 2, y: a.y + a.height / 2 }) <= distance(self, { x: b.x + b.width / 2, y: b.y + b.height / 2 }) ? a : b));
  FX.treeFell(actor, { x: nearest.x + nearest.width / 2, y: nearest.y + nearest.height / 2 });
  await gm("deleteTiles", canvas.scene.id, [nearest.id]);
}

export async function treeWalk(actor) {
  const self = tokenOf(actor);
  if (!self) return notify("Place your token on the scene first.", "warn");
  const near = pt => treesOf(actor).some(t => distance(pt, { x: t.x + t.width / 2, y: t.y + t.height / 2 }) <= 5 + t.width / canvas.grid.size * canvas.grid.distance / 2);
  if (!near(self)) notify("No tree of yours is next to you — the DM may allow another wooden object.", "info");
  const p = await pickPoint("Click where you emerge (next to a tree or wooden object within 30 ft)");
  if (!p) return;
  if (distance(self, p) > 30) return notify("That's more than 30 ft away.", "warn");
  const w = self.document.width * canvas.grid.size, h = self.document.height * canvas.grid.size;
  await teleport(self.document, p.x - w / 2, p.y - h / 2);
}

export async function forestFrenzy(actor, item) {
  await actor.createEmbeddedDocuments("ActiveEffect", [eff({
    name: "Forest Frenzy", img: "icons/magic/nature/trees-forest-glow-green.webp", seconds: 60,
    flags: { frenzy: true }, desc: "Tree Surge costs no charge. Use Root Lash to make creatures within 5 ft of your trees save."
  })]);
  await placeTrees(actor, { count: 10, range: 60, frenzyTree: true });
  await rootLash(actor, item);
}

export async function rootLash(actor, item) {
  const self = tokenOf(actor);
  const trees = treesOf(actor);
  const victims = canvas.tokens.placeables.filter(t => t !== self && t.actor && !t.document.hidden &&
    trees.some(tr => distance(t, { x: tr.x + tr.width / 2, y: tr.y + tr.height / 2 }) <= 5 + tr.width / canvas.grid.size * canvas.grid.distance / 2));
  if (!victims.length) return notify("No creatures are within 5 ft of your trees.", "info");
  const act = item.system.activities.get(aid("rootlashsave"));
  setTargets(victims);
  await act.use({ consume: false, midiOptions: { targetsToUse: new Set(victims) } }, { configure: false });
}

/* ================================================================ */
/*  Love (Mero Mero)                                                 */
/* ================================================================ */

const immune = (target, kind, sourceUuid) => myEffects(target, kind, sourceUuid).length > 0;
const charmImmune = a => a?.system.traits?.ci?.value?.has?.("charmed");

/** midi-qol.preTargeting filters: drop targets that are immune. Returns false to cancel. */
export function gazeTargets(actor) { return filterTargets(actor, t => !charmImmune(t.actor) && !immune(t.actor, "immuneGaze", actor.uuid), "Petrifying Gaze"); }
export function gazeCharmedTargets(actor) {
  return filterTargets(actor, t => !charmImmune(t.actor) && !immune(t.actor, "immuneGaze", actor.uuid) && myEffects(t.actor, "loveBeam", actor.uuid).length, "Petrifying Gaze (needs a target Love-Struck by your Love Beam)");
}
export function beamTargets(actor) { return filterTargets(actor, t => !charmImmune(t.actor) && !immune(t.actor, "immuneBeam", actor.uuid), "Love Beam", true); }

function filterTargets(actor, ok, label, allowEmpty = false) {
  const all = [...game.user.targets];
  const keep = all.filter(t => t.actor && ok(t));
  const dropped = all.filter(t => !keep.includes(t));
  if (dropped.length) {
    notify(`${label}: ${dropped.map(t => t.name).join(", ")} can't be affected (immune or not eligible).`, "info");
    setTargets(keep);
  }
  if (!keep.length && !allowEmpty && all.length) return false;
  return true;
}

function trackerEffect({ kind, source, dc, ability, name, img, statuses, fail = 0, seconds, desc, extra = {} }) {
  return eff({ name, img, statuses, seconds, desc, stackable: "multi",
    flags: { tracker: { kind, source, dc, ability, succ: 0, fail, ...extra } } });
}

const immunity = (kind, source, label) => eff({ name: `${label} Immunity (24h)`, img: "icons/magic/defensive/shield-barrier-glowing-triangle-blue.webp",
  seconds: DAY, stackable: "multi", flags: { tracker: { kind, source } } });

export async function gazeResult(actor, item, activity, workflow) {
  const dc = dfDC(actor);
  for (const t of workflow.failedSaves ?? []) FX.petrify(t);
  for (const t of workflow.failedSaves ?? []) {
    const a = (t.object ?? t).actor; if (!a) continue;
    // Charmed by Love Beam? That charm doesn't stop the petrification.
    await gm("createEffects", a.uuid, [trackerEffect({
      kind: "petrify", source: actor.uuid, dc, ability: "con", fail: 1, statuses: ["restrained"],
      name: "Petrifying (Mero Mero)", img: "icons/magic/earth/strike-body-stone-crumble.webp",
      desc: "Flesh to Stone: restrained. CON save at the end of each turn; 3 failures = petrified, 3 successes = ends. Starts with one failure."
    })]);
  }
  for (const t of workflow.saves ?? []) {
    const a = (t.object ?? t).actor; if (a) await gm("createEffects", a.uuid, [immunity("immuneGaze", actor.uuid, "Petrifying Gaze")]);
  }
}

export async function loveBeamResult(actor, item, activity, workflow) {
  const dc = dfDC(actor);
  FX.hearts([...(workflow.failedSaves ?? [])]);
  for (const t of workflow.failedSaves ?? []) {
    const tok = t.object ?? t; const a = tok.actor; if (!a) continue;
    await gm("createEffects", a.uuid, [trackerEffect({
      kind: "loveBeam", source: actor.uuid, dc, ability: "wis", statuses: ["charmed"], seconds: 60,
      name: `Love-Struck (${actor.name})`, img: "icons/magic/life/heart-pink.webp",
      extra: { lastHp: a.system.attributes.hp.value, sourceToken: tokenOf(actor)?.document.uuid },
      desc: "Charmed: moves toward and assists the user. WIS save when it takes damage or ends its turn without line of sight to the user."
    })]);
  }
  for (const t of workflow.saves ?? []) {
    const a = (t.object ?? t).actor; if (a) await gm("createEffects", a.uuid, [immunity("immuneBeam", actor.uuid, "Love Beam")]);
  }
}

export async function loveArrowStorm(actor, item) {
  const self = tokenOf(actor);
  if (!self) return notify("Place your token on the scene first.", "warn");
  const victims = tokensWithin(self, 60, { exclude: [self] });
  if (!victims.length) return notify("No creatures within 60 ft.", "info");
  const act = item.system.activities.get(aid("arrowstormsave"));
  setTargets(victims);
  await act.use({ consume: false, midiOptions: { targetsToUse: new Set(victims) } }, { configure: false });
}

export async function arrowStormResult(actor, item, activity, workflow) {
  const dc = dfDC(actor);
  FX.hearts([...(workflow.failedSaves ?? [])].filter(t => !charmImmune((t.object ?? t).actor)));
  for (const t of workflow.failedSaves ?? []) {
    const a = (t.object ?? t).actor; if (!a || charmImmune(a)) continue;
    await gm("createEffects", a.uuid, [trackerEffect({
      kind: "loveArrow", source: actor.uuid, dc, ability: "wis", statuses: ["charmed"],
      name: `Love Arrow (${actor.name})`, img: "icons/magic/life/heart-cross-strong-flame-purple-orange.webp",
      desc: "Charmed. WIS save at the end of each turn: 3 successes end it, 3 failures turn the creature permanently to stone."
    })]);
  }
}

export async function endPetrification(actor) {
  const targets = game.user.targets.size ? [...game.user.targets].map(t => t.actor) : canvas.tokens.placeables.map(t => t.actor);
  let n = 0;
  for (const a of targets.filter(Boolean)) {
    const ids = a.effects.filter(e => ["petrify", "stone"].includes(e.flags?.[MODULE]?.tracker?.kind) && e.flags[MODULE].tracker.source === actor.uuid).map(e => e.id);
    if (ids.length) { await gm("deleteEffects", a.uuid, ids); n++; }
  }
  notify(n ? `Ended your petrification on ${n} creature(s).` : "No creatures petrified by you were found.");
}

/* ================================================================ */
/*  Save trackers (GM side)                                          */
/* ================================================================ */

async function trackerSave(actor, effect, why) {
  const t = effect.flags[MODULE].tracker;
  const res = await gm("rollSave", actor.uuid, t.ability, t.dc, `${effect.name}: ${why} (DC ${t.dc})`);
  return res;
}

async function petrifyPermanently(actor, effect, source) {
  FX.petrify(actor);
  await effect.delete();
  await actor.createEmbeddedDocuments("ActiveEffect", [eff({
    name: "Petrified (Mero Mero)", img: "icons/magic/earth/strike-body-stone-crumble.webp", statuses: ["petrified"], stackable: "multi",
    flags: { tracker: { kind: "stone", source } }, desc: "Turned to stone. The Mero Mero user can end this at will (End Petrification)."
  })]);
  ChatMessage.create({ content: `<p><b>${esc(actor.name)}</b> turns to stone!</p>`, speaker: ChatMessage.getSpeaker({ actor }) });
}

async function endOfTurn(actor) {
  for (const effect of actor.effects.filter(e => e.flags?.[MODULE]?.tracker && !e.disabled)) {
    const t = effect.flags[MODULE].tracker;
    if (t.kind === "petrify" || t.kind === "loveArrow") {
      const res = await trackerSave(actor, effect, "end of turn");
      if (!res) continue;
      const succ = t.succ + (res.success ? 1 : 0), fail = t.fail + (res.success ? 0 : 1);
      if (fail >= 3) await petrifyPermanently(actor, effect, t.source);
      else if (succ >= 3) { await effect.delete(); ChatMessage.create({ content: `<p><b>${esc(actor.name)}</b> shakes off ${esc(effect.name)}.</p>` }); }
      else await effect.update({ [`flags.${MODULE}.tracker.succ`]: succ, [`flags.${MODULE}.tracker.fail`]: fail, name: `${effect.name.replace(/ \[.*\]$/, "")} [${succ}✓ ${fail}✗]` });
    } else if (t.kind === "loveBeam") {
      const srcTok = t.sourceToken ? (await fromUuid(t.sourceToken))?.object : null;
      const self = tokenOf(actor);
      if (srcTok && self && hasLineOfSight(self, srcTok)) continue;
      const res = await trackerSave(actor, effect, "no line of sight");
      if (res?.success) await endLoveBeam(actor, effect);
    }
  }
}

async function endLoveBeam(actor, effect) {
  const src = effect.flags[MODULE].tracker.source;
  await effect.delete();
  await actor.createEmbeddedDocuments("ActiveEffect", [immunity("immuneBeam", src, "Love Beam")]);
}

export function registerFeatureHooks() {
  Hooks.on("updateCombat", (combat, changed) => {
    if (!isResponsibleGM() || !combat.started || !(("turn" in changed) || ("round" in changed))) return;
    const prev = combat.previous?.combatantId ? combat.combatants.get(combat.previous.combatantId) : null;
    if (prev?.actor) endOfTurn(prev.actor);
  });

  // Love-Struck: save whenever the creature takes damage.
  Hooks.on("updateActor", async (actor, changes) => {
    if (!isResponsibleGM()) return;
    const hp = foundry.utils.getProperty(changes, "system.attributes.hp.value");
    if (hp === undefined) return;
    for (const effect of myEffects(actor, "loveBeam")) {
      const last = effect.flags[MODULE].tracker.lastHp ?? hp;
      if (hp < last) {
        const res = await trackerSave(actor, effect, "took damage");
        if (res?.success) { await endLoveBeam(actor, effect); continue; }
      }
      await effect.update({ [`flags.${MODULE}.tracker.lastHp`]: hp });
    }
  });

  // Gear Second exhaustion when it ends (until Gear Fourth has been used once).
  Hooks.on("deleteActiveEffect", async effect => {
    if (!isResponsibleGM() || !effect.flags?.[MODULE]?.gear2 || !(effect.parent instanceof Actor)) return;
    const actor = effect.parent;
    if (actor.getFlag(MODULE, "gear4Unlocked")) return;
    await actor.update({ "system.attributes.exhaustion": Math.min(6, (actor.system.attributes.exhaustion ?? 0) + 1) });
    ChatMessage.create({ speaker: ChatMessage.getSpeaker({ actor }), content: `<p>Gear Second ends: <b>${esc(actor.name)}</b> gains 1 level of exhaustion.</p>` });
  });

  // Forest Frenzy trees vanish with it.
  Hooks.on("deleteActiveEffect", async effect => {
    if (!isResponsibleGM() || !effect.flags?.[MODULE]?.frenzy || !(effect.parent instanceof Actor)) return;
    for (const scene of game.scenes) {
      const ids = scene.tiles.filter(t => t.flags?.[MODULE]?.tree?.actorUuid === effect.parent.uuid && t.flags[MODULE].tree.frenzy).map(t => t.id);
      if (ids.length) await scene.deleteEmbeddedDocuments("Tile", ids);
    }
  });
  // Expired (v14 native) frenzy / gear effects: delete so the hooks above run.
  Hooks.on("updateActiveEffect", (effect, changes) => {
    if (!isResponsibleGM() || changes?.duration?.expired !== true) return;
    const f = effect.flags?.[MODULE];
    if (f?.frenzy || f?.gear2 || f?.gear3Recoil || f?.tracker) effect.delete();
  });

  /* ---------------- Damage roll modifiers (MidiQOL) ---------------- */
  Hooks.on("midi-qol.DamageRollComplete", async workflow => {
    try { await modifyDamage(workflow); } catch (err) { console.error(MODULE, err); }
  });
}

const isUnarmed = (item, activity) => !!(item && (
  activity?.id === aid("rubberpunch") || activity?.id === aid("gear3") ||
  /unarmed/i.test(item.name) || item.system?.type?.value === "natural" || item.system?.identifier === "unarmed-strike"));
const isAxe = item => item?.type === "weapon" && (["battleaxe", "greataxe", "handaxe"].includes(item.system?.type?.baseItem) || /\baxe\b|hatchet/i.test(item.name));

async function modifyDamage(workflow) {
  const actor = workflow.actor, item = workflow.item, activity = workflow.activity;
  if (!actor || !workflow.damageRolls?.length) return;
  const DR = CONFIG.Dice.DamageRoll;
  let rolls = [...workflow.damageRolls];
  let changed = false;
  const hasAttack = !!activity?.attack;

  // Track ranged hits on Nika (EHB) users for Elastic Defense.
  if (["rwak", "rsak"].includes(activity?.actionType)) {
    for (const t of workflow.hitTargets ?? []) {
      const ta = (t.object ?? t).actor;
      if (fruitOf(ta, "nika-ehb")) {
        const total = rolls.reduce((s, r) => s + (r.total ?? 0), 0);
        gm("updateActor", ta.uuid, { [`flags.${MODULE}.elastic`]: { half: Math.floor(total / 2), attackerUuid: actor.uuid, time: Date.now() } });
      }
    }
  }

  // Gear Second: +1d6 fire on unarmed strikes.
  if (isUnarmed(item, activity) && actor.effects.find(e => e.flags?.[MODULE]?.gear2 && !e.disabled)) {
    const r = await new DR("1d6", {}, { type: "fire", properties: [...(rolls[0]?.options?.properties ?? [])] }).evaluate();
    rolls.push(r); changed = true;
  }

  // Tree-Felling Strike: once per turn, +1d8 slashing on an axe hit, ignores non-magical resistance.
  const lumber = fruitOf(actor, "lumberjack");
  if (lumber && isAxe(item) && workflow.hitTargets?.size) {
    const turnKey = game.combat?.started ? `${game.combat.id}-${game.combat.round}-${game.combat.turn}` : null;
    const used = turnKey && actor.getFlag(MODULE, "fellingTurn") === turnKey;
    if (!used && await confirm("Tree-Felling Strike", "<p>Make this a felling strike (+1d8 slashing, ignores non-magical resistance)?</p>")) {
      const r = await new DR("1d8", {}, { type: "slashing", properties: ["mgc"] }).evaluate();
      for (const x of rolls) x.options.properties = [...new Set([...(x.options.properties ?? []), "mgc"])];
      rolls.push(r); changed = true;
      if (turnKey) await actor.setFlag(MODULE, "fellingTurn", turnKey);
    }
  }

  // Gear Third recoil: attack damage halved.
  if (hasAttack && actor.effects.find(e => e.flags?.[MODULE]?.gear3Recoil && !e.disabled) && activity?.id !== aid("gear3")) {
    rolls = await Promise.all(rolls.map(r => new DR(String(Math.floor((r.total ?? 0) / 2)), {}, { ...r.options }).evaluate()));
    changed = true;
  }

  if (changed) await workflow.setDamageRolls(rolls);
}
