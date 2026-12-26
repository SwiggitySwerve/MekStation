# Offensive ammunition BV

Pinned MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587` for every citation here.

This file owns the ammunition group and cap rules. Full source-ammunition and BV
parity remain open.

## Accumulation and cap

`battleValueAmmo.ts` owns grouped accumulation and the offensive ammunition cap.
Callers resolve equipment and choose keys; `addBVToAmmoCapGroup` accumulates
each value in encounter order. `sumCappedAmmoBV` iterates ordinary object keys,
skips only an undefined cap and adds `min(ammo group, weapon cap)`. It does not
round, clamp negative values, validate quantities or reinterpret nonfinite
values. The object representation, enumeration and floating-point operation
order are retained for compatibility.

## Cap inputs

The Mech weapon-input boundary captures listed mounted weapon BV before
post-scan Apollo and drone modifiers. The heat-tracking owner passes that plain
`ammoCapWeapons` list to the cap owner; weapon-stage BV keeps its modifiers.
Callers that omit the optional list keep their own input policy. MegaMek builds
caps with `WeaponType.getBV(entity)`, independently of the drone and Apollo
adjustments in `processWeapon` (`BVCalculator.java:1189-1242,845-847,869-875`).

The cap-input boundary excludes represented one-shot OS/IOS weapons
(`BVCalculator.java:1230`, `WeaponType.F_ONE_SHOT`), using the source-name
classifier before normalization can erase the marker. The weapon stage still
values those launchers.

Native diagnostic caps exclude one-shot and infantry weapons
(`BVCalculator.java:1230-1231`, `F_ONE_SHOT` and `F_INFANTRY`, in the
independent weapon pass :1212-1240), using the one-shot classifier on
source/catalog identities and tags and the pinned native infantry flag owner.
Normal launchers keep their caps even without ammunition: the ammo pass
(:1195-1209) does not gate the weapon map, and `processAmmo` (:1057-1080) pairs
the maps only for numerical capping. VGL inherits `F_ONE_SHOT`
(`VehicularGrenadeLauncherWeapon.java:85-86`), `ISSRM2IOS.java:77` sets it, and
infantry weapons inherit `F_INFANTRY` (`InfantryWeapon.java:86`). Compatibility
arithmetic keeps its own inputs, matching, sums and order; the native diagnostic
cap map applies these exclusions separately.

## Native groups

`getNativeAmmoBVGroup` supplies native enum/rack keys
(`BVCalculator.java:1189-1240`). Artillery and artillery cannons, torpedoes and
missiles keep distinct groups; both MML munition modes share the MML rack.
Listed weapon BV supplies each cap; supported one-shot identities are excluded
through the shared weapon-heat classifier. Catalog values are authoritative.

All shared cap consumers prefer the native group when a matching native weapon
pool exists. The legacy matcher remains the fallback for mixed native and
canonical launcher inputs, including torpedo Meks.

- The ambiguous canonical `long-tom` ID is resolved through its catalog name,
  Long Tom Cannon. Native `ISLongTom` remains artillery, so the groups stay
  `LONG_TOM_CANNON:20` and `LONG_TOM:25` for every consumer
  (`LongTomCannon.java:69-72`).
- Vehicle flamers use their separate BV-5 catalog identity
  (`ISVehicleFlamer.java:77`, `BVCalculator.java:1199,1233`).
- ProtoMek machine gun bins (`...-ammo-proto`) join the group of their gun's
  weight class (`AmmoType.java:14333-14420`).
- `getMachineGunArrayBVGroup` maps canonical array identities to their gun
  caliber and reuses the native group (`MekFileParser.java:928-944`).
- Nail/rivet guns and their bins use `NAIL_RIVET_GUN:1`, separately from machine
  guns. The validator fallback owns full-bin BV 1; half-bin scaling gives 0.5
  once. The ammunition is nonexplosive (`AmmoType.java:13310-13360`,
  `NailRivetGunWeapon.java:60-78`, `BVCalculator.java:1189-1242`).

`getCatalogAmmoBVGroup` owns the closed large-craft catalog type/rack subset,
reused by vehicle grouping; vehicle-specific group extensions do not expand
large-craft admission. Catalog family derivation
(`extractWeaponTypeFromAmmoId`) and live weapon-key normalization belong to this
owner too. A terminal bin-size suffix is removed before the ammunition suffix:
physical bin size does not change the cap family.

Physical native bin resolution keeps `:ShotsN#` before normalizing identity.
Positive native counts seed original, maximum and remaining shots, including
duplicate mounts; native zero leaves the default capacity. Compatibility `:N`
quantities keep their empty `:0` behavior (`BLKFile.java:279-291,361-365`).

## Caller policies

The adapters deliberately use different matching policies:

- Shared Mech/infantry: normalize weapon and ammo keys, use the
  exact/alias/Clan fallback matcher, and omit a zero match.
- Vehicle: choose represented catalog type/rack groups for both launchers and
  bins, then use the shared matcher and cap. `vehicle/RULES.md` owns the
  additional identities and the explicit override/fallback policy.
- ProtoMech: normalize weapon IDs and use an exact lookup. A counted BLK bin such
  as `Clan Ammo SRM-2 (10)` is valued by its shot count and keyed to the mounted
  weapon in the same native pool (`protomech/protoMechAmmo.ts`). Skip undefined
  caps, keep explicit zero caps, and keep the outer nonempty weapon/ammo guard.
- Aerospace: resolve equipment, lowercase raw keys, skip unresolved weapon
  entries and omit missing or zero caps. Weapons in all arcs share groups.
- Battle armor: `baAmmoPool` chooses the native `ammoType:rackSize` pool for
  launchers and bins (`battlearmor/battleArmorMounts.ts`). Both sides accumulate
  through `addBVToAmmoCapGroup`, and each pool with a launcher yields one capped
  `{ id, bvOverride }` entry via `sumCappedAmmoBV`; a pool without a launcher is
  omitted.

Defensive AMS and screen caps are a different rule and stay separate
(`battleValueEquipment.ts`).

## Mech diagnostic pools

The Mech projector replaces a supplemental native mount's compatibility cap
contribution before adding its diagnostic group. For `ac-10p`, the catalog alias
resolves to ordinary `ac-10`, while the diagnostic owner recognizes
`AC_PRIMITIVE:10`: only that mount's listed BV leaves the compatibility group,
keeping any ordinary AC/10 mounts. The catalog alias and arithmetic pools are
unchanged.

Supplemental pools keep native identities that the compatibility calculation
omits: AMS, APDS, improved AC/5, improved Gauss, fluid guns, coolant pods and the
converter's primitive AC launcher qualifier. `getMechDiagnosticAmmoBVGroup` owns
that mapping and does not extend arithmetic grouping. `projectMechAmmoBVPools`
fills only missing diagnostic groups, preserving existing values and caller
objects. Listed source-mount BV supplies raw caps before weapon modifiers,
independently of physical bins. AMS/APDS facts never enter defensive or
offensive arithmetic. Availability uses already-admitted ammo values; a resolved
zero-valued physical bin also requires positive usable shots. Missing,
unresolved, empty and intrinsic one-shot facts do not invent terms. These
diagnostics do not establish effective-quantity or defensive-cap arithmetic
parity.
