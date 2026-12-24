# Weapon BV rules

Pinned MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587` for every citation here.

## Direct-fire weapons and targeting computers

`battleValueWeapons.ts:isDirectFireBVWeapon` owns production targeting-computer
(TC) eligibility for normalized identifiers; vehicles normalize mounted IDs
before calling it. Represented identities use pinned native F_DIRECT_FIRE facts
(generated owner `equipmentBV/nativeWeaponFlags.ts`); unrepresented legacy IDs
keep their compatibility policy. Rocket-launcher IDs such as `rl10` are
ineligible (`BVCalculator.java:880`, `RLWeapon.java`). The older public
`calculateOffensiveBV` keeps its three-family TC exclusion policy.

`applyTargetingComputerBV` owns the 1.25 bonus for already eligible mounts
(`BVCalculator.java:880-882`). The public legacy sum, the heat-tracked Mech sum,
the vehicle owner and the script-side orientation calculator call it with their
own eligibility, ordering and fire-control guards. AES also uses 1.25 but is a
separate rule. `hasBVTargetingComputer` owns the catalog-backed chassis
capability; vehicle explicit mount flags remain authoritative alongside that
lookup.

## Mech weapon modifiers and arcs

`applyWeaponBVModifiers` in `battleValueHeatTracking.ts` owns mounted AES, rear,
Artemis and TC arithmetic for Mech weapons. Orientation selection and heat
sorting call it with their own stage guards. Orientation compares both sides
with full mounted modifiers and no rear discount; rear weighting starts only
after the dominant side is selected. Arms and Mek turrets are excluded
(`BVCalculator.java:690-699,764-765,829-882`, `MekBVCalculator.java:384-405`).

`hasBVActuatorEnhancement` owns mounted AES location matching. Physical and
heat-tracked weapon callers keep their own parsing, rounding and bonus order.

Apollo-linked Mech weapons keep the fractional product from the shared
`getWeaponLinkBVMultiplier` owner through orientation, heat sorting, ammo caps
and offensive movement. Round only the final unit BV
(`BVCalculator.java:860-876`).

## Physical weapons, vibroblades and Gauss

Active vibroblades enter the Mech weapon heat sequence once, with their arm AES
flag and without TC, and leave the separate flat physical sum.
`validate-bv-physical-weapons.ts` owns their forced-active BV heat (3/5/7 for the
three sizes; `HeatTrackingBVCalculator.java:89-103`,
`MekWithArms.java:242-270`).

The Mech critical scanner collects Talons as one spreadable mount across limbs.
Other physical weapons keep per-location mount identity, per-mount rounding and
AES before accumulation in `validate-bv-physical-weapons.ts`
(`MiscType.java:1401-1404,4310-4316`, `MtfFile.java:1053-1068`).

Magshot's native `ISMagshotGR` and display-name criticals have the same F_GAUSS
explosive eligibility as other Gauss weapons: one BV per occupied critical,
subject to CASE protection. Its ammunition is nonexplosive
(`GaussWeapon.java:54-59`, `ISMagshotGaussRifle.java:59-77`,
`MekBVCalculator.java:204-215`).

## Aircraft and arcs

Ordinary aircraft apply the TC bonus to represented direct-fire weapons before
forward/rear dominance and heat sorting. Ammo, miscellaneous mounts and
defensive equipment do not receive it (`BVCalculator.java:690-699,880-891`,
`HeatTrackingBVCalculator.java:81-86,111-145`). Support vehicles also take
`supportFireControlFactor` (`BVCalculator.java:966-976,1072-1084`).

`calculateArcWeaponBV` owns weapon arc weighting, with grouped additions outside
that weight (`BVCalculator.java:839-856`). Large craft use grouped arcs;
ordinary aircraft use it per weapon before heat and for their arc totals.
Capacitor additions include TC once before this shared stage.

## Marked weapon identity

The [critical-mount resolver](./validate-bv-crit-weapon-mounts.ts)
matches rear and turret markers by location, weapon family and, on mixed
designs, the resolved tech base. Each run of marked cells uses that variant's
slot count. The [loader's catalog routes](../../services/units/unitLoaderService/criticalSlotEquipment.RULES.md#mixed-tech-identity)
keep `ISImprovedNarc` and `inarc` together while distinguishing an Inner
Sphere ER medium laser from its Clan counterpart in the same location.
An explicit registry entry takes precedence over a neighbouring Clan cell.
The shared prototype launchers `CLRocketLauncher10Prototype` and
`CLRocketLauncher15Prototype` have one identity each across both tech bases.

The [editor projection](../../services/construction/editableMechProjection.ts)
retains the source label for reporting and passes the placed mixed-tech
mount's ID separately to the [BV input builder](mechBV/weaponInputs.ts).
That ID determines which variant to price and which marker to consume.
Reserve explicitly rear-facing copies before assigning any remaining markers.
A rear flag works even with a plain cell name. Some older saves assigned
cells but defaulted the flag to false. Keep those cells' rear markers until
the user edits the facing. A saved front choice on an unplaced summary
clears a rear marker inferred during placement.

MegaMek reads each marked slot in
`MtfFile.java:1014–1021,1052,1132–1134,1210–1212`. See
`ISImprovedNarc.java:56–70`, `PrototypeRL10.java:55–56,65,73` and
`PrototypeRL15.java:55–57,66,74` for the identities and slot counts.
`MekBVCalculator.java:385–398` and `BVCalculator.java:690–699` exclude arm
and turret mounts when deciding which side counts at full value.
The [import and reopen cases](../../services/units/unitLoaderService/__tests__/mechBV.rearMarkerReopen.test.ts)
check the individual contributions as well as the unit total.
