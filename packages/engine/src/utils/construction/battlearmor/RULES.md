# Battle armor BV source rules

The native chassis technology controls missile burden and anti-Mek eligibility.
Mixed equipment on a Clan chassis retains Clan eligibility. The BLK loader uses
the shared conversion owner `isClanSourceChassis`, also used by BLK engine
decoding. It supplies an explicit chassis technology to the shared field builder;
other families retain their existing default parsing. Both loaded-unit and editor
BV paths use `canMakeBAAntiMekAttacks` and the same mount projection/calculator.

The canonical BA mapper uses its typed `clanChassis` fact for MIXED definitions,
so the same eligibility owner receives the native chassis on source and catalog
paths. An absent fact retains the existing fallback; pure definitions and saved
editor state retain their own technology. No eligibility result is cached or
inferred from equipment technology. BattleArmor.java:953-987,1360-1387 governs
the shared missile-burden, manipulator, weight and movement guards.

Pinned MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587`:

- `BLKFile.java:720-735` assigns Clan tech levels to mixed Clan-chassis sources.
- `BattleArmor.java:953-984` exempts Clan chassis from loaded missile burden,
  then applies the common manipulator, weight and movement eligibility guards.
- `BattleArmorBVCalculator.java:146-160` values eligible non-missile arm weapons
  again in the anti-Mek section; `BVCalculator.java:799-882` owns weapon valuation.
- `ISBAFiredrakeNeedler.java:61-72` supplies BV 2 and non-missile weapon flags.

The Gray Death Strike Suit (HarJel) has ordinary weapon BV 32 plus anti-Mek BV 2,
ammo BV 0.48 and speed factor 0.77: offensive BV 26.5496 per trooper. Defense is
28.2. The existing squad factors yield rounded totals 285, 383 and 493 for sizes
4, 5 and 6. The source's unimplemented HarJel note creates no additional BV rule.

## BLK equipment blocks

`battleArmorEquipmentBlock` in `sourceEquipment.ts` identifies shared Squad
or Point equipment, a numbered trooper and slotless gear. The BLK writers,
critical slot adapter and download comparison use that same interpretation.
The legacy text writer preserves the digits as typed. The validated writer
and download comparison use the trooper number. Native weapon BV and fallback
mass retain their own stricter input requirements.

MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587`, `BLKFile.java:1039-1059`
and `BattleArmor.java:274-276`.

The download reads its own file back before offering it. A weapon on another
trooper or a lost anti-personnel mount is a difference the player sees first.
The names Squad and Point count as the same shared block, and trooper labels
that the writer maps to one number count as the same trooper. Moving a slotless
item into the shared block is a change.

## Native weapon diagnostics

`classifyBAWeaponMount` in `battleArmorMounts.ts` is the one owner of BA weapon
mount classification (claw, trooper, support, infantry and the per-mount
anti-Mek half). The averaged-trooper `weapons` list and the native
`nativeWeapons` facts both read it. A native fact carries the full catalog BV,
the native `unitLocation` (`Squad` for IS, `Point` for Clan, `Trooper N`) and
those flags; it needs a location and a positive BV, so editor-built mounts
without `unitLocation` add no fact and no term.

`battleArmorNativeWeaponBV` in `battleArmorBV.ts` follows
`BattleArmorBVCalculator.java:133-160` (pin 48fcb2f64) per trooper: Weapons
(squad-located, not support, not a claw), Squad Support (non-infantry weapons at
the trooper or marked support, divided by the shooting strength for support) and
Anti-Mek (only when `canMakeBAAntiMekAttacks`; squad or own-trooper mounts). A
mount in several passes reports their sum, as Java merges `weapon.*` terms.
`bvTrace.ts` only formats the result as `weapon.<n>.<location>.<id>`, with
trooper 1's list at squad level and every trooper's under `trooper.N.`.

Scope limit: the parity comparator folds each location to a count plus a
descending value list, so these terms establish per-location value parity, not
MegaMek equipment numbers or internal names. `<n>` is MekStation's mount order.

## Native section diagnostics

`nativeMountPasses` in `battleArmorBV.ts` is the one owner of the per-mount pass
values of `BattleArmorBVCalculator.java:133-160`; the `weapon.*` terms (a mount's
passes summed) and the `section.*` terms (each pass summed over the mounts)
both read it. The Java probe records `section.<label>` as the offensive value
that pass adds (`scripts/java-reference/bv-terms.ts`), including 0, under the labels
`Weapons:`, `Squad Support:` and, only when `canMakeBAAntiMekAttacks`,
`Anti-Mek:` (`:154-160`). `bvTrace.ts` formats trooper 1's totals at squad level
and every trooper's under `trooper.N.`.

`projectBAMounts` reports `nativeWeaponsComplete`: false when a counted
(positive-BV) weapon mount has no native `unitLocation`. The totals would then
miss that mount, so no section term is traced; such units get no sections rather
than a wrong 0.

## Native equipment diagnostics

`BVCalculator.processOffensiveEquipment` (`BVCalculator.java:978-1039`) asks for
the value of every misc mount that has none of the flags tested at `:1000-1017`.
At the pin the BA items carrying one of those flags are the ECM suites (F_ECM),
the BA active probes and improved sensors (F_BAP) and `Mine` (F_MINE,
`MiscType.java:8128-8132`); no other BA item carries any of them. The
Java probe records each request as `equipment.native.<location>.<internalName>`
(`scripts/java-reference/bv-terms.ts`). `BattleArmorBVCalculator.java:223-226` answers 0
unless the mount's location is the trooper being calculated, so a mount adds
its catalog value to its own trooper only and 0 to every other.

`projectBAMounts` retains each such mount as a `nativeEquipment` fact: the
Java name as written in the source, the Java location (`Squad` and `Point` are
0, `Trooper N` is N: `BattleArmor.java:274-276`; `NONE` is -1: `Entity.java:254`)
and the full catalog value. The exclusion is one list in `projectBAMounts`: the
ECM, sensor and probe sets that already feed the defensive bonus, plus `Mine`.
Skipping `Mine` there also keeps it out of the averaged offensive equipment
pass, where Java counts nothing for it. A mount without a
numbered location adds no fact; the facts are independent, so that costs only
its own term. `battleArmorNativeEquipmentBV` in `battleArmorBV.ts` is the owner of
the per-trooper values (one entry per location and name, as the probe keys
overwrite); `bvTrace.ts` formats trooper 1's at squad level and every trooper's
under `trooper.N.`. Totals, the averaged `offensiveEquipmentBV` and every scalar
are unchanged for every pinned source (none carries `Mine`).

Jump jets, VTOL and UMU gear are `slotless_equipment` entries
(`BLKFile.java:404,469`) placed at LOC_NONE. The converted catalog already lists
them with `unitLocation: NONE`, so `BattleArmorUnitHandler` now keeps the block
the same way, with the editor mapping's squad suit location. The block alone
decides: 60 pinned Leg-motion suits list `BAJumpJet` and 12 Jump-motion suits
with 0 jump MP do too. `BLKBattleArmorFile.java:170-190` also adds the movement
item when the file omits it; no pinned source does, so that is not modelled.

The visited-name table lives in `scripts/unit-parity/__tests__/unit-bv-ba-terms.test.ts`:
every misc name the 1,188 pinned sources reach, plus `Mine`, with the `MiscType.java` /
`ArmorType.java` line of its internal name and flags and its `misc.bv`. The test
derives which names the probe visits from those flags and the list at
`BVCalculator.java:1000-1017`, and checks that the projection agrees.

## Manipulators

BLKs carry no manipulator tag; a manipulator is an arm mount. `manipulators.ts`
owns the rule. `battleArmorArmManipulators` follows `BattleArmor.getManipulator`
(`BattleArmor.java:1820-1828`, pin 48fcb2f64): the first F_BA_MANIPULATOR mount
whose mount location is that arm. The mount location and name follow
`BLKBattleArmorFile.java:213-255`; slotless lines never count, as Java strips their
location and mounts them at LOC_NONE (`BLKFile.java:431-469`). The F_BA_MANIPULATOR set is the 12 MiscTypes at
`MiscType.java:11500-11821`. They match by internal name, alias or display name,
case-insensitively, and resolve to the internal name; an arm without one is null.
Raw-BLK import writes these internal names into the definition, as the catalog
does, and the BLK handler and editor mapper read them with
`parseBattleArmorManipulator`. A string the mapper cannot read is still refused,
never defaulted to None. The exact string `"None"` is what raw-BLK imports wrote
before row 2.2.33; the mapper refuses it with a message to re-import the BLK.
The catalog converter (`armManipulators`) also keeps
the first manipulator per arm.

Pinned corpus (mm-data 50f7efef, 1,188 BA): pinned Java names every left and right
manipulator the same way the import does, and each imported suit opens with the
same editor manipulators and BV as its catalog twin.

## Squad capabilities and personnel mounts

`battleArmorCapabilities` (`battleArmorCapabilities.ts`) projects a fresh squad's
`mechanized`, `swarm`, `leg` and `ap` capabilities from its chassis, weight class,
motion, selected manipulators and mounted equipment, before temporary combat
effects. It is separate from `canMakeBAAntiMekAttacks`, which still decides BV
eligibility with the missile-burden guard; the loader adds attack actions
independently of that burden check. The four internal attack weapons are named once in
`BA_INFANTRY_ATTACKS` (`legattack`, `swarmmek`, `swarmweaponmek`, `stopswarm`),
which `sourceCriticalCatalog.ts` reads for their 0-slot identity. `hasBAPersonnelMount`
is the one rule that the `baapmount` catalog item or an armored glove carries the
anti-personnel mount, so the capability projection and the critical-slot
resolver agree.

Pinned MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587`: attack names
`Infantry.java:138-141` and `InfantryAttack.java:52,61`; the mechanized rule
`BattleArmor.java:1360-1387`; the loader's added actions `MekFileParser.java:710-807`;
the manipulator flags `MiscType.java:11511,11536,11562,11589,11692,
11720,11748-11751,11779,11807`; the AP mount `MiscType.java:12153-12160` (the
`F_AP_MOUNT` item); the BA magnetic clamp `MiscType.java:11935-11946`. MegaMekLab
62bf1936 `BattleArmorUtil.java:127-144` and `PrintBattleArmor.java:112-115` show
the same capabilities on the sheet. The line numbers are carried from the code
comments in `battleArmorMounts.ts`; only `Infantry.java:138-141`,
`InfantryAttack.java:52,61`, `BattleArmor.java:1360-1387`,
`MiscType.java:11935-11946` and `12153-12160` were re-read at the pin for this
note. Mine-clearance is kept apart from
the basic manipulator in the projection because the existing BV path also
consults native mount names.

## Source quantities and additive mass

`deriveBattleArmorSourceMass` (`sourceMassAdapter.ts`), with `sourceArmor.ts`
and `sourceEquipment.ts`, owns native Battle Armor verifier quantities
(`weightDesign`, `armorPoints`, `weightExact`, `weightRounded`) and additive
per-trooper weight terms (`trooper.<i>.getWeightStructure`, `getWeightArmor`,
`getWeightMisc`, `getWeightMiscEquip`, `getWeightWeapon`, `getWeightAmmo`,
`rounding`) from a parsed BLK document (`IBlkDocument`). Critical slot counts
(`criticalSlots`) are owned separately and omitted here.

Pinned MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587`:

- `BLKBattleArmorFile.java:64-305`, `BLKFile.java:654-741,1950-1989`: required
  `type`, `trooper count`, `weightclass`, `chassis`, `motion_type`, `cruiseMP`,
  `armor` (length 1); optional `jumpingMP` (default 0), `armor_type` (default
  `28`, `BattleArmor.java:328`), `armor_tech_level`/`armor_tech`, `Turret`,
  `exoskeleton`, and `clan_exo_without_harjel`.
- `TestBattleArmor.java:523-525`, `BattleArmor.java:1200-1201`,
  `EntityWeightClass.java:77,438-440`: `weightDesign = getTrooperWeight() * squadSize`
  using `{0.4, 0.75, 1.0, 1.5, 2.0}` t (`BA_WEIGHT_CLASS_LIMITS`).
- `TestEntity.java:244-246`, `Entity.java:19081-19092`, `BattleArmor.java:653-658`:
  `armorPoints = armorPerTrooper * squadSize` (`LOC_SQUAD` has `ARMOR_NA`).
- `TestBattleArmor.java:72-90,187-238,435-510`:
  - `getWeightStructure = getWeightChassis + getWeightGroundMP + getWeightSecondaryMotiveSystem`
    (IS `{0.08, 0.1, 0.175, 0.3, 0.55}` vs Clan `{0.13, 0.15, 0.25, 0.4, 0.7}` when
    `isClan && !clanExoWithoutHarJel`; free walk MP 1 biped / 2 quad; additional
    walk `{0.025, 0.03, 0.04, 0.08, 0.16}`; Jump `{25, 25, 50, 125, 250}` kg/MP,
    VTOL `{30, 40, 60}` kg/MP for PA(L)-Medium only, UMU `{45, 45, 85, 160, 250}` kg/MP).
  - `getWeightArmor = ArmorType.forEntity(ba).getWeightPerPoint() * armorPerTrooper`
    (`ArmorType.java:70-82,1422-1834`, with `normalizeAllTechBaseArmor` on
    non-mixed suits and opposite-side lookup fallback).
  - `getWeightMisc = getWeightTurret`: `turretSize * 0.01 + 0.03 + (modular ? 0.02 : 0)`
    when `turretSize > 0`, else `0`.
- `TestBattleArmor.java:1170-1314`, `Mounted.java:729-747,1323-1333`,
  `RoundWeight.java:58,62-68,92-96,119-121`, `MekFileParser.java:670-699`,
  `Entity.java:5400-5459`:
  - Per-trooper terms iterate `i = 0 .. squadSize - 1` (`LOC_SQUAD` mounts count
    for every `i`; `Trooper N` mounts count only for `i === N && i !== 0` when
    their mount location is not `MOUNT_LOC_NONE`). `slotless_equipment` sits at
    `LOC_NONE` and adds nothing.
  - Weapon and misc mounts apply `:DWP` (`0.75`) or `:SSWM` (Clan `0.4` / IS `0.5`)
    rounded via `RoundWeight.NEXT_KG`. `:APM` weapons are skipped by `getWeightWeapon`.
  - Variable BA misc weights: `BAMechanicalJumpBooster` (`MiscType.java:673-683`),
    `BACargoLifter` (`:844-845`), `Mission Equipment Storage` (`:846-848`);
    `CLBAMyomerBooster`/`BAMyomerBooster` (`:12000`, `0.250 / 3` t per slot);
    `ISDetachableWeaponPack`/`CLDetachableWeaponPack` (`:12207-12230`, `0` t).
  - Ammo uses `getBAAmmoKgPerShot * shots / 1000 * modifier` (unrounded; `0.75`
    when `linkedBy.isDWPMounted()` after `postLoadInit` + `loadAllWeapons`, else
    Clan `0.4` / IS `0.5` for `:SSWM`, else `1`).
  - Sum source mount tonnages in each category before rounding the weapons
    to the nearest kilogram (TestBattleArmor.java:1216-1248). The editor
    accepts manually entered kilogram masses for a different input shape.
  - `calculateWeight(i)` rounds each trooper's sum to nearest kg (`rounding = total - raw`);
    `weightExact` sums `calculateWeight(0..squadSize-1)`; `weightRounded` applies
    `TestEntity.round(weightExact, Ceil.KILO)` (`TestEntity.java:1011-1020,1668-1673`).
- Any missing header field, unsupported `armor_type`, VTOL on Heavy/Assault, or
  unresolved equipment/ammo weight emits an explicit gap and omits dependent
  terms/totals without guessing or zero-filling.
