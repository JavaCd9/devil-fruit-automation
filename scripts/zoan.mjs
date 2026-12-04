/* Zoan Beast / Hybrid / Awakened forms, plus Gear Fourth / Fifth (which use Beast Form rules). */
import {
  MODULE, C, eff, notify, gm, esc, formDialog, selectField, checkField, chat, dfLevel, dfDC,
  hybridOptionCount, isAwakened, isResponsibleGM, confirm, beastScaling, hybridAdvancements, isNPC, zoanRules, tokenOf, distance, pickPoint, setTargets
} from "./common.mjs";
import { FX, landing } from "./fx.mjs";

const SIZES = ["tiny", "sm", "med", "lg", "huge", "grg"];
const sizeIdx = s => Math.max(0, SIZES.indexOf(s));
const PHYS = ["str", "dex", "con"];

export const formEffect = (actor, kind) => actor?.effects.find(e => e.flags?.[MODULE]?.form?.kind === kind && !e.disabled);

/* ---------------------------------------------------------------- */
/*  Scaling                                                          */
/* ---------------------------------------------------------------- */

function scaleParts(parts, n, die) {
  for (const p of parts ?? []) {
    if (p.custom?.enabled && p.custom.formula) p.custom.formula = p.custom.formula.replace(/\d+d\d+/, `${n}d${die}`);
    else if (p.denomination) { p.number = n; p.denomination = die; }
  }
}

const PRONE_EFFECT = "dfaprone00000000";
/**
 * Stat-block abilities the module automates beyond their activities:
 * - "Ankylopogo": click where you land; creatures in the spaces you land in make the DEX save (no damage on a success,
 *   as the text reads "make a save or take 3d6").
 * - any save whose text says the target is "knocked prone": a failed save applies Prone.
 */
function markSpecials(it, acts) {
  const text = String(it.system?.description?.value ?? "");
  if (/ankylopogo/i.test(it.name)) {
    foundry.utils.setProperty(it, `flags.${MODULE}.special`, "ankylopogo");
    for (const a of acts) if (a.type === "save") {
      a.damage = { ...(a.damage ?? {}), onSave: "none" };
      a.target = { ...(a.target ?? {}), prompt: false, affects: { ...(a.target?.affects ?? {}), type: "creature" } };
    }
  }
  // Applied as the core Prone condition on a failed save (midi RollComplete in main.mjs), so standing up from the
  // token HUD clears it. An item effect carrying the prone status made DAE add a second, separate Prone.
  if (/knocked prone|fall(s)? prone|be knocked/i.test(text) && acts.some(a => a.type === "save" && !(a.effects ?? []).length)) {
    it.effects = (it.effects ?? []).filter(e => e._id !== PRONE_EFFECT);
    foundry.utils.setProperty(it, `flags.${MODULE}.proneOnFail`, true);
  }
}

/** midi RollComplete: knock down every creature that failed a "knocked prone" save. */
export async function proneOnFail(workflow) {
  if (workflow?.activity?.type !== "save") return;
  for (const t of workflow.failedSaves ?? []) {
    const actor = (t.object ?? t).actor ?? t.actor;
    if (actor) await gm("addStatus", actor.uuid, "prone");
  }
}

/** Ankylopogo: leap up to your walking speed, land, and make every creature in your landing spaces save. */
export async function ankylopogo(activity) {
  const actor = activity.actor, self = tokenOf(actor);
  if (!self || !canvas.ready) return notify("Place your token on the scene first.", "warn");
  const speed = Number(actor.system.attributes.movement?.walk ?? actor.system.attributes.movement?.speeds?.walk) || 30;
  const p = await pickPoint(`Ankylopogo: click where you land (within ${speed} ft)`);
  if (!p) return;
  if (distance(self, p) > speed) return notify(`That's more than ${speed} ft away.`, "warn");
  const gs = canvas.grid.size, w = self.document.width * gs, h = self.document.height * gs;
  const x = Math.round((p.x - w / 2) / gs) * gs, y = Math.round((p.y - h / 2) / gs) * gs;
  // Creatures whose space overlaps the spaces you land in.
  const box = new PIXI.Rectangle(x + 1, y + 1, w - 2, h - 2);
  const victims = canvas.tokens.placeables.filter(t => t !== self && t.actor && !t.document.hidden &&
    box.intersects(new PIXI.Rectangle(t.document.x, t.document.y, t.document.width * gs, t.document.height * gs)));
  await landing(self.document, x, y);
  if (!victims.length) return ChatMessage.create({ speaker: ChatMessage.getSpeaker({ actor }), content: `<p><b>${esc(actor.name)}</b> pogo-jumps and lands. No creatures were in the landing spaces.</p>` });
  setTargets(victims);
  await activity.use({ midiOptions: { targetsToUse: new Set(victims), dfaPogo: true }, dfaPogo: true }, { configure: false });
}

/**
 * Scale weapon / activity dice and save DCs on a list of item data to the holder's Beast Form tables.
 * `dc`: Beast Form uses the table DC (Devil Fruit DC for players, 8 + PB + 4 for NPCs); Hybrid actions use the Devil Fruit DC.
 */
export function scaleItems(items, holder, rarity, { dc: dcOverride } = {}) {
  const r = beastScaling(holder, rarity);
  const n = r.dice;
  const dc = String(dcOverride ?? r.dc);
  for (const it of items) {
    const acts = Object.values(it.system?.activities ?? {});
    markSpecials(it, acts);
    // Encyclopedia: healing and temporary hit point features heal 1d12 + 2 × your level.
    if (r.heal) for (const a of acts) {
      if (a.type === "heal" && a.healing) a.healing = { ...a.healing, number: null, denomination: null, bonus: "", custom: { enabled: true, formula: r.heal } };
      for (const p of a.damage?.parts ?? []) {
        const types = [p.types ?? []].flat();
        if (types.some(t => t === "healing" || t === "temphp")) Object.assign(p, { custom: { enabled: true, formula: r.heal } });
      }
    }
    const partCount = (it.system?.damage?.base ? 1 : 0) + acts.reduce((s, a) => s + (a.damage?.parts?.length ?? 0), 0);
    const mixed = new Set([...[it.system?.damage?.base?.types ?? []].flat().filter(t => typeof t === "string"), ...acts.flatMap(a => (a.damage?.parts ?? []).flatMap(p => [p.types ?? []].flat()))]).size > 1;
    let first = true;
    const dieFor = () => { const d = first || !mixed ? (mixed ? r.small : r.die) : r.small; first = false; return d; };
    if (it.type === "weapon" && it.system.damage?.base && partCount) {
      const b = it.system.damage.base;
      if (b.denomination || b.custom?.formula) scaleParts([b], n, dieFor());
    }
    for (const a of acts) {
      if (a.damage?.parts?.length) for (const p of a.damage.parts) if (!(r.heal && [p.types ?? []].flat().some(t => t === "healing" || t === "temphp"))) scaleParts([p], n, dieFor());
      if (a.type === "save" && a.save?.dc) a.save.dc = { calculation: "", formula: dc };
    }
  }
}

function scaledBeastData(src, holder, rarity, { name, seconds, flags }) {
  const data = src.toObject();
  delete data._id;
  const r = beastScaling(holder, rarity);
  const hp = r.hp;
  // Beast shape CR and proficiency bonus follow the scaling table, not the stat block.
  foundry.utils.setProperty(data, "system.details.cr", r.cr);
  // Only abilities both creatures have (stat blocks can carry stale custom keys).
  for (const k of Object.keys(data.system.abilities ?? {})) if (!(k in holder.system.abilities)) delete data.system.abilities[k];
  // Encyclopedia: ability score improvements you've gained also raise the beast's same scores (max 30).
  for (const [k, v] of Object.entries(r.asi ?? {})) {
    const ab = data.system.abilities?.[k];
    if (ab && v) ab.value = Math.min(30, (Number(ab.value) || 10) + v);
  }
  data.system.attributes.hp = { ...(data.system.attributes.hp ?? {}), value: hp, max: hp, temp: 0, formula: "" };
  if (sizeIdx(data.system.traits.size) < sizeIdx(holder.system.traits.size)) data.system.traits.size = holder.system.traits.size;
  scaleItems(data.items, holder, rarity);
  data.effects = (data.effects ?? []).filter(e => e.transfer !== false);
  data.effects.push(eff({ name, img: src.img, seconds, flags: { form: { kind: "beast", ...flags } },
    changes: [C("system.attributes.prof", "override", r.pb, 60)],
    desc: "Zoan Beast Form. Delete this effect (or use Revert) to return to your normal form." }));
  return data;
}

/* ---------------------------------------------------------------- */
/*  Beast Form (dnd5e transformation)                                */
/* ---------------------------------------------------------------- */

function transformSettings() {
  const TS = dnd5e.dataModels?.settings?.TransformationSetting;
  const s = {
    keep: ["mental", "class", "feats", "bio", "languages"],
    merge: ["saves", "skills"],
    effects: ["origin", "otherOrigin", "feat", "class", "background", "spell"],
    transformTokens: true, minimumAC: "", tempFormula: ""
  };
  return TS ? new TS(s) : s;
}

/** GM-side: perform the transformation (players usually can't create actors). */
export async function gmTransform(actorUuid, sourceData) {
  const actor = await fromUuid(actorUuid);
  if (!actor) return false;
  // dnd5e copies mental scores from the actor's source data; make sure every score is stored there.
  const stored = actor.toObject().system.abilities ?? {};
  const fill = {};
  for (const [k, v] of Object.entries(actor.system.abilities)) if (!stored[k]) fill[`system.abilities.${k}.value`] = v.value;
  if (Object.keys(fill).length) await actor.update(fill);
  const src = new Actor.implementation(sourceData);
  await actor.transformInto(src, transformSettings(), { renderSheet: false });
  return true;
}

export async function gmRevert(actorUuid, overflow = 0) {
  const actor = await fromUuid(actorUuid);
  if (!actor?.isPolymorphed) return;
  FX.transform(actor);
  const originalId = actor.getFlag("dnd5e", "originalActor");
  const res = await actor.revertOriginalForm({ renderSheet: false });
  const original = res?.actor ?? game.actors.get(originalId);
  if (overflow > 0 && original) {
    await original.applyDamage(overflow);
    ChatMessage.create({ speaker: ChatMessage.getSpeaker({ actor: original }), content: `<p><b>${esc(original.name)}</b> reverts from Beast Form; ${overflow} excess damage carries over.</p>` });
  }
}

async function enterBeast(actor, item, src, { label, seconds, extra = {} }) {
  if (actor.isPolymorphed) return notify("You are already transformed. Revert first.", "warn");
  const hybrid = formEffect(actor, "hybrid");
  if (hybrid) await hybrid.delete();
  const data = scaledBeastData(src, actor, item.flags[MODULE].rarity ?? "legendary", {
    name: label, seconds, flags: { fruitItem: item.name, ...extra }
  });
  await gm("transform", actor.uuid, data);
  const r = beastScaling(actor, item.flags[MODULE].rarity ?? "legendary");
  chat(actor, label, `<p>${esc(actor.name)} transforms. HP ${r.hp}, attack dice ${r.dice}d${r.die}, beast CR ${r.cr < 1 ? (r.cr === 0.5 ? "1/2" : "1/8") : r.cr}, proficiency +${r.pb}, ability DC ${r.dc}${r.npc ? " (NPC table)" : ""}.</p>`);
}

export async function beastForm(actor, item) {
  const src = await fromUuid(item.flags[MODULE].beastUuid);
  if (!src) return notify("Beast stat block missing — rebuild the compendiums in module settings.", "error");
  const hours = Math.ceil(dfLevel(actor) / 2);
  await enterBeast(actor, item, src, { label: `Zoan Beast Form: ${src.name}`, seconds: hours * 3600 });
}

export async function gearFourth(actor, item) {
  const forms = item.flags[MODULE].gear4 ?? [];
  const res = await formDialog("Gear Fourth", selectField("form", "Form", forms.map(f => ({ value: f.uuid, label: f.label })), forms[0]?.uuid));
  if (!res) return refundCharges(item, 11);
  const src = await fromUuid(res.form);
  if (!src) return notify("Gear Fourth stat block missing — rebuild the compendiums.", "error");
  await actor.setFlag(MODULE, "gear4Unlocked", true);
  const hours = Math.ceil(dfLevel(actor) / 2);
  await enterBeast(actor, item, src, { label: `Gear Fourth: ${src.name.replace(/^Gear 4th:\s*/, "")}`, seconds: hours * 3600 });
}

export async function gearFifth(actor, item) {
  const src = await fromUuid(item.flags[MODULE].gear5Uuid);
  if (!src) return notify("Nika stat block missing — rebuild the compendiums.", "error");
  await actor.setFlag(MODULE, "gear4Unlocked", true);
  const minutes = Number(game.settings.get(MODULE, "gear5Minutes")) || 1;
  await enterBeast(actor, item, src, { label: "Gear Fifth: Nika", seconds: minutes * 60, extra: { extendable: true } });
}

async function refundCharges(item, n) {
  await item.update({ "system.uses.spent": Math.max(0, (item.system.uses.spent ?? 0) - n) });
}

/* ---------------------------------------------------------------- */
/*  Hybrid / Awakened Form                                           */
/* ---------------------------------------------------------------- */

const abilityMod = v => Math.floor((Number(v) - 10) / 2);

/** Hybrid Form options a beast stat block offers this actor. */
export function hybridOptions(actor, beast) {
  const out = [];
  const mv = beast.system.attributes.movement ?? {}, sn = beast.system.attributes.senses ?? {};
  const speedOf = (src, k) => Number(src?.speeds?.[k] ?? src?.[k]) || 0;
  const better = ["walk", "fly", "climb", "burrow"].filter(k => speedOf(mv, k) > speedOf(actor.system.attributes.movement, k));
  const senses = ["darkvision", "blindsight", "tremorsense", "truesight"].filter(k => (Number(sn.ranges?.[k] ?? sn[k]) || 0) > 0);
  const swim = speedOf(mv, "swim");
  if (better.length || senses.length || swim) out.push({ id: "speed", kind: "speed", label: "Speed and Senses", swim,
    hint: [...better.map(k => `${k} ${speedOf(mv, k)} ft.`), ...senses.map(k => `${k} ${Number(sn.ranges?.[k] ?? sn[k])} ft.`), swim ? `swim ${swim} ft. (optional)` : ""].filter(Boolean).join(", ") });
  const def = ["dr", "di", "dv"].flatMap(t => [...(beast.system.traits[t]?.value ?? [])].map(v => `${t === "dr" ? "resist" : t === "di" ? "immune" : "vulnerable"} ${v}`));
  if (def.length) out.push({ id: "defenses", kind: "defenses", label: "Defenses and Vulnerabilities", hint: def.join(", ") });
  for (const i of beast.items) {
    if (/multiattack|spellcasting/i.test(i.name) || i.type === "spell") continue;
    const active = i.type === "weapon" || (i.system.activities?.size ?? 0) > 0;
    if (i.type !== "feat" && i.type !== "weapon") continue;
    out.push({ id: `${active ? "action" : "feature"}:${i.id}`, kind: active ? "action" : "feature", itemId: i.id, label: i.name,
      hint: active ? (i.type === "weapon" ? "natural weapon" : "special action") : "innate feature (DM confirms it works)" });
  }
  return out;
}

export async function hybridForm(actor, item, { awakening = null, lowered = [] } = {}) {
  if (actor.isPolymorphed) { notify("Revert from Beast Form before entering Hybrid Form.", "warn"); return false; }
  const existing = formEffect(actor, "hybrid");
  if (existing && !awakening) { notify("You are already in Hybrid Form.", "warn"); return false; }
  const beast = await fromUuid(item.flags[MODULE].beastUuid);
  if (!beast) return notify("Beast stat block missing — rebuild the compendiums.", "error");
  const L = dfLevel(actor);
  // NPCs (CR-scaled) get every Hybrid Form option; players get the level table. Both add Greater Hybrid (+1 each) and
  // Greater Beast Evolution (+2) advancements, and Awakening extras.
  const npc = isNPC(actor);
  const adv = hybridAdvancements(actor);
  const extraOpts = (awakening === "true" ? 1 : awakening === "cursed" ? 2 : 0);
  const optCount = (npc ? 4 : hybridOptionCount(L)) + adv.total + extraOpts;
  const sources = [
    adv.greater ? `${adv.greater} from Greater Hybrid` : "",
    adv.evolution ? "2 from Greater Beast Evolution" : "",
    extraOpts ? `${extraOpts} from Awakening` : ""
  ].filter(Boolean);

  const humanSize = actor.system.traits.size, beastSize = beast.system.traits.size;
  const [lo, hi] = [sizeIdx(humanSize), sizeIdx(beastSize)].sort((a, b) => a - b);
  const sizes = SIZES.slice(lo, hi + 1).map(s => ({ value: s, label: game.i18n.localize(CONFIG.DND5E.actorSizes[s]?.label ?? s) }));

  // The options this stat block actually offers. Each innate feature and each natural weapon / special action is its own
  // option; Speed and Senses / Defenses only count when the beast has something to give. Multiattack is never allowed.
  const avail = hybridOptions(actor, beast);
  const feats = avail.filter(o => o.kind === "feature"), actions = avail.filter(o => o.kind === "action");
  const fixed = avail.filter(o => o.kind === "speed" || o.kind === "defenses");
  // Players must take options while the stat block has any left; only the excess become +2 boosts.
  // NPCs gain every category: Speed and Senses, Defenses, one Feature and one Action; each extra option from
  // advancements/Awakening is one more Feature or Action while the stat block has any left.
  const npcBase = (feats.length ? 1 : 0) + (actions.length ? 1 : 0);
  const npcFA = npc ? Math.min(feats.length + actions.length, npcBase + adv.total + extraOpts) : 0;
  const pickN = npc ? fixed.length + npcFA : Math.min(optCount, avail.length);
  const boosts = optCount - pickN;

  const optRow = o => `<label class="dfa-opt"><input type="checkbox" name="opts" value="${o.id}" data-kind="${o.kind}" ${npc && o.kind !== "feature" && o.kind !== "action" ? "checked" : ""}>
    <span>${esc(o.label)} <small>${esc(o.hint ?? "")}</small></span></label>`;
  const content = `
    <p>${esc(beast.name)}: ${npc
      ? `NPCs gain every Hybrid Form option: Speed and Senses, Defenses, and one Feature and one Action of your choice${npcFA > npcBase ? `, plus <b>${npcFA - npcBase}</b> more Feature${npcFA - npcBase === 1 ? "" : "s"} or Action${npcFA - npcBase === 1 ? "" : "s"} (${sources.join(", ")})` : ""}.`
      : `choose <b>${pickN}</b> Hybrid Form Option${pickN === 1 ? "" : "s"} (${optCount}: ${hybridOptionCount(L)} at your level${sources.length ? `, ${sources.join(", ")}` : ""}).`}
      ${boosts ? (npc
        ? `This stat block has nothing for ${boosts} of the options, so <b>${boosts}</b> become +2 to STR, DEX or CON.`
        : `The stat block has only ${avail.length} option${avail.length === 1 ? "" : "s"}, so <b>${boosts}</b> become +2 to STR, DEX or CON.`) : ""}
      Selected: <span class="dfa-count">0</span> / ${pickN}</p>
    ${awakening === "cursed" ? "" : selectField("size", "Size", sizes, humanSize)}
    ${fixed.length ? `<fieldset><legend>Traits</legend>${fixed.map(optRow).join("")}</fieldset>` : ""}
    ${feats.length ? `<fieldset><legend>Feature${npc && npcFA === npcBase ? " (choose one)" : "s"}</legend>${feats.map(optRow).join("")}</fieldset>` : ""}
    ${actions.length ? `<fieldset><legend>Action${npc && npcFA === npcBase ? " (choose one)" : "s"} — uses your own ability modifiers; natural attacks count as proficient unarmed strikes</legend>${actions.map(optRow).join("")}</fieldset>` : ""}
    ${fixed.some(o => o.kind === "speed" && o.swim) ? checkField("swim", "Speed and Senses", [{ value: "yes", label: `Also take the beast's swimming speed (${fixed.find(o => o.kind === "speed").swim} ft.)` }]) : ""}
    ${Array.from({ length: boosts }, (_, k) => selectField(`bonus${k}`, `Extra option ${k + 1}: +2 to`, PHYS.map(a => ({ value: a, label: a.toUpperCase() })), PHYS[k % 3])).join("")}`;

  const validate = data => {
    const sel = avail.filter(o => (data.opts ?? []).includes(o.id));
    if (npc) {
      if (fixed.some(o => !sel.includes(o))) return "NPCs always gain Speed and Senses and Defenses.";
      const nf = sel.filter(o => o.kind === "feature").length, na = sel.filter(o => o.kind === "action").length;
      if (npcFA === npcBase) {
        if (feats.length && nf !== 1) return "Choose exactly one Feature.";
        if (actions.length && na !== 1) return "Choose exactly one Action.";
        return "";
      }
      if (feats.length && !nf) return "Choose at least one Feature.";
      if (actions.length && !na) return "Choose at least one Action.";
      if (nf + na !== npcFA) return `Choose ${npcFA} Features and Actions in total (${nf + na} selected).`;
      return "";
    }
    if (sel.length !== pickN) return `Choose exactly ${pickN} option${pickN === 1 ? "" : "s"} (${sel.length} selected).`;
    return "";
  };
  const onChange = form => {
    const boxes = [...form.querySelectorAll('input[name="opts"]')];
    const on = boxes.filter(b => b.checked);
    form.querySelector(".dfa-count").textContent = on.length;
    for (const b of boxes) {
      if (npc) {
        if (b.dataset.kind === "speed" || b.dataset.kind === "defenses") { b.checked = true; b.disabled = true; continue; }
        const sameKind = on.filter(x => x.dataset.kind === b.dataset.kind);
        const faOn = on.filter(x => x.dataset.kind === "feature" || x.dataset.kind === "action").length;
        b.disabled = !b.checked && (npcFA === npcBase ? sameKind.length >= 1 : faOn >= npcFA);
      } else b.disabled = !b.checked && on.length >= pickN;
    }
  };
  const res = await formDialog(awakening ? "Awakened Form" : "Zoan Hybrid Form", content, { ok: "Transform", width: 560, validate, onChange });
  if (!res) return false;
  const picked = avail.filter(o => (res.opts ?? []).includes(o.id) || (npc && (o.kind === "speed" || o.kind === "defenses")));
  if (validate({ opts: picked.map(o => o.id) })) { notify(validate({ opts: picked.map(o => o.id) }), "warn"); return false; }
  const opts = picked.map(o => o.kind);
  const leftovers = optCount - picked.length;

  // Ability boosts: beast modifiers (positive only) + leftover +2s, capped at 30.
  const changes = [];
  const add = {};
  const asi = beastScaling(actor, item.flags[MODULE].rarity).asi ?? {};
  for (const k of PHYS) add[k] = Math.max(0, abilityMod(Math.min(30, (beast.system.abilities[k]?.value ?? 10) + (asi[k] ?? 0))));
  for (let k = 0; k < leftovers; k++) add[res[`bonus${k}`]] = (add[res[`bonus${k}`]] ?? 0) + 2;
  for (const k of PHYS) {
    const cur = actor.system.abilities[k]?.value ?? 10;
    const v = Math.min(add[k], Math.max(0, 30 - cur));
    if (v) changes.push(C(`system.abilities.${k}.value`, "add", v));
  }
  if (Object.values(add).some(Boolean)) {
    for (const k of PHYS) changes.push(C(`system.abilities.${k}.max`, "upgrade", 30));
  }

  let size = res.size ?? humanSize;
  if (awakening === "cursed") size = SIZES[Math.min(5, sizeIdx(humanSize) + 1)];
  if (size !== humanSize) changes.push(C("system.traits.size", "override", size));

  if (opts.includes("speed")) {
    const mv = beast.system.attributes.movement ?? {};
    for (const k of ["walk", "fly", "swim", "climb", "burrow"]) {
      if (k === "swim" && !(res.swim ?? []).includes("yes")) continue;
      const val = Number(mv.speeds?.[k] ?? mv[k]) || 0;
      const own = Number(actor.system.attributes.movement?.speeds?.[k] ?? actor.system.attributes.movement?.[k]) || 0;
      if (val > own) changes.push(C(`system.attributes.movement.speeds.${k}`, "upgrade", val));
    }
    const sn = beast.system.attributes.senses ?? {};
    for (const k of ["darkvision", "blindsight", "tremorsense", "truesight"]) {
      const val = Number(sn.ranges?.[k] ?? sn[k]) || 0;
      if (val > 0) changes.push(C(`system.attributes.senses.ranges.${k}`, "upgrade", val));
    }
  }
  if (opts.includes("defenses")) {
    for (const t of ["dr", "di", "dv"]) for (const v of beast.system.traits[t]?.value ?? []) changes.push(C(`system.traits.${t}.value`, "add", v));
  }

  // Granted items (feature / action) live while the form lasts.
  const grant = [];
  for (const o of picked.filter(o => o.kind === "feature")) grant.push(beast.items.get(o.itemId)?.toObject());
  for (const o of picked.filter(o => o.kind === "action")) {
    const a = beast.items.get(o.itemId)?.toObject();
    if (!a) continue;
    if (a.type === "weapon") { a.system.proficient = 1; a.system.equipped = true; }
    // Your own ability modifiers; natural attacks are proficient unarmed attacks.
    for (const act of Object.values(a.system.activities ?? {})) {
      if (act.type !== "attack") continue;
      act.attack ??= {};
      act.attack.ability = "";
      act.attack.type = { value: act.attack.type?.value ?? "melee", classification: "unarmed" };
    }
    scaleItems([a], actor, item.flags[MODULE].rarity, { dc: dfDC(actor) });
    grant.push(a);
  }
  const granted = [];
  for (const g of grant.filter(Boolean)) {
    delete g._id;
    g.name = `${g.name} (Hybrid)`;
    foundry.utils.setProperty(g, `flags.${MODULE}.hybridGrant`, true);
    granted.push(g);
  }
  const created = granted.length ? await actor.createEmbeddedDocuments("Item", granted) : [];

  let name = `Zoan Hybrid Form (${beast.name})`, seconds = L * 60, img = "icons/creatures/abilities/dragon-breath-purple.webp";
  const extra = {};
  if (awakening === "true") {
    name = `True Zoan Awakening (${beast.name})`; seconds = 60; img = "icons/magic/light/explosion-star-glow-orange.webp";
    extra.extendable = true;
    changes.push(C("system.attributes.hp.bonuses.overall", "add", 50),
      C("system.rolls.damage.mwak.bonus", "add", `+ ${L}`), C("system.rolls.damage.rwak.bonus", "add", `+ ${L}`),
      C("flags.midi-qol.OverTime", "override", `turn=start,damageRoll=${L},damageType=healing,label=Awakened Regeneration`, 20));
  } else if (awakening === "cursed") {
    name = `Cursed Zoan Awakening (${beast.name})`; seconds = null; img = "icons/magic/death/skull-horned-worn-fire-blue.webp";
    changes.push(C("system.attributes.hp.bonuses.overall", "add", 75),
      C("system.rolls.damage.mwak.bonus", "add", `+ ${Math.ceil(L / 2)}`), C("system.rolls.damage.rwak.bonus", "add", `+ ${Math.ceil(L / 2)}`),
      C("flags.midi-qol.disadvantage.skill.per", "override", 1));
    for (const k of lowered) changes.push(C(`system.abilities.${k}.value`, "override", 8, 50));
  }

  if (existing) await existing.delete();
  const tokenSize = CONFIG.DND5E.actorSizes[size]?.token ?? 1;
  const prevTokens = actor.getActiveTokens(true, true).map(t => ({ uuid: t.uuid, width: t.width, height: t.height }));
  await actor.createEmbeddedDocuments("ActiveEffect", [eff({
    name, img, seconds, changes,
    flags: { form: { kind: "hybrid", awakening, items: created.map(i => i.id), prevTokens, ...extra } },
    desc: `Options: ${picked.map(o => o.label).join(", ") || "none"}${leftovers ? `; ${leftovers} × +2 ability` : ""}.`
  })]);
  if (size !== humanSize) for (const t of actor.getActiveTokens(true, true)) await t.update({ width: tokenSize, height: tokenSize });
  chat(actor, name, `<p>${esc(actor.name)} enters ${esc(name)}${seconds ? ` for ${seconds >= 60 ? `${seconds / 60} minute(s)` : `${seconds} s`}` : " permanently"}.</p>`);
  return true;
}

export async function awakenedForm(actor, item) {
  const cursedItem = actor.items.find(i => /^cursed zoan awakening/i.test(i.name));
  let kind = cursedItem && !item.flags[MODULE].noCursed ? "cursed" : "true";
  if (!cursedItem && !actor.items.find(i => /^true zoan awakening/i.test(i.name))) {
    const res = await formDialog("Zoan Awakening", selectField("kind", "Awakening type", [
      { value: "true", label: "True Zoan Awakening (1 minute)" },
      ...(item.flags[MODULE].noCursed ? [] : [{ value: "cursed", label: "Cursed Zoan Awakening (permanent)" }])], "true"));
    if (!res) return false;
    kind = res.kind;
  }
  if (kind === "cursed") {
    if (actor.getFlag(MODULE, "cursed")) { notify("Your Cursed Awakened Form is already permanent.", "warn"); return false; }
    const ok = await confirm("Cursed Zoan Awakening", "<p>This is permanent: you lose your Human, Beast and Hybrid Forms. Continue?</p>");
    if (!ok) return false;
    const low = await formDialog("Cursed Awakening", checkField("lowered", "Reduce two scores to 8", ["int", "wis", "cha"].map(a => ({ value: a, label: a.toUpperCase() }))));
    if (!low || (low.lowered ?? []).length !== 2) { notify("Choose exactly two scores.", "warn"); return false; }
    const done = await hybridForm(actor, item, { awakening: "cursed", lowered: low.lowered });
    if (done) await actor.setFlag(MODULE, "cursed", true);
    return done;
  }
  return hybridForm(actor, item, { awakening: "true" });
}

export async function revertForm(actor) {
  if (actor.isPolymorphed && actor.effects.find(e => e.flags?.[MODULE]?.form?.kind === "beast")) return gm("revert", actor.uuid, 0);
  const h = formEffect(actor, "hybrid");
  if (h?.flags[MODULE].form.awakening === "cursed") return notify("A Cursed Awakened Form can't be ended.", "warn");
  if (h) return h.delete();
  notify("You are not transformed.", "warn");
}

/* ---------------------------------------------------------------- */
/*  Lifecycle hooks                                                  */
/* ---------------------------------------------------------------- */

async function onFormEnded(effect) {
  const form = effect.flags?.[MODULE]?.form;
  const actor = effect.parent;
  if (!form || !(actor instanceof Actor)) return;
  if (form.kind === "beast") {
    if (actor.isPolymorphed) await gmRevert(actor.uuid, 0);
  } else if (form.kind === "hybrid") {
    const ids = (form.items ?? []).filter(id => actor.items.has(id));
    if (ids.length) await actor.deleteEmbeddedDocuments("Item", ids);
    for (const t of form.prevTokens ?? []) { const td = await fromUuid(t.uuid); if (td) await td.update({ width: t.width, height: t.height }); }
  }
}

async function offerExtension(effect) {
  const actor = effect.parent;
  const ok = await confirm("Extend Awakened State?", `<p>${esc(actor.name)}'s ${esc(effect.name)} is ending. Gain 1 level of exhaustion to extend it by 1 minute?</p>`);
  if (!ok) return false;
  const ex = Math.min(6, (actor.system.attributes.exhaustion ?? 0) + 1);
  await actor.update({ "system.attributes.exhaustion": ex });
  await effect.update({ duration: { value: 60, units: "seconds", expiry: null, expired: false }, start: { time: game.time.worldTime } });
  return true;
}

export function registerZoanHooks() {
  // v14 native expiry suppresses timed-out effects instead of deleting them: end our forms properly.
  Hooks.on("updateActiveEffect", async (effect, changes) => {
    if (!isResponsibleGM() || changes?.duration?.expired !== true || !effect.flags?.[MODULE]?.form) return;
    if (effect.flags[MODULE].form.extendable && await offerExtension(effect)) return;
    await effect.delete();
  });
  Hooks.on("deleteActiveEffect", effect => { if (isResponsibleGM()) onFormEnded(effect); });

  // Beast Form ends at 0 HP (excess damage carries over) or when unconscious; Hybrid ends when incapacitated/unconscious.
  Hooks.on("dnd5e.preApplyDamage", (actor, amount, updates) => {
    if (!actor.effects.find(e => e.flags?.[MODULE]?.form?.kind === "beast")) return;
    const hp = actor.system.attributes.hp;
    const overflow = amount - (hp.temp ?? 0) - hp.value;
    if (overflow > 0) updates[`flags.${MODULE}.overflow`] = overflow;
  });
  Hooks.on("updateActor", (actor, changes) => {
    if (!isResponsibleGM()) return;
    const hpNow = foundry.utils.getProperty(changes, "system.attributes.hp.value");
    if (hpNow === undefined || hpNow > 0) return;
    if (actor.effects.find(e => e.flags?.[MODULE]?.form?.kind === "beast")) {
      const overflow = Number(actor.getFlag(MODULE, "overflow")) || 0;
      gmRevert(actor.uuid, overflow);
    } else {
      const h = formEffect(actor, "hybrid");
      if (h?.flags[MODULE].form.awakening === "true" && zoanRules() !== "rarity") beastWithin(actor);
      if (h && h.flags[MODULE].form.awakening !== "cursed") h.delete();
    }
  });
  Hooks.on("createActiveEffect", effect => {
    if (!isResponsibleGM() || !(effect.parent instanceof Actor)) return;
    const st = effect.statuses ?? new Set();
    const actor = effect.parent;
    if (st.has("unconscious") && actor.effects.find(e => e.flags?.[MODULE]?.form?.kind === "beast")) gmRevert(actor.uuid, 0);
    if (st.has("unconscious") || st.has("incapacitated")) {
      const h = formEffect(actor, "hybrid");
      if (h && h.flags[MODULE].form.awakening !== "cursed") h.delete();
    }
  });
}

/**
 * Encyclopedia "Human Form": once, raise the score matching the Beast Shape's highest ability (after transferred ASIs)
 * by half that ability's modifier, rounded up, to a maximum of 20. This changes the actor's base score permanently.
 */
export async function humanBoost(actor, item) {
  const done = actor.getFlag(MODULE, "humanBoost");
  if (done) return notify(`${actor.name} already has the Zoan Human Form boost (+${done.amount} ${done.ability.toUpperCase()}).`, "warn");
  const beast = await fromUuid(item.flags[MODULE].beastUuid);
  if (!beast) return notify("Beast stat block missing — rebuild the compendiums.", "error");
  const asi = beastScaling(actor, item.flags[MODULE].rarity).asi ?? {};
  const scores = Object.fromEntries(Object.keys(CONFIG.DND5E.abilities).filter(k => beast.system.abilities[k] && actor.system.abilities[k])
    .map(k => [k, Math.min(30, (Number(beast.system.abilities[k].value) || 10) + (asi[k] ?? 0))]));
  const top = Math.max(...Object.values(scores));
  const ties = Object.keys(scores).filter(k => scores[k] === top);
  let ability = ties[0];
  if (ties.length > 1) {
    const res = await formDialog("Zoan Human Form", selectField("ability", `${beast.name}'s highest scores are tied (${top}). Boost which?`,
      ties.map(k => ({ value: k, label: CONFIG.DND5E.abilities[k].label })), ties[0]));
    if (!res) return;
    ability = res.ability;
  }
  const amount = Math.ceil(abilityMod(top) / 2);
  const cur = Number(actor._source.system.abilities?.[ability]?.value ?? actor.system.abilities[ability].value) || 10;
  const next = Math.min(20, cur + Math.max(0, amount));
  if (next <= cur) return notify(`No increase: ${ability.toUpperCase()} is already ${cur}${amount > 0 ? " (max 20)" : ""}.`, "info");
  const ok = await confirm("Zoan Human Form", `<p>Permanently raise <b>${ability.toUpperCase()}</b> from ${cur} to <b>${next}</b> (${beast.name}'s highest score is ${top}, modifier +${abilityMod(top)}).</p>`);
  if (!ok) return;
  await actor.update({ [`system.abilities.${ability}.value`]: next, [`flags.${MODULE}.humanBoost`]: { ability, amount: next - cur, from: cur } });
  chat(actor, "Zoan Human Form", `<p>${esc(actor.name)}'s ${ability.toUpperCase()} rises from ${cur} to ${next}.</p>`);
}

/** Encyclopedia: the first three times you drop to 0 HP in True Awakened Form you must fight off the beast (DM adjudicates). */
async function beastWithin(actor) {
  const n = (Number(actor.getFlag(MODULE, "beastWithin")) || 0) + 1;
  if (n > 3) return;
  await actor.setFlag(MODULE, "beastWithin", n);
  ChatMessage.create({ speaker: ChatMessage.getSpeaker({ actor }),
    content: `<p><b>${esc(actor.name)}</b> drops to 0 hit points in True Awakened Form (${n}/3) and must <b>fight off the beast inside the fruit</b>. On a failure the character is consumed by the beast (DM's call).</p>` });
}

export const isCursed = actor => !!actor?.getFlag(MODULE, "cursed");
export { isAwakened };
