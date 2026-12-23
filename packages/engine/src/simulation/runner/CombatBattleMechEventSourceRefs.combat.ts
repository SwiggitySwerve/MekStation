/** @spec openspec/specs/combat-catalog-rules-parity/spec.md */
import type { ICombatFeatureSourceReference } from './CombatFeatureSourceReference';

import { interactivePsrResolutionRef } from './CombatLifecycleSupport.sourceRefs';
import { remappedMekStationDeviationSourceRef as mekstationDeviationSourceRef } from './CombatRemappedSourceReference';

export const BATTLEMECH_RANGED_ATTACK_EVENT_SOURCE_REFS = [
  mekstationDeviationSourceRef(
    'MekStation combat event factories create AttackDeclared, AttackLocked, AttackResolved, and AttackInvalid payloads.',
    'packages/engine/src/utils/gameplay/gameEvents/combat.ts',
    'L22-L353',
  ),
  mekstationDeviationSourceRef(
    'MekStation session core appends AttackDeclared, indirect-fire marker events, and AttackLocked events.',
    'packages/engine/src/utils/gameplay/gameSessionCore.ts',
    'L564-L639',
  ),
  mekstationDeviationSourceRef(
    'MekStation runner weapon attack phase emits AttackInvalid, AttackDeclared, AttackResolved, AmmoConsumed, AMSInterception, and special marker events.',
    'packages/engine/src/simulation/runner/phases/weaponAttack.ts',
    'L395-L1320',
  ),
  mekstationDeviationSourceRef(
    'MekStation runner hit resolution emits AttackResolved and follows with damage, ammo, and marker event side effects.',
    'packages/engine/src/simulation/runner/phases/weaponAttackHitResolution.ts',
    'L58-L306',
  ),
  mekstationDeviationSourceRef(
    'MekStation runner hit early-return helpers emit zero-projectile, partial-cover leg-miss, designator marker, and plasma-cannon AttackResolved side effects before normal damage resolution.',
    'packages/engine/src/simulation/runner/phases/weaponAttackHitResolutionEarlyReturns.ts',
    'L76-L353',
  ),
] satisfies readonly ICombatFeatureSourceReference[];

export const BATTLEMECH_INDIRECT_FIRE_EVENT_SOURCE_REFS = [
  mekstationDeviationSourceRef(
    'MekStation combat event factories create IndirectFireSpotterSelected, IndirectFireNarcOverride, IndirectFireForwardObserver, and IndirectFireSpotterLost payloads.',
    'packages/engine/src/utils/gameplay/gameEvents/combatIndirectFire.ts',
    'L27-L346',
  ),
  mekstationDeviationSourceRef(
    'MekStation session core appends indirect-fire NARC override, spotter selection, and Forward Observer events during declaration.',
    'packages/engine/src/utils/gameplay/gameSessionCore.ts',
    'L596-L630',
  ),
  mekstationDeviationSourceRef(
    'MekStation interactive attack resolution appends IndirectFireSpotterLost before the final AttackResolved event when a selected spotter is destroyed.',
    'packages/engine/src/utils/gameplay/gameSessionAttackResolution.ts',
    'L156-L217',
  ),
] satisfies readonly ICombatFeatureSourceReference[];

export const BATTLEMECH_DAMAGE_EVENT_SOURCE_REFS = [
  mekstationDeviationSourceRef(
    'MekStation combat event factories create DamageApplied, LocationDestroyed, TransferDamage, and ComponentDestroyed payloads.',
    'packages/engine/src/utils/gameplay/gameEvents/combatDamage.ts',
    'L19-L368',
  ),
  mekstationDeviationSourceRef(
    'MekStation runner hit resolution emits AttackResolved, DamageApplied, LocationDestroyed, TransferDamage, CriticalHit, CriticalHitResolved, ComponentDestroyed, PSRTriggered, PilotHit, and UnitDestroyed chains.',
    'packages/engine/src/simulation/runner/phases/weaponAttackHitResolution.ts',
    'L188-L397',
  ),
  mekstationDeviationSourceRef(
    'MekStation interactive attack resolution emits damage, transfer, critical, PSR, pilot, and destruction events after valid hit resolution.',
    'packages/engine/src/utils/gameplay/gameSessionAttackResolution.ts',
    'L256-L474',
  ),
] satisfies readonly ICombatFeatureSourceReference[];

export const BATTLEMECH_CRITICAL_EVENT_SOURCE_REFS = [
  mekstationDeviationSourceRef(
    'MekStation status event factories create CriticalHitResolved payloads.',
    'packages/engine/src/utils/gameplay/gameEvents/statusCritical.ts',
    'L1-L331',
  ),
  mekstationDeviationSourceRef(
    'MekStation runner critical-hit helper emits CriticalHit before CriticalHitResolved and ComponentDestroyed payloads.',
    'packages/engine/src/simulation/runner/phases/weaponAttackCriticalEvents.ts',
    'L47-L152',
  ),
  mekstationDeviationSourceRef(
    'MekStation heat critical damage path emits CriticalHit, CriticalHitResolved, ComponentDestroyed, PSRTriggered, PilotHit, and UnitDestroyed chains.',
    'packages/engine/src/simulation/runner/phases/heatCriticalDamage.ts',
    'L65-L270',
  ),
] satisfies readonly ICombatFeatureSourceReference[];

export const BATTLEMECH_HEAT_EVENT_SOURCE_REFS = [
  mekstationDeviationSourceRef(
    'MekStation heat event factories create HeatGenerated and HeatDissipated payloads.',
    'packages/engine/src/utils/gameplay/gameEvents/statusHeat.ts',
    'L1-L124',
  ),
  mekstationDeviationSourceRef(
    'MekStation lifecycle status event factories create PilotHit and UnitDestroyed payloads.',
    'packages/engine/src/utils/gameplay/gameEvents/statusLifecycle.ts',
    'L1-L166',
  ),
  mekstationDeviationSourceRef(
    'MekStation critical/ammo status event factories create AmmoExplosion payloads.',
    'packages/engine/src/utils/gameplay/gameEvents/statusCritical.ts',
    'L1-L331',
  ),
  mekstationDeviationSourceRef(
    'MekStation heat status-check factories create ShutdownCheck and StartupAttempt payloads.',
    'packages/engine/src/utils/gameplay/gameEvents/statusChecksHeat.ts',
    'L1-L132',
  ),
  mekstationDeviationSourceRef(
    'MekStation ammo status-check factory creates AmmoConsumed payloads.',
    'packages/engine/src/utils/gameplay/gameEvents/statusChecksAmmo.ts',
    'L1-L77',
  ),
  mekstationDeviationSourceRef(
    'MekStation PSR status-check factories create PSRTriggered payloads used by heat checks.',
    'packages/engine/src/utils/gameplay/gameEvents/statusChecksPsr.ts',
    'L1-L170',
  ),
  mekstationDeviationSourceRef(
    'MekStation interactive heat resolution appends heat generation, heat dissipation, startup, shutdown, ammo explosion, ammo consumption, PSR, pilot, and destruction events.',
    'packages/engine/src/utils/gameplay/gameSessionHeat.ts',
    'L345-L1013',
  ),
  mekstationDeviationSourceRef(
    'MekStation runner heat threshold helper emits HeatEffectApplied events for Total Warfare heat thresholds.',
    'packages/engine/src/simulation/runner/phases/heatThresholdEvents.ts',
    'L1-L65',
  ),
] satisfies readonly ICombatFeatureSourceReference[];

export const BATTLEMECH_PSR_EVENT_SOURCE_REFS = [
  mekstationDeviationSourceRef(
    'MekStation PSR status-check factories create PSRTriggered and PSRResolved payloads.',
    'packages/engine/src/utils/gameplay/gameEvents/statusChecksPsr.ts',
    'L1-L170',
  ),
  mekstationDeviationSourceRef(
    'MekStation unit-state status-check factories create UnitFell, UnitStuck, and UnitStood payloads.',
    'packages/engine/src/utils/gameplay/gameEvents/statusChecksUnitState.ts',
    'L1-L213',
  ),
  interactivePsrResolutionRef(
    'MekStation interactive PSR resolver emits PSRResolved, UnitFell, UnitStuck, PilotHit, UnitDestroyed, and UnitStood paths.',
  ),
  mekstationDeviationSourceRef(
    'MekStation runner PSR event helpers emit PSRResolved for every queued check.',
    'packages/engine/src/simulation/runner/phases/postCombatPsrEvents.ts',
    'L15-L62',
  ),
  mekstationDeviationSourceRef(
    'MekStation runner PSR phase resolves queued PSRs, failed falls, failed bog-down stuck outcomes, and pilot-death UnitDestroyed events.',
    'packages/engine/src/simulation/runner/phases/postCombatPsr.ts',
    'L60-L202',
  ),
  mekstationDeviationSourceRef(
    'MekStation runner heat lifecycle emits shutdown checks and queues shutdown PSRs after heat shutdown.',
    'packages/engine/src/simulation/runner/phases/postCombatHeatLifecycle.ts',
    'L98-L160',
  ),
  mekstationDeviationSourceRef(
    'MekStation runner stand-up helper emits PSRTriggered, PSRResolved, and UnitStood events.',
    'packages/engine/src/simulation/runner/phases/movementStandUp.ts',
    'L33-L80',
  ),
] satisfies readonly ICombatFeatureSourceReference[];

export const BATTLEMECH_PHYSICAL_EVENT_SOURCE_REFS = [
  mekstationDeviationSourceRef(
    'MekStation physical event factories create PhysicalAttackDeclared and PhysicalAttackResolved payloads.',
    'packages/engine/src/utils/gameplay/gameEvents/statusPhysical.ts',
    'L1-L224',
  ),
  mekstationDeviationSourceRef(
    'MekStation runner physical event helpers emit PhysicalAttackDeclared and PhysicalAttackResolved payloads.',
    'packages/engine/src/simulation/runner/phases/physicalAttackEvents.ts',
    'L18-L73',
  ),
  mekstationDeviationSourceRef(
    'MekStation runner physical attack phase emits declarations, resolved hits/misses/rejections, displacement, fall, and PSR fallout events.',
    'packages/engine/src/simulation/runner/phases/physicalAttack.ts',
    'L448-L605',
  ),
  mekstationDeviationSourceRef(
    'MekStation interactive physical resolver emits PhysicalAttackResolved, DamageApplied, PSRTriggered, and UnitFell outcomes from PhysicalAttackDeclared records.',
    'packages/engine/src/utils/gameplay/gameSessionPhysical.ts',
    'L360-L1082',
  ),
] satisfies readonly ICombatFeatureSourceReference[];

export const BATTLEMECH_SPECIAL_PROJECTILE_EVENT_SOURCE_REFS = [
  mekstationDeviationSourceRef(
    'MekStation runner AMS helpers resolve cluster and single-missile interception payloads before AMSInterception emission.',
    'packages/engine/src/simulation/runner/phases/weaponAttackAMS.ts',
    'L69-L160',
  ),
  mekstationDeviationSourceRef(
    'MekStation runner weapon attack phase converts AMS interception results into AMSInterception events.',
    'packages/engine/src/simulation/runner/phases/weaponAttack.ts',
    'L395-L475',
  ),
  mekstationDeviationSourceRef(
    'MekStation runner designator marker helper emits DesignatorMarkerApplied events for NARC, iNARC, and TAG state mutations.',
    'packages/engine/src/simulation/runner/phases/weaponAttackDesignatorMarkers.ts',
    'L238-L269',
  ),
  mekstationDeviationSourceRef(
    'MekStation status replay reducer replays DesignatorMarkerApplied state onto targets.',
    'packages/engine/src/utils/gameplay/gameState/statusReplay.ts',
    'L102-L154',
  ),
] satisfies readonly ICombatFeatureSourceReference[];
