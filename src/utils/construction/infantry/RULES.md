# Infantry BV ownership

## Infantry weapon stats

Infantry weapon data has one source: the equipment catalog, checked against
pinned MegaMek 48fcb2f64. `catalogInfantryWeapon.ts` owns it. Catalog infantry
weapons are the equipment-catalog entries allowed only on infantry that carry
damage or a range; their damage, ranges, heat and BV are generated from the pin
(`EquipmentFacts.java`), and their support and archaic flags
(`F_INF_SUPPORT`, `F_INF_ARCHAIC`) come from `WeaponBVFlags.java` through
`nativeWeaponFlags.getNativeInfantryWeaponTraits`, keyed by catalog id. Curated
rows with damage 0 and every range 0 are placeholders and do not resolve.

The editor's option list (`weaponTable.getInfantryWeaponTable()`) is a view
over the catalog: each `inf-*` option names one catalog weapon (`catalogId`)
and takes its damage, ranges and heat from it. Only editor-scale fields with no
catalog equivalent stay in the table (display name, heavy flag, editor BV
divisor and secondary ratio, ammo and special tags). An editor name that is
also a catalog weapon name points at that same weapon, so the lookup order
below never changes a number. No other table of infantry weapon damage, ranges,
BV or flags exists.

`infantryWeaponResolver.ts` is the one owner that turns an infantry weapon
reference (editor `inf-*` id or name, catalog id or name) into per-trooper
damage, ranges and, for editor weapons only, the editor divisor and secondary
ratio. The record sheet and the BV adapter both call it. An unresolvable reference throws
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
Source-fact BV prices weapons by name through `getInfantryBVWeapon`
(`catalogInfantryWeapon.ts`): catalog BV and flags, no editor divisor.

`infantryBV.ts` owns platoon arithmetic. Field guns and bins use the shared
`battleValueAmmo.getNativeAmmoBVGroup` type:rack rule before the shared cap;
unknown and explicit caller keys retain their legacy fallback. Pinned MegaMek
48fcb2f64 BVCalculator.java:1199,1233 builds the same key for both sides.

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
BVCalculator.java:803-827; `java_bv_terms.py`'s `finishInfantryWeapons` records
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
`BVCalculator.java:803-827` and `java_bv_terms.py`'s `terms.merge` hook.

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
