/*
 * Optional animations. Runs only when Sequencer is active and a JB2A module (free or Patreon) has registered its
 * database. Each effect lists candidate JB2A paths: the first one that exists is played, otherwise it's skipped.
 * Tree growth uses Foundry's own canvas animation and works without either module.
 * Automated Animations: fruit spells (cast activities) are left to AA's name recognition. Scripted abilities carry
 * `flags.autoanimations.isEnabled = false`; if the user enables AA for one in AA's menu, AA plays its cast animation and
 * the built-in recipe for that activity is skipped (follow-up effects like hearts, stone and tree growth still play).
 */
import { MODULE, tokenOf, distance } from "./common.mjs";
import { aid } from "./build.mjs";

const on = () => !!(game.modules.get("sequencer")?.active && globalThis.Sequence && game.settings.get(MODULE, "animations"));
const exists = p => { try { return !!Sequencer.Database.entryExists(p); } catch { return false; } };
const pick = list => list.find(exists) ?? null;

/* Candidate paths, Patreon colour first where it matters, free fallbacks after. */
const F = {
  punch: ["jb2a.unarmed_strike.physical.01.blue", "jb2a.unarmed_strike.physical.02.blue", "jb2a.melee_generic.fist.002.blue", "jb2a.unarmed_strike"],
  shockwave: ["jb2a.impact.ground_crack.01.orange", "jb2a.ground_cracks.01.orange", "jb2a.side_impact.part.shockwave.blue", "jb2a.impact.ground_crack"],
  steam: ["jb2a.flames.01.orange", "jb2a.campfire.01.orange", "jb2a.bonfire.01.orange"],
  line: ["jb2a.gust_of_wind.default", "jb2a.energy_beam.normal.blue.01", "jb2a.breath_weapons.fire.line.orange"],
  deflect: ["jb2a.shield_attack.ranged.return.01.white.01", "jb2a.shield_attack.ranged.return", "jb2a.shield.01.intro.blue", "jb2a.shield.01.loop.blue"],
  teleport: ["jb2a.misty_step.01.green", "jb2a.misty_step.01.blue", "jb2a.misty_step.02.blue"],
  nature: ["jb2a.entangle.02.complete.02.green", "jb2a.entangle.green", "jb2a.entangle.brown", "jb2a.swirling_leaves.complete.01.green"],
  leaves: ["jb2a.swirling_leaves.complete.01.green", "jb2a.entangle.green"],
  hearts: ["jb2a.markers.heart.pink.01", "jb2a.markers.heart.pink", "jb2a.sleep.target.pink"],
  cone: ["jb2a.breath_weapons.fire.cone.pink", "jb2a.template_cone_5e.001.001.purplered", "jb2a.breath_weapons.cold.cone.blue", "jb2a.cone_of_cold.blue"],
  arrow: ["jb2a.arrow.physical.pink", "jb2a.eldritch_blast.pink", "jb2a.eldritch_blast.purple", "jb2a.arrow.physical.blue"],
  gaze: ["jb2a.energy_strands.range.standard.pink.01", "jb2a.energy_strands.range.standard.purple.01", "jb2a.eldritch_blast.purple"],
  puff: ["jb2a.smoke.puff.centered.grey", "jb2a.smoke.puff.ring.01.white", "jb2a.explosion.02.blue"],
  aura: ["jb2a.bless.200px.loop.yellow", "jb2a.aura_themed.01.inward.loop.cold.01.blue"],
  awaken: ["jb2a.bless.400px.intro.yellow", "jb2a.explosion.01.orange"],
  stone: ["jb2a.impact.ground_crack.01.orange", "jb2a.ground_cracks.01.orange", "jb2a.impact.ground_crack"],
  trunk: ["jb2a.boulder.toss.02.01.stone.brown", "jb2a.boulder.toss"],
  heal: ["jb2a.healing_generic.200px.green", "jb2a.cure_wounds.200px.blue"]
};

async function play(build) {
  if (!on()) return;
  try { const seq = new Sequence({ moduleName: MODULE }); if (build(seq) !== false) await seq.play(); }
  catch (err) { console.warn(`${MODULE} | animation skipped`, err); }
}

/* -------- primitives -------- */
export const onToken = (actor, key, { scale = 1, persist = false, name, below = false, duration } = {}) => play(seq => {
  const t = tokenOf(actor), f = pick(F[key]);
  if (!t || !f) return false;
  const e = seq.effect().file(f).atLocation(t).scaleToObject(1.6 * scale);
  if (below) e.belowTokens();
  if (persist) e.attachTo(t).persist().name(name ?? `dfa-${key}-${actor.id}`).fadeIn(300).fadeOut(300);
  if (duration) e.duration(duration);
});
export const between = (actor, target, key) => play(seq => {
  const t = tokenOf(actor), f = pick(F[key]);
  const tgt = target?.object ?? target;
  if (!t || !f || !tgt) return false;
  seq.effect().file(f).atLocation(t).stretchTo(tgt);
});
export const atPoint = (point, key, { scale = 1, below = true } = {}) => play(seq => {
  const f = pick(F[key]); if (!f) return false;
  const e = seq.effect().file(f).atLocation(point).scale(scale);
  if (below) e.belowTokens();
});
export const towardPoint = (actor, point, key) => play(seq => {
  const t = tokenOf(actor), f = pick(F[key]); if (!t || !f) return false;
  seq.effect().file(f).atLocation(t).stretchTo(point);
});
export const endPersist = (actor, key) => { if (on()) Sequencer.EffectManager.endEffects({ name: `dfa-${key}-${actor.id}` }); };

/* Leap: arc to the landing spot, then a ground crack. Without Sequencer the token simply moves. */
export async function landing(tokenDoc, x, y) {
  const t = tokenDoc.object;
  if (!on() || !t) return tokenDoc.update({ x, y }, { animate: true });
  const crack = pick(F.shockwave), puff = pick(F.puff);
  const seq = new Sequence({ moduleName: MODULE });
  if (puff) seq.effect().file(puff).atLocation(t).scaleToObject(1.2).belowTokens();
  seq.animation().on(t).moveTowards({ x, y }, { ease: "easeInOutQuad" }).duration(650).snapToGrid().waitUntilFinished(-50);
  if (crack) seq.effect().file(crack).atLocation({ x: x + t.w / 2, y: y + t.h / 2 }).scaleToObject(2.2).belowTokens();
  await seq.play();
  await new Promise(r => setTimeout(r, 750));
  // Make sure the document ends up where the animation went.
  if (tokenDoc.x !== x || tokenDoc.y !== y) await tokenDoc.update({ x, y }, { animate: false });
}

/* Teleport: vanish, move, appear. */
export async function teleport(tokenDoc, x, y) {
  const f = on() ? pick(F.teleport) : null;
  if (!f) return tokenDoc.update({ x, y }, { animate: false, teleport: true });
  const t = tokenDoc.object;
  await new Sequence({ moduleName: MODULE })
    .effect().file(f).atLocation(t).scaleToObject(2)
    .wait(400)
    .animation().on(t).opacity(0)
    .animation().on(t).teleportTo({ x, y }).waitUntilFinished()
    .effect().file(f).atLocation({ x: x + t.w / 2, y: y + t.h / 2 }).scaleToObject(2)
    .animation().on(t).opacity(1).delay(300)
    .play();
}

/* -------- per-ability recipes (called from the handlers / hooks) -------- */
export const FX = {
  transform: actor => onToken(actor, "puff", { scale: 1.4 }),
  hybrid: actor => onToken(actor, "puff", { scale: 1.2 }),
  awaken: actor => { onToken(actor, "awaken", { scale: 1.6 }); onToken(actor, "aura", { persist: true, below: true, name: `dfa-awaken-${actor.id}` }); },
  awakenEnd: actor => endPersist(actor, "awaken"),
  gear2: actor => onToken(actor, "steam", { persist: true, below: true, name: `dfa-gear2-${actor.id}`, scale: 0.9 }),
  gear2End: actor => endPersist(actor, "gear2"),
  punch: (actor, targets) => { for (const t of targets) { between(actor, t, "line"); play(seq => { const f = pick(F.punch); const o = t.object ?? t; if (!f || !o) return false; seq.effect().file(f).atLocation(o).scaleToObject(1.5).delay(250); }); } },
  gear3: (actor, targets) => { for (const t of targets) play(seq => { const f = pick(F.shockwave); const o = t.object ?? t; if (!f || !o) return false; seq.effect().file(f).atLocation(o).scaleToObject(2).belowTokens(); }); },
  deflect: (actor, attacker) => { onToken(actor, "deflect"); if (attacker) between(actor, attacker, "line"); },
  treeGrow: point => atPoint(point, "nature", { scale: 0.6 }),
  treeFell: (actor, point) => { atPoint(point, "leaves", { scale: 0.5 }); },
  frenzy: actor => onToken(actor, "leaves", { scale: 3, below: true }),
  rootLash: targets => { for (const t of targets) play(seq => { const f = pick(F.nature); const o = t.object ?? t; if (!f || !o) return false; seq.effect().file(f).atLocation(o).scaleToObject(1.6).belowTokens(); }); },
  gaze: (actor, targets) => { for (const t of targets) { between(actor, t, "gaze"); } },
  hearts: targets => { for (const t of targets) play(seq => { const f = pick(F.hearts); const o = t.object ?? t; if (!f || !o) return false; seq.effect().file(f).atLocation(o).scaleToObject(1.2).duration(2500); }); },
  beam: (actor, targets) => { const tgts = [...targets]; if (tgts[0]) between(actor, tgts[0], "cone"); FX.hearts(tgts); },
  arrows: (actor, targets) => { let d = 0; for (const t of targets) { play(seq => { const f = pick(F.arrow); const o = t.object ?? t; const s = tokenOf(actor); if (!f || !o || !s) return false; seq.effect().file(f).atLocation(s).stretchTo(o).delay(d); }); d += 120; } },
  petrify: tokenOrActor => play(seq => { const f = pick(F.stone); const o = tokenOrActor?.object ?? tokenOf(tokenOrActor) ?? tokenOrActor; if (!f || !o) return false; seq.effect().file(f).atLocation(o).scaleToObject(1.3).belowTokens(); })
};

/* -------- dispatch by activity (called once, by the user who used it) -------- */
const tgts = w => [...(w?.targets ?? [])];
const failed = w => [...(w?.failedSaves ?? [])];
export const POST_FX = {
  beastform: a => FX.transform(a), gear4: a => FX.transform(a), gear5: a => FX.transform(a),
  gear2: a => FX.gear2(a),
  elastic: async a => { const e = a.getFlag(MODULE, "elastic"); const att = e?.attackerUuid ? await fromUuid(e.attackerUuid) : null; FX.deflect(a, att ? tokenOf(att) : null); },
  forestfrenzy: a => FX.frenzy(a),
  elemental: a => FX.transform(a), endelemental: a => FX.transform(a),
  release: () => {}
};
export const COMPLETE_FX = {
  rubberpunch: (a, w) => FX.punch(a, tgts(w)),
  gaze: (a, w) => FX.gaze(a, tgts(w)),
  gazecharmed: (a, w) => FX.gaze(a, tgts(w)),
  lovebeam: (a, w) => { const t = tgts(w); if (t[0]) between(a, t[0], "cone"); },
  arrowstormsave: (a, w) => FX.arrows(a, tgts(w)),
  rootlashsave: (a, w) => FX.rootLash(tgts(w)),
  smokeprison: (a, w) => { for (const t of failed(w)) play(seq => { const f = pick(F.puff); const o = t.object ?? t; if (!f || !o) return false; seq.effect().file(f).atLocation(o).scaleToObject(1.6); }); },
  felltree: (a, w) => { const s = tokenOf(a); for (const t of tgts(w)) play(seq => { const f = pick(F.trunk); const o = t.object ?? t; if (!f || !s || !o) return false; seq.effect().file(f).atLocation(s).stretchTo(o); }); },
  gear3: (a, w) => { const t = tgts(w); if (!t.length) return; const far = t.reduce((x, y) => (tokenOf(a) && distance(tokenOf(a), x.object ?? x) >= distance(tokenOf(a), y.object ?? y) ? x : y)); between(a, far, "line"); FX.gear3(a, [...(w.hitTargets ?? [])]); }
};

/** Automated Animations owns an activity's animation when it's active and the user switched it on for that activity. */
export const aaOwns = activity => {
  if (!game.modules.get("autoanimations")?.active) return false;
  const f = activity?.flags?.autoanimations;
  return !(f && f.isEnabled === false);
};

/* Fruit spells (cached spell items cast through the fruit). Played only when Automated Animations has nothing for them. */
const SPELL_FX = {
  entangle: (a, w) => FX.rootLash(tgts(w)),
  wallofpines: (a, w) => FX.rootLash(tgts(w)),
  barkskin: (a, w) => { for (const t of tgts(w).length ? tgts(w) : [tokenOf(a)]) play(seq => { const f = pick(F.nature); const o = t?.object ?? t; if (!f || !o) return false; seq.effect().file(f).atLocation(o).scaleToObject(1.4).belowTokens(); }); },
  ironwood: (a, w) => { for (const t of tgts(w).length ? tgts(w) : [tokenOf(a)]) play(seq => { const f = pick(F.deflect.slice(2)); const o = t?.object ?? t; if (!f || !o) return false; seq.effect().file(f).atLocation(o).scaleToObject(1.6); }); },
  heatmetal: (a, w) => { for (const t of tgts(w)) play(seq => { const f = pick(F.steam); const o = t.object ?? t; if (!f || !o) return false; seq.effect().file(f).atLocation(o).scaleToObject(1).duration(3000).fadeOut(500); }); },
  charm: (a, w) => { FX.gaze(a, tgts(w)); setTimeout(() => FX.hearts(failed(w)), 600); }
};
for (const k of ["charmperson", "enthrall", "holdperson", "compulsion", "dominate"]) SPELL_FX[k] = SPELL_FX.charm;
const rinse = s => String(s ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
function aaHasSpell(item) {
  if (!game.modules.get("autoanimations")?.active) return false;
  const f = item.flags?.autoanimations;
  if (f && Number(f.version) >= 5) return f.isEnabled !== false;
  try {
    const menus = AutomatedAnimations.AutorecManager.getAutorecEntries();
    const name = rinse(item.name);
    return Object.values(menus).some(m => Array.isArray(m) && m.some(e => e?.label && (e.advanced?.exactMatch ? e.label === item.name : name.includes(rinse(e.label)))));
  } catch { return false; }
}
/** midi RollComplete for a spell cast through a fruit's cast activity. */
export function playSpell(item, workflow) {
  if (!on()) return;
  const m = /Activity\.dfa([a-z0-9]+?)0*$/.exec(item?.flags?.dnd5e?.cachedFor ?? "");
  const fn = m && SPELL_FX[m[1]];
  if (!fn || aaHasSpell(item)) return;
  Promise.resolve(fn(item.actor, workflow)).catch(err => console.warn(`${MODULE} | animation skipped`, err));
}

const KEYS = new Map();
/** Play the built-in recipe for this activity (phase "post" or "complete"). Only the user who used it calls this. */
export function playFor(phase, activity, workflow) {
  if (!on() || !activity?.actor || aaOwns(activity)) return;
  if (!KEYS.size) for (const k of new Set([...Object.keys(POST_FX), ...Object.keys(COMPLETE_FX)])) KEYS.set(aid(k), k);
  const key = KEYS.get(activity.id); if (!key) return;
  const fn = (phase === "post" ? POST_FX : COMPLETE_FX)[key];
  if (fn) Promise.resolve(fn(activity.actor, workflow)).catch(err => console.warn(`${MODULE} | animation skipped`, err));
}

/* -------- lifecycle: persistent effects end with their ActiveEffect; tree tiles grow in -------- */
export function registerFxHooks() {
  Hooks.on("deleteActiveEffect", (effect, _o, userId) => {
    if (userId !== game.user.id) return;
    const f = effect.flags?.[MODULE]; const actor = effect.parent;
    if (!f || !(actor instanceof Actor)) return;
    if (f.gear2) FX.gear2End(actor);
    if (f.form?.awakening) FX.awakenEnd(actor);
    else if (f.form?.kind === "hybrid") FX.hybrid(actor);
  });
  Hooks.on("createActiveEffect", (effect, _o, userId) => {
    if (userId !== game.user.id) return;
    const f = effect.flags?.[MODULE]; const actor = effect.parent;
    if (!f?.form || !(actor instanceof Actor)) return;
    if (f.form.awakening) FX.awaken(actor); else if (f.form.kind === "hybrid") FX.hybrid(actor);
  });
  registerTreeAnimation();
}

/* -------- tree growth (no dependencies) -------- */
function registerTreeAnimation() {
  Hooks.on("createTile", (tile, _o, userId) => {
    if (!tile.flags?.[MODULE]?.tree) return;
    if (userId === game.user.id) FX.treeGrow({ x: tile.x + tile.width / 2, y: tile.y + tile.height / 2 });
    growIn(tile);
  });
}

/* Wait until the tile mesh is drawn and sized, then scale it up from 15 %. */
async function growIn(tile, tries = 20) {
  const mesh = tile.object?.mesh;
  const tex = mesh?.texture;
  if (!mesh || !tex?.valid || !tex.width) { if (tries > 0) setTimeout(() => growIn(tile, tries - 1), 50); return; }
  const sx = (tile.width / tex.width) * (tile.texture.scaleX || 1), sy = (tile.height / tex.height) * (tile.texture.scaleY || 1);
  const anim = foundry.canvas?.animation?.CanvasAnimation ?? globalThis.CanvasAnimation;
  if (!anim) return;
  mesh.scale.set(sx * 0.15, sy * 0.15);
  await anim.animate([{ parent: mesh.scale, attribute: "x", to: sx }, { parent: mesh.scale, attribute: "y", to: sy }],
    { duration: 700, easing: "easeOutCircle", name: `dfa-grow-${tile.id}` });
  tile.object?.renderFlags?.set({ refreshTransform: true, refreshSize: true });
}
