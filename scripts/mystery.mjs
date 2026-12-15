/*
 * Mystery Box: the Boxu Boxu no Mi (Box) ability as an item anyone can carry.
 * Place Mystery Box (a box tile within 5 ft, 1 minute), Clap (bonus action: d10 on the Mystery Box table, centred on the
 * box; its effects last 1 minute, then the box is destroyed), End Mystery Box (bonus action).
 * DCs and modifiers are the holder's Devil Fruit DC / attack modifier (@devilfruit.*), which every actor has.
 */
import { MODULE, C, eff, notify, gm, esc, chat, dfDC, dfAttack, isResponsibleGM, registerOp, tokenOf, distance, pickPoint } from "./common.mjs";

const BOX_IMG = "icons/containers/boxes/box-gift-green.webp";
const flagOf = (e, k) => e?.flags?.[MODULE]?.[k];
const boxEffect = actor => actor?.effects.find(e => flagOf(e, "mysteryBox") && !e.disabled) ?? null;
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
});
registerOp("mboxCreateItems", async (actorUuid, items) => {
  const a = await fromUuid(actorUuid);
  return a ? (await a.createEmbeddedDocuments("Item", items)).map(i => i.uuid) : [];
});

/** Box centre on the canvas (from its tile). */
async function boxCenter(effect) {
  const tile = await fromUuid(flagOf(effect, "mysteryBox").tile ?? "");
  return tile ? { x: tile.x + tile.width / 2, y: tile.y + tile.height / 2, tile } : null;
}
const tokensNear = (pt, feet) => canvas.tokens.placeables.filter(t => t.actor && !t.document.hidden && distance(pt, t) <= feet);

/* ---------------- Place / End ---------------- */

export async function placeBox(actor, item) {
  const self = tokenOf(actor);
  if (!self) return notify("Place your token on the scene first.", "warn");
  const p = await pickPoint("Click a spot on the ground within 5 ft for the Mystery Box");
  if (!p) return;
  if (distance(self, p) > 5) return notify("The box has to be within 5 feet of you.", "warn");
  const old = boxEffect(actor);
  if (old) await old.delete();
  const g = canvas.grid.size;
  const [tileId] = await gm("createTiles", canvas.scene.id, [{
    texture: { src: BOX_IMG }, x: p.x - g / 2, y: p.y - g / 2, width: g, height: g, elevation: 0,
    flags: { [MODULE]: { mysteryTile: actor.uuid } }
  }]);
  await actor.createEmbeddedDocuments("ActiveEffect", [eff({
    name: "Mystery Box", img: BOX_IMG, ...minute(), origin: item.uuid,
    flags: { mysteryBox: { tile: `${canvas.scene.uuid}.Tile.${tileId}`, triggered: false, kinds: [], created: {} } },
    desc: "<p>A Mystery Box sits on the ground. Clap (bonus action) to trigger a random effect, or end it as a bonus action.</p>"
  })]);
  await chat(actor, "Mystery Box", `<p>${esc(actor.name)} sets down a Mystery Box.</p>`);
}

export async function endBox(actor) {
  const e = boxEffect(actor);
  if (!e) return notify("You have no Mystery Box out.", "warn");
  await e.delete();
}

/* ---------------- Clap: the d10 table ---------------- */

export async function clapBox(actor, item) {
  const e = boxEffect(actor);
  if (!e) return notify("You have no Mystery Box out.", "warn");
  if (flagOf(e, "mysteryBox").triggered) return notify("This box has already been triggered.", "warn");
  const center = await boxCenter(e);
  if (!center) return notify("The Mystery Box tile is gone.", "warn");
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

  const created = { tile: flagOf(e, "mysteryBox").tile, tokens: [], actors: [], items: [], ammo: [], effects: [] };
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
  requireBox(actor) { if (boxEffect(actor)) return true; notify("Place a Mystery Box first.", "warn"); return false; }
};
export const HANDLERS = { placeBox, clapBox, endBox: a => endBox(a) };

export function registerMysteryHooks() {
  // Box gone (ended, timed out or destroyed): remove the box tile and everything it made.
  Hooks.on("deleteActiveEffect", (effect, options) => {
    const f = flagOf(effect, "mysteryBox");
    if (!isResponsibleGM() || !f || options?.dfaKeepBox) return;
    gm("mboxCleanup", { ...(f.created ?? {}), tile: f.tile }).catch(err => console.error(MODULE, err));
  });
  // Foundry 14 suppresses timed-out effects instead of deleting them.
  Hooks.on("updateActiveEffect", (effect, changes) => {
    if (isResponsibleGM() && changes?.duration?.expired === true && flagOf(effect, "mysteryBox")) effect.delete().catch(() => null);
  });
  // Start of the box owner's turn: cookies and Healing Word.
  Hooks.on("updateCombat", (combat, changed) => {
    if (!isResponsibleGM() || !combat.started || !(("turn" in changed) || ("round" in changed))) return;
    const actor = combat.combatant?.actor;
    const e = boxEffect(actor);
    const kinds = flagOf(e, "mysteryBox")?.kinds ?? [];
    if (!kinds.length) return;
    (async () => {
      const center = await boxCenter(e);
      if (kinds.includes("cookies")) await addCookies(actor);
      if (kinds.includes("heal") && center) await healingWord(actor, center);
    })().catch(err => console.error(MODULE, err));
  });
  // The box tile deleted by hand: the box is destroyed.
  Hooks.on("deleteTile", tile => {
    const owner = flagOf(tile, "mysteryTile");
    if (!isResponsibleGM() || !owner) return;
    fromUuid(owner).then(a => { const e = boxEffect(a?.actor ?? a); if (e && flagOf(e, "mysteryBox").tile === tile.uuid) e.delete(); }).catch(() => null);
  });
}

/** The carried item. `text` is the Mystery Box section copied from the installed Boxu Boxu fruit, when found. */
export function mysteryBoxItem(A, text) {
  const acts = [
    A("mboxplace", "utility", "Place Mystery Box", { range: 5, img: BOX_IMG, sort: 1 }),
    A("mboxclap", "utility", "Clap: Trigger the Mystery Box", { act: "bonus", img: "icons/magic/control/buff-luck-fortune-rainbow.webp", sort: 2 }),
    A("mboxend", "utility", "End Mystery Box", { act: "bonus", img: "icons/magic/control/silhouette-hold-change-blue.webp", sort: 3 })
  ];
  const desc = text || "<p><strong>Mystery Box.</strong> Place a box within 5 feet that stays a Mystery Box for 1 minute. As a bonus action, clap to roll a d10 on the Mystery Box table and trigger an effect centred on the box (Boxu Boxu no Mi).</p>";
  for (const a of acts) a.flags = { ...(a.flags ?? {}), [MODULE]: { desc } };
  const id = a => acts.find(x => x.name.startsWith(a))._id;
  return {
    name: "Mystery Box [Automated]", type: "equipment", img: BOX_IMG,
    system: {
      type: { value: "trinket", baseItem: "" }, rarity: "rare", identified: true, equipped: true, identifier: "dfa-mystery-box",
      description: { value: `${desc}<p><em>From the Boxu Boxu no Mi (Box). Uses the holder's Devil Fruit DC and modifier.</em></p>`, chat: "" },
      activities: Object.fromEntries(acts.map(a => [a._id, a]))
    },
    flags: { [MODULE]: { mysteryItem: true, post: { [id("Place")]: "placeBox", [id("Clap")]: "clapBox", [id("End")]: "endBox" }, pre: { [id("Clap")]: "requireBox", [id("End")]: "requireBox" } } }
  };
}
