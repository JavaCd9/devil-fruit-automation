/*
 * Sack of Mystery Presents (wondrous item, uncommon, Boxu Boxu no Mi sealed inside).
 * Mystery Present (2/day, action): hurl a gift box (a token: AC 11, 20 HP) to an unoccupied point within 30 ft.
 * Clap (bonus action): unwrap it, rolling the Boxu Boxu Mystery Box d10 table centred on the box; effects last 1 minute,
 * then the box is destroyed. Bottomless Sack: store up to three objects, release one as an action.
 * Sealed Fruit: if the bearer dies, the Boxu Boxu no Mi tumbles out (chat card with the fruit) and the stored objects spill.
 * DCs and modifiers are the bearer's Devil Fruit DC / attack modifier (@devilfruit.*), which every actor has.
 */
import { MODULE, EXP_PACK, C, eff, notify, gm, esc, chat, dfDC, dfAttack, isResponsibleGM, registerOp, tokenOf, distance, pickPoint, formDialog, selectField } from "./common.mjs";

const BOX_IMG = "icons/containers/boxes/box-gift-green.webp";
const PRESENT_IMG = `modules/${MODULE}/assets/mystery-present.png`; // the thrown gift box
const flagOf = (e, k) => e?.flags?.[MODULE]?.[k];
const boxEffects = actor => actor?.effects.filter(e => flagOf(e, "mysteryBox") && !e.disabled) ?? [];
const boxEffect = actor => boxEffects(actor)[0] ?? null;
const unopened = actor => boxEffects(actor).filter(e => !flagOf(e, "mysteryBox").triggered);

/** Pick one of the actor's presents: the only one, a targeted present token, or from a list. */
async function choosePresent(actor, list, verb) {
  if (list.length <= 1) return list[0] ?? null;
  const targeted = [...game.user.targets].map(t => t.document.uuid);
  const hit = list.find(e => targeted.includes(flagOf(e, "mysteryBox").token));
  if (hit) return hit;
  const opts = list.map(e => ({ value: e.id, label: flagOf(e, "mysteryBox").label ?? e.name }));
  const res = await formDialog(`${verb} which present?`, selectField("which", "Present (or target its token first)", opts, opts[0].value), { ok: verb });
  return res ? actor.effects.get(res.which) : null;
}
const minute = () => (game.combat?.started ? { rounds: 10 } : { seconds: 60 });

/* GM ops: summoned creatures (world actors + tokens) and items on other actors. */
registerOp("mboxSummon", async (data, sceneId, x, y, disposition) => {
  const scene = game.scenes.get(sceneId);
  const actor = await Actor.implementation.create(data);
  const td = await actor.getTokenDocument({ x, y, disposition, actorLink: true });
  const [tok] = await scene.createEmbeddedDocuments("Token", [td]);
  return { actor: actor.id, token: tok.uuid };
});
registerOp("mboxCleanup", async created => {
  for (const u of created.tokens ?? []) { try { await (await fromUuid(u))?.delete(); } catch {} }
  for (const id of created.actors ?? []) { try { await game.actors.get(id)?.delete(); } catch {} }
  for (const u of created.items ?? []) { try { await (await fromUuid(u))?.delete(); } catch {} }
  for (const u of created.ammo ?? []) {
    try { const it = await fromUuid(u); if (it) await it.update({ name: it.name.replace(/\s*\+3.*$/, " (no longer magical)"), "system.magicalBonus": null }); } catch {}
  }
  for (const u of created.effects ?? []) { try { await (await fromUuid(u))?.delete(); } catch {} }
  if (created.tile) { try { await (await fromUuid(created.tile))?.delete(); } catch {} }
  if (created.boxToken) { try { await (await fromUuid(created.boxToken))?.delete(); } catch {} }
  if (created.boxActor) { try { await game.actors.get(created.boxActor)?.delete(); } catch {} }
});
/* Sealed Fruit: the Boxu Boxu no Mi as a world item (from the installed D&DF adventure), made once. */
registerOp("mboxFruit", async () => {
  const have = game.items.find(i => i.flags?.[MODULE]?.boxuFruit);
  if (have) return have.uuid;
  try {
    const { findIn } = await import("./build.mjs");
    const data = await findIn([EXP_PACK, "aatjqsOtxS41HZy0"], "items");
    delete data._id; delete data.folder;
    foundry.utils.setProperty(data, `flags.${MODULE}.boxuFruit`, true);
    return (await Item.implementation.create(data)).uuid;
  } catch (err) { console.warn(MODULE, err); return null; }
});
registerOp("mboxCreateItems", async (actorUuid, items) => {
  const a = await fromUuid(actorUuid);
  return a ? (await a.createEmbeddedDocuments("Item", items)).map(i => i.uuid) : [];
});

/** Box centre on the canvas (from the present's token). */
async function boxCenter(effect) {
  const tok = await fromUuid(flagOf(effect, "mysteryBox").token ?? "");
  return tok ? { x: tok.x + tok.width * canvas.grid.size / 2, y: tok.y + tok.height * canvas.grid.size / 2, token: tok } : null;
}
const tokensNear = (pt, feet) => canvas.tokens.placeables.filter(t => t.actor && !t.document.hidden && distance(pt, t) <= feet);

/* ---------------- Mystery Present / Remove ---------------- */

const occupied = p => canvas.tokens.placeables.some(t => t.bounds?.contains(p.x, p.y));

export async function placeBox(actor, item) {
  const self = tokenOf(actor);
  if (!self) return notify("Place your token on the scene first.", "warn");
  const p = await pickPoint("Click an unoccupied point within 30 ft to hurl the Mystery Present");
  if (!p) return;
  if (distance(self, p) > 30) return notify("The present has to land within 30 feet of you.", "warn");
  if (occupied(p)) return notify("That space is occupied.", "warn");
  // A sack allows one present at a time (a new one destroys the old); some bearers may have more (flag presentLimit).
  const limit = Number(flagOf(item, "presentLimit")) || 1;
  const open = unopened(actor);
  if (limit === 1) for (const old of open) { notify("Your previous Mystery Present is destroyed."); await old.delete(); }
  else if (open.length >= limit) return notify(`${actor.name} already has ${limit} unopened presents out.`, "warn");
  const used = new Set(boxEffects(actor).map(e => flagOf(e, "mysteryBox").label));
  let n = 1; while (limit > 1 && used.has(`Mystery Present ${n}`)) n++;
  const label = limit > 1 ? `Mystery Present ${n}` : "Mystery Present";
  const g = canvas.grid.size;
  const s = await gm("mboxSummon", {
    name: `Mystery Present (${actor.name})`, type: "npc", img: PRESENT_IMG, prototypeToken: { name: label, texture: { src: PRESENT_IMG } },
    system: {
      abilities: { str: { value: 10 }, dex: { value: 1 }, con: { value: 10 }, int: { value: 1 }, wis: { value: 1 }, cha: { value: 1 } },
      attributes: { hp: { value: 20, max: 20 }, ac: { calc: "flat", flat: 11 }, movement: { walk: 0 } },
      details: { type: { value: "custom", custom: "Object" }, cr: 0 },
      traits: { di: { value: ["poison", "psychic"] }, ci: { value: ["blinded", "charmed", "deafened", "frightened", "paralyzed", "petrified", "poisoned", "stunned", "unconscious"] } }
    },
    flags: { [MODULE]: { mysteryPresent: actor.uuid } }
  }, canvas.scene.id, Math.floor(p.x / g) * g, Math.floor(p.y / g) * g, 0);
  await actor.createEmbeddedDocuments("ActiveEffect", [eff({
    name: label, img: PRESENT_IMG, origin: item.uuid,
    flags: { mysteryBox: { token: s.token, actor: s.actor, label, triggered: false, kinds: [], created: {} } },
    desc: "<p>A gift-wrapped Mystery Present (AC 11, 20 hit points) sits on the ground. Clap (bonus action) to unwrap it.</p>"
  })]);
  await chat(actor, "Mystery Present", `<p>${esc(actor.name)} reaches into the sack and hurls a gift-wrapped box.</p>`);
}

export async function endBox(actor) {
  const e = await choosePresent(actor, boxEffects(actor), "Remove");
  if (!e) return notify("You have no Mystery Present out.", "warn");
  await e.delete();
}

/* ---------------- Bottomless Sack (Box Storage) ---------------- */

const STORABLE = ["weapon", "equipment", "consumable", "tool", "loot", "container"];
const storedOf = item => flagOf(item, "stored") ?? [];

export async function storeObject(actor, item) {
  const stored = storedOf(item);
  if (stored.length >= 3) return notify("The sack already holds three objects.", "warn");
  const opts = actor.items.filter(i => i !== item && STORABLE.includes(i.type) && !flagOf(i, "mysteryItem")).map(i => ({ value: i.id, label: i.name }));
  if (!opts.length) return notify("You have nothing to store.", "warn");
  const res = await formDialog("Bottomless Sack", selectField("what", `Object to store (${stored.length}/3, no larger than a 5-foot cube)`, opts, opts[0].value), { ok: "Store" });
  const it = res && actor.items.get(res.what);
  if (!it) return;
  const data = it.toObject();
  await item.setFlag(MODULE, "stored", [...stored, data]);
  await it.delete();
  await chat(actor, "Bottomless Sack", `<p>${esc(actor.name)} stores <b>${esc(data.name)}</b> in the sack (${stored.length + 1}/3).</p>`);
}

export async function releaseObject(actor, item) {
  const stored = storedOf(item);
  if (!stored.length) return notify("The sack is empty.", "warn");
  const res = await formDialog("Bottomless Sack", selectField("what", "Object to release", stored.map((d, i) => ({ value: String(i), label: d.name })), "0"), { ok: "Release" });
  if (!res) return;
  const i = Number(res.what), data = stored[i];
  if (!data) return;
  await actor.createEmbeddedDocuments("Item", [data]);
  await item.setFlag(MODULE, "stored", stored.filter((_, k) => k !== i));
  await chat(actor, "Bottomless Sack", `<p>${esc(actor.name)} pulls <b>${esc(data.name)}</b> out of the sack.</p>`);
}

/** Sealed Fruit: the bearer died. The fruit tumbles out and the stored objects spill into the inventory. */
async function sealedFruit(actor) {
  for (const sack of actor.items.filter(i => flagOf(i, "mysteryItem") && !flagOf(i, "fruitReleased"))) {
    const stored = storedOf(sack);
    if (stored.length) await actor.createEmbeddedDocuments("Item", stored);
    await sack.update({ [`flags.${MODULE}.stored`]: [], [`flags.${MODULE}.fruitReleased`]: true });
    const TE = foundry.applications?.ux?.TextEditor?.implementation ?? TextEditor;
    const uuid = await gm("mboxFruit");
    const link = uuid ? await TE.enrichHTML(`@UUID[${uuid}]{Boxu Boxu no Mi}`) : "";
    await chat(actor, "Sealed Fruit", `<p>The sack splits open: the <b>Boxu Boxu no Mi</b> reconstitutes and tumbles out, still wrapped like a present. ${link}</p>${stored.length ? `<p>Spilled out: ${stored.map(d => esc(d.name)).join(", ")}.</p>` : ""}`);
  }
}

/* ---------------- Clap: the d10 table ---------------- */

export async function clapBox(actor, item) {
  if (!unopened(actor).length) return notify("You have no unopened Mystery Present out.", "warn");
  const e = await choosePresent(actor, unopened(actor), "Unwrap");
  if (!e) return;
  const center = await boxCenter(e);
  if (!center) return notify("The Mystery Present is gone.", "warn");
  const first = await new Roll("1d10").evaluate();
  await first.toMessage({ speaker: ChatMessage.getSpeaker({ actor }), flavor: "Mystery Box (d10)" });
  const results = [];
  if (first.total === 1) {
    while (results.length < 2) {
      const r = await new Roll("1d10").evaluate();
      await r.toMessage({ speaker: ChatMessage.getSpeaker({ actor }), flavor: "Mystery Box: roll twice (rerolling 1s)" });
      if (r.total !== 1) results.push(r.total);
    }
  } else results.push(first.total);

  const created = { boxToken: flagOf(e, "mysteryBox").token, boxActor: flagOf(e, "mysteryBox").actor, tokens: [], actors: [], items: [], ammo: [], effects: [] };
  const kinds = [];
  for (const n of results) {
    try { await (EFFECTS[n]?.(actor, center, created, kinds)); } catch (err) { console.error(MODULE, err); notify(`Mystery Box result ${n} failed: ${err.message}`, "error"); }
  }
  // The box's effects last 1 minute from now, then the box is destroyed: a fresh effect restarts the clock.
  const next = eff({ name: `Mystery Box (${results.join(" + ")})`, img: BOX_IMG, ...minute(), origin: e.origin,
    flags: { mysteryBox: { ...flagOf(e, "mysteryBox"), triggered: true, results, kinds, created } },
    desc: "<p>The Mystery Box has been triggered. Its effects last 1 minute, then the box is destroyed.</p>" });
  await e.delete({ dfaKeepBox: true });
  await actor.createEmbeddedDocuments("ActiveEffect", [next]);
}

const DIRE_WOLF = "Compendium.dnd5e.monsters.Actor.EYiQZ3rFL25fEJY5";
const WAND = "Compendium.dnd5e.items.Item.1taRIMF9w7jpnonN";
const ARROW3 = "Compendium.dnd5e.items.Item.IY5PveXrF7VoFlWg";
const mod = actor => Math.max(0, dfAttack(actor) - 2);

async function summonAt(actor, center, data, disposition, created) {
  const g = canvas.grid.size;
  const s = await gm("mboxSummon", data, canvas.scene.id, center.x - g / 2 + g, center.y - g / 2, disposition);
  created.actors.push(s.actor); created.tokens.push(s.token);
}

async function addCookies(actor) {
  const n = (await new Roll("1d4").evaluate()).total;
  const it = actor.items.find(i => flagOf(i, "cookie"));
  if (it) await it.update({ "system.quantity": (it.system.quantity ?? 0) + n });
  else await actor.createEmbeddedDocuments("Item", [cookieData(n)]);
  await chat(actor, "Mystery Box: Magic Cookies", `<p>The box spits out ${n} magic cookie(s) for ${esc(actor.name)} (each heals 1 hit point, like a goodberry).</p>`);
}
function cookieData(n) {
  const id = "dfamboxcookie000";
  return {
    name: "Magic Cookie (Mystery Box)", type: "consumable", img: "icons/consumables/food/candy-pattie-pink-white.webp",
    system: {
      type: { value: "food", subtype: "" }, quantity: n,
      description: { value: "<p>A goodberry-like cookie from a Mystery Box: eating it restores 1 hit point and provides enough nourishment for a day.</p>" },
      uses: { max: "1", spent: 0, recovery: [], autoDestroy: true },
      activities: { [id]: { _id: id, type: "heal", name: "Eat", activation: { type: "bonus", value: 1, condition: "", override: false },
        consumption: { targets: [{ type: "itemUses", target: "", value: "1", scaling: { mode: "", formula: "" } }], scaling: { allowed: false, max: "" }, spellSlot: true },
        range: { units: "touch", value: "", special: "", override: false },
        target: { affects: { type: "creature", count: "1", choice: false, special: "" }, template: { count: "", contiguous: false, type: "", size: "", width: "", height: "", units: "ft" }, prompt: true, override: false },
        healing: { number: null, denomination: null, bonus: "", types: ["healing"], custom: { enabled: true, formula: "1" }, scaling: { mode: "", number: null, formula: "" } } } }
    },
    flags: { [MODULE]: { cookie: true } }
  };
}

async function healingWord(actor, center) {
  const near = tokensNear(center, 1000).filter(t => (t.actor.system.attributes?.hp?.max ?? 0) > 0 && !t.actor.statuses.has("dead"))
    .sort((a, b) => distance(center, a) - distance(center, b))[0];
  if (!near) return;
  const r = await new Roll(`1d4 + ${mod(actor)}`).evaluate();
  await r.toMessage({ speaker: ChatMessage.getSpeaker({ actor }), flavor: `Mystery Box: Healing Word on ${esc(near.name)}` });
  await gm("applyDamage", near.actor.uuid, [{ value: r.total, type: "healing" }]);
}

const EFFECTS = {
  async 2(actor, center, created, kinds) { kinds.push("cookies"); await addCookies(actor); },
  async 3(actor, center, created) {
    const src = (await fromUuid(DIRE_WOLF))?.toObject();
    if (!src) return notify("Dire Wolf not found in the dnd5e monsters compendium.", "warn");
    delete src._id; src.name = "Wooden Dire Wolf (Mystery Box)"; foundry.utils.setProperty(src, "prototypeToken.name", src.name);
    foundry.utils.setProperty(src, "system.details.type.value", "construct");
    await summonAt(actor, center, src, 0, created);
    await chat(actor, "Mystery Box: Wooden Dire Wolf", "<p>The box becomes a wooden Dire Wolf (a construct) for 1 minute. It attacks whichever creature is closest to it.</p>");
  },
  async 4(actor, center, created) {
    const disp = tokenOf(actor)?.document.disposition ?? 1;
    const id = "dfamboxslam00000";
    await summonAt(actor, center, {
      name: "Animated Box (Medium)", type: "npc", img: BOX_IMG, prototypeToken: { texture: { src: BOX_IMG } },
      system: {
        abilities: { str: { value: 10 }, dex: { value: 12 }, con: { value: 10 }, int: { value: 3 }, wis: { value: 3 }, cha: { value: 1 } },
        attributes: { hp: { value: 40, max: 40 }, ac: { calc: "flat", flat: 13 }, movement: { walk: 30 } },
        details: { type: { value: "construct" }, cr: 1 }
      },
      items: [{ name: "Slam", type: "weapon", img: "icons/skills/melee/unarmed-punch-fist.webp",
        system: { type: { value: "natural", baseItem: "" }, equipped: true, proficient: 1,
          activities: { [id]: { _id: id, type: "attack", name: "Slam", activation: { type: "action", value: 1, condition: "", override: false },
            range: { units: "ft", value: "5", special: "", override: false },
            attack: { ability: "none", bonus: "5", flat: true, critical: { threshold: null }, type: { value: "melee", classification: "weapon" } },
            damage: { includeBase: false, critical: { bonus: "" }, parts: [{ number: null, denomination: null, bonus: "", types: ["bludgeoning"], custom: { enabled: true, formula: "2d6 + 1" }, scaling: { mode: "", number: null, formula: "" } }] } } } } }]
    }, disp, created);
    await chat(actor, "Mystery Box: Animated Box", `<p>The box animates (Animate Objects, Medium) and fights for ${esc(actor.name)} for 1 minute.</p>`);
  },
  async 5(actor, center, created) {
    const dc = dfDC(actor);
    for (const t of tokensNear(center, 10).filter(t => t.actor !== actor)) {
      const res = await gm("rollSave", t.actor.uuid, "con", dc, `Mystery Box: Constitution save (DC ${dc}) or be turned into a box`);
      if (res && !res.success) {
        const [id] = await gm("createEffects", t.actor.uuid, [eff({ name: "Turned into a Box", img: BOX_IMG, statuses: ["incapacitated"],
          ...(game.combat?.started ? { rounds: 1, expiry: "turnEnd" } : { seconds: 6 }), special: ["turnEnd"],
          desc: "<p>Transformed into a box and incapacitated until the end of your next turn.</p>" })]);
        if (id) created.effects.push(`${t.actor.uuid}.ActiveEffect.${id}`);
      }
    }
  },
  async 6(actor, center, created) {
    const w = (await fromUuid(WAND))?.toObject();
    if (!w) return notify("Wand of Magic Missiles not found in the dnd5e items compendium.", "warn");
    delete w._id; w.name = "Wand of Magic Missiles (Mystery Box)"; w.system.identified = true;
    const [u] = await gm("mboxCreateItems", actor.uuid, [w]);
    if (u) created.items.push(u);
    await chat(actor, "Mystery Box: Wand of Magic Missiles", `<p>The box spits out an identified Wand of Magic Missiles for ${esc(actor.name)}. It lasts 1 minute.</p>`);
  },
  async 7(actor, center, created) {
    for (const t of tokensNear(center, 30)) {
      const [id] = await gm("createEffects", t.actor.uuid, [eff({ name: "Mystery Box: Vulnerable to Bludgeoning", img: BOX_IMG, ...minute(),
        changes: [C("system.traits.dv.value", "add", "bludgeoning")], desc: "<p>Vulnerable to bludgeoning damage while the Mystery Box effect lasts.</p>" })]);
      if (id) created.effects.push(`${t.actor.uuid}.ActiveEffect.${id}`);
    }
    await chat(actor, "Mystery Box: Brittle", "<p>Every creature within 30 feet of the box is vulnerable to bludgeoning damage for 1 minute.</p>");
  },
  async 8(actor, center, created) {
    const a = (await fromUuid(ARROW3))?.toObject();
    if (!a) return;
    delete a._id; a.name = "Mystery Ammunition +3"; a.system.quantity = 5;
    a.system.description = { value: "<p>Five +3 pieces of ammunition from a Mystery Box, usable by any ranged weapon. They lose their magic when the box's effect ends.</p>" };
    const [u] = await gm("mboxCreateItems", actor.uuid, [a]);
    if (u) created.ammo.push(u);
    await chat(actor, "Mystery Box: +3 Ammunition", `<p>The box releases five +3 pieces of ammunition for ${esc(actor.name)}.</p>`);
  },
  async 9(actor, center, created, kinds) {
    kinds.push("heal");
    await chat(actor, "Mystery Box: Healing Word", "<p>At the start of each of your turns for 1 minute, the box casts Healing Word on the creature closest to it.</p>");
  },
  async 10(actor) {
    const r = await new Roll("1d100").evaluate();
    await r.toMessage({ speaker: ChatMessage.getSpeaker({ actor }), flavor: "Mystery Box: Wild Magic Surge (d100)" });
    const table = game.tables.find(t => /wild magic/i.test(t.name));
    if (table) {
      const res = table.getResultsForRoll?.(r.total) ?? [];
      await chat(actor, "Mystery Box: Wild Magic Surge", res.length ? res.map(x => `<p>${x.description || x.text || x.name}</p>`).join("")
        : `<p>Rolled ${r.total} on ${esc(table.name)}.</p>`);
    } else {
      await chat(actor, "Mystery Box: Wild Magic Surge", `<p>Rolled <b>${r.total}</b>: apply that Wild Magic Surge result, centred on the box, using ${esc(actor.name)}'s Devil Fruit DC (${dfDC(actor)}). Import a roll table named "Wild Magic Surge" to have it looked up.</p>`);
    }
  }
};

/* ---------------- Hooks ---------------- */

export const PRE = {
  requireBox(actor) { if (boxEffect(actor)) return true; notify("Hurl a Mystery Present first.", "warn"); return false; }
};
export const HANDLERS = { placeBox, clapBox, endBox: a => endBox(a), storeObject, releaseObject };

export function registerMysteryHooks() {
  // Box gone (ended, timed out or destroyed): remove the box tile and everything it made.
  Hooks.on("deleteActiveEffect", (effect, options) => {
    const f = flagOf(effect, "mysteryBox");
    if (!isResponsibleGM() || !f || options?.dfaKeepBox) return;
    gm("mboxCleanup", { ...(f.created ?? {}), boxToken: f.token, boxActor: f.actor }).catch(err => console.error(MODULE, err));
  });
  // Foundry 14 suppresses timed-out effects instead of deleting them.
  Hooks.on("updateActiveEffect", (effect, changes) => {
    if (isResponsibleGM() && changes?.duration?.expired === true && flagOf(effect, "mysteryBox")) effect.delete().catch(() => null);
  });
  // Start of the box owner's turn: cookies and Healing Word.
  Hooks.on("updateCombat", (combat, changed) => {
    if (!isResponsibleGM() || !combat.started || !(("turn" in changed) || ("round" in changed))) return;
    const actor = combat.combatant?.actor;
    (async () => {
      for (const e of boxEffects(actor)) {
        const kinds = flagOf(e, "mysteryBox")?.kinds ?? [];
        if (!kinds.length) continue;
        const center = await boxCenter(e);
        if (kinds.includes("cookies")) await addCookies(actor);
        if (kinds.includes("heal") && center) await healingWord(actor, center);
      }
    })().catch(err => console.error(MODULE, err));
  });
  // The present destroyed (0 HP) or its token deleted: the box and its effects end.
  const destroyed = (owner, presentId) => fromUuid(owner).then(a => boxEffects(a?.actor ?? a).find(e => flagOf(e, "mysteryBox").actor === presentId)?.delete()).catch(() => null);
  Hooks.on("updateActor", (actor, changes) => {
    if (!isResponsibleGM()) return;
    const hp = foundry.utils.getProperty(changes, "system.attributes.hp.value");
    if (hp === undefined || Number(hp) > 0) return;
    const owner = flagOf(actor, "mysteryPresent");
    if (owner) { notify("The Mystery Present is destroyed."); destroyed(owner, actor.id); return; }
    // Sealed Fruit: an NPC bearer dropping to 0 HP dies.
    if (actor.type === "npc" && actor.items.some(i => flagOf(i, "mysteryItem"))) sealedFruit(actor).catch(err => console.error(MODULE, err));
  });
  Hooks.on("deleteToken", tok => {
    const owner = isResponsibleGM() && flagOf(tok.actor, "mysteryPresent");
    if (owner) destroyed(owner, tok.actor.id);
  });
  // Sealed Fruit: a character bearer dies (third failed death save or the dead condition).
  Hooks.on("updateActor", (actor, changes) => {
    if (!isResponsibleGM() || actor.type === "npc" || !actor.items.some(i => flagOf(i, "mysteryItem"))) return;
    const fails = foundry.utils.getProperty(changes, "system.attributes.death.failure");
    if (fails !== undefined && Number(fails) >= 3) sealedFruit(actor).catch(err => console.error(MODULE, err));
  });
  Hooks.on("createActiveEffect", effect => {
    const actor = effect.parent;
    if (!isResponsibleGM() || !(actor instanceof Actor) || !effect.statuses?.has("dead") || !actor.items.some(i => flagOf(i, "mysteryItem"))) return;
    sealedFruit(actor).catch(err => console.error(MODULE, err));
  });
}

/** The Sack of Mystery Presents. `text` is the Mystery Box section copied from the installed Boxu Boxu fruit, when found. */
export function mysteryBoxItem(A, text) {
  const acts = [
    A("mboxplace", "utility", "Mystery Present", { uses: [2, "day"], range: 30, img: PRESENT_IMG, sort: 1 }),
    A("mboxclap", "utility", "Clap: Unwrap the Present", { act: "bonus", img: "icons/magic/control/buff-luck-fortune-rainbow.webp", sort: 2 }),
    A("mboxend", "utility", "Remove Present", { act: "none", img: "icons/magic/control/silhouette-hold-change-blue.webp", sort: 3 }),
    A("mboxstore", "utility", "Bottomless Sack: Store Object", { img: "icons/containers/bags/sack-simple-leather-tan.webp", sort: 4 }),
    A("mboxrelease", "utility", "Bottomless Sack: Release Object", { img: "icons/containers/bags/sack-simple-leather-tan.webp", sort: 5 })
  ];
  const present = "<p><strong>Mystery Present (2/Day).</strong> As an action, the bearer reaches into the sack and hurls a gift-wrapped 5-foot box to an unoccupied point within 30 feet. The box has AC 11 and 20 hit points. While the box exists, the bearer can clap their hands to unwrap it as a bonus action, rolling on the Mystery Box table of the Boxu Boxu no Mi. Effects last 1 minute, then the box is destroyed. Effects use the bearer's Devil Fruit save DC and attack modifier.</p>";
  const storage = "<p><strong>Bottomless Sack.</strong> The bearer can use the Box Storage feature of the Boxu Boxu no Mi through the sack, storing up to three objects no larger than a 5-foot cube inside it. As an action, the bearer can release one stored object.</p>";
  const sealed = "<p><strong>Sealed Fruit.</strong> If the sack is destroyed or its bearer dies, the Boxu Boxu no Mi reconstitutes and tumbles out of the sack, still wrapped like a present.</p>";
  const table = text ? `<hr><p><em>The Mystery Box table (Boxu Boxu no Mi):</em></p>${text}` : "";
  for (const a of acts) a.flags = { ...(a.flags ?? {}), [MODULE]: { desc: a._id.includes("store") || a._id.includes("release") ? storage : present + table } };
  const [P, CL, E, ST, RL] = acts.map(a => a._id);
  return {
    name: "Sack of Mystery Presents", type: "equipment", img: "icons/containers/bags/sack-twisted-leather-red.webp",
    system: {
      type: { value: "trinket", baseItem: "" }, rarity: "uncommon", identified: true, equipped: true, identifier: "dfa-sack-of-mystery-presents",
      description: { value: `<p><em>Wondrous item, uncommon (Boxu Boxu no Mi sealed)</em></p><p>A giant red sack, patched and frost-stiff, cinched with a braided rope. A Boxu Boxu no Mi is sealed inside, and the sack is always heavy with gift-wrapped boxes that rattle, growl, and sometimes giggle.</p>${present}${storage}${sealed}${table}`, chat: "" },
      activities: Object.fromEntries(acts.map(a => [a._id, a]))
    },
    flags: { [MODULE]: { mysteryItem: true, post: { [P]: "placeBox", [CL]: "clapBox", [E]: "endBox", [ST]: "storeObject", [RL]: "releaseObject" }, pre: { [CL]: "requireBox", [E]: "requireBox" } } }
  };
}
