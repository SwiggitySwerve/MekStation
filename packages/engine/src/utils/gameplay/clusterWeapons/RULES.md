# Cluster table ownership

`hitTable.ts` owns cluster counts and both lookup policies. `resolution.ts`
preserves its public lookup export by forwarding to that owner, and the
`clusterWeapons.ts` facade re-exports the `clusterWeapons/index.ts` barrel
instead of keeping a second export list. The owner imports no types or
consumers. `lookupClusterHitsFloor` has floor selection and invalid-roll zero,
while gameplay keeps its ceiling fallback and integer-roll clamping. Each
refactor precedes numerical corrections and has separate unchanged-output
evidence.

## What kind of weapon a mount is

`../weaponTypeText.ts` owns that question for every caller here and in the
battle rules: it reads the weapon's catalog name. The mount id starts with the
unit's id, and variants are named after weapons, so the id of a Medium Laser on
a Hunter (LRM10) also says `lrm10`. The id counts only for a mount without a
name.

## Machine gun arrays

`../machineGunArrays.ts` links an array to its guns, which fire only through it
while it works. The array's name ends in the number of guns that fire,
`Machine Gun Array (3)`; `clusterRackSize`, `roundsPerShot` and the previews
read that number. The hits all strike one location (MGAWeaponHandler.java).

## Native integer racks

Reference: MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587`,
`megamek/src/megamek/common/compute/Compute.java`,
`calculateClusterHitTableAmount`. Actual JVM observations define rolls 2-12 for
integer racks 1-20. Add columns 1, 11, 13, 14, 16, 17, 18 and 19 and correct eleven
cells in existing columns 3, 7, 8 and 9. Columns 2, 4, 5, 6, 10, 12, 15 and 20
keep every value. Every supported hit count is between one and its rack size.

All shared consumers receive corrected counts: missile/AMS resolution, selected
autocannon rates, battle-armor damage/vibroclaws and expected-damage previews.
This changes combat outcomes for affected racks, including existing SRM 3 and
RAC 3 use. The expected-damage caches derive from the same table.

The one-roll gameplay lookup keeps its old selection for fractional, nonpositive, nonfinite and
untabulated sizes. Validation keeps its floor policy, capped at the 20 column
for untabulated sizes. Neither policy is native parity for unsupported inputs.
Fractional/nonfinite rolls, complete ProtoMech combat, ammo
eligibility/consumption and full source BV remain unverified; this prerequisite
does not make PR #2408 merge-ready.

## Large racks (21-30 and 40)

`Compute.clusterHitsTable` (Compute.java:164-195) also has rows for every
integer rack 21-30 and for 40. `missilesHit` (:5579-5583) and
`calculateClusterHitTableAmount` (:5599-5606) read an exact row with one roll,
so MRM 30 and MRM 40 use their own rows instead of the 20 column (roll 7: 18
and 24 hits, not 12). Those rows were generated from the pinned source, and
the same run checked every existing 1-20 cell against it. Both lookups,
`CLUSTER_SIZES` and the expected-damage caches now include them. Session
(`resolveMissileClusterDamage`), runner (`resolveSpecialProjectileHit`),
selected-AMS, battle-armor and preview consumers receive them unchanged in
form. MRM 30 and 40 previews at p = 0.5 are now 9.5 and 12.69, matching
MegaMek.

For an unlisted positive integer, `clusterParts` takes the largest listed
rack that fits and repeats for the remainder (Compute.java:5584–5594).
A rack of 35 rolls independently for 30 and 5. AMS uses the same rolls
before and after its modifier. The preview adds the independent means and
variances. Callers with a single supplied roll keep the old fallback column
for compatibility. An invalid roll with no table row produces zero hits.

## Total-to-projectile damage

`projectileDamage.ts` owns `damageForProjectiles(totalDamage, rackSize,
landedProjectiles)`, the conversion from the launcher total hydrated into
`IWeapon.damage` (LRM 16 = 16) to the damage of the projectiles that landed.
The runner's missile-cluster and Streak resolution and the selected-AMS session
cluster share it, with outputs unchanged. Code whose input is already damage per
hit (`resolution.ts`, `streak.ts`, battle-armor `damagePerMissile`,
`missileMechanics.ts`) does not use it. The single-missile AMS path
(`weaponAttackAMS.ts`, `projectileCount === 0 ? 0 : damage`) is the same
conversion for a rack of one, written as a conditional; it stays separate
because the owner would return `NaN` for non-finite damage where it returns 0.

## Missile rack identification

`missileRack.ts` owns `missileRackSize(weaponId, weaponName)` and
`isMissileClusterWeapon(weaponId, weaponName)`: the rack read from the
mount-stripped id, the full id, then the name, and the LRM/SRM/MRM/ATM/MML
family check. The runner's missile-cluster and Streak resolution and the
selected-AMS session cluster used separate copies with identical behavior and
now share it; a test freezes both copies as oracles over the whole weapon
catalog. The family list mirrors `isMissileWeapon`. That mirror is temporary:
`missileRack.ts` cannot import `specialWeaponMechanics` (which imports this
module's facade), but `missileMechanics` can import `missileRack.ts` directly,
so a follow-up should make this file the one family owner. UAC, RAC and LB-X are not
missiles here; their rack and rate-of-fire contracts are separate.

## Damage previews

`damage/expectedDamage.ts` now reads missile racks through that owner and the
total through `damageForProjectiles`. For a hydrated missile cluster weapon the
preview is `p x E[hits(rack)] x d` with `d` = total / rack (LRM 16 at p = 0.5:
5.2083, SD 5.5526) and the variance `d^2 (p Var(C) + p(1-p) E[C]^2)`; a Streak
launcher previews `p x total` and `sqrt(p(1-p)) x total`. Pinned MegaMek
`48fcb2f6`: `Compute.calculateClusterHitTableAmount` (Compute.java:5599),
`MissileWeaponHandler.calcDamagePerHit` (1 per LRM/MRM missile, :308),
`SRMHandler.calcDamagePerHit` (2, :66), `ATMHandler.calcDamagePerHit` (2, 3 high
explosive, 1 extended range, :78), `StreakHandler.calcHits` (whole rack on a
lock, :97) and MegaMek's own `DamageProfile.expectedClusterHits` (:457).

The preview also applies the fixed column changes of the weapon: MRM -1, ATM +2
(`ATMHandler.java:236-252`, lost to ECM or the firer's own stealth), prototype
rocket launchers -1 (`PrototypeRLHandler`) and the range shift of a
Hyper-Assault Gauss rifle (+2 to short range, -2 beyond medium,
`HAGWeaponHandler.calcHits`).

Not corrected, left open: UAC/RAC/LB-X previews (no firing-mode input), Artemis
and Narc in the preview, ATM extended-range and high-explosive damage (every ATM
hydrates as standard 2 per missile), MML's LRM/SRM mode (hydrated as SRM
damage), and `critProbability`'s one location roll per landed missile.

## Committed (interactive and host) missile attacks

`resolveMissileClusterDamage` in `gameSessionAttackResolution.ams.ts` resolves a
committed missile attack that has no selected AMS: each part gets a 2d6 cluster roll (drawn
after the to-hit roll and before the hit-location roll, like the selected-AMS
path). `countClusterHits` totals the hits and
`damageForProjectiles` turns the hydrated launcher total into their damage.
Streak lands every missile on a hit and rolls nothing. Before this the whole
launcher total landed (LRM 20 = 20).

## Damage groups

`projectileDamageGroups` splits the landed damage, and every group rolls its
own location and takes its own cover (`WeaponHandler.java:1126-1236`,
`:1682-1692`). The session, the host and the runner share it.

| Weapon                                      | Group            | MegaMek                                                     |
| ------------------------------------------- | ---------------- | ----------------------------------------------------------- |
| LRM, MRM, rocket launcher, Streak LRM, HAG  | 5 points         | `MissileWeaponHandler.java:303`, `StreakLRMHandler.java:90` |
| SRM, Streak SRM, MML as SRM                 | 1 missile (2)    | `SRMHandler.java:82`, `StreakHandler.java:92`               |
| ATM                                         | 6 points         | `ATMHandler.java:123-125`, `CoreRulesWeapons.java:62-64`    |
| LB-X cluster (simulator only)               | 1 pellet         | `WeaponHandler.java:599`                                    |
| Thunderbolt and every weapon without a rack | the whole damage | `ThunderBoltWeaponHandler.java`                             |

One shot stays one `AttackResolved` event. With more than one group it carries
`hitGroups` (a group without a location was stopped by cover); `damage` is what
landed and `location` the first location struck. A `DamageApplied` follows for
each group. Events without `hitGroups` landed in one location, as before.

Not modelled: cluster rolls outside AMS have no separate audit record. Mortars
have no cluster roll until the catalog carries 2 per shell.

## LB-X cluster rounds and rates of fire

`autocannonFire.ts` owns both cluster rolls: `rateOfFireHits` (Ultra, Rotary,
rapid fire) and `clusterRoundPellets` (LB-X), with the pilot's Sandblaster,
Cluster Master or Cluster Hitter and a Low Profile glancing blow. Only the
simulator calls them. A player's battle has no way to choose either fire, so
those guns fire one slug or one shot there. To offer the choice:

- A mode value: `WeaponFireMode` is Direct, Indirect or Heat, and so is the
  server's intent schema (`types/multiplayer/Protocol.ts`). `weaponFireModes`
  lists what the weapon panel shows. The mode tables (`buildCatalogFiringModes`,
  `simulation/runner/UnitHydrationWeapons.ts`) are on the simulator's weapons only.
- Declaration: heat for each shot, and -1 to hit for an LB-X cluster round.
- Ammunition: one round for each shot, cut to the rounds left. An LB-X needs
  its slug and cluster bins told apart: `lb-10-x` and `lb-10-x-cluster` bins
  both feed the gun, so today's slug can draw a cluster round, here and in the
  simulator.
- Jams: `autocannonJamThreshold` is in the runner, a player's battle records no
  jam from firing, and neither has the action that clears a jammed Rotary gun.
- Resolution: `prepareWeaponHit` turns the roll into damage groups, one for
  each pellet or shot.
- Preview: `clusterProfile` (`damage/expectedDamage.ts`) has no mode.

## Guidance

`missileGuidance.ts` supplies the same shot facts to the session and the
runner. The fired bin identifies compatible ammunition when its catalog
ID is present. Legacy opaque IDs retain the existing eligibility. Artemis
takes precedence over Narc even if ECM suppresses the bonus. Indirect LRM
fire skips both. Low Profile requires a glancing roll at the attack number
or one above it. The current paths consume the supplied unit quirks.
Core Rules supplies the default MRM modifier of −1.

See MegaMek `48fcb2f64`, MissileWeaponHandler.java:145–245,
LRMHandler.java:248–343, WeaponHandler.java:2345–2346,2445–2449,
BasicGameOptions.java:44–45 and CoreRulesWeapons.java:122–127.
