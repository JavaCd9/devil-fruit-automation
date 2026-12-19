# Devil Fruit Automation (D&DF Expanded)

Foundry **v13** / dnd5e 5.x automation for eleven fruits (plus the Sack of Mystery Presents) from **Dungeons & Devilfruits Expanded**, built on MidiQOL, DAE and socketlib.

> **This is the Foundry 13 build** (branch `v13`, releases tagged `-v13`). For Foundry 14 / dnd5e 6.1 use the `main` branch.
> Foundry 13 manifest URL: `https://raw.githubusercontent.com/JavaCd9/devil-fruit-automation/v13/module.json`
Fruit text and stat blocks are copied at load time from your installed D&DF modules; this module only adds activities, effects and scripts.

## Install / use
1. The folder lives in `FoundryVTT/Data/modules/devil-fruit-automation`. Enable **Devil Fruit Automation (D&DF Expanded)** in your world
   (MidiQOL, DAE, socketlib and both D&DF modules must be on).
2. The first time the GM loads the world, two world compendiums are built (takes ~15 s):
   **Devil Fruits — Automated** (6 items, names end in `[Automated]`) and **Devil Fruits — Forms** (the beast stat blocks).
   Rebuild any time: *Settings → Devil Fruit Automation → Rebuild compendiums now*.
3. Drag the `[Automated]` fruit onto a character (delete the old copy). Everything is an activity on that one item.
   After a module update, `game.devilFruits.refreshActorFruits(actor)` swaps an actor's copy for the new one and keeps spent charges.

### On the character sheet
Players don't need to open the fruit item:
- **Features tab**: a **Devil Fruit: <fruit>** section lists the fruit (with its charges) and one entry per ability
  (Beast Form, Hybrid Form, Petrifying Gaze, Love Beam, Gear 2nd, Tree Surge…). Clicking an entry uses the fruit's own
  ability, with the same charges, targeting, Midi workflow and animations. Each entry shows the fruit charges or the
  ability's own uses; editing that number on the sheet changes the fruit's. GM-only tools stay on the fruit item.
  Awakening abilities (Awakened Form, Gear Fifth, Forest Frenzy and Root Lash, Love Arrow Storm) only appear here once the
  fruit is awakened.
- **Spells tab**: fruit spells are listed under **Additional Spells** with the Devil Fruit DC/attack, paying fruit charges
  (upcasting spends more). An awakening spell (Smoke's Explosive Plume) is listed only once the fruit is awakened. Spells
  above your highest Devil Fruit spell level (the Logia scale for Logia fruits) stay hidden until you level up, and can't be
  cast from the fruit either. While Copy Curse is active, only the copied fruit's spells are listed, not Kopi Kopi's own.

The entries are created, updated and removed automatically when a fruit is added, changed or deleted, and they come
along into Beast Form and Gear 4th/5th. Turn it off with *Settings → Devil Fruit Automation → Fruit abilities on the
Features and Spells tabs* (which removes the entries and hides the spells again).

Numbers: `@devilfruit.dc` = 10 + ½ Willpower (↑), `@devilfruit.attack` = 2 + ½ Willpower. Paramecia charges = level (min 2),
highest fruit spell level = ½ level (↑). Logia (Smoke) uses the Logia table: charges 2/2/3/3/4/4/5 at levels 1–7, then
level − 2 (18 at 20th), highest spell level one higher (2nd at 1st, 9th from 15th); NPCs use the NPC charge table. Willpower comes from the One Piece Supplement (level + its Willpower bonus flag),
so a level 5 character with +3 Willpower bonus has Willpower 8 and DC 14. Fruit saves, fruit-cast spells and beast/hybrid
abilities all use that DC.

Saves, damage and effects are rolled and applied by MidiQOL, so its workflow settings decide how automatic it is. For
hands-off play turn on save checking, auto damage and auto-apply item effects (including the separate GM settings).

### Zoan scaling
Setting *Zoan scaling rules* picks the table (default **Encyclopedia**, Chapter 6 "Zoan Rules"):

| | Encyclopedia (default) | D&DF module text |
|---|---|---|
| Beast HP | 8 × level | 6 / 7 / 8 × level for Uncommon–Rare / Very Rare / Legendary–Infernal |
| Attack die (mixed types) | 1d10 (1d6) | d8 (d4) / d10 (d6) / d12 (d6) |
| Zoan Evolution | no effect (no rarity tiers) | each one steps the rarity up |
| Healing / temp HP features | 1d12 + 2 × level | unchanged |
| Your ASIs | added to the beast's same scores (max 30), also for Hybrid boosts | — |
| Proficiency at 5th | +3 | +2 |

Both: attack dice 1/2/3/4 at levels 1/6/11/16; beast CR and proficiency bonus follow the level table (1/8 … 25);
beast ability DCs use your Devil Fruit DC; Hybrid options 2/3/4/5/6 at 1/5/10/15/20, +1 per **Greater Hybrid** (stacks: add the advancement once per pick, or name one "Greater Hybrid (x2)"), +2 for **Greater Beast Evolution** (once). Drag them from the D&DF compendium; they appear in the Devil Fruit section of the Features tab and the Hybrid Form dialog lists where each option comes from.
**Human Form: Zoan Ability Boost (once)** applies the one-time Human Form increase (half the modifier of the beast's
highest score, rounded up, max 20) to the actor's base score. In True Awakened Form, the first three drops to 0 HP post a
"fight off the beast" reminder for the DM.

**NPCs** (CR-scaled) use the NPC table either way: HP 12 × CR, 1d12 (1d8), attack dice 1–6 by CR bracket, beast CR /
proficiency 5/+3, 10/+4, 15/+5, 20/+6, 25/+8, 30/+9, beast ability DC 8 + proficiency + 4, and every Hybrid Form option.

### NPC scaling
Each fruit holder scales from the first of these it has:
1. **GM-set level**: `game.devilFruits.setLevel(actor, 12)` (`0` clears it). Uses the player rules with Willpower = that level.
2. **Character level** (player characters).
3. **NPC class levels** (class items on an NPC sheet): player rules, Willpower = class levels.
4. **NPC challenge rating**: the book's CR tables (DC/attack from ½ CR, charges 5–40 by CR, awakened at CR 16+).

An NPC with none of these counts as level 1 and the GM gets a warning the first time it uses the fruit.
`game.devilFruits.scalingReport()` whispers the GM a table of every fruit holder: level, what it scales by, DC and charges.
While transformed (Beast Form, Gear 4th/5th) the numbers still come from the original actor, not the beast stat block's CR.

## Animations
Needs **Sequencer** plus **JB2A** (free or Patreon). Everything is skipped quietly if either is missing; each player can
switch it off under *Settings → Devil Fruit Automation → Animations*.

| Ability | Animation |
|---|---|
| Beast / Gear 4th / Gear 5th / revert | smoke puff |
| Hybrid Form | smoke puff in and out · Awakened: golden burst + aura while it lasts |
| Rubber Punch | stretch line + fist impact · Gear Second: flame aura while active · Gear Third: line + ground crack on hits · Elastic Defense: shield + line back to the attacker |
| Tree Surge / Forest Frenzy | entangle burst and the tree **grows in** (the grow-in needs neither module) · Fell Tree: leaves + thrown trunk · Tree Walk: misty step out and in · Root Lash: entangle on each victim |
| Petrifying Gaze | gaze strand, ground crack on a failed save · Love Beam: cone + hearts on the charmed · Arrow Storm: arrows + hearts · permanent stone: ground crack |
| Smoke | Elemental Form in/out: smoke puff · Smoke Prison: smoke puff on each restrained creature |
| Fruit spells | Entangle / Wall of Pines: roots on targets · Barkskin · Ironwood: shield · Heat Metal: flames · charm spells: strand + hearts |

Trees are three top-down canopy images (`assets/tree-*.svg`), picked at random with random rotation and size.

**Automated Animations**: the scripted abilities above have AA switched off on their activities, so nothing plays twice.
Turn AA on for any of them in AA's menu on the item and AA takes over that activity's animation. Follow-up effects such
as hearts, stone and tree growth still come from this module. Fruit spells use AA when AA's global menu has an entry for
the spell, and this module's fallback otherwise.

**Awakening** abilities check for an Awakening advancement on the actor (Paramecia / True / Cursed Zoan Awakening), CR 16+ NPCs,
or the GM-only **Toggle Awakening (GM)** activity on the fruit. Until then the awakening abilities are hidden from the Features
and Spells tabs; they appear by themselves when any of these unlocks them, and hide again if it's removed. They are still
listed on the fruit item itself, where using one is blocked with a warning.

Only the **Expanded Handbook** versions are built: Ankylosaurus (EHB), Nika (EHB), plus Lumberjack, Love and Smoke (one version
each), and Kopi Kopi (Copycat), whose text ships with this module because no D&DF pack has it. The Ankylosaurus form is the expanded stat block (Tail + Ankylopogo). `refreshActorFruits` swaps an older
non-EHB automated Ankylosaurus for the EHB one; an older Mythical Zoan Nika has no EHB equivalent and is left alone with a warning.
Images exported from The Forge are pointed at the same files in your local install.

### Hybrid Form options (enforced)
The dialog only offers what the stat block has: **Speed and Senses** (if any speed beats yours or it has senses; its swim speed
is opt-in), **Defenses and Vulnerabilities** (if it has any; never condition immunities), each **innate feature**, and each
**natural weapon / special action** (never Multiattack or Spellcasting). Players must pick exactly their option count
(level table + Greater Hybrid + Greater Beast Evolution + Awakening); only when the stat block runs out do the rest become +2 to STR/DEX/CON.
Transform stays disabled until the choice is legal. NPCs always get Speed and Senses and Defenses and pick exactly one
Feature and one Action, plus one more Feature or Action per extra option from advancements or Awakening. Actions use your own ability modifiers and DC; natural attacks become proficient unarmed attacks.

## What each fruit does
| Fruit | Automated |
|---|---|
| **Ankylosaurus (EHB)** | **Beast Form** (PB/dawn): real dnd5e transformation into the stat block, HP = 7×/8× level, attack dice 1–4 × d10/d12 by level, beast DCs = your DF DC, keeps INT/WIS/CHA, class, feats, merges saves/skills, size never shrinks, lasts ½ level hours. Reverts at 0 HP (excess damage carries over), when unconscious, on timeout, or via **Revert**. **Ankylopogo**: click where you land (within your walking speed); the token leaps there and every creature in the spaces you land in is targeted for the DEX save (DF DC, beast dice, no damage on a success). **Tail**: a failed STR save knocks the target prone (the standard Prone condition, cleared when it stands up). **Hybrid Form** (PB/dawn): dialog for size + 2–6 options (speeds & senses, defenses, a feature, an action scaled like the beast), unused options → +2 STR/DEX/CON, STR/DEX/CON boosted by beast mods (cap 30), lasts level minutes, ends when incapacitated/unconscious. **Awakened Form**: True (1 min, +50 HP, +level weapon damage, regen level/turn, extend with exhaustion, 1/long rest) or Cursed (permanent, +75 HP, +½ level damage, +2 options, size +1, two mental scores → 8, disadvantage on Persuasion, Beast/Hybrid locked). |
| **Nika (EHB, rubber)** | Rubber Body immunities (lightning, non-magical bludgeoning) and 30 ft reach: every melee attack (unarmed strikes, clubs, reach weapons) can hit up to 30 ft away, enforced by MidiQOL's range check. **Rubber Punch** (30 ft, 1d6/2d6/3d6). **Elastic Defense** reaction prompts when you take ranged attack damage; attacker DEX save or takes half the attack's damage. **Gear 2nd** (5): speed ×3, +1d6 fire on unarmed strikes, exhaustion when it ends. **Gear 3rd** (5): 60×10 ft line attack, +6d6, hits pushed to the line's end and knocked prone (standard Prone condition), misses shoved aside, then half speed/damage for 1 min. **Gear 4th** (11): choose Boundman/Tankman/Snakeman (Beast Form rules); first use removes the Gear 2nd/3rd downsides. **Gear 5th** (awakened, 1/day): Nika form, 1 min by default (setting), extendable with exhaustion. |
| **Lumberjack** | **Tree-Felling Strike** offered once per turn on an axe hit (+1d8 slashing, ignores non-magical resistance). **Tree Surge** (1): click to grow a tree tile within 30 ft. **Fell Tree** (bonus): 15 ft line, 2d8, removes your nearest tree. **Tree Walk** (bonus): click to emerge within 30 ft. Spells via charges with upcasting: Entangle 1, Barkskin 2, Heat Metal 2, Ironwood 3, Wall of Pines 5. **Forest Frenzy** (awakened, 1/day): place up to 10 trees within 60 ft, free Tree Surge for 1 min, **Root Lash** makes creatures within 5 ft of your trees DEX save (2d8 + restrained). Frenzy trees vanish when it ends. |
| **Love** | **Petrifying Gaze**: WIS save → Flesh to Stone tracker starting at 1 failure (CON save each turn end, 3 ✗ petrified / 3 ✓ ends); saving makes the target immune 24 h; charm-immune creatures are skipped. **Gaze on a Love-Struck target** as a bonus action. **End Petrification** on targets (or everyone you petrified). **Love Beam** (3): 30 ft cone, WIS save → charmed 1 min, saves again when damaged or ending a turn without line of sight to you, immunity 24 h on a save. Spells: Charm Person 1 (upcast), Enthrall 2, Hold Person 2, Compulsion 4, Dominate Person 5. **Love Arrow Storm** (awakened, 1/day): everyone within 60 ft DEX save → charmed, WIS save each turn end, 3 ✗ = permanent stone. |
| **Kopi Kopi (Copycat)** | **Copy Curse** (action): target one creature within 5 ft that has a devil fruit (pick which if it has several). For 1 minute you get a copy of its base fruit (no surges, never awakened), scaled to you and paying your Kopi Kopi charges (one pool). Copy Curse and Dispel stay usable; the Copycat Technique spells are blocked while a copy is active. **Dispel Copied Fruit** (bonus action) ends it early; deleting the timer or the copy also ends it. **Double Trouble** (awakened): two copies at once, the oldest is replaced by a third. Spells: Enhance Ability 1, Mirror Image 2, Bestow Curse 3, Polymorph 4, Skill Empowerment 5, True Polymorph 6. |
| **Moku Moku (Smoke)** | **Logia Immunity**: immune to nonmagical bludgeoning, piercing and slashing; your fruit spells and abilities ignore damage resistances (applied by MidiQOL). **Smoke Strike**: melee weapon attacks reach 30 ft; Mage Hand at will. **Elemental Form (Gaseous)** (PB/long rest, ½ level minutes): fly = walk speed with hover, melee range +10 ft (40 ft with Smoke Strike), advantage on DEX saves and Stealth, ranged weapon attacks against you at disadvantage, immune to grapples and restraints, fruit spells cost 1 charge less and treat immunities as resistance (half damage). It ends automatically when you're incapacitated, stunned, paralyzed, petrified, unconscious or at 0 HP; **End Elemental Form** ends it by hand. **Smoke Screen**: Fog Cloud at 1st level for 0 charges, +1 charge per level above 1st. **Smoke Prison** (action): targets every creature inside your smoke, fog or cloud spell areas (or only your targets among them); STR save vs DF DC or restrained until that smoke disappears. Escape: `game.devilFruits.escape()` with the token selected rolls Strength (Athletics) against the DC. Spells: Misty Step 2, Gaseous Form 3, Stinking Cloud 3, Cloudkill 5, Investiture of Wind 6, Wind Walk 6. **Explosive Plume** (awakened, 1/day): Incendiary Cloud, no charges. |
| **Raki Raki (Luck)** | **Luck Control**: Guidance at will. **Roll a Luck Die** (bonus, 3): a d20 kept for 1 hour (one at a time). **Luck Die: Replace the Next Roll** (once per turn in combat): pick yourself or a creature you can see; its next attack roll, saving throw or ability check uses that number. **Luck Thief** (1, touch): WIS save; on a fail, for 1d4 rounds, once per round **Jinx** gives the victim disadvantage on its next roll and **Stolen Luck** gives you advantage on yours; the victim repeats the save at the end of each of its turns (MidiQOL), and your side ends when the last victim is free. Spells: Bane 1 (upcast), Bless 1 (upcast), Fortune's Favor 2, Bestow Curse 3, Circle of Power 5, Deadly Misfortune (Contagion) 5. **Wheel of Fortune** (awakened, 1/day): you and up to four allies within 30 ft get a **Fortune Die** feature for 1 minute, rerolled at the start of each of their turns, usable once on a creature within 30 ft of you. It ends early if you drop to 0 HP. |
| **Yomi Yomi (Resurrection)** | **Rebirth**: when you die (three failed death saves, the Dead condition, or an NPC at 0 HP) a 1-minute timer starts; when it runs out you return with half your max HP, and poisons, diseases, conditions and exhaustion are purged. **Rebirth: Return Now** finishes it by hand (for when no time is being tracked); delete the timer if the body was destroyed. **Spectral Form** (bonus, 10 min): attacks against you at disadvantage, immune to non-magical bludgeoning/piercing/slashing, fly speed equal to your walk speed; your own attacks and spells are blocked. **Return to Your Body** (bonus) ends it. **Gift of the Underworld**: Chill Touch at will, +1d8 cold on melee weapon attacks. Spells: Ice Slash (Ice Knife) 1 (upcast), Hunger of Hadar 3, Fear 3, Underworld Barrage (Ice Storm) 4, Soul Parade (Cone of Cold) 5, Greater Restoration (self) 5. **Underworld Release** (awakened, 1/day, 1 min): at the start of each of your turns, pick dead creatures within 30 ft (allies pre-ticked) and they return at 1 HP; ends if you drop to 0 HP. |
| **Hira Hira (Flag)** | **Flag Human** (1, 1 min): advantage on DEX saves and Acrobatics; **Revert** (bonus) ends it. **Fluttering Attack** (bonus, 1 min): choose a melee weapon or your unarmed strikes; it reaches 15 ft (MidiQOL range check). **Fluttering Object**: card only. Spells: Earth Ripple (Earth Tremor) 1 (upcast), Wind Ripple (Gust of Wind) 2, Levitate 2, Flutter Dance (Kinetic Jaunt) 2, Rippling Release (Conjure Barrage) 3. **Billowing Tempest** (awakened, 1/day, 1 min): you and up to four creatures within 30 ft get Investiture of Wind (60 ft fly, ranged weapon attacks against you at disadvantage) plus Flag Human; you get **Wind Blast** (15 ft cube within 60 ft, CON save, 2d10 bludgeoning, half on a success). |
| **Yuki Yuki (Snow)** | **Logia Immunity**: immune to cold and nonmagical bludgeoning/piercing/slashing; your fruit spells and abilities ignore damage resistances. **Elemental Form (Solid)** (PB/long rest, ½ level minutes): +4 AC, advantage on STR checks and saves, melee attacks are magical and deal +½ level damage, fruit spells cost 1 charge less; **Shatter and Reform** (bonus, once per turn): click a spot within 30 ft. Ends when you're incapacitated or at 0 HP. **Crippling Frost**: Frostbite at will; a creature that takes cold damage from your fruit spells has its speed cut by 10 ft until your next turn. **Snow Storm** (1): place a 30 ft radius cloud within 60 ft for 10 minutes; other creatures starting their turn beneath one take 1d6 cold (the chat reminds you to push them 5 ft); **Dismiss** (bonus). **Snow Tunnels**: click another snow-covered spot to travel there. Inside a Snow Storm it just works; anywhere else (a snowy map, ice) it first asks you to confirm you are standing on snow. **Snow Demon** (3, 1 min): Large (token grows to 2×2), 80 temporary HP, **Bite** 4d6 piercing + 4d6 cold that grapples on a failed CON save; ends when the temporary HP are gone or on **Revert** (bonus). Spells: Armor of Agathys 1, Snilloc's Snowball Swarm 2, Elemental Weapon 3, Ice Storm 4, Cone of Cold 5, Investiture of Ice 6, Wall of Ice 6 (Logia upcasting). **Ten-Layer Igloo** (awakened, 1/day): Prismatic Wall. |
| **Hoya Hoya (Genie Lamp)** | **Genie Manifestation** (1/dawn, concentration up to 12 hours): click a space within 30 ft and a Djinni (dnd5e Monster Manual) appears, without Innate Spellcasting and Elemental Demise, with your hit points; it's friendly and owned by your players. It returns into you when your concentration ends, at 0 HP, or with **Dismiss**. **Genie Abilities**: the genie casts Thunderwave 1 (upcast for 1 more charge per level), Detect Evil and Good 1, Gust of Wind 2, Invisibility 2, Gaseous Form 3, Wind Wall 3, Major Image 3 and Creation 5. Use them from the fruit (or the Spells tab) or from the genie's own sheet: the genie casts and concentrates, your fruit charges pay, with your Devil Fruit DC and attack bonus. They're blocked while no genie is out or without enough charges, and aren't capped by your Devil Fruit spell level. **Genie Unleashed** (awakened, 1/day): the genie's HP double, it becomes Huge and adds your proficiency bonus to its damage; **Frightening Aura**: 20 ft WIS save or frightened until the end of the creature's next turn. A leftover genie effect (its genie deleted by hand) is cleared on the next summon. |

### Sack of Mystery Presents (Boxu Boxu no Mi sealed)
**Sack of Mystery Presents** (wondrous item, uncommon) in "Devil Fruits — Automated". **Mystery Present** (2/day,
action): click an unoccupied point within 30 ft; a gift-box token (AC 11, 20 HP) lands there. **Clap: Unwrap the
Present** (bonus action) rolls the Boxu Boxu Mystery Box d10 table centred on the box (1 rolls twice, rerolling 1s):
magic cookies each turn (goodberry, 1 HP), a Wooden Dire Wolf construct (neutral; it attacks the closest creature), an
Animated Box fighting for you, CON save within 10 ft or turned into a box (incapacitated), an identified Wand of Magic
Missiles, bludgeoning vulnerability within 30 ft, five +3 ammunition, Healing Word on the closest creature each turn, or a
d100 Wild Magic Surge (looked up in a world roll table named "Wild Magic Surge" if you have one). Effects last 1 minute
from the clap, then the box is destroyed and everything it made is removed (the ammunition just loses its +3). Breaking
the box (0 HP), deleting its token or **Remove Present** ends it early; hurling a new present destroys the old one.
**Bottomless Sack: Store / Release Object** (action) moves an inventory item into the sack (up to three) and back.
**Sealed Fruit**: when the bearer dies (third failed death save, the dead condition, or an NPC at 0 HP), the stored
objects spill back into the inventory and the Boxu Boxu no Mi appears in the Items sidebar, linked from chat. DCs and
modifiers use the bearer's Devil Fruit DC and modifier.

### Cauldron of Plentiful Resources
With **Cauldron of Plentiful Resources** (`chris-premades`) active, each fruit spell uses CPR's automated copy of the same
spell when CPR has one (its 2014 spells first, then 2024 for the few CPR only has there, such as Guidance and Bane). The spell
still costs fruit charges and uses your Devil Fruit DC. Spells CPR doesn't have keep the plain version. Turning CPR on or off
rebuilds the compendiums on the next load; then run `game.devilFruits.refreshActorFruits(actor)` for actors who already hold a fruit.
CPR's spells come without description text, so a fruit spell on a sheet with no description gets the text of the
same-named spell from your world items, Yaisoula's Book of Spells, the dnd5e spell compendiums or any other spell compendium
you have installed (filled in when it is added and whenever the world loads).

## Pirate NPCs (by CoolG)
The build also makes a world compendium **D&DF NPCs (Automated)** with four pirate stat blocks (plus the Elbaf Snow Giant below): **Tinkerer [Rookie]**,
**Pirate Elite [Officer]**, **Pirate Tank [Rookie]** and **Pirate Medic [Rookie]**. Drag them into the Actors tab.

Attack bonuses, damage, saves, skills, spell DC and AC come from the creature's own scores, proficiency bonus (from CR) and
equipped items. Change a score or swap a weapon and everything follows. The special features are matched by their
identifier (`dfa-npc-…`), so they also work when dragged onto another creature.

| Feature | What happens |
|---|---|
| **Tinker** (1/short rest) | Choose one of its 1st/2nd-level spells; a *Trinket* item appears. Using the trinket casts the spell without a slot and uses it up. |
| **Gadget Barrage** | Target creatures within 30 ft. Each trinket deals 1d6 + INT mod of its spell's damage type, shared out between the targets; all trinkets are used up. |
| **Arcane Overcharge** (1/short rest) | MidiQOL offers +2d6 on spell attack damage; Gadget Barrage asks before rolling. |
| **Pirate Raid** | Advantage on melee attacks while a conscious ally (same token disposition) is within 5 ft of the target. |
| **Dirty Fighting** (bonus) | Shove or Disarm: STR or DEX save vs 8 + STR + prof. Shove knocks prone or pushes 5 ft (not into an occupied space); Disarm unequips the target's weapon. |
| **Suave Defense** | + CHA mod to AC; switches off in medium/heavy armor or with a shield. |
| **Variant: Devil Fruit User** | Drop a devil fruit on it and its CR goes up by 2 (back down when the fruit is removed). |
| **Reckless Courage** | Advantage on its melee attacks; attacks against it have advantage until the start of its next turn. |
| **Gritty Resilience** | Damage of 10 or less from one source is reduced by 2 (MidiQOL and sheet damage). |
| **Brute** | One extra die of the weapon's own damage on melee weapon attacks. |
| **Battlefield Medic** (bonus, 3/day) | One 2d8 roll heals every ally within 30 ft. |

### Elbaf Snow Giant (CR 10)
Also in **D&DF NPCs (Automated)**: a Gargantuan giant carrying the automated **Yuki Yuki no Mi** (15 charges, DC 15, +7)
and its **Sack of Mystery Presents**. It needs D&DF Expanded installed (the fruit and sack come from it).

| Feature | What happens |
|---|---|
| **Spear** / **Bite** | Spear +12, 3d6 + 8, reach 15 ft. Bite (+12, 4d6 + 8 piercing + 4d6 cold, DC 15 CON or grappled) only works in Snow Demon form, and the Spear is blocked there. Each has a *Predictive Strike* (reaction) and a legendary version. |
| **Shield Bash** | +12, 2d6 + 8 bludgeoning; on a hit, DC 16 STR save or prone. |
| **Snow Demon (Phase 2)** | The first time it drops to 95 HP or fewer, the GM is asked; yes spends 3 charges and starts Snow Demon: it shrinks to Large (2×2 token) with 80 temp HP, and returns to Gargantuan when they're gone. |
| **Santa's Sack** | Mystery Present has no daily limit; up to 4 unopened presents (named Mystery Present 1–4). Target a present before *Unwrap* to pick it. Legendary *Present Toss* and *Unwrap*. |
| **Soul Ravage** (Recharge 6) | Use after a melee hit: DC 15 CON. On a failure the target's fruit forms, fruit effects and concentration end, and its fruit can't be used until the end of its next turn. Non-fruit users are unaffected. |
| **Roar of the Monarch** (1/day) | 45 ft cone, DC 15 CON or deafened and frightened for 1 minute (save at the end of each turn). |
| **Lord's Demand** (3/day) | DC 15 WIS within 60 ft; the effect reminds the target to follow the command. |
| **Command the Battlefield** (Recharge 5–6) | Hostile creatures within 120 ft get disadvantage on DEX saves for 1 minute. Difficult terrain and half cover are left to the table. |
| **Legendary actions** (3) | Spear/Bite, Present Toss, Unwrap, Snow Tunnel, Blizzard (Snow Storm, 2 actions, 1 charge); dnd5e spends the legendary actions. |

Left to the table: Haki Knowledge, Legendary Resistance (tracked on the sheet), Sea Weakness, Multiattack, and moving a
grappled creature through Snow Tunnel.
| **Extra Bandage** | Anyone the Medic heals (Battlefield Medic or a healing spell) gets 1d6 temporary HP. |

Gear: Saber (1d8 slashing, finesse), Pistol (1d10 piercing, 30/90), Greatclub; Thick Shirt (light armor 11 + DEX),
Light Bulletproof Shirt (light armor 12 + DEX). The Tinkerer's Catapult and Tasha's Caustic Brew (from Yaisoula's Book of
Spells, which leaves them without damage) are given working saves: Catapult 3d8 bludgeoning, Caustic Brew 2d4 acid at the
start of each turn.

Where the printed blocks don't add up, the sheet shows the value worked out from the stats:
Tinkerer AC 13 (printed 14), spell DC 14 / +6 (printed 13 / +5), Arcana and Investigation +6, Perception +4;
Elite DEX/CON saves +6, Intimidation +4; Tank Intimidation +2; Medic Saber and Pistol +4 to hit (printed +8),
Intimidation +2. Edit a score or add a bonus on the sheet if you prefer the printed numbers.

## Left to the table
"Has felt attraction" for the gaze, advantage for averting eyes (use the roll dialog), the Gear 2nd extra attack, doubled
damage to objects, what charmed creatures do, and timber/wooden objects other than the module's trees. Smoke: Smoke Strike's
"on your turn" limit (the 30 ft reach is always on), counter-properties that block the Logia damage rules (such as rubber
against lightning), squeezing through cracks, moving through creatures (and the 1d8 force when ending a turn there), and
seastone or water ending Elemental Form. Luck: choosing a roll after seeing it (a replaced roll is armed beforehand), and
the "creature you can see" check. Resurrection: the body left behind by Spectral Form, the 1d10 force for ending inside an
object, re-attaching limbs. Flag: Fluttering Object, squeezing through 1-inch gaps, fall damage, and Wind Blast's 10 ft push.
Genie: commanding the genie in combat (run its token), and Genie Unleashed's aura each turn (use Frightening Aura). Snow: the 5 ft Snow Storm push, the snowy ground itself, the 1d8 force for ending inside snow or ice, and bringing a grappled
creature through Snow Tunnels. Sack: the 5-foot size limit on stored objects, the sack itself being destroyed, and resolving the Wild Magic Surge result.
Seastone is not automated for any fruit, including the NPC rule that NPCs add
their CON modifier to the seastone save.

## For other modules
`game.devilFruits.featureActivityIds(fruitItem, featureName)` returns the ids of an automated fruit's activities that belong
to one of its features (matched on the feature's bold label; Awakenings left out). D&DF Class Automation uses it so a
Devilforged's infused weapon gets the fruit's real automated actions for its chosen Fruit Effect, Substance Generation or
Green Blood feature. A Devilforged who summons the Hoya genie from an infused weapon pays its spells with Devil Fruit Infusion
Charges instead of fruit charges.

## Foundry 13 notes
Tested on Foundry 13.351, dnd5e 5.3.3, MidiQOL 13.0.74 and DAE 13.0.34.
- The module ends timed fruit effects itself when world time or combat rounds run out (Gear Second/Third, Elemental Form,
  Forest Frenzy, Root Lash, Love trackers, Zoan forms), so no Times Up module is needed. If Times Up is active (Cauldron of
  Plentiful Resources needs it), Rebirth still brings you back when Times Up removes its timer.
- The Logia rules ("your fruit damage ignores resistance", and "immunity counts as resistance" in Elemental Form) use
  MidiQOL's damage-trait options, so MidiQOL must be the one applying damage.
- Elemental Form turns the token's hover on directly, because DAE 13 can't set true/false movement values.
- Fruit spells use the holder's Devil Fruit DC and attack bonus. The module rewrites them on the fruit's cast activities
  whenever the holder's level, CR or fruit flags change.

## Note on the One Piece Supplement
Its Willpower roll-data wrapper drops the options dnd5e passes to `getRollData`, which makes `rollSavingThrow` / ability
checks throw. This module re-wraps `getRollData` at `setup` and restores the missing data, so saves work while both are enabled.
