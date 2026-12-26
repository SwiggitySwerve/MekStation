import { z } from 'zod';
/**
 * Combat damage, heat, and critical baseline schema pack.
 *
 * Strict concrete v1 payload schemas for the thirteen damage/heat/critical
 * discriminants the frozen schema-pack-inventory row assigns to this
 * pack: `DamageApplied`, `HeatGenerated`, `HeatDissipated`,
 * `HeatEffectApplied`, `PilotHit`, `UnitDestroyed`, `AmmoExplosion`,
 * `CriticalHit`, `CriticalHitResolved`, `LocationDestroyed`, `LocationBreached`,
 * `TransferDamage`, `ComponentDestroyed` — registered at baseline v1
 * with no transitions, keyed by the RUNTIME `GameEventType` values.
 *
 * `unit_destroyed` is a UNION of the public payload and the fog-of-war
 * redacted form (`IRedactedUnitDestroyedPayload` — unit id only): both
 * are genuine stored history. `HeatGenerated`/`HeatDissipated` share the
 * canonical `IHeatPayload` shape (same interface, two discriminants).
 *
 * Resolved damage inputs are RETAINED data: armor/structure remainders,
 * crit slot outcomes, consumed d6 sequences, Edge audit fields, and
 * explosion sources all validate from stored payload — no catalog,
 * clock, or RNG lookup (the contract test pins the import surface).
 *
 * Not wired to production replay until the task-11 composition proof.
 */

import type { IGameUnit } from '@/types/gameplay';

import { GameEventType } from '@/types/gameplay/GameSessionCoreTypes';
import { UNIT_DESTROYED_CAUSES } from '@/types/gameplay/UnitDestroyedCause';
import { MECH_CREW_ROLES } from '@/types/pilot/MechCrewType';

import type { IReplayEventSchemaRegistration } from './ReplaySchemaRegistry';

import { baselinePack } from './baselinePack';
import {
  aerospaceCombatStateSchema,
  aerospaceDamageEventsSchema,
  refineDamageAppliedAerospace,
} from './CombatAerospaceDamageSchemas';

/** The fifteen damage/heat/critical discriminants this pack owns. */
export type CombatDamageEventType =
  | GameEventType.DamageApplied
  | GameEventType.HeatGenerated
  | GameEventType.HeatDissipated
  | GameEventType.HeatEffectApplied
  | GameEventType.PilotHit
  | GameEventType.PilotWakeUpRolled
  | GameEventType.ConsciousnessRolled
  | GameEventType.UnitDestroyed
  | GameEventType.AmmoExplosion
  | GameEventType.CriticalHit
  | GameEventType.CriticalHitResolved
  | GameEventType.LocationDestroyed
  | GameEventType.LocationBreached
  | GameEventType.TransferDamage
  | GameEventType.ComponentDestroyed;

const finiteNumber = z.number().finite();

const heatVisualThresholdSchema = z.enum([
  'normal',
  'warm',
  'hot',
  'overheat',
  'critical',
]);

/** Canonical `IHeatPayload` mirror, shared by both heat discriminants. */
const heatPayloadSchema = z
  .object({
    unitId: z.string(),
    amount: finiteNumber,
    source: z.enum([
      'movement',
      'firing',
      'weapons',
      'engine_hit',
      'stealth_armor',
      'emp_interference',
      'shock_interference',
      'flawed_cooling',
      'environment',
      'dissipation',
      'external',
    ]),
    newTotal: finiteNumber,
    previousTotal: finiteNumber.optional(),
    previousThreshold: heatVisualThresholdSchema.optional(),
    currentThreshold: heatVisualThresholdSchema.optional(),
    ammoExplosionRisk: z.boolean().optional(),
    breakdown: z
      .object({
        baseDissipation: finiteNumber,
        waterBonus: finiteNumber,
        environmentalModifier: finiteNumber.optional(),
        heatGenerationReduction: finiteNumber.optional(),
        coolantPod: finiteNumber.optional(),
      })
      .strict()
      .optional(),
  })
  .strict();

const unitDestroyedPublicSchema = z
  .object({
    unitId: z.string(),
    cause: z.enum(UNIT_DESTROYED_CAUSES),
    killerUnitId: z.string().optional(),
  })
  .strict();

/** Fog-of-war redacted destruction notice — unit id only. */
const unitDestroyedRedactedSchema = z.object({ unitId: z.string() }).strict();

const COMBAT_DAMAGE_PAYLOAD_SCHEMAS = {
  [GameEventType.DamageApplied]: z
    .object({
      unitId: z.string(),
      location: z.string(),
      damage: finiteNumber,
      phaseDamage: finiteNumber.optional(),
      cowlDamage: finiteNumber.optional(),
      mountJamRoll: finiteNumber.optional(),
      shieldAbsorbed: z
        .array(
          z
            .object({
              arm: z.enum(['left_arm', 'right_arm']),
              absorbed: finiteNumber,
            })
            .strict(),
        )
        .optional(),
      armorRemaining: finiteNumber,
      structureRemaining: finiteNumber,
      locationDestroyed: z.boolean(),
      criticals: z.array(z.string()).optional(),
      sourceUnitId: z.string().optional(),
      attackId: z.string().optional(),
      aerospaceState: aerospaceCombatStateSchema.optional(),
      aerospaceEvents: aerospaceDamageEventsSchema.optional(),
      edgeTrigger: z.string().optional(),
      edgePointsRemaining: finiteNumber.optional(),
      edgeSupersededLocation: z.string().optional(),
    })
    .strict()
    .superRefine(refineDamageAppliedAerospace),
  [GameEventType.HeatGenerated]: heatPayloadSchema,
  [GameEventType.HeatDissipated]: heatPayloadSchema,
  [GameEventType.HeatEffectApplied]: z
    .object({
      unitId: z.string(),
      threshold: finiteNumber,
      effect: z.enum([
        'movement_penalty',
        'attack_penalty',
        'shutdown_check',
        'shutdown',
        'pilot_damage',
        'ammo_explosion_risk',
      ]),
      heatLevel: finiteNumber,
    })
    .strict(),
  [GameEventType.PilotHit]: z
    .object({
      unitId: z.string(),
      wounds: finiteNumber,
      totalWounds: finiteNumber,
      source: z.enum([
        'head_hit',
        'ammo_explosion',
        'crew_critical',
        'mech_destruction',
        'fall',
        'heat',
        'neural_feedback',
        'myomer_booster',
        'g_forces',
        'suffocation',
        'caustic_air',
        'suicide_implants',
        'ejection',
      ]),
      consciousnessCheckRequired: z.boolean(),
      consciousnessCheckPassed: z.boolean().optional(),
      knockedOutRoles: z.array(z.enum(MECH_CREW_ROLES)).optional(),
      pilotExtraHits: z.int().positive().optional(),
      edgeReroll: z.boolean().optional(),
      edgeSuperseded: z.boolean().optional(),
      edgeTrigger: z.string().optional(),
      edgePointsRemaining: finiteNumber.optional(),
      rolls: z.array(finiteNumber).optional(),
    })
    .strict(),
  [GameEventType.PilotWakeUpRolled]: z
    .object({
      unitId: z.string(),
      targetNumber: finiteNumber,
      roll: finiteNumber,
      awake: z.boolean(),
      crewRole: z.enum(MECH_CREW_ROLES).optional(),
    })
    .strict(),
  [GameEventType.ConsciousnessRolled]: z
    .object({
      unitId: z.string(),
      targetNumber: finiteNumber,
      roll: finiteNumber,
      awake: z.boolean(),
      crewRole: z.enum(MECH_CREW_ROLES).optional(),
      edgeSupersededRoll: finiteNumber.optional(),
      edgeTrigger: z.string().optional(),
      edgePointsRemaining: finiteNumber.optional(),
    })
    .strict(),
  [GameEventType.UnitDestroyed]: z.union([
    unitDestroyedPublicSchema,
    unitDestroyedRedactedSchema,
  ]),
  [GameEventType.AmmoExplosion]: z
    .object({
      unitId: z.string(),
      location: z.string(),
      binId: z.string().optional(),
      equipmentName: z.string().optional(),
      weaponType: z.string().optional(),
      roundsDestroyed: finiteNumber.optional(),
      damage: finiteNumber,
      caseProtection: z.enum(['none', 'case', 'case_ii']).optional(),
      reducedTo: finiteNumber.optional(),
      source: z.enum(['HeatInduced', 'CritInduced', 'DumpingHit']),
    })
    .strict(),
  [GameEventType.CriticalHit]: z
    .object({
      unitId: z.string(),
      location: z.string(),
      sourceUnitId: z.string().optional(),
      component: z.string().optional(),
      count: finiteNumber.optional(),
    })
    .strict(),
  [GameEventType.CriticalHitResolved]: z
    .object({
      unitId: z.string(),
      location: z.string(),
      slotIndex: finiteNumber,
      componentType: z.string(),
      componentName: z.string(),
      weaponId: z.string().optional(),
      ammoBinId: z.string().optional(),
      hotLoaded: z.boolean().optional(),
      linkedCriticalWeaponId: z.string().optional(),
      linkedCriticalWeaponName: z.string().optional(),
      explosionDamage: finiteNumber.optional(),
      cargoDamage: finiteNumber.optional(),
      effect: z.string(),
      destroyed: z.boolean(),
      clearableTurretJam: z.boolean().optional(),
      blastFollows: z.boolean().optional(),
      missing: z.boolean().optional(),
      breached: z.boolean().optional(),
      edgePointsRemaining: finiteNumber.optional(),
      rolls: z.array(finiteNumber).optional(),
    })
    .strict(),
  [GameEventType.LocationDestroyed]: z
    .object({
      unitId: z.string(),
      location: z.string(),
      cascadedTo: z.string().optional(),
      viaTransfer: z.boolean().optional(),
      blownOff: z.literal(true).optional(),
    })
    .strict(),
  [GameEventType.LocationBreached]: z
    .object({
      unitId: z.string(),
      location: z.string(),
      roll: finiteNumber.optional(),
      target: finiteNumber.optional(),
      edgeTrigger: z.string().optional(),
      edgePointsRemaining: finiteNumber.optional(),
      edgeSupersededRoll: finiteNumber.optional(),
      held: z.literal(true).optional(),
    })
    .strict(),
  [GameEventType.TransferDamage]: z
    .object({
      unitId: z.string(),
      fromLocation: z.string(),
      toLocation: z.string(),
      damage: finiteNumber,
    })
    .strict(),
  [GameEventType.ComponentDestroyed]: z
    .object({
      unitId: z.string(),
      location: z.string(),
      componentType: z.string(),
      slotIndex: finiteNumber,
      componentName: z.string().optional(),
      ammoBinId: z.string().optional(),
    })
    .strict(),
} satisfies Record<CombatDamageEventType, z.ZodType>;

/**
 * `DamageApplied` was widened in place at v1 with the optional native
 * aerospace outcome. Every earlier payload still parses; the revised id
 * changes the pipeline fingerprint so checkpoints cut under the previous
 * parser rebuild from events (event-store spec, "Upcast pipeline changes
 * without a projector change").
 */
function combatDamageSchemaId(eventType: GameEventType): string {
  return eventType === GameEventType.DamageApplied
    ? `combat.${eventType}.v1.native-aerospace-1`
    : `combat.${eventType}.v1`;
}

const unrecordedMeleeBlowSchema = z
  .object({
    unitId: z.string(),
    location: z.enum([
      'head',
      'center_torso',
      'center_torso_rear',
      'left_torso',
      'left_torso_rear',
      'right_torso',
      'right_torso_rear',
      'left_arm',
      'right_arm',
      'left_leg',
      'right_leg',
      'center_leg',
    ]),
    damage: finiteNumber,
    phaseDamage: finiteNumber.optional(),
    armorRemaining: finiteNumber.optional(),
    locationDestroyed: z.literal(false),
    sourceUnitId: z.string().optional(),
  })
  .strict();

/**
 * True for the event a melee hit on a unit that is not a 'Mech left before
 * 2026-12-23. It names a 'Mech location the unit does not have, so no
 * structure was found, no damage was applied and `structureRemaining` is
 * missing. The unit's family comes from the battle's opening: the same gap on
 * a 'Mech is a damaged file and stays refused.
 */
export function isUnrecordedMeleeBlow(
  payload: unknown,
  units: readonly IGameUnit[],
): boolean {
  const blow = unrecordedMeleeBlowSchema.safeParse(payload);
  if (!blow.success) return false;
  const unit = units.find(({ id }) => id === blow.data.unitId);
  return Boolean(
    unit?.vehicleInit ?? unit?.protoMechInit ?? unit?.aerospaceInit,
  );
}

/** The thirteen runtime discriminant values this pack registers. */
export const COMBAT_DAMAGE_EVENT_TYPES: readonly GameEventType[] =
  Object.freeze(Object.keys(COMBAT_DAMAGE_PAYLOAD_SCHEMAS) as GameEventType[]);

/**
 * Every damage/heat/critical variant registered at baseline v1, ready for
 * composition into a `ReplaySchemaRegistry`.
 */
export const COMBAT_DAMAGE_BASELINE_SCHEMA_PACK: readonly IReplayEventSchemaRegistration[] =
  baselinePack(COMBAT_DAMAGE_PAYLOAD_SCHEMAS, combatDamageSchemaId);
