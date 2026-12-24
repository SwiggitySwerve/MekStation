# Battle value movement rules

Pinned MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587` for every citation here.

## Offensive speed factor

`battleValueMovement.ts` owns the offensive speed exponent and rounding in
`calculateOffensiveSpeedFactorForMP`: `1 + (mp - 5) / 10` raised to 1.2 and
rounded to two decimal places (`BVCalculator.java::offensiveSpeedFactor`). Each
unit family selects its effective movement points first. The Run/Jump/UMU entry
point `calculateOffensiveSpeedFactor` selects Run plus half the greater of Jump
and UMU, rounded; Mechs, vehicles and ProtoMechs use it (ProtoMechs with UMU
zero). Aerospace passes maximum thrust to the kernel.

## Standard TMM thresholds

`packages/engine/src/constants/movement.ts` owns the standard bracket table and
the pure `getTMMByUpperBound` selector, including its negative, fractional and
nonfinite behavior. `battleValueMovement.calculateTMM` is the one Battle Value
TMM.

The defensive calculator uses actual movement values. It compares running TMM
plus the caller's bonus, positive jump TMM plus one and unmodified underwater
TMM (`BVCalculator.java:651-687`). A jump can reach seven while the inverse
lookup `getMinimumMPForTMM` caps unmatched values at 25 MP, the minimum of the
last bracket. The calculator never converts a modifier back to MP.

The public `calculateVehicleTMM` wrapper keeps effective MP and submarine
overrides, the unconditional VTOL running bonus and the positive-only jump
guard, including NaN rejection. The separate `calculateVehicleBVDefensiveTMM`,
used only by vehicle defense, uses flank MP, guards zero movement and adds one
for moving VTOL/WiGE and two for represented uniform stealth. Within BV
arithmetic, the submarine override applies only to offensive selection.

Gameplay to-hit reads the same table through its constants facade, with explicit
lower and upper bounds and stationary/zero guards. These input contracts stay
separate. The gameplay movement helper delegates to the to-hit owner.

Optional MaxTech movement brackets and invalid-input admission are outside this
default construction contract.

## Mech heat and movement inputs

`deriveBvHeatAndMovement` owns heat capacity and movement inputs for Mech BV.
`mechMovement.ts` owns running arithmetic for the guarded BV caller and the
`movementCalculations.ts` facade. Callers keep their own walk adjustments: BV
applies TSM, shield and chain-drape effects before calculating run.

`calculateMechRunMP` uses `ceil(walk * 1.5)`, `walk * 2` with either booster and
`ceil(walk * 2.5)` with both, then subtracts the hardened-armor run penalty
(`Entity.java:4015-4016`, `MPBoosters.java:79-86`,
`Mek.java:1748-1761,6669-6671`).

The facade keeps `calculateRunMP`'s nonpositive clamp. Improved jump caps do not
clamp their input. The legacy enhancement preview uses floor rounding and a flat
bonus; it is a separate compatibility policy, not the pinned BV calculation.

`partialWingBonus` owns the tonnage-sensitive jump bonus. Jet callers keep their
own guards, critical counts and already-included bonus rule.

`parseEquipmentSizeNumber` in `utils/equipment/equipmentSize.ts` owns the
decimal equipment size token grammar. The ProtoMek parser keeps its own trimming
and error policy.

Mechanical boosters use the first mount's rounded size, never repeated critical
slot counts. BV movement takes the greater of jets and boosters; only jet
movement contributes jump heat. Partial wings apply to either movement source.
Large shields suppress boosters and medium shields reduce booster MP. The Mech
calculator consumes these inputs for both live units and strict comparison
(`BVCalculator.java:333-334`, `Mek.java:1883-1926,2036-2056`,
`MekBVCalculator.java:338-345`).
