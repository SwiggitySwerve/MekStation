# Small battle value rules

Pinned MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587` for every citation here.

## Improved heavy laser explosions

`validate-bv-crit-scan.ts` owns the critical-grid classification used by both
Mech BV paths. Improved heavy lasers incur one reduced deduction per critical
slot; ordinary heavy lasers do not. Both size/heavy word orders are recognized
through the critical-name normalizer. Ammunition is excluded, and CASE decisions
belong to `battleValueExplosivePenalties.ts`.

- `CLImprovedHeavyLaserLarge.java:57-60,74,81-86` defines the large laser's
  display/internal/lookup names, three slots, explosive flag and improved flag.
- `CLImprovedHeavyLaserMedium.java:57-61,74,80` and
  `CLImprovedHeavyLaserSmall.java:57-61,74,80` define the other size aliases,
  two/one slots and explosive flags.
- `MekBVCalculator.java:196-198,204-215` applies mount protection and the reduced
  penalty to improved lasers.

## Declared heat sinks

Engine capacity alone does not create heat sinks. The movement/heat input owner
(`validate-bv-movement-derived.ts`) caps its engine-integrated assumption at the
declared sink count, 10 and `floor(rating / 25)`, adds the double sinks found in
the critical grid, and never goes below the declared count.

`MtfFile.java:570-598` adds only expected sinks not already allocated;
`Mek.java:2198-2210` bounds that inventory by engine capacity;
`MekBVCalculator.java:313-315` starts heat efficiency at six plus capacity.

## Shaped-charge mortar ammunition

`validate-bv-ammo-overrides.ts` owns the legacy ammunition fallback values.
Shaped-charge mortar bins keep native fractional BV: sizes 1, 2, 4 and 8 use
1.2, 2.4, 3.6 and 7.2, for both tech bases. Each value is in the fallback list
once; represented catalog identities remain authoritative. The shared ammo-pool
owner groups and caps the resolved values without rounding them.

`AmmoType.java:11919-12130` defines the IS and Clan shaped-charge factories;
`BVCalculator.java:1189-1242` accumulates bins by native type/rack and builds the
weapon cap.

## Industrial Mech running heat

The heat-tracking owner charges zero running heat when the Mech adapter
identifies industrial structure. This flag is independent of the
industrial-cockpit offensive modifier. Jump heat and ordinary structure are not
affected.

`Mek.java:6348-6349,7361-7362` identifies industrial Meks by structure;
`Engine.java:715-724` supplies combat ICE and fuel-cell running heat and returns
zero for industrial Meks; `MekBVCalculator.java:338-355` chooses running or
jumping heat for heat efficiency.

## Chain drape movement

The critical scanner owns chain-drape presence. The Mech movement-input owner
subtracts one walking MP once when any cape, apron or poncho is present, clamped
at zero, before deriving run MP. Jump movement keeps the jet and wing rules. Do
not multiply the penalty by critical slots or locations.

`BipedMek.java:166-168`, `QuadMek.java:176-178` and `TripodMek.java:206-208`
apply the same walk penalty. `MPCalculationSetting.java:123-133` keeps it in BV
calculation; `Mek.java:1929-1936` tests for any working drape.

## Virtual Reality Piloting Pod

The source converter keeps the VRRP cockpit through the unit schema. The cockpit
mapper feeds `vrrp` to the total-BV owner, whose summary multiplier is 1.4
(`MekBVCalculator.java:469-473`, COCKPIT_VRRP). Defensive and offensive
aggregates are unchanged; the final integer rounding follows the multiplier.

## Split explosive mounts

Split explosive mounts keep all occupied locations in penalty inputs. The shared
`hasExplosiveEquipmentPenalty` policy decides protection; all slots are charged
when either location is exposed. Gauss criticals with one unambiguous
represented mount share its location membership; ambiguous multiple mounts use
the critical's own location. CASE predicates are not duplicated
(`MekBVCalculator.java:196-198,238-250`).
