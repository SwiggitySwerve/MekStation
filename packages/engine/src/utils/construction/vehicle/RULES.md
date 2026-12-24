# Combat-vehicle construction rules

Pins, unless a line says otherwise: MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587` for every `File.java:line`; MegaMekLab `62bf19360382049e2e6a1e8f24e859e27bdc5878` for MegaMekLab (MML) classes such as `CVMainUI`, `CVStructureTab`, `CVChassisView`, `SVArmorTab`, `ArmorAllocationView`, `UnitUtil`, `MovementView` and `StatusBar`.

## Targeting-computer spellings

Native IS/Clan targeting-computer spellings, including Omni mounts, use the same
`hasBVTargetingComputer` capability owner as aerospace. The resolved native
registry entries currently have category Miscellaneous; this does not remove
their pinned F_TARGETING_COMPUTER capability. The shared predicate owns the
compatibility identities once; vehicle arithmetic and raw mount order/IDs stay
unchanged. MiscType.java:6799-6811,6836-6848; BVCalculator.java:880-882.

## Native Tank complete-weight transport

`vehicleHandlerWeight.ts` projects parsed Tank construction facts into the
existing `weightComposition.ts` owner. It uses the public BLK armor/engine
decoders and equipment resolver; no component formula or catalog override is
duplicated. Resolved mounts retain native identity/size and ammunition kind.
The existing parsed `armorTechLevel` selects armor side independently of chassis
by the rule in "Native Tank armor technology and decorated array identity":
Clan levels 2, 6, 8, 10 and 12 (`TechConstants.isClan`); explicit -1
selects IS; only an absent tag inherits the chassis side. Clan ferro-fibrous
armor is 19.2 points/t.
The `hasNoControlSystems` tag transports presence, including a false payload
(BLKTankFile.java:268-269).

Only a complete finite result replaces the common declared-tonnage placeholder
and populates remaining tonnage before the existing overweight validator runs.
Unsupported native structure/armor, rejected armor layout and unresolved mass
remain unavailable, with no fabricated zero or partial total. The legacy
number-only combat-weight API retains its explicit unavailable error.
Construction-invalid Tanks still parse for inspection. VTOL weight uses the
same owner (see "Native combat VTOL weight transport"); support totals are under
"Support construction weight".

## Combat vehicle armor mass

`combatArmorMass.ts` owns it for native and live Tanks and VTOLs. Uniform armor is
points over the `ArmorType.ts` density, rounded up to the half ton
(Entity.java:13145-13164); anti-penetrative ablation is 12 points/t
(ArmorType.java:1105-1134). Patchwork sums each location's unrounded mass and
rounds the total once (TestEntity.java:588-616,1017-1018); every location takes
the chassis tech side (BLKTankFile.java:305-312).

Industrial, primitive, heat-dissipating and impact-resistant armor, uniform or
at one patchwork location, is refused with no weight: TestTank.java:106-122
offers only `F_TANK_EQUIPMENT` armor and ArmorType.java:695-721,744-764,
1048-1103 flag these for Meks only.

## Native equipment introduction validation

`equipmentIntroduction.ts` owns the existing shared five-year margin and
equipment-date loop. Aerospace retains its family admission and source-tag
projection. Vehicle `introYear.ts` supplies native mount identities, the existing
tech route and source/build years; combat and support handlers call that owner.
Resolved catalog introduction dates remain authoritative. Ammo, unavailable
dates and inapplicable technology sides preserve the existing aerospace guards.
No validator-side date override table is introduced.

Both native vehicle handlers preserve an explicit `originalBuildYear` and report
equipment that postdates every applicable source year plus the margin. Repeated
mounts report a resolved equipment identity once. Native construction-invalid
designs still parse successfully with validation diagnostics; validity is not
inferred from their loadability or BV.

`TestEntity.java:1487-1512,1611-1618`, `TestTank.java:426-428` and
`TestSupportVehicle.java:1221-1223` define these checks.

## Support engine validation routing

`engine.ts:validateVehicleEngine` takes optional family and engine technology
context. Construction validation and the status bar transport those facts to
the existing effective-rating and installed-engine mass owners. Support
engines use their own rating cap of 500, fractional tonnage and technology
table; the combat 400-rating error remains combat-only. The default context
preserves combat callers. `Engine.java:396-404,453-474,601-603` defines these
support quantities.

## Computer mass and shared reactive armor

`mountedWeight.ts` computes the computer basis from native direct-fire weapons
except tasers, plus RISC modules, and calls the existing variable-formula owner.
Computer mass enters equipment and turret mass before mechanism rounding.
Sources: WeaponType.java:2925-2926, MiscType.java:614-616,12532-12543,
TestTank.java:178-226.

`ArmorType.ts` owns the density table, and the loader takes its densities from
it (`getLoaderArmorPointsPerTon`). Reactive uses the default 16 points/t
(ArmorType.java:61,226,301-302,788-826).

## Shared unit/size-dependent equipment mass

`variableEquipmentMass.ts` owns the existing support variable rules for MASH,
drone systems, booby traps, cargo, communications and fire-control mass. It calls
the formula registry for supported generic formulas; there is no second formula
copy in the support consumer. Source `:size:` metadata is an input to the owner.
Fixed zero and unsupported variable formulas remain distinct; callers preserve
their existing unsupported-rule policy. Small support uses kilogram rounding;
combat components use half tons. MiscType.java:700-730,820-842 and
RoundWeight.java:58-68 own these terms.

The editor and turret panel call the weight owner with installed engine and
weapon mass before resolving variable mounts. Source size uses the shared
unchanged-identity guard. Armored motive systems add 10% Clan or 15% IS mass
with standard component rounding (MiscType.java:607-613). MASH Small has
Java's 4.5 t equipment term; its carrying-space term remains a separate change.

## Linked thermal load

`mountedWeight.ts` uses the existing native pairing owner in
`equipmentBV/weaponLinks.ts`. Insulators prefer the immediately preceding
eligible laser, then the first unlinked laser at the same location. RISC modules
occupy the same link slot. Capacitors use the shared PPC compatibility/year gate.
The running weapon-heat sum subtracts one for a linked insulator, restores one
when the sum reaches zero, and adds five for a linked capacitor. Engine-free
sinks are subtracted afterward by `weightComposition.ts`. This preserves the
pinned running-total guard rather than replacing it with a per-laser clamp.
Sources: MekFileParser.java:360-388,472-495 and TestEntity.java:945-966.

## Defensive BV type modifier

`vehicleBVTypeModifier.ts` owns the motion-type defensive multiplier and its
chassis-equipment additions. `vehicleBVDefensive.ts` applies it to the entire
armor + structure + defensive equipment - explosive penalty pool, before the
separate TMM factor: tracked 0.9, wheeled 0.8, hover/VTOL/WiGE 0.7, all others
0.6. Non-support vehicles add 0.2 per fully amphibious mount or 0.1 per limited
amphibious, dune buggy, flotation hull, environmental sealing or armored motive
mount. Additions can exceed 1; support vehicles receive only the motion base.

`CombatVehicleBVCalculator.java:83-108` defines the stage; inherited
`BVCalculator.java:274-280` orders it before TMM. Adapters carry all mounted
IDs and support identity. The store's sealing/flotation flags represent the
same installation as a matching mount and are counted once. Generic
`isAmphibious` is insufficient to distinguish full/limited/SV equipment, so
only identified mounts add BV.

## Defensive BV movement factor

`vehicleBVMovement.ts:calculateVehicleBVDefensiveTMM` owns defensive BV TMM selection; the shared
`constants/movement.ts` owns the standard brackets. Assembled `flankMP` is
Java's run MP, not cruise or submarine depth MP. Positive run adds one for
VTOL or WiGE (exactly one for VTOL); positive jump adds one independently.
Zero run/jump contributes zero, including stealth/airborne bonuses. Uniform
stealth adds two to each nonzero mode; patchwork does not. The represented
armor name or pinned numeric codes are classified once by `hasVehicleStealth`;
adapters transport that fact without changing armor valuation. Converter
armor-name losses, and assembled MP adjustments for hardened armor and
mechanical jump boosters, remain upstream input-fidelity limits.

`vehicleBVDefensive.ts` applies `1 + max(run TMM, jump TMM, 0) / 10` to the
type-modified defensive pool without rounding. Only the existing final BV
rounding follows the sum with offense. Submarine depth MP still feeds the
existing offensive speed rule.

Sources: `CombatVehicleBVCalculator.java:56-80`,
`BVCalculator.java:324-334,650-687`, `Compute.java:3099-3147` and
`Entity.java:16132-16136`. Java's base run is `ceil(cruise * 1.5)`
(`Entity.java:4004-4016`), with an armed-MASC override in
`Tank.java:1570-1575`; TMM consumes supplied assembled run rather than deriving
it again.

The public `calculateVehicleTMM` compatibility helper retains its existing
effective-MP/submarine override, unconditional VTOL running bonus and shared
positive-only jump guard (including NaN rejection). `battleValueMovement.test.ts`
pins those contracts independently of defensive BV.

## Catalog combat adaptation

`CompendiumAdapter.vehicle.ts` transports vehicle contracts through the shared
contract mapper and BV dispatcher. Installed armor names also select structure
locations, including zero armor turrets, rotor and six-side hulls; each uses
`computeVehicleLocationStructurePoints`. Flank MP uses `computeFlankMP`.
`vehicleInit` enters GameCreated through the engine seed splice. MotiveDamaged
replays through `applyMotiveDamageToState`; notifications alone do not mutate it.

## Structure BV

`structure.ts:computeVehicleBVStructurePoints` owns installed-location internals
for BV. Each non-body location has `ceil(tonnage / 10)` points: four hull
locations for Tank, six for SuperHeavyTank/LargeSupportTank, plus installed
turrets and a VTOL rotor. Zero armor does not remove a location. Handlers and
the contract adapter preserve the source layout before fixed-key armor maps
add placeholder locations; legacy inputs fall back to chassis/turret metadata.
Construction structure weight has a separate contract
(`computeVehicleStructureWeight`).

`vehicleStructureBVType` transports numeric structure codes to the existing
shared `getStructureBVMultiplier` table: industrial/composite 0.5, reinforced
2, otherwise 1. `vehicleBVDefensive.ts` multiplies total points by 1.5 and this
multiplier, adding 0.2 to the multiplier for installed Blue Shield. Construction
inputs describe working equipment; runtime damage is outside this contract.

Sources: `Tank.java:537-542,1607-1616`, `SuperHeavyTank.java:333-338`,
`VTOL.java:734-736`, `Entity.java:4724-4732` and `BVCalculator.java:492-512`.
CombatVehicleBVCalculator inherits processStructure.

## Hull change armor

`armorLimits.ts:convertVehicleHullArmor` is an editor convenience, not a
source rule: MegaMekLab discards all armor when the hull changes
(`CVMainUI.java:250-277`). When a tonnage or motion edit
crosses `hasSixSideVehicleHull`, the store splits each side into its front and
rear sides (odd point forward) or sums the pair back. Front, rear, turrets,
total armor, paid tonnage and mounts are unchanged; stated source sides follow.
`useVehicleStore.hullArmor.test.ts` enforces both directions and a no-op edit.

## Armor BV

`vehicleBVDefensive.ts` owns original, undamaged armor BV. It reuses the shared
armor multiplier table after normalizing native codes and converter names.
`BVCalculator.java:359-463,1489-1510` values uniform armor or patchwork
locations at 2.5 times type multiplier times BAR/10, without intermediate
rounding. Turret and rotor armor count normally; missing patchwork types fail.
Uniform support armor without a source BAR retains Java's zero BAR default.
Blue Shield adds 0.2 before local HarJel II/III factors 1.1/1.2. Each undamaged
modular mount adds 10 armor points. Adapters transport facts without pricing them.
Patchwork conversion follows `BLKTankFile.java:284-325` and
`BLKFile.java:484-529`, including support location BAR overriding its type tag.
The existing uniform total/legacy fallback remains the adapter's contract.

## Turret armor lifecycle

`armor.ts` owns the installed-turret armor projection and total. The state
module retains a compatibility export; the status bar uses the same projection
for BV input. Selecting None clears both configurations and both allocations.
Installing a previously absent turret starts its armor at zero; editing an
installed turret preserves armor. Hull, body and rotor values are preserved.

`CVStructureTab.java:272` unallocates removed mounts; lines 285-292 initialize
armor to zero and 769-793 remove both turrets for None. MekStation's fixed-key
map clears removed armor immediately so removal survives serialization and
reinstallation.

Equipment unallocation is not implemented: upstream retains mounts at
`Entity.LOC_NONE`; do not relocate them to Body instead. Removing a turret
preserves equipment, and its effects on weight, heat or BV are not certified.
Legacy inconsistent turret configurations, primary Dual versus the separate
secondary toggle, and full mount-state validation are also not handled.

## Vehicle-flamer amplifier eligibility

TestTank.java:744-750 excludes VehicleFlamerWeapon from
the power-amplifier basis, independently of display Requires-ammo metadata.
Its three native classes are ISVehicleFlamer.java:52, ISHeavyFlamer.java:54
and CLHeavyFlamer.java:54. The amplifier owner classifies their resolved IDs;
heat-only inputs without IDs use the native type name. Thermal and support
consumers call that same classifier. Ordinary and infantry flamers retain
their separate classification. No catalog values change.

## Offensive BV mass contribution

`vehicleBVOffensive.ts:calculateVehicleOffensiveBV` owns the offensive mass
contribution: add raw tonnage / 2 to weapon, capped ammunition and offensive
equipment BV, then apply the speed factor. Do not round tonnage or require
weapons. Tank, SuperHeavyTank, VTOL and support vehicles use this same term;
BAR and defensive type modifiers do not scale the mass contribution.

`CombatVehicleBVCalculator.java:139-144` adds `entity.getWeight() / 2`.
`BVCalculator.java:283-291` places it before speed. Its factory selects the same
calculator for these Tank subclasses. None overrides `Entity.java:2033-2035`,
which returns raw loaded tonnage.

## Turret weapon BV

`vehicleBVOffensive.ts` owns the turret weapon BV modifier. Single, Dual and
Chin and Sponson turrets receive no rotating-turret bonus. Ordinary Tank turret
weapons remain exempt from the rear-facing penalty. The BV dialog consumes
`turretModifier`, so it remains a compatibility breakdown field with value 1
for these turret kinds. Sponson equipment receives no separate 1.025 multiplier.

`CombatVehicleBVCalculator.java:126-129` excludes Tank's numeric turret indices
5/6 (`Tank.java:128-130`). On SuperHeavyTank and LargeSupportTank these indices
mean Rear Left/Rear, while physical turrets occupy 7/8
(`SuperHeavyTank.java:69-74`, `LargeSupportTank.java:68-72`). Their physical
turrets can therefore receive nominal-rear weighting when front BV is smaller
than rear BV (`BVCalculator.java:690-700`). The owner decides this exemption
once; weapon valuation applies the resulting half factor without another
physical-turret guard (`BVCalculator.java:834-837`).
Inherited `BVCalculator.java:803-907` applies weapon
modifiers without a turret bonus; its `arcFactor` at lines 779-781 returns 1.

The contract BV adapter preserves the existing Vehicle, SuperHeavyVehicle and
VTOL location enums for armor and equipment, including six-side and Rotor keys.
This vocabulary mapping changes no BV arithmetic.

## Turret installation and layout

`equipmentMounts.ts` owns the combat-vehicle import mount flags and primary
turret inference. Nonempty `Turret` / `Turret Equipment` blocks, a Turret armor
value in the source layout, or an explicit turret type install a primary turret;
a Turret 2 armor value makes it dual. `Rear Turret` equipment is turret-mounted,
not rear-facing (`Tank.java:127-130`). Sponson and secondary-turret blocks carry
mount flags independently; neither alone installs the primary turret. Explicit
dual/chin and the existing fallback to single are preserved for BLK imports.
The same owner reads native `(R)`, `(ST)`, `(PT)` and `:OMNI` mount decorators
for editor hydration; the shared equipment normalization owner strips these
decorators for ID lookup. VTOL turret mounts retain chin identity. Tank, VTOL
and support handlers share this policy with the editor mapper. Mount decorators
precede optional `:SIZE:` and `:Shots` qualifiers in the pinned BLK loader.
The contract BV adapter uses this same owner, translating `SPONSON` to a
sponson mount label while keeping its body location. Its boundary requires
cruise/flank or safe/max thrust and the applicable armor allocation map;
absence throws, while explicit zeros and empty maps remain valid source facts.

`turret.ts:getInstalledVehicleTurretType` projects the explicitly installed
primary/secondary configurations into a layout. A primary DUAL label without
an installed secondary projects as Single; an orphan secondary does not invent
a primary. These compatibility projections do not certify saved-state validity.
Both preview paths share a reactive store projection that passes the explicit
layout and distinct armor keys to printing; zero armor never removes a turret.
The printing location tuple owns its union, schema membership and ordering.

`Tank.java:120-130` defines primary as rear and secondary as front on
dual-turret tanks. Printing therefore binds `Turret` to TU and `Turret 2` to FT
in the supported assets, independently of array order. The checked mm-data asset
revision is `b67baa5ecc765435425fd8cb703a6da909478b7a`, separate from the
unit-source pin; these templates retain TU for rear while newer MegaMek code
calls it RT. Chin/primary VTOL armor uses TU independently of rotor RO.
Extraction and template selection reject dual VTOLs.

`equipmentMounts.ts` also owns imported primary turret configuration; the shared BLK
adapter supplies installed armor locations and occupied equipment blocks.
SupportTank and LargeSupportTank retain single/dual turrets even with zero armor;
SupportVTOL retains a chin turret with the existing 180-degree arc. An accepted
armor layout preserves an installed empty primary, secondary or VTOL chin turret
even with zero armor. Only the accepted second slot creates a separate secondary
object; a legacy Dual label alone does not create one. Existing explicit and
nonempty-equipment chin compatibility remains supported. Raw allowance parsing
stays in `projectCombatVehicleTurretSource`; both combat handlers carry its
independent facts and messages without altering the document. Allowances do not
install turrets or make incomplete combat totals available.

## Engine rating and installed engine

`engine.ts` owns combat-vehicle rating and installed-weight derivation.
`suspension.json` owns the suspension table facts; the catalog converter calls
`engine.ts`. Tracked, rail and maglev use the upstream
default suspension factor zero.

- `Tank.java:1678` gives movement/tonnage suspension thresholds and extensions.
  The naval extension is literally `ceil(tons / 10) + ceil(tons / 10) % 5`; do
  not replace it with conventional rounding to five.
- `BLKTankFile.java:155` subtracts suspension from cruise times integer tonnage,
  clamps to at least 10, then rounds upward to five. Zero cruise with explicit
  no engine yields zero.
- `Engine.java:396` owns installed-weight rounding, shielding and minima.

The real store derives rating on cruise, tonnage and motion changes. Its rating
editor adds suspension back before deriving cruise. Rounding/minimum ratings
can represent more than one movement value; the inverse selects the greatest
integer cruise admitted by that rating. A tonnage edit clamps a combat rating to
10..400 (not a support rating or an engine-less zero);
other derivations retain ratings above 400 for validation.
The status bar consumes stored rating; validation independently uses the owner.
Combat vehicle and VTOL import/weight/cost callers use the same rating owner;
their other weight/cost rules are approximate.

Tank import preserves the independent raw engine code and trailer flag.
`BLKFile.NONE` (8), with zero cruise, selects the no-engine rating exception;
trailer identity never selects it. The handler translates that fact once for
parse, weight and cost callers. The shared BLK facts adapter resolves known NONE to `null` at the installed-engine
boundary, preserving raw code 8 and independent Clan context on loaded entities.
Unknown and unsupported codes retain errors; neither becomes absence or fusion.
The mass owner returns exactly zero for null before table lookup, shielding,
fission or hover minima, even at a positive rating. Positive-cruise NONE retains
the loader-derived rating and receives a separate construction legality error.
The store holds an absent engine as `VehicleOnlyEngineType.NONE`.
BLKVTOLFile lacks Tank's NONE exception: the generic converter's engine-less
zero-cruise VTOL case is a loader-family gap, not proven parity.

`engine.ts:computeStoredVehicleEngineRating` owns effective support ratings:
`min(maxRating, tonnage * cruiseMP)`, preserving fractional tonnage without
suspension or rounding to five. `supportEngine.json` owns the limit (500); the
catalog converter calls it for all three support BLK families.
`engine.ownerAwareRating` is effective; `engine.rating` is the stored
zero sentinel. The serialized engine rating is a number so this effective value
can cross both schema boundaries. Handler parsing, approximate weight/cost and store derivations use
the owner. Existing imported/saved catalog ratings are not migrated on load.
Support identity survives motion edits. Other support UI and construction
approximations remain outside this rule, as do the converter's support-VTOL
discriminator and broader BLK engine ordinal semantics.

## Support size and vehicle weight class

`supportSizeClass.json` holds the support size facts `engine.ts` owns
(`isSmallSupportVehicle` / `getSupportVehicleSizeIndex` /
`FIXED_WING_SUPPORT_MEDIUM_MAX_TONS`): the under-5 t small cut, the Medium ceiling
per movement mode, and the fixed-wing support Medium ceiling
(`fixedWingMediumMaxTons`, 100 t), EntityWeightClass.java:76-97.
The catalog converter uses the same functions to write the
catalog's `SMALL_SUPPORT`/`MEDIUM_SUPPORT`/`LARGE_SUPPORT`. Fixed-wing support
reads both of its cuts there too:

- `aerospace/weightClass.ts` (`getAerospaceWeightClass`) calls
  `isSmallSupportVehicle` and reads `FIXED_WING_SUPPORT_MEDIUM_MAX_TONS`;
- `aerospace/fixedWingSupport.ts` (`getFixedWingSupportLimits().largeThreshold`,
  shown by the FWS editor) and `FixedWingSupportUnitHandler` (`isSupportVehicle`
  above the ceiling) read `FIXED_WING_SUPPORT_MEDIUM_MAX_TONS`.

`weightClass.ts` (`getVehicleWeightClass(tonnage, unitType, motionType)`) owns the
vehicle weight class, EntityWeightClass.java:79:
combat vehicles and VTOLs are Light <=39, Medium <=59, Heavy <=79, Assault <=100,
Super Heavy above; support vehicles take Small/Medium/Large Support from
`getSupportVehicleSizeIndex`. It decides from unit type and tonnage, never the
superheavy flag. A support vehicle whose motion type has no row in
`supportSizeClass.json` (empty or unknown) is refused with an error. The BLK handlers, the index mapper (support rows carry
`motionType`), the custom-unit list and detail page, the skirmish picker's weight
filter, the tactical inspector's chassis class and the save writer read it;
the editor store holds no class and derives it with
`selectVehicleWeightClass`. The saved `vehicleEditor.weightClass` is written
for older builds and never read back. `__tests__/weightClass.test.ts` checks
the pinned probe table; the `vehicle-weight-class-owner` (name) and
`vehicle-weight-class-bands` (band and support-ceiling literals) ownership rules
guard it.

## Controls, lift and mounted weight

`controlsLift.ts` owns controls and lift/dive mass (standard combat construction
ceilings): controls = upward-half-ton-rounded tonnage / 20, unless explicit
`hasNoControlSystems` is true; lift = upward-half-ton-rounded tonnage / 10 for
HOVER, VTOL, HYDROFOIL, SUBMARINE and WIGE only. NAVAL has no lift term.

`TestTank.java:229-250` uses `ceilMaxHalf` for both terms.
`BLKTankFile.java:268-270` sets no-controls from the tag's **presence**,
including a zero payload; `Tank.java:268` defaults it to false. Store creation
accepts the explicit fact and persists it; legacy saves without it retain
standard controls. The BLK handler and import read the tag's presence, not its
payload. These combat terms do not apply to support vehicles: their controls are
crew accommodations (`supportTransport.ts`).

`mountedWeight.ts` owns resolved equipment grouping: primary mount flags,
secondary location identity, ammunition exclusion from mechanism mass,
qualifying amplifier energy mass, and independently rounded turret mechanisms.
The composition extends its state/result contracts and retains the
EquipmentResolver re-export. An unresolved mass is null, not zero (see
"Unavailable mounted and represented weight").

`weightComposition.ts` composes these with the existing component owners;
the former status-bar utility is a compatible re-export. Validation calls the
same controls/lift owner with the same family, motion and no-controls context.

## Turret, sponson and pintle mechanism mass

### Ordinary turrets

`turret.ts:computeTurretWeight` owns the default half-ton-rounded 10% mechanism
mass for each ordinary Single, Dual or VTOL Chin turret. The caller supplies
resolved qualifying equipment mass and adds the independently rounded turret
results. Weight composition excludes ammunition from the mechanism basis while
retaining it in total equipment mass. Validation and Weight Free consume this
same owner; no equipment-count estimate is introduced here.

`TestTank.java:178-226` defines the turret mechanisms. `TestEntity.java:147-150`
routes combat VTOLs through TestTank, and `CVChassisView.java:297-300` labels
their installed turret Chin. There is no separate 5% chin rule. Small support
turrets round up to the kilogram (`TestTank.java:198-204`), except a support
vehicle's second turret, which rounds up to the half ton under 5 t too
(`TestTank.java:210-226`); `turret.ts:turretRoundsToKilogram` owns this.

Primary patchwork armor-mount exclusion and upstream Omni asymmetries
are not modelled: they need richer resolved equipment facts.

### Explicit Omni allowances

`turret.ts:computeVehicleTurretMechanismWeight` owns assigned versus required
mechanism mass. Explicit nonnegative Omni allowances charge half-ton ceilings
independently, even without installed turrets; absence makes the requirement
zero. Absent/negative allowances derive ordinary mass; non-Omni ignores them.
Compare the rounded requirement to the raw allowance, preserving zero.
Unknown requirements remain unknown even when an assigned charge is known.
Nonfinite, invalid and unsupported Omni support/sponson contexts diagnose
unavailability. Existing support totals and ordinary sponsons remain separate.

`vehicleValidation.ts` exposes dependent completeness and keeps independent
errors while skipping comparisons with unknown operands. `isValid` requires
completeness. `TestTank.java:178-226,237-239,841-888` supplies the
rule; richer armor-mount classification and complete parity are not covered.

### Native sponson mechanisms

MiscType.java:563-591 rounds 10% of all qualifying
sponson-mounted equipment once, then divides it among installed mechanism
records. Ammo, heat sinks and ArmorType records are excluded from the basis.
The turret owner reuses its 10% mechanism formula; small support uses the
shared component rounding owner. An Omni's explicit baseChassisSponsonPintleWeight
is already an assigned total: divide it without re-rounding. Unknown inputs
remain unavailable. Native mechanisms enter the equipment term (TestEntity.java:631-665).
Legacy configured left/right turret figures retain their separate per-side contract.

### Support pintle and sponson mechanisms

`MiscType.getTonnage` (MiscType.java:563-603) weighs the two turret
mechanisms from their neighbours, not from a catalog value:

- **Sponson pair:** 10% of the sponson-mounted equipment (not ammunition, heat
  sinks or armor), rounded up, split between the sponsons. This is the
  aggregate rule above, now applied to support vehicles as well.
- **Pintle:** 5% of the weapons that are pintle-mounted in the pintle's own
  location, rounded up. A fixed chassis weight (`baseChassisSponsonPintleWeight`,
  MegaMek's `Tank.getBaseChassisSponsonPintleWeight`, -1 when unassigned) wins,
  even when zero, and is split over the pintles.
- Rounding is kilograms on a support vehicle under 5 t, half tons otherwise.

`applyVehicleMountMechanismWeights` in `turret.ts` is the single owner: the editor
(`mountedWeight.ts`) and the support payload (`supportPayload.ts`) both call it,
with `computeVehiclePintleMechanismWeight` beside the sponson function and the
sponson payload predicate (`isSponsonMechanismPayload`). The support handler
reads the BLK tag `baseChassisSponsonPintleWeight` into `ISupportVehicle`. The
combat Tank path (`vehicleHandlerWeight.ts`) reaches the sponson through the
editor owner.

A mechanism whose weapons or payload have an unresolved mass is itself
unresolved, never charged as if they weighed nothing. A mount the catalog cannot
identify counts as a possible pintle weapon (unidentified ammunition does not).

The support payload does not pass `isOmni` to this pass, so there a fixed chassis
weight applies to support pintles but not to support sponsons (the sponson Omni
branch is not modelled for support vehicles).

## Standard smart robotic control mass

The shared vehicle variable resolver charges standard SRCS at rounded 5% of
unit tonnage from 10 t upward, and zero below 10 t. It owns the formula for
the editor and support consumers; the catalog sentinel stays zero. Improved
and shielded variants are separate rules. MiscType.java:745-767.

## Base flank movement

`engine.ts:computeFlankMP` owns unmodified vehicle flank MP: cruise times 1.5,
rounded upward. `Entity.java:4004-4016` provides the base rule;
`Tank.java:1570-1575` adds a separate armed-MASC override. The store helper is a
compatibility export of the owner. Defaults, actions, validation, BV state
adaptation, status and template displays consume it. Vehicle, VTOL and support
imports use the same ceil result; the support import keeps its nonpositive guard.

The store factory derives flank from initial cruise after defaults and saved
fields merge, so reopening, duplication and direct initialization cannot retain
default or stale flank values. The persisted document keeps cruise as the source
of truth. `useVehicleStore.flank.test.ts` exercises real registry save/reopen,
duplication, rating edits and record-sheet movement transport. Component tests
cover full/compact status and odd-cruise new-unit templates.

The generic 'Mech run helper has a separate nonpositive-input guard. ProtoMek
movement enhancements are a distinct policy (`ProtoMek.java:612-616` booster
override). No copy of the old floor-based vehicle
construction calculation remains. In-play flank after motive damage
(`utils/gameplay/motiveDamage.ts` `computeEffectiveMP`) calls the owner on the
reduced cruise: MegaMek subtracts motive damage from cruise in `Tank.getWalkMP`
(`Tank.java:397`), and `Entity.getRunMP` then rounds up (`Entity.java:4016`).
The other editors use their own movement owners. The aerospace starter,
store and handlers call `calculateMaxThrust` in `aerospace/thrustCalculations.ts`.
Airborne `Aero.getRunMP` delegates to `Entity.getRunMP` (`Aero.java:1656-1658`).
MML derives Flank MP and Max Thrust together (`MovementView.java:295`).
BattleMech construction and the new-unit form both call `calculateRunMP` in
`movementCalculations.ts`.

ProtoMek run MP already rounds upward in `protomech/movementCaps.ts`.
Boosters, modified cruise and rail/zero-MP BV special cases are separate from
this base rule.

## Sized liquid-storage mass

Liquid storage shares the existing sized cargo/communications rule in the
variable-mass resolver. Charge component-rounded source size, including
kilogram rounding for small support. No second formula or catalog value is
introduced. MiscType.java:839-840; RoundWeight.java:58-68.

## Support construction weight

`supportWeight.ts` composes structure, engine, armor, source fuel, payload and
transport terms. `supportPayload.ts` reuses equipment/ammo owners; its citations
cover weapons, misc, ammo, heat sinks, turrets and amplifiers. `supportTransport.ts`
owns bays and crew accommodations (controls). `supportRounding.ts` owns rounding.
The handler stores the total and warns about unresolved mounts/bays, including
missing small-SV infantry/clip metadata. Physical ammo aliases reuse the registry's
half-bin guard; legacy BV resolution stays unchanged. The status bar shares the
chassis owner; its remaining terms are independent.

TestSupportVehicle.java:102-121 (base chassis), 258-294
(modifiers), 539-545 (tech), 754-797 (rounding, fuel and structure);
TestEntity.java:1011-1033 (sum); BLKSupportTankFile.java:96-97 (fuel tons),
Entity.java:13145-13167 (armor). Engine weight reuses `engine.ts`, including
shared size-class thresholds (EntityWeightClass.java:80-97). BAR weight reuses
`armor.ts`. Source fixtures and boundary tests enforce these rules.

## Offensive ammunition groups

The general ammunition grouping and cap rules are in
`../battleValueAmmo.RULES.md`. The vehicle specifics:

Native launcher identities reach the shared cap owner unchanged. Its native
type/rack keys are grouping results, not equipment IDs to parse again:
`GAUSS_LIGHT:0` and `GAUSS_HEAVY:0` must not become `GAUSS:0`. The existing
vehicle group fallback remains for launchers without represented native keys.
Regular Gauss bins therefore cannot borrow a light/heavy launcher's cap.
`BVCalculator.java:1189-1242` supplies separate pools;
`ISGaussRifle.java:75,83`, `ISLGaussRifle.java:73,81` and
`ISHGaussRifle.java:76,87` supply types and listed BV 320/159/346.

`vehicleBVOffensive.ts` selects matching catalog-derived weapon and bin groups
before calling the shared `calculateAmmoBVWithExcessiveCap` owner. Its common
LB-X/Gauss/missile rules are shared with large craft in `battleValueAmmo.ts`;
the large-craft supported subset is unchanged. The shared family normalizer pairs
compact Arrow IV, rotary AC and Gauss ammo identities with their launchers,
MG full/half packaging with the corresponding MG weight class, and ATM/iATM
standard/ER/HE bins with the same rack. LB-X slug and cluster bins share one cap.
The cap uses listed weapon BV, before rear/guidance/TC modifiers. Explicit ammo
family/BV overrides and the existing fallback matching policy remain available.

`BVCalculator.java:1045-1096,1190-1240` defines grouping and the
cap. `AmmoType.java:4117-4131,6183-6333,6582-6702,7051-7072,7182-7204,7311-7333`
defines the represented identities. No bin value is inferred from its packaging
or substituted for missing catalog data.

## Support fire control, targeting computers and assembled BV movement

Vehicle mount partitioning uses the shared native ammunition classifier,
including registry identities without "ammo" in their names. Explicit saved
mount kinds still take precedence. C3 remote sensors enter the existing capped
ammo owner with their launcher in C3_REMOTE_SENSOR:1, rather than miscellaneous
equipment. AmmoType.java:13376-13386; BVCalculator.java:1045-1086. Missing
launchers contribute no ammo BV.

`vehicleBVOffensive.ts` applies support basic FCS 0.9 (before advanced),
advanced FCS 1, or absent FCS 0.8 to non-infantry WeaponType mounts and capped
ammo. Resolved miscellaneous equipment receives neither FCS nor TC scaling.
Direct-fire TC 1.25 replaces weapon FCS scaling; ammo still receives FCS.
Weight and offensive equipment are not scaled. Mounted Targeting catalog
entries activate TC. The shared generated native flag owner supplies F_INFANTRY
for resolved weapons; only unrepresented legacy mounts use the caller's fact.
InfantryWeapon.java:83-87 sets this inherited flag. Native same-name BA guns
remain distinct; missing identities remain a catalog boundary gap.
The shared weapon owner retains the existing Mech direct-fire classifier.
BVCalculator.java:880-887,966-976,1076-1086.

`vehicleBVMovement.ts:getVehicleBVMovement` assembles undamaged Tank/VTOL
run/jump for defense and offense. Active MASC/supercharger/VTOL jet boosters
use twice cruise; hydrofoil rounds cruise x1.25, dune buggy subtracts one,
and installed vehicle jump jets contribute one MP each. Modular armor is
ignored by BV settings. Trains use adjusted cruise for offensive speed;
original zero-run trailers use one. Jump/2 retains shared Java-style rounding.
Legacy public TMM/effective-MP helpers and submarine override are preserved.
Tank.java:387-418,1570-1575,2034-2042; Entity.java:4004-4016;
CombatVehicleBVCalculator.java:147-163; MPCalculationSetting.java:123-136.

## Unavailable mounted and represented weight

`mountedWeight.ts` resolves each instance once and retains independent groups.
Missing/invalid mass is null; zero and empty groups stay known. Ammunition and
amplifier classification remain with existing owners. `weightComposition.ts`
preserves current engine/support chassis branches and propagates unavailable
amplifier/remaining terms. Its isComplete flag means represented mass is known,
not full source parity or construction legality. Validation transports that
flag while retaining known errors. The status boundary uses null-safe units;
it does not invent a turret capacity denominator.

## Armor editor subtype projection

`editorArmor.ts` owns the installed location list, labels, editor limits and
summary figures. Six-side hulls reuse BLK_SUPERHEAVY_ARMOR_LOCATIONS
(SuperHeavyTank.java:66-74; LargeSupportTank.java:65-72).
`armor.ts` totals the union of canonical installed locations once, excluding
Body and uninstalled turrets. Six-side controls use the existing tank/support
global armor limit owners; legacy ordinary editor limits remain unchanged.
The four-side auto-allocation action is not exposed for a six-side layout.

## Native miscellaneous heat-neutral load

`TestEntity.java:971-979` adds `MiscType.getHeat()`
(MiscType.java:1423-1441) after all weapon and linked-equipment heat:

- 20 for the ground-mobile HPG (MiscType.java:1423-1435);
- 12 for either RISC viral jammer;
- 2 for RISC Laser Pulse Module, Nova CEWS and Spot Welder
  (MiscType.java:1436-1439).

Resolve this heat by catalog id for non-weapon, non-ammunition items: Nova is
cataloged as ECM, yet is a native MiscType. Weapon and ammunition categories
never receive miscellaneous heat, even if their id matches a miscellaneous
device. `TestEntity.java:974-977` skips Spot Welder heat for fusion-class and
fission engines. Other known engines count its 2 heat. An unknown engine leaves
the welder heat unresolved rather than guessing an exclusion. The mounted
thermal owner applies these identities after the weapon running-total guard, so
the laser-insulator zero guard keeps its ordering; then the engine allowance
decides paid sinks. No equipment catalog heat or weight values are edited.

## Linked PPC capacitors

Vehicle offense uses equipmentBV/weaponLinks.ts for the first unlinked
compatible PPC at the same location. Capacitors add no flat weapon BV.
The linked native addition follows drone scaling and precedes TC scaling
(BVCalculator.java:845-882; MiscType.java:1322-1347).
Contract and editor adapters carry the year for the shared Clan PPC gate.

## Native six-side rear weighting

CombatVehicleBVCalculator.java:123-125 excludes Tank turret
indices 5/6 even on SuperHeavyTank and LargeSupportTank. Those indices are
Rear Left/Rear on the six-side layouts, so their weapons keep full BV.
This preserves the pinned inherited index check, not a physical turret claim.
The existing construction owner supplies the hull classification.

Vehicles call weaponLinks.linkAerospaceMachineGunArrayBVWeapons, the shared
AERO-RES2 owner, for source-order/location/caliber selection and derived array
BV. The vehicle consumer projects that value before its direction/fire-control
modifiers; arrays receive no TC bonus. BVCalculator.java:807-816 and
MekFileParser.java:928-944. No second MGA rule is introduced.

Vehicle and ordinary aerospace summaries use calculateBaseBV followed by
calculateAdjustedBV. Chassis/cockpit factors precede the base integer round;
crew skill follows it and receives a final round. Vehicle skill lookup uses
the existing shared table with the same floor and clamp.
BVCalculator.java:1253,167 owns this order.

## Combat superheavy structure mass

The structure owner uses the existing native superheavy classifier shared with
loading and BV layout. Standard non-naval superheavies use tonnage/5; naval and
submarine standard hulls retain tonnage/10. Superheavy endo doubles its normal
basis; composite retains tonnage/20. Both total composition and validation pass
the installed motion type. TestTank.java:88-95;
Structure.java:75-108; BLKTankFile.java:94-123.

## VTOL jet-booster mass

The shared variable owner maps native vtoljetbooster to the existing registry's
supercharger engine-weight formula. Its generic and mounted consumers delegate
to that same accessory rule; no second 10% calculation is defined. The engine
owner supplies installed mass to total and turret figures, with the existing
small-support rounding preserved. Missing engine context is unavailable.
MiscType.java:518-527; RoundWeight.java:58-68.

## Vehicle jump-jet mass

Vehicle jump jets reuse calculateJumpJetWeight in movementCalculations.ts for the
standard jet tier, through resolveVehicleAccessoryMass.
MiscType.java:496-497,867-889,2004-2012 charges each mounted jet 0.5 t
through 55 t, 1 t through 85 t, and 2 t above 85 t. The catalog zero remains
a variable sentinel; jet count for BV movement retains its existing owner.

## Vehicle chassis modification mass

The shared variable owner charges rounded tonnage/25 for limited amphibious
chassis and tonnage/10 for fully amphibious or environmentally sealed combat
chassis, using one divisor table and component rounding. Environmental sealing
adds no equipment mass on support vehicles: their structure owner charges it.
Mounted figures consume that same rule before
summing equipment and turret mass. Missing context is unavailable, not a fixed
zero. MiscType.java:660-666,702-705; RoundWeight.java:58-68.

## Native VTOL structure mass

VTOL.java:729-730 defines superheavy VTOL mass above 30 t.
TestTank.java:87-95 passes that fact to Structure.java:76-87,102-107:
standard structure doubles; Endo-Steel follows its native superheavy rule,
and Composite retains its existing multiplier. This changes structure mass
only. The Tank layout classifier, rotor locations and BV structure points
remain independent of this mass threshold.

## Support ammunition accounting

`supportPayload.ts` classifies ammunition before weapon categories. Artillery
ammunition uses the Artillery category but enters only the ammo sum, excluding
weapon-dependent fire-control, heat and amplifier bases.
TestEntity.java:716-724,753-769. Support validity consumes this total.

## Environmental sealing registry mass

`variableEquipmentMass.ts:resolveVehicleAccessoryMass` routes
`environmental-sealed-chassis-registry` through the existing
`environmental-sealed-chassis` rule before both the divisor lookup and the
support guard. Both identities therefore use one mass rule: combat sealing
weighs 10% of vehicle tonnage, rounded upward to a half ton; support sealing
adds zero mounted mass because its chassis structure already accounts for it.
Missing construction context remains unavailable. Catalog records and native
mount identities are unchanged.

`MiscType.java:10270-10281` defines the combat chassis modification and
`MiscType.java:660-666` computes its mass. `RoundWeight.java:56-68` owns
standard rounding, and `TestEntity.java:631-667` sums miscellaneous mounts.
`Tank.java:1878-1879` includes inherent submarine sealing;
`TestTank.java:469-471` rejects an additional sealing mount on a submarine.
No inherent-sealing equipment charge or legality rule for it is implemented.

## Native Tank armor technology and decorated array identity

Construction armor weight uses `ArmorType.forEntity`
(:96-101), which selects with `TechConstants.isClan` (:394-398). Only an absent
BLK armor technology tag inherits the chassis side. Explicit `-1` selects IS,
even on a Clan chassis; Clan levels are 2, 6, 8, 10 and 12. The shared armor
owner supplies this decision to weight, introduction-year and slot callers.
`Entity.isClanArmor` is a different API and is not the weight selection rule
(`TestEntity.java:584-604`; `BLKTankFile.java:284-304`).

## Combat engine heat-sink allowances (pinned)

`TestTank.getWeightHeatSinks` (TestTank.java:264-270) subtracts the engine's
weight-free sinks (`Engine.getWeightFreeEngineHeatSinks`, Engine.java:480-493) from the heat-neutral requirement (TestEntity.java:945-984)
and clamps at zero. `weightComposition.ts` reads the allowance from
`getWeightFreeEngineHeatSinks`; the table is in
`../heatSinkCalculations.RULES.md`. Non-patchwork stealth adds 10 to the
requirement, a PPC capacitor 5 and a laser insulator -1.

The only source path into this term is the mount's catalog id, resolved from
its source identity. Support vehicles are outside this term: Java gives them
no free sinks (TestSupportVehicle.java:917-931).

## Unknown native Tank structure type (pinned)

Some Tank sources carry `<internal_type>-1</internal_type>`, which is
MegaMek's `T_STRUCTURE_UNKNOWN` (`EquipmentType.java:138`).
`BLKTankFile.java:169-172` stores the tag verbatim, and
`TestTank.getStructure` (:87-95) maps only `1` to Endo Steel. Every other value,
including `-1`, therefore weighs through the Standard branch of
`Structure.getWeightStructure` (:65-103): tonnage / 10, rounded up to a half ton.

`computeNativeTankWeight` accepts `0` and `-1` as Standard structure. Any other
`internal_type` stays unavailable instead of being approximated (Java weighs `1`
as Endo Steel).

## IS Mech Mortar-8 native identity (pinned)

`IS Mech Mortar-8` is the internal name of `ISMekMortar8` (10 t, 5 slots;
`ISMekMortar8.java`). The general normalizer shortens the name to
"is mech mortar", which matches nothing. The exact-identity table in
`sourceLookupAliases.ts` maps it to the catalog record `mech-mortar-8`, which
holds Java's values. Being an exact identity, it holds on a Clan unit too, where
unit tech base would otherwise swap the legacy record for the 5 t Clan one.
`IS Mech Mortar-4` has the same gap and is not mapped (only owner-excluded `ge`
sources use it).

## Support ammo slot boundary and independent fire-control placement

`TestSupportVehicle.getAmmoSlots` (:1618-1640)
shares ammo with weapons only for small support vehicles. Small means strictly
below 5 tons (`EntityWeightClass.java:80-97`); at exactly 5 tons, distinct
non-one-shot ammo types require slots. `itemSlots.ts` starts its existing
conservative ammo grouping at this boundary. Native ammo identity, armor and
other lower bounds described by that owner remain separate work.

`TestTank.isValidTankLocation` (:979-980) and `isBodyEquipment` (:1079-1093)
require Basic and Advanced Fire Control in Body. `vehicleValidation.ts` owns
this placement check independently of slot accounting. Missing, variable or
unit-dependent slot costs on another mount cannot suppress a known placement
error. Equipment identities and names use the public catalog resolver, including
the native `:OMNI` qualifier. The Tank, VTOL and support handlers retain their
existing validation entrypoints, CASE checks and motive compatibility checks.

## Vehicle armor editor limits and allocation

`armorLimits.ts` owns installed armored locations, the rotor limit and the
class-total ceiling. `armor.ts` retains its public facade for existing total
callers. `editorArmor.ts` projects the same limits into editor figures and
performs automatic allocation; stores and components transport those results.

`UnitUtil.getMaxArmor` (UnitUtil.java:900-916) returns null for
vehicle locations except the VTOL rotor, which has maximum 2. Null means no
individual maximum (`ArmorLocationView.setMaxPoints`). This applies to hull
faces and installed turrets, including six-side superheavy and large-support
layouts. Body is not an armored location; absent turrets and unknown locations
remain unavailable. Structure points do not limit vehicle armor.

The total is separate: `UnitUtil.getMaximumArmorPoints` (UnitUtil.java:769-795)
uses `floor(tonnage * 3.5 + 40)` for combat vehicles, VTOLs and superheavy tanks,
matching `TestTank.java:338`. Support vehicles instead use
`TestSupportVehicle.maxArmorFactor` (TestSupportVehicle.java:585-617):
`4 + trunc(tonnage * movement factor)`. The existing support-total helper owns
the factors and large-naval size boundary; BAR does not alter the point ceiling.

`ArmorAllocationView.java:209-276` and `TestEntity.java:1148-1152` distinguish
raw purchased points from available points: available is the smaller of the
raw points and the class total. Waste is the difference. Numeric location
inputs have no maximum for ordinary armored locations, so a saved invalid
design remains inspectable; diagnostics report purchased-point and class-total
over-allocation without inventing a location cap. The rotor remains bounded.

Automatic allocation follows `CVStructureTab.java:877-940` and
`SVArmorTab.java:286-364`. Clear the old allocation; reserve up to two available
points for a rotor; exclude Body and Rotor from the remaining location count.
Every other location receives a share of `1 / count`; split the combined
front/rear share 60/40, floor each result and put the rounding remainder on
Front. Both installed turrets and all six hull faces participate. Purchased
points use the actual armor type or BAR table and never exceed the class total.
Zero- and one-point rotor budgets cannot create negative hull armor.

The editor, store allocator and status diagnostics share these owners. Handler
validity continues to use its source-handler path and is checked independently;
changing an editor diagnostic must not silently change catalog validity or BV.

### Body armor

MML does not expose a Body armor control for support vehicles.
ArmorAllocationView.java:91-110 defines Tank, superheavy/large-support and VTOL
layouts without LOC_BODY; :321-343 selects those layouts for support tanks,
large support tanks and support VTOLs. SVArmorTab.java:304 discounts Body as
unarmored, and :329 skips it during automatic allocation. This is independent
of BAR and armor tech rating. UnitUtil.getMaxArmor returning null does not
create an editor location that is absent from the layout.

The shared editor layout therefore omits Body entirely, including four-side
support vehicles, instead of rendering a disabled Body armor input. Body
remains unavailable to manual armor edits and zero in automatic allocation;
its equipment-location role is unchanged.

### Diagnostics

Installed hull and turret locations have no maximum (UnitUtil.java:900-916);
`TestTank.java:338` supplies the separate total ceiling.
`VAL-VEHICLE-ARMOR-LOC` therefore checks the rotor and unavailable locations;
the shared source rule (`validateVehicleSourceRules`, reported as
`VAL-VEHICLE-SOURCE`) checks the class budget for the editor and the handlers.
A tracked superheavy or large-support design needs an appropriate weight; a
six-side flag on a 50-ton hull does not make one (the shared construction
classifier owns the threshold).

## Implicit infantry clip diagnostics

`vehicleAmmoPools.ts` owns fresh support-vehicle clip initialization and the
vehicle diagnostic pool projection. It consumes independent pinned equipment
facts through the existing catalog identity resolver. It does not install
persisted mounts or change offensive/defensive ammunition arithmetic.

`Entity.java:5120-5123,5142-5182` creates linked generic
Infantry Ammo only after native admission. Native weapon shots initialize the
clip at mounted size 1; `BLKFile.java:377-385` subsequently adjusts source sizes
above 1 using Java's saturating double-to-int conversion and signed int32
multiplication. Nonpositive overflowed shot counts have no usable ammunition.
Sizes at or below 1 retain the initial clip.
Empty alternate inferno clips are not counted. `Mounted.java:986-990` supplies
usable shots; `AmmoMounted.java:144-159` excludes intrinsic one-shot links.

`BVCalculator.java:1147-1153,1194-1207` admits positive usable clips and groups
them through the shared ammo accumulator. Generic ammo has type INFANTRY,
rack 0 and BV 0 (`AmmoType.java:2033,16257-16268`; `EquipmentType.java:186`).
Multiple clips therefore add one zero-valued availability group. Infantry
weapons never supply its launcher cap (`BVCalculator.java:1230-1232`), and
`processAmmo:1058-1063` skips it. No arithmetic input acquires this diagnostic.

Combat vehicles, BA weapons, unresolved identities, native NA/empty clips and
intrinsic one-shot ammo stay absent. A caller-supplied infantry flag cannot
supply the missing native admission facts. Missing admission context remains
unknown and is not projected.

## Support-vehicle heat sinks (pinned)

`TestSupportVehicle.getWeightHeatSinks` is the heat-neutral
count itself: support vehicles get no free engine sinks, whatever the engine
(TestSupportVehicle.java:917-931). `getCountHeatSinks` is
`TestEntity.calcHeatNeutralHSRequirement` (TestEntity.java:945-984), except that
a small support vehicle (under 5 t) needs none and Java never iterates its
weapons. Both support paths, the editor (`weightComposition.ts`) and the
handler total (`supportPayload.ts`), take the same linked raw heat as the
combat path, so a laser insulator (-1, with the running-total minimum of one) and
a PPC capacitor (+5) apply to a support chassis exactly as to a combat one.
Under-5-t support vehicles need none.

## Support torpedo launcher identity (pinned)

The support handler hands the payload the raw BLK token (`LRT 10`, `SRT 2`).
`getEquipmentEntry` matches those by name to the legacy stubs `lrtorpedoN` and
`srtN`, which are unofficial, tagged Clan and weigh half the pinned launcher
(`lrtorpedo10` 2.5 t against Java 5 t; `srt2` 0.5 against 1). The unit loader
resolves the same token to the Java-derived registry entries (`lrt-10-registry`
5 t, `lrt-15-registry` 7, `srt-2-registry` 1, `srt-4-registry` 2).

The payload rule stays pure: `computeSupportPayloadWeights` takes an optional
injected `SupportRegistryMass` lookup and uses its answer for a non-ammunition
mount, otherwise the BV entry's. The service layer supplies the lookup
(`services/units/handlers/supportRegistryMass.ts`, built from
`resolveEquipmentId` and `isRegistryEquipment`) and `SupportVehicleUnitHandler`
passes it; the editor never calls the payload and already resolves registry ids
through its own resolver. Ammunition keeps its own path. The registry-only rule matters:
the loader also answers for the wrecking ball and flail (weight 0 against Java 4
and 5 t) and for cargo (weight 1, variable by size). The `TestSupportVehicle`
verifier weighs LRT 5/10/15/20 at 2/5/7/10 t and SRT 2/4/6 at 1/2/3 t.

Known catalog residual: the 42 legacy stubs (`lrtorpedo1..20`, `srt1..6` and
their OS/IOS variants in `weapons/missile-other.json`) keep half weights.
Registry mass supersedes the applicable stub mass; other stub metadata is still
read (`supportPayload` still calls `getEquipmentEntry` and overrides only the
weight of the catalog entry it spreads).

## Native combat VTOL weight transport

`computeNativeVTOLWeight` transports native VTOL fields into the same construction
owner as `computeNativeTankWeight` and returns the unchanged
`VehicleWeightBreakdown` type. `chinTurret` is the primary turret; no secondary
turret is installed (`BLKVTOLFile.java:132-133,164-172`).
`TestTank.java:178-226` owns the ordinary and fixed Omni mechanism mass.

Rotor mass is already `controlsLift.ts`'s `lift` term, rounded up to half tons
from 10% of chassis mass (`TestTank.java:229-239`). It is counted once. VTOLs over
30 tons use the existing superheavy structure owner (`VTOL.java:729-731`,
`TestTank.java:87-95`, `Structure.java:65-108`). Engine, suspension, armor, heat,
power amplifier, variable accessory and carrying-space rules retain their
existing owners. Jet boosters use installed engine mass through the existing
accessory rule (`MiscType.java:518-527`).

Tank's loader reads the no-controls tag by presence; `BLKVTOLFile.java:64-199`
never reads it, so VTOL transport keeps controls enabled. Source engine flags
use `isClanBlkEngine`; armor-tech integer parsing is shared unchanged with the
Tank handler. Complete parses publish computed mass and remaining tonnage;
unsupported or unresolved breakdowns remain unavailable. The number-only legacy
handler API retains its explicit incomplete-weight failure.

Declared deviation: with a pure-Clan chassis (Skadi) and a conflicting IS
armor-tech tag, Java normalizes ferro-fibrous armor back to Clan (4.5 tons); the
local armor owner keeps the explicit IS choice (5 tons). On a mixed-Clan chassis
Java retains IS armor too. Authority: `BLKFile.java:1950-1994`.

## Small support vehicles: weapons, clip ammunition, Omni fire control (pinned)

A support vehicle under 5 t weighs its weapons at their type tonnage in the
verifier's sum (`TestEntity.getWeightWeapon`, kilogram rounding for the total,
`TestSupportVehicle.java:760-770`).

`smallSupportWeapons.ts` gives the source handler and editor the same equipment
identity and clip mass rules. On support vehicles under 5 t, the native
`Machine Gun (Light)` and its converted slug resolve to the infantry registry
entry (0.007 t, `InfantrySupportMGLightWeapon.java:64–77`). Catalog entry lookup
gives the native name that entry on every unit, and the unit loader does the
same on every vehicle. Explicit battle-armor IDs keep the battle-armor gun in
the loader and remain unresolved in the support handler.

For each infantry weapon the first clip is included. Charge
`nextKg((size - 1) × ammoWeight)` for additional clips, then sum the rounded
amounts (`TestSupportVehicle.java:858–866,980–988`, `RoundWeight.java:58,119–120`).
Clip mass stays outside the basis for fire controls and turret mechanisms.
The pinned weights in tons per clip are 0.00048 for the auto-rifle
(`InfantryRifleAutoRifleWeapon.java:80`), 0.003 for the support laser
(`InfantrySupportLaserWeapon.java:77`) and 0.002 for the light machine gun
(`InfantrySupportMGLightWeapon.java:77`). Additional clips without a verified
weight remain unresolved.

`MiscType.java:707-711`: an Omni support chassis carries a fixed fire-control mass
(`baseChassisFireConWeight`) that wins over the 5% or 10% of weapon mass when
positive. `resolveVehicleVariableMass` owns the rule and takes the value in its
context; the support handler reads the BLK tag, and the editor passes the
store's `baseChassisFireConWeight`. The basis also excludes non-support infantry
weapons (`F_INFANTRY` without `F_INF_SUPPORT`) and anti-missile systems; see
"Support miscellaneous masses and the fire-control basis" below.

`internal_type -1` (MegaMek `T_STRUCTURE_UNKNOWN`) never reaches a support
structure mass, which ignores the structure type
(`TestSupportVehicle.java:778-797`).

Not implemented: `Mounted.getTonnage` x0.75 and x0.5/0.4
(`Mounted.java:729-746`) for DWP-mounted and squad support weapons.

## Decorated array weight token (pinned)

MegaMek loads `ISMGA`, `ISLMGA` and `ISHMGA` as 0.5 t each (`ISMGA.java:70-83`,
`ISLightMGA.java:67-83`, `ISHeavyMGA.java:70-83`). The BV catalog
matches the decorated source tokens (`(ST)` sponson, `:OMNI`) by name to the
0.25 t `mga`, `lmga` and `hmga` stubs, so a decorated Inner Sphere array would
weigh half its Java mass wherever the weight owners did not step around it.

`getNativeWeightLookupToken` in `equipmentBV/normalization.ts` is the one owner of
that step. It returns the plain array token for the decorated Inner Sphere
arrays (`ISMGA`, `ISLMGA`, `ISHMGA` with `(ST)`, `(ST):OMNI` or `:OMNI`) and every
other source token unchanged. Both weight owners resolve through it: the combat
Tank/VTOL transport (`vehicleHandlerWeight.ts`) and the support registry mass
(`supportRegistryMass.ts`). The native weight selection matches plain ISLMGA and
converted `islmgast`. Source tokens, sponson flags, existing catalog IDs and
public equipment lookup identities are unchanged (including the legacy `lmga`
target for decorated inputs). Clan arrays (`CLMGA`, `CLLMGA`, `CLHMGA`) resolve
to the same 0.25 t entry with or without the decorator and stay outside the
guard. Plain `ISMGA`, `ISLMGA` and `ISHMGA`, and `ISLMGA:OMNI`, reach the 0.5 t
registry entry directly.

## Support miscellaneous masses and the fire-control basis (pinned)

- **Ladder:** `RoundWeight.nearestKg(size / 200)` whatever the vehicle
  (`MiscType.java:841-843`); fractional sizes confirm nearest, not next, kg.
- **Fluid Suction System (Standard):** a fixed 1 t, assigned after the variable
  placeholder (`MiscType.java:7578-7583`). The catalog tags it "Variable weight"
  without a rule.
- **Dumper:** `RoundWeight.STANDARD(0.05 x linked cargo size)` (`Mounted.java:729-738`):
  next kg under the small-support standard, next half ton otherwise. The link is
  the first unlinked variable `Cargo` in the dumper's own location, whatever the
  order (`MekFileParser.java:854-885`). A second dumper, a cargo in another
  location, no cargo, or only Liquid Storage gives zero.
- **Fire-control basis** (`MiscType.java:714-722`): weapon tonnage except
  anti-missile systems and non-support infantry weapons.

`variableEquipmentMass.ts` owns all of it: the ladder and fluid rules in
`resolveVehicleVariableMass`, `applyVehicleDumperWeights` (one pass, like the
sponson and pintle pass in `turret.ts`) and `isFireControlBasisWeapon`. The
support payload and the editor (`mountedWeight.ts`) call the same functions. The
support split reads the Java class from the registry: `isInfantrySupportWeapon`
(`ammunitionCompatibility.ts`, beside `isFireWeaponCategory`) matches
`InfantrySupport*` and `InfantryGrenade*`, which equals `F_INF_SUPPORT` on all 104
infantry-only registry weapons (static read of the pinned weapon classes). The BV
catalog carries the class as `subType`; the editor's items only in their `special`
source reference, so the predicate reads either. The AMS ids are the one
`AMS_WEAPON_IDS` in `equipmentConstants.ts`, shared with the equipment browser.

Not modelled: a dumper's `DWP`/squad adjustments and a cargo whose own mass is
unresolved.

## Manipulator and Nova CEWS spellings (pinned)

The BLK files name the manipulator `Manipulator (Non-Mech/Non-Battle Armor)`,
MegaMek's internal name (`EquipmentTypeLookup.java:342`); the catalog entry, 0.01 t
as `MiscType.java:7694-7703`, is named `...Non-BattleArmor)`. `Nova CEWS` is a
registered lookup name of NovaCEWS (`MiscType.java:6192-6193`); unit files mount
`NovaCEWS`, so it matters for hand-written and exported display names. Both are
lines in `NATIVE_IDENTITY_CORRECTIONS` (`equipmentBV/sourceLookupAliases.ts`),
the native-name owner where `novacews` already lives, so the loader, registry,
BV and printing paths agree.

## Native-handler validation ownership

`vehicleValidation.ts` exports `validateVehicleSourceRules` as the public vehicle
validation boundary. `sourceRules.ts` owns the existing Tank, VTOL and support
handler predicates; handlers pass their plain domain facts and keep service
mass-resolution warnings and cargo information at their existing boundary.
`equipmentValidation.ts` owns the equipment predicates formerly declared in the
facade. Every existing public equipment export remains available through it.

The shared `unitTonnage.ts` and `unitWeight.ts` helpers own the range and
total-weight comparisons, guards and diagnostic formatting.

## Combat-vehicle verifier rounded mass (`TestTank`)

`weightComposition.ts` reports `VehicleWeightBreakdown.verifierRounded: number | null`
for `TestTank` combat vehicles and combat VTOLs using the single shared
`roundStandardConstructionMass(exact)` owner (`roundedMass.ts`: nearest kg via
`Ceil.KILO`, then half-ton ceiling via `Ceil.HALF_TON`). Because
`computeNativeTankWeight` and `computeNativeVTOLWeight` return the breakdown
from `weightComposition.ts`, native combat paths publish the same field without
a second formula copy. Support vehicles (`TestSupportVehicle` uses gram-to-kg
rounding under 5 t and direct half-ton ceiling at 5 t and above), unsupported
unit types, and missing, negative, or overflowing exact sums keep
`verifierRounded: null`.

Local 0.01 t assessment (`assessUnitWeight`), `exact`, component terms,
`resolveVehicleChargedWeight`, remaining space, and validation rules remain
unchanged. `VehicleStatusBar` consumes `verifierRounded` through
`formatVehicleWeightHint` (`VehicleStatusBar.utils.ts`) on the existing
`Weight Free` tooltip (`title`) in full and compact layouts, appending a
supplemental `MegaMek verifier` mass only when supported and distinct from the
local allocated value (and tagging `(overweight)` when a locally passing design
exceeds the chassis limit in the verifier).

Sources: `TestEntity.java:147-150,339-341,355-357,993-1003,1078-1094,2069-2078`,
`Tank.java:3122-3123`, `VTOL.java:75,739-740`,
`TestSupportVehicle.java:756-775` and MML `StatusBar.java:182-204`.

## Extra crew seats

BLK `extra_seats`, `extraCrewSeats` in unit files and saved designs (written only
above 0). MegaMek 48fcb2f64 and MegaMekLab 62bf1936.

| Fact                                                                                                     | Source                                           |
| -------------------------------------------------------------------------------------------------------- | ------------------------------------------------ |
| 0.5 t each, as carrying space                                                                            | `TestTank.java:296-298`                          |
| One crew member each, so an otherwise uncrewed trailer is crewed                                         | `Compute.java:7664-7666`, `Tank.java:276-284`    |
| One item slot each; no other limit (the MegaMekLab spinner has no maximum)                               | `Tank.java:2676`, `TestTank.java:331-337`        |
| 100 C-bills each, inside the price multipliers                                                           | `CombatVehicleCostCalculator.java:189`           |
| No Battle Value; the MegaMekLab record sheet prints no crew count                                        | `PrintTank.java`                                 |
| Combat vehicles and VTOLs; support vehicles have seat bays and no loader or verifier reads this for them | `CVChassisView.java`, `BLKTankFile.java:135-137` |

`BLKVTOLFile` does not read the block although `BLKFile.java:1302-1304` writes it
for a VTOL; the app reads it for VTOLs so that an export reloads unchanged.
