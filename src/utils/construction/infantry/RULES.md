# Infantry BV ownership

## Infantry weapon stats

`infantryWeaponResolver.ts` is the one owner that turns an infantry weapon
reference (editor `inf-*` id or name, catalog id or name) into per-trooper
damage, ranges and, for editor weapons only, the editor divisor and secondary
ratio. The record sheet and the BV adapter both call it. Catalog infantry
weapons are the equipment-catalog entries allowed only on infantry that carry
damage or a range; their damage and ranges are generated from pinned MegaMek
48fcb2f64 (`EquipmentFacts.java`). Curated rows with damage 0 and every range
0 are placeholders and do not resolve. An unresolvable reference throws
`UnresolvedInfantryWeaponError`: BV and the BV dispatcher carry it to their
callers, the editor shows BV unavailable with its message, and the record
sheet marks the weapon (named, no numbers, damage row `-`) instead of failing.
The sheet's notes block (`infantry/notes.ts`) prints that message in full and
fits it inside the notes box: MegaMekLab 62bf193 `PrintInfantry.java:206-221`
font shrink, then word breaks and further 0.25 pt shrink until every line is
inside. Declared deviations, all to keep glyphs inside the box: lines wrap at
the box width less a 1-unit inset per side (upstream: full width), the first
baseline sits 1 unit below the top edge plus the ascent (upstream: on the top
edge), and the 0.25 pt shrink starts from the size the MegaMekLab estimate
picked, so sizes such as 6.51 occur and some notes upstream prints at 6.76
print smaller or break differently here.
`INFANTRY_WEAPON_TABLE` stays the editor's option list. Source-fact BV prices weapons by name through
`getInfantryBVWeapon` and does not use the editor divisor.
The editor checks available prices through `findInfantryBVWeapon` in the same
table when `hasExplicitInfantryCatalogFacts` applies. A missing entry is
different from a listed price of zero. A missing entry raises
`UnresolvedInfantryBVWeaponError` during calculation. Its field can be corrected
while the sheet retains any known weapon statistics and marks BV unavailable.

`infantryBV.ts` owns platoon arithmetic. Field guns and bins use the shared
`battleValueAmmo.getNativeAmmoBVGroup` type:rack rule before the shared cap;
unknown and explicit caller keys retain their legacy fallback. Pinned MegaMek
48fcb2f64 BVCalculator.java:1199,1233 builds the same key for both sides.

## Secondary weapon count is per squad

`secondaryWeaponCount` is the number of secondary weapons in one squad, not in
the platoon. The BLK tag `secondn` loads into `setSecondaryWeaponsPerSquad`
(MegaMek 48fcb2f64 `BLKInfantryFile.java:114-116`), and `ConvInfantry.java:1523-1552`
gives the primary weapon `squadSize - secondaryWeaponsPerSquad` troopers and the
secondary the rest of that squad. `platoonComposition.secondaryWeaponCount(
troopersPerSquad, ratio)` is only the editor's default when a secondary weapon
is chosen: `floor(troopersPerSquad / ratio)`, 0 for a ratio of 0 or less. It
passes the squad size, never the platoon strength, and an imported or stored
count is kept. The editor shows the count and has no control to change it; that
limit is editor policy, not a game rule.

The editor refuses, with its reason, a secondary pick whose default would be 0
per squad, because a 0 count is not saved (`BlkExportInfantry` and the library
projection drop it) and the weapon would vanish on reopen; that is editor
policy. Changing Troopers / Squad keeps the stored count and, for a table
weapon, states the editor default for the new size when it differs. A squad
smaller than the stored count is refused, since each secondary weapon needs at
least one trooper (MegaMek 48fcb2f64 `TestInfantry.java:191-210`). A new pick's
default is capped at the validator's secondary weapons per squad maximum,
`validation.resolveInfantryConstructionLimits` (`maxSecondaryWeapons`,
`TestInfantry.java:185-189,365-394`), when the effective motive resolves; a
maximum of 0 refuses the pick with its reason, and the stated default uses the
same cap. Stored and imported counts are never changed, so a later motive,
specialization or augmentation change that lowers the maximum is reported by
validation only. The pinned per-weapon crew limit is not applied by the editor.

## Source weapon stage diagnostics

`infantryBV.ts` also owns the native raw weapon-stage facts. It retains primary
and represented secondary shooter values, non-archaic anti-Mek repeats, and the
remaining weapon-stage contribution. Native addition order, individual field-gun
values, and left-associative remainder subtraction preserve floating-point
residuals without rounding. Prosthetic anti-Mek bonuses and augmentation bonuses
belong to the remainder, not the anti-Mek weapon-repeat subtotal.

`bvTrace.ts` maps these facts to the four `infantry.*` keys. Missing source
facts and absent secondary weapons remain absent; represented zeros remain zero.
Per-trooper fields, existing arithmetic, aggregates, totals and source inputs are
unchanged.

Authority: MegaMek 48fcb2f64 InfantryBVCalculator.java:128-237 and
BVCalculator.java:803-827; `scripts/java-reference/bv-terms.ts`'s `finishInfantryWeapons` records
the raw returns and remainder subtraction.

## Per-weapon diagnostics

The same owner observes the existing primary, secondary and eligible anti-Mek
weapon calls. It merges temporary trooper identities in call order, including
represented zeros; prosthetic and augmentation bonuses remain in the existing
remainder. Each admitted field gun retains its local resolved id and computed
value separately. These observations do not feed BV arithmetic.

`bvTrace.ts` only formats the retained facts as `weapon.-1.TPRS.<id>` and
`weapon.<localMountOrdinal>.FGUN.<id>`. The comparator already normalizes each
location to descending values and a count, independently of Java equipment
indices and names. Missing source facts remain absent. Replay accepts only
optional finite values at these diagnostic keys and still rejects unknown keys.

Authority: pinned `InfantryBVCalculator.java:128-157,233-237`,
`BVCalculator.java:803-827` and `scripts/java-reference/bv-terms.ts`'s `terms.merge` hook.

## Ammunition pool diagnostics

`infantryBV.ts` retains resolved field-gun BV in native type:rack pools through
`battleValueAmmo.addBVToAmmoCapGroup`. It calls `calculateAmmoBVPools` once on
the existing normalized arithmetic inputs, taking the unchanged capped total
and uncapped availability from that call. Diagnostic caps use the retained gun
groups because normalizing already-normalized ids again loses native identity.
Personal infantry weapons contribute no ammunition pools.

`bvTrace.ts` only formats retained groups as `ammo.cap.<type:rack>` and
`ammo.available.<type:rack>`. Caps sum launchers; availability sums admitted bins
once per platoon before capping or speed. A cap without bins has no availability
key. Represented zeros remain zero; unknown groups stay absent. Positive partial
source bins keep the existing native bin BV without new shot proration.
Replay accepts optional finite pool diagnostics and validates raw keys before
Zod clones them, retaining own and inherited unknown-key rejection.

Authority: MegaMek 48fcb2f64 `InfantryBVCalculator.java:233-240` and
`BVCalculator.java:1189-1242`.

## Legacy infantry and native kit identity

The catalog converter and editor share `armorKitDefinitions.json`. Resolve
aliases to the native kit, its flags and registry divisor before applying
augmentations or beast effects. The generic editor preset and a named native
kit can have different divisors. A native Ablative, Standard kit has divisor
1.0. The editor's generic Ablative preset retains the local 1.5 default in
`openspec/specs/infantry-unit-system/spec.md:290–299`.

`legacyInfantryUpgrade.ts` reconciles documents missing mounted installations
with their library source. Restore omitted facts once. Respect explicit
replacement, deletion, mask and divisor evidence. Where an old None selection
is indistinguishable from a placeholder, retain the source kit. Match repeated
field equipment by identity and occurrence before restoring missing rows.
Carrying weight reads the same upgraded load without requiring armor fields.

MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587`,
`MiscType.java:2561–2569,2716–2734,3684–3716`,
`ConvInfantry.java:1230–1266,1297–1334`, `BLKInfantryFile.java:183–260`
and `TestInfantry.java:538–674`.
