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

The UI ammo chip (`AttackIntentComposer.model.ts`) keeps its unreachable
`Infinity` arm; that file has another owner.
