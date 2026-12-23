# Weapon attack classification

weaponAttackBuilder.ts owns translation from a mounted simulation weapon to
IWeaponAttack. Its category inference uses the existing isMissileWeapon
contract in specialWeaponMechanics/missileMechanics.ts. It does not repeat
the family predicate or change catalog parsing.

Recognized missile names produce MISSILE even when capacity metadata is -1.
For other names the legacy fallback stays intact: capacity -1 means ENERGY;
otherwise ballistic-name substrings mean BALLISTIC and the rest mean MISSILE.
This remains incomplete inference, not a native equipment-type registry.

GameEngine, InteractiveSession AI and P2P declaration paths pass the builder's
category through gameSessionCore.attackToHit and toHit/stateHydration to the
Gunnery Specialist rule used for their rolls. Human InteractiveSession attacks
also declare through that boundary, and combatProjection.toHit forwards weapon
category when enriching committed declarations. The captured catalog changes
contain 154 ENERGY-to-MISSILE transitions. For an Energy specialist, the modifier
changes from -1 to +1; for a Missile specialist, +1 becomes -1. Ballistic
specialists and pilots without this ability retain their results. All other
builder fields, catalog data and resource policies are unchanged.

[The declaration calculator](gameSessionCore.attackToHit.ts) prices each mount
before clamping, including mounts in the same category. At seven hexes a
gunnery-4 pilot with no other modifiers needs 8 with a 3/6/9 profile and 6
with a 5/10/15 profile. A C3 spotter four hexes from the target changes
those numbers to 6 and 4. Each mount keeps its own applicable minimum and
specialist modifier. The volley summary remains available to older readers.
Resolution uses the optional per-mount results in declaration order. Older
events and equivalent single-category results can use the shared number.
See MegaMek `48fcb2f64a1b`, `ComputeToHit.java:79–87` and
`Compute.java:1311–1319,1480,1562–1587,1669–1674`.

Pinned MegaMek uses weapon flags for this rule:
[ComputeAbilityMods.java](https://github.com/MegaMek/megamek/blob/48fcb2f64a1b3f2d575707ce5653dad64927b587/megamek/src/megamek/common/actions/compute/ComputeAbilityMods.java#L127).
[MissileWeapon.java](https://github.com/MegaMek/megamek/blob/48fcb2f64a1b3f2d575707ce5653dad64927b587/megamek/src/megamek/common/weapons/missiles/MissileWeapon.java)
sets F_MISSILE; LRMWeapon and SRMWeapon inherit it. This source check supports
the classification and isolated modifier, not full native combat parity.

## Live weapon and attacker legality

`packages/engine/src/utils/gameplay/attackLegality.ts` is the single pure owner for live ranged
attack legality consumed by `weaponAttackBuilder.ts`,
`packages/engine/src/engine/InteractiveSession.actions.attackValidation.ts`, and
`packages/engine/src/engine/InteractiveSession.ai.ts`:

- **Live attacker operability and targetability (A2):** `checkAttackerOperability`
  and `checkTargetOnField` delegate directly to `getUnitOperability` /
  `getUnitLifecycle` (`packages/engine/src/utils/gameplay/unitOperability.ts`). Shutdown,
  unconscious pilot, retreated, ejected (including prior-phase ejections whose
  `lockState` reset on a later turn), and destroyed attackers are rejected;
  retreated, ejected, and destroyed targets are excluded from interactive
  declarations and AI enemy lists.
- **Per-mounted-equipment live legality (A1):** `getLiveWeaponLegality` checks
  static `weapon.destroyed`, live `componentDamage.weaponsDestroyed`,
  `destroyedEquipment`, canonicalized `destroyedLocations` (reusing
  `normalizeWeaponMountLocation` and `getFrontCombatLocation`), and
  `jammedWeapons`. `buildWeaponAttack` accepts optional `options.attackerUnit`
  so callers with live unit state drop inoperable mounts at build time while
  preserving backward compatibility for unit-less callers.
  `InteractiveSession.actions.attackValidation.ts` enforces the same owner in
  `initialAttackInvalidSession` (emitting `WeaponDestroyed` / `WeaponJammed`
  when no legal mount survives) and `classifyInteractiveAttackWeapons`
  (filtering inoperable mounts so legal sibling mounts still fire).
  `InteractiveSession.ai.ts` projects live weapon legality onto the `BotPlayer`
  planning snapshot via `applyLiveWeaponLegalityToWeapons`.
- **Duplicate weapon instance IDs (A6e):** `buildWeaponAttacks` defensively
  deduplicates repeated `weaponIds` in declaration order, and
  `initialAttackInvalidSession` rejects duplicate instance IDs within a
  declaration (`findDuplicateWeaponIds`) or reused across same-turn
  `AttackDeclared` events in a composed volley
  (`findAlreadyDeclaredWeaponIdsForTurn`).
- **Per-weapon indirect-fire LOS gate (A5):** `canWeaponFireIndirectly` and
  `firstBlockedDirectOnlyWeaponForIndirectShot` reuse `isIndirectFireCapable`
  (`packages/engine/src/utils/gameplay/indirectFire.ts`) so direct-only weapons (and indirect-
  capable weapons explicitly forced to `'Direct'` mode) fail `NoLineOfSight`
  independently and cannot ride an indirect shot when direct LOS is blocked.

Pinned MegaMek (`48fcb2f64a1b3f2d575707ce5653dad64927b587`) citations:

- Attacker operability: `ComputeToHitIsImpossible.java:267-269`,
  `Entity.java:2296-2303`, `Mounted.java:1449-1453`.
- Jammed / destroyed / location-destroyed / already-fired mounts:
  `ComputeToHitIsImpossible.java:1983-1992`,
  `Mounted.java:763-771,836-849,1438-1446`, `Entity.java:13871-13943`.
- Per-weapon indirect LOS evaluation: `ComputeToHit.java:169,412-477`,
  `ComputeToHitIsImpossible.java:532-535`.

Ammo readiness and quantity projection are separate work. Legacy fallbacks
for unrecognized names, torpedo names, native multi-SPA precedence and complete
catalog categories remain open. ID/name-dependent effects (including Weapon
Specialist and weapon quirks) still use the primary weapon for the volley; this
repair isolates category and live legality only. Parent-owned seams
(`InteractiveSession.actions.attack.ts`, `gameSessionCore.attack.ts`,
`SimulationRunner`, `gameState` `WeaponJammed` event replay, and P2P
`translateDeclareAttack`) consume the same public pure `attackLegality` API
through explicit follow-up splices. No browser, complete combat, source
serialization or full numerical-parity claim follows from these local repairs.

## Declared trajectory and family inputs

`requestedWeaponFireMode` reads a mount's direct or indirect choice before
consulting the indirect list. Selecting ammunition leaves that list available.
The runner uses `evaluateRunnerShotSight` both to choose an eligible primary
target and to check the actual shot. Only the latter can emit a refusal.
A friendly spotter can enable an automatic or indirect launcher on a
blocked line. A direct-only or forced-Direct mount stays unavailable.
With clear sight, automatic fire uses the direct line. An ordinary LRM set
to Indirect is refused. Neither refusal removes an eligible sibling. An
indirect shot cannot use C3. The [trajectory check](indirectFire.ts)
exempts mortars and a grounded spheroid's nose mount from this clear-line
restriction. It does not implement every artillery or blind-fire option.
Ground-to-air indirect fire is unavailable under the local deployment rules.
See MegaMek `48fcb2f64a1b`, `Compute.java:1319,1562–1568,7863–7878`,
`GameOptions.java:89,244`, `ComputeToHit.java:359–385,405–477` and
`ComputeToHitIsImpossible.java:532–535`.

The [vehicle pivot command](gameSessionVehiclePivot.ts) changes only the
secondary facing of the active vehicle before it fires. A locked, destroyed
or unchanged turret cannot pivot. [Recorded firing facts](recordedFiringFacts.ts)
detect any such change in the current attack phase, including a pivot
followed by a return to the starting facing. Recovery reads the same events.
Under the [MekStation rule](../../../../../openspec/specs/firing-arc-calculation/spec.md#requirement-vehicle-chin-turret-pivot-penalty),
the chin-turret mount alone takes +1 once during that turn. Only fixtures
set the explicit state flag. The session API records a facing event and
recovery reads it from the log. The UI, host intents and AI do not yet
request a pivot. Before exposing the command, decide how its active-unit
guard should interact with simultaneous attack declarations.

Weather calculations read both ability lists through `unitAbilityIds`.
The [AI projection](../../simulation/ai/AIShotProjection.ts) uses the same
combat facts and preserves the planner's scoring preferences.

`infantryKind` identifies conventional infantry and Battle Armor. Both
avoid the ranged attacker movement penalty. Battle Armor adds one to the
target number for a non-infantry attacker. See `ConvInfantry.java:92`,
`BattleArmor.java:69`, `Compute.java:2791–2794`, `ComputeToHit.java:129`
and `ComputeTargetToHitMods.java:321–324` at the same pin. See also the
[flight and crew rules](combatAirborne.RULES.md).

[Infantry at zero range](infantry/ranged.ts) checks the unit and the
individual mount. A conventional platoon can use a recognized personal
weapon there. Field pieces and TAG do not qualify. Battle Armor can use a
suit mount, retaining its own minimum range. Only a personal weapon uses
the infantry table. The platoon's recorded secondary can add point-blank
or support penalties once each. The burst benefit comes from the primary.
The personal weapon can fire without a separate ammunition bin. An explicit
empty bin still prevents firing. See `Compute.java:1317,1538–1548,1676–1686,1724–1875`,
`InfantryWeapon.java:191–195` and `BLKInfantryFile.java:131–155`.
The represented loadout omits disposable-weapon encumbrance. Other zero-range
exceptions for airborne attacks, bombing, grounded spheroids and grappling
are outside this check.

The [sensor rules](protomech/sensorRestrictions.RULES.md) determine each
ProtoMech mount's eligibility after C3. [Grounded DropShips](lineOfSight.RULES.md)
use separate geometry for range, line of sight, firing arc and incoming side.

`nativeAttackHitEvents.ts` collects vehicle, ProtoMech and aerospace hit events in
sequence, including at most one destruction credit per target. Sessions
append them to the owned log. The autonomous runner applies them to its own
state without wrapping that state in a session or rolling the hit again.
