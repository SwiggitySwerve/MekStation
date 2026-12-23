# Standard heat phase: shared owners

The interactive session (`gameSessionHeat.*`) and the simulation runner
(`simulation/runner/phases/postCombatHeat*.ts`) apply the same heat rules
through these owners:

- `getEngineCriticalHeat` (`constants/heat.ts`): engine-critical heat.
- `getHeatShutdownCheck` (`shutdownStartup.ts`): automatic, inactive-crew or
  rolled shutdown.
- `getAmmoExplosionTN` (`constants/heat.ts`): the ammunition avoid number;
  `HeatManagement.getAmmoExplosionRisk` delegates to it.
- `createShutdownPSR` plus `REACTOR_SHUTDOWN_PSR_MODIFIER`
  (`pilotingSkillRolls/`): the reactor-shutdown PSR.

The consolidation was checked on its own before any correction: the Phase 2
reds and every other suite were unchanged.

Pinned MegaMek: `48fcb2f64a1b3f2d575707ce5653dad64927b587`.

- `Mek.java:2242-2254`: 5 heat per engine critical only while
  `!isShutDown()`. `HeatResolver.java:363` applies it before the restart step,
  so the shutdown state at the start of the heat phase decides. The partial
  repair (+8) and the fusion-engine check are not modelled.
- `HeatResolver.java:706-712`: an inactive crew at heat 14-29 shuts down with
  no roll and no PSR. `pilotConscious` stands for `Crew.isActive()`. The event
  matches the existing automatic form (`targetNumber` Infinity, roll 0). The
  heat-30 shutdown (`:693-704`) still queues the PSR.
- `HeatResolver.java:700/:746`, `TWGameManager.java:18399-18401` and
  `TargetRoll.java:85, 276-294`: the reactor-shutdown PSR target is piloting
  plus modifiers plus 3, not a fixed 3. The +3 is keyed on the trigger, so
  `PSRTriggered` payloads stay unchanged (`additionalModifier` 0) and pending
  PSRs rebuilt from recorded events resolve the same way.
- `HeatResolver.java:805-806`: the standard scale has no automatic ammunition
  explosion; 28+ rolls against 8, minus Hot Dog. `:807-811`: the MaxTech
  (TacOps) scale adds +2 at 35, 40 and 45. The session and the runner pass
  their MaxTech flag. MaxTech's automatic shutdown at 50 (`:618-623`) is not
  modelled; shutdown stays automatic at 30.

## Water cooling

Both paths use `workingHeatSinkCapacity` and `getWaterCoolingBonus` in
`heat.ts`. At depth two or greater, or prone in water, the bonus equals
working dissipation up to six (MegaMek `48fcb2f64`, `Mek.java:2408-2429`).
Three double sinks with one destroyed give four base and four extra.
The interactive resolver accounts for cooling once during dissipation.
Its separate terrain heat callback supplies heating only.

For a standing unit in depth-one water, `legHeatSinkCapacity` counts
working leg mounts, including front legs on a quad. See Mek.java:2431–2447.
A double sink occupying two cells counts once. A destroyed, missing or
breached cell disables that mount. Known zero capacity gives zero extra.
Absent or actuator-only leg manifests retain the local +2 estimate.

## Weapon firing heat and rejected shots

`firingHeatForUnit` (`gameSessionHeat.sources.ts`) pairs each `AttackDeclared`
weapon slot with turn-scoped resolution outcomes via `analyzeTurnAttackLifecycle`
(`attackResolutionLifecycle.ts`), the same lifecycle owner used by
`resolveAttack` (`gameSessionAttackResolution.ts`).

- Pinned MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587`:
  - `ComputeToHitIsImpossible.java:176-178` and `ComputeToHit.java:525-527`:
    out-of-ammo (and other impossible attacks) produce `TargetRoll.IMPOSSIBLE`.
  - `WeaponHandler.java:982-988, 1039-1041, 2075-2094`: impossible shots return
    before `addHeat()` and `addHeat()` explicitly skips `TargetRoll.IMPOSSIBLE`,
    so rejected shots generate no weapon firing heat. Shots that actually fire
    and miss (including indirect-fire spotter-lost auto-misses, which still
    emit `AttackResolved`) still generate firing heat.
- Resolution-stage rejections (`OutOfAmmo` per weapon, resolution `SameHex`
  with `weaponId === undefined`, and post-`AttackLocked` `WeaponDestroyed` /
  `WeaponJammed`) exclude the rejected weapon slot from firing heat.
- Unrelated declaration-time `AttackInvalid` commands (prior to declaration, or
  declaration-only reasons such as `OutOfRange`, `OutOfArc`, `NoLineOfSight`,
  `InvalidTarget`, `SameHex` with a weapon id, or pre-lock rejections) do not
  cancel firing heat for a valid `AttackDeclared`.
- Legacy compatibility: unresolved `AttackDeclared` slots (sessions that jump
  from `declareAttack` to `resolveHeatPhase` without calling `resolveAllAttacks`)
  retain firing heat unless paired with a resolution-stage rejection.
- Compact `AttackDeclared` fallback (A9e): when `payload.weaponAttacks` is
  omitted or empty (for example v1 compact `SimulationRunner` logs),
  `firingHeatForUnit` reads `slot.resolvedHeat` paired from same-turn
  `AttackResolved.payload.heat` by `analyzeTurnAttackLifecycle`.
  - Positive `resolvedHeat` applies weapon cooling quirks keyed by `slot.weaponId`.
  - Zero `resolvedHeat` (including Streak misses per MegaMek `48fcb2f64`
    `StreakHandler.java:181-185,195-199`, where lock-on failures skip
    `addHeat()` while still marking the mount used for physical gates)
    contributes `0` heat without quirk inflation.
  - Rejected slots (`OutOfAmmo`, resolution `SameHex`, post-lock
    `WeaponDestroyed` / `WeaponJammed`) contribute `0` heat without warning.
  - Genuinely unresolved compact slots (`resolvedHeat === undefined`) never
    invent heat; they contribute `0` and emit a single warning per declaration.
  - Enriched `payload.weaponAttacks` declarations charge the declared heat once.
    They read `slot.resolvedHeat` only to skip a shot that reports 0, a Streak
    launcher that did not lock on. `missSpendsAmmoAndHeat`
    (`clusterWeapons/streak.ts`) owns that rule for live and simulated fire.

## Turn weapon usage (Option C pure event-log owner)

`attackResolutionLifecycle.ts` exports `deriveTurnWeaponUsage`,
`deriveTurnWeaponUsageForAllUnits`, and `resolveEventsForState` so spotter
eligibility, physical limb restrictions, and replay recovery share one pure
owner without mutating `IGameState` or breaking v1/v2 replay digests:

- Offensive usage (`offensiveWeaponIds`, `attackedThisTurn`,
  `attackingUnitIds`) includes non-rejected same-turn `AttackDeclared` slots
  (pending or resolved, including fired misses and Streak lock-on failures) and
  excludes reactive defender `AMSInterception` events (MegaMek `48fcb2f64`
  `Entity.java:11990-11998`, `ComputeToHit.java:1695-1699`,
  `Compute.java:1159-1162`).
- Effective physical weapon usage (`effectiveWeaponsFiredThisTurn`) is the
  ordered, deduplicated union of `offensiveWeaponIds`, same-turn defender
  `amsWeaponIds`, and residual `unitState.weaponsFiredThisTurn` entries
  (MegaMek `48fcb2f64` `Entity.java:5508-5522`, `WeaponHandler.java:2068-2073`,
  `StreakHandler.java:181-185`, `MissileWeaponHandler.java:592-608`).
- State-only synthetic fixtures without events retain non-AMS entries in
  `unitState.weaponsFiredThisTurn`.

The UI ammo chip (`AttackIntentComposer.model.ts`) keeps its unreachable
`Infinity` arm; that file has another owner.

## Heat from outside

`damage/targetHeat.ts` owns the heat a hit puts on its target (plasma weapons,
flamers set to heat, inferno missiles), for the session and the runner. The hit
records it as `targetHeat` on `AttackResolved`; the fold keeps it in
`pendingExternalHeat` until the target's Heat Phase, where `externalHeatTaken`
allows 15 points a turn, the heat of a fire on the hex included
(`HeatResolver.java:260-266, 464-473`). Older recordings carry no `targetHeat`
and replay unchanged.
