/** @spec openspec/specs/combat-catalog-rules-parity/spec.md */
import {
  megamekSourceRef as megaMekRef,
  mekstationDeviationSourceRef as damageMekStationRef,
  type ICombatFeatureSourceReference,
} from './CombatFeatureSourceReference';

export const BATTLEMECH_MANUAL_DAMAGE_SOURCE_REFS = [
  {
    kind: 'rulebook',
    citation:
      'BattleMech Manual core damage rules anchor BattleMech armor, internal structure, head-hit, transfer, and destruction resolution.',
    url: 'https://battletech.com/wp-content/uploads/2025/06/78_BattleMech-Manual-2023-09-17-v7.01-3.pdf',
    sourceVersion: 'BattleMech Manual Errata v7.01',
  },
] satisfies readonly ICombatFeatureSourceReference[];

export const MEGAMEK_BATTLEMECH_DAMAGE_SOURCE_REFS = [
  megaMekRef(
    'MegaMek TWDamageManagerModular routes BattleMech damage through armor, internal structure, transfer, head destruction, and location destruction handling.',
    'megamek/src/megamek/server/totalWarfare/TWDamageManagerModular.java#L775-L1050',
  ),
  megaMekRef(
    'MegaMek Mek armor accessors distinguish front and rear armor locations during BattleMech damage application.',
    'megamek/src/megamek/common/units/Mek.java#L1759-L1801',
  ),
  megaMekRef(
    'MegaMek Entity.destroyLocation destroys dependent locations and mounted equipment when a location is destroyed.',
    'megamek/src/megamek/common/units/Entity.java#L11849-L11943',
  ),
] satisfies readonly ICombatFeatureSourceReference[];

export const MEKSTATION_DAMAGE_RESOLUTION_SOURCE_REFS = [
  damageMekStationRef(
    'MekStation resolveDamage applies full head-hit damage and delegates final pilot, critical, neural-feedback, and destruction processing through the damage finalizer.',
    'packages/engine/src/utils/gameplay/damage/resolve.ts#L30-L54',
  ),
  damageMekStationRef(
    'MekStation finalizeDamageResolution applies head-hit pilot damage, resolves critical hits, applies neural feedback, and finalizes destruction state.',
    'packages/engine/src/utils/gameplay/damage/finalize.ts#L354-L435',
  ),
  damageMekStationRef(
    'MekStation applyDamageToLocationCore applies armor, rear armor, structure, transfer, and side-torso arm cascades for external damage.',
    'packages/engine/src/utils/gameplay/damage/locationApplication.ts#L48-L313',
  ),
  damageMekStationRef(
    'MekStation applyDamageWithTransfer chains external damage through transfer locations until no transferred damage remains.',
    'packages/engine/src/utils/gameplay/damage/location.ts#L29-L60',
  ),
  damageMekStationRef(
    'MekStation applyDamageResultToState persists armor, rear armor, structure, destroyed locations, pilot state, component damage, and destruction cause onto runner unit state.',
    'packages/engine/src/simulation/runner/SimulationRunnerState.ts#L350-L462',
  ),
] satisfies readonly ICombatFeatureSourceReference[];

export const MEKSTATION_DAMAGE_EVENT_SOURCE_REFS = [
  damageMekStationRef(
    'MekStation emitDamageChainEvents emits DamageApplied, LocationDestroyed, cascaded arm LocationDestroyed, and TransferDamage events from damage resolver output.',
    'packages/engine/src/simulation/runner/phases/weaponAttackHitResolution.helpers.ts#L194-L316',
  ),
] satisfies readonly ICombatFeatureSourceReference[];

export const MEKSTATION_HEAT_AMMO_EXPLOSION_DAMAGE_SOURCE_REFS = [
  damageMekStationRef(
    'MekStation runner heat cookoffs empty the selected ammo bin, apply CASE-adjusted internal damage, emit damage/transfer/destruction events, and mark fatal cascades as ammo_explosion.',
    'packages/engine/src/simulation/runner/phases/heatAmmoExplosions.ts#L64-L152',
  ),
  damageMekStationRef(
    'MekStation crit-induced ammo explosions share the same internal-only cascade, CASE adjustment, pilot damage, and ammo_explosion cause propagation.',
    'packages/engine/src/simulation/runner/phases/weaponAttackAmmoExplosions.ts#L78-L286',
  ),
  damageMekStationRef(
    'MekStation event-sourced heat resolution routes heat ammo cookoff through the same damage, pilot-hit, and destruction event contracts.',
    'packages/engine/src/utils/gameplay/gameSessionHeat.ts#L657-L1156',
  ),
] satisfies readonly ICombatFeatureSourceReference[];

export const MEKSTATION_DESTRUCTION_CAUSE_SOURCE_REFS = [
  damageMekStationRef(
    'MekStation checkUnitDestruction prioritizes existing destruction cause, pilot death, head destruction, and center-torso destruction.',
    'packages/engine/src/utils/gameplay/damage/destruction.ts#L17-L43',
  ),
  damageMekStationRef(
    'MekStation finalizeDamageResolution maps critical engine destruction and pilot death into canonical damage result causes.',
    'packages/engine/src/utils/gameplay/damage/finalize.ts#L307-L435',
  ),
  damageMekStationRef(
    'MekStation emitUnitDestroyedEvent emits canonical UnitDestroyed causes from critical or damage resolution output.',
    'packages/engine/src/simulation/runner/phases/weaponAttackHitResolution.helpers.ts#L421-L468',
  ),
  damageMekStationRef(
    'MekStation applyDamageResultToState preserves canonical destructionCause on IUnitGameState snapshots.',
    'packages/engine/src/simulation/runner/SimulationRunnerState.ts#L425-L441',
  ),
] satisfies readonly ICombatFeatureSourceReference[];

export const MEKSTATION_PILOT_DAMAGE_SOURCE_REFS = [
  damageMekStationRef(
    'MekStation applyPilotDamage applies pilot wounds, consciousness checks, unconsciousness, pilot death, and destructionCause=pilot_death.',
    'packages/engine/src/utils/gameplay/damage/pilot.ts#L17-L104',
  ),
  damageMekStationRef(
    'MekStation resolveDamage applies one pilot wound for damaging head hits before final destruction checks.',
    'packages/engine/src/utils/gameplay/damage/finalize.ts#L107-L133',
  ),
  damageMekStationRef(
    'MekStation emitHeadHitPilotEvent emits PilotHit source=head_hit unless a cockpit critical already emitted the pilot hit.',
    'packages/engine/src/simulation/runner/phases/weaponAttackHitResolution.helpers.ts#L325-L368',
  ),
] satisfies readonly ICombatFeatureSourceReference[];

export const MEKSTATION_COCKPIT_CRIT_PILOT_DEATH_SOURCE_REFS = [
  damageMekStationRef(
    'MekStation applyCockpitHit emits lethal pilot_hit plus unit_destroyed cause=pilot_death critical events.',
    'packages/engine/src/utils/gameplay/criticalHitResolution/engineEffects.ts#L92-L124',
  ),
  damageMekStationRef(
    'MekStation weaponAttackCriticalEvents converts cockpit critical pilot_hit and unit_destroyed events into runner PilotHit and deferred UnitDestroyed payloads.',
    'packages/engine/src/simulation/runner/phases/weaponAttackCriticalEvents.ts#L189-L264',
  ),
] satisfies readonly ICombatFeatureSourceReference[];

export const MEKSTATION_HEAT_PILOT_DAMAGE_SOURCE_REFS = [
  damageMekStationRef(
    'MekStation heat constants define default life-support heat damage and optional MaxTech high-heat pilot-damage avoid target numbers.',
    'packages/engine/src/constants/heat.ts#L255-L284',
  ),
  damageMekStationRef(
    'MekStation runner heat pilot-damage handling emits PilotHit source=heat and UnitDestroyed cause=pilot_death when heat wounds become lethal.',
    'packages/engine/src/simulation/runner/phases/heatPilotDamage.ts#L31-L122',
  ),
  damageMekStationRef(
    'MekStation event-sourced heat resolution applies default and optional MaxTech heat pilot damage into PilotHit and unit destruction state.',
    'packages/engine/src/utils/gameplay/gameSessionHeat.ts#L1083-L1135',
  ),
] satisfies readonly ICombatFeatureSourceReference[];

export const MEKSTATION_MAXTECH_HEAT_CRITICAL_SOURCE_REFS = [
  damageMekStationRef(
    'MekStation heat constants define optional MaxTech heat-scale critical-damage avoid target numbers at heat 36+ and 44+.',
    'packages/engine/src/constants/heat.ts#L297-L304',
  ),
  damageMekStationRef(
    'MekStation resolveMaxTechHeatCriticalDamage rolls optional heat critical damage and routes failed avoids into the critical-hit resolver.',
    'packages/engine/src/utils/gameplay/heatCriticalDamage.ts#L47-L117',
  ),
  damageMekStationRef(
    'MekStation runner heat critical-damage handling emits CriticalHit, CriticalHitResolved, ComponentDestroyed, PSRTriggered, PilotHit, and UnitDestroyed events.',
    'packages/engine/src/simulation/runner/phases/heatCriticalDamage.ts#L83-L202',
  ),
  damageMekStationRef(
    'MekStation event-sourced heat resolution applies optional MaxTech heat critical damage through the same critical and terminal event path.',
    'packages/engine/src/utils/gameplay/gameSessionHeat.ts#L1146-L1163',
  ),
] satisfies readonly ICombatFeatureSourceReference[];
