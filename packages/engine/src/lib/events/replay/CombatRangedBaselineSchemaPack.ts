/**
 * Combat ranged and indirect attack baseline schema pack.
 *
 * Strict concrete v1 payload schemas for the fourteen ranged/indirect
 * discriminants the frozen schema-pack-inventory row assigns to this
 * pack: `AttackDeclared`, `AttackInvalid`, `AttackLocked`,
 * `AttacksRevealed`, `AttackResolved`, `SpottingDeclared`, the four
 * indirect-fire payloads, `AmmoConsumed`, `AMSInterception`,
 * `DesignatorMarkerApplied`, and `WeaponJamChanged` — registered at baseline v1 with no
 * transitions, keyed by the RUNTIME `GameEventType` values.
 *
 * `attack_resolved` is a UNION of the public payload and the fog-of-war
 * redacted form (`IRedactedAttackResolvedPayload` — attacker/weapon
 * identifiers intentionally absent): both are genuine stored history.
 *
 * Resolved combat inputs are RETAINED data: to-hit rolls (raw `roll`,
 * consumed `rolls` arrays), hit locations, cluster results, Edge audit
 * fields, ammunition bin references, and indirect-fire spotter/basis
 * decisions all validate from stored payload — no catalog, clock, or
 * RNG lookup (the contract test pins the import surface).
 */

import { z } from 'zod';

import {
  AIMED_LOCATIONS,
  CALLED_SHOTS_DIRECTIONS,
} from '@/types/gameplay/CombatLocationTypes';
import { GameEventType } from '@/types/gameplay/GameSessionCoreTypes';
import { ARTILLERY_ROUNDS } from '@/types/gameplay/GameSessionHexAttackEvents';
import { FiringArc } from '@/types/gameplay/HexGridInterfaces';
import { WEAPON_FIRE_MODES } from '@/types/gameplay/IndirectFireInterfaces';

import type { IReplayEventSchemaRegistration } from './ReplaySchemaRegistry';

import { baselinePack, combatBaselineSchemaId } from './baselinePack';
import { hexCoordinateSchema } from './CombatLifecycleSharedSchemas';

/** The fourteen ranged/indirect discriminants this pack owns. */
export type CombatRangedEventType =
  | GameEventType.AttackDeclared
  | GameEventType.AttackInvalid
  | GameEventType.AttackLocked
  | GameEventType.AttacksRevealed
  | GameEventType.AttackResolved
  | GameEventType.SpottingDeclared
  | GameEventType.IndirectFireSpotterSelected
  | GameEventType.IndirectFireSpotterLost
  | GameEventType.IndirectFireForwardObserver
  | GameEventType.IndirectFireNarcOverride
  | GameEventType.AmmoConsumed
  | GameEventType.AMSInterception
  | GameEventType.DesignatorMarkerApplied
  | GameEventType.WeaponJamChanged
  | GameEventType.HexAttackDeclared
  | GameEventType.HexAttackResolved
  | GameEventType.ArtilleryFired;

const finiteNumber = z.number().finite();

const firingArcSchema = z.nativeEnum(FiringArc);

const arcLiteralSchema = z.enum(['front', 'left', 'right', 'rear']);

const toHitModifierSchema = z
  .object({
    name: z.string(),
    value: finiteNumber,
    source: z.string(),
    description: z.string().optional(),
  })
  .strict();

// STORED FORM: the interactive engine's
// enrichedWeaponAttackData decorates each item with the firing mode,
// projected range bracket, per-weapon to-hit (Infinity -> null when out
// of range), and per-weapon modifiers - genuine current history stores
// these beyond the bare IWeaponAttackData.
const weaponAttackDataSchema = z
  .object({
    guidance: z
      .enum(['artemis-iv', 'prototype-artemis-iv', 'artemis-v'])
      .optional(),
    weaponId: z.string(),
    weaponName: z.string(),
    damage: finiteNumber,
    attackValues: z
      .tuple([finiteNumber, finiteNumber, finiteNumber, finiteNumber])
      .readonly()
      .optional(),
    heat: finiteNumber,
    shortRange: finiteNumber.optional(),
    mediumRange: finiteNumber.optional(),
    mode: z.enum(WEAPON_FIRE_MODES).optional(),
    onlyLegs: z.literal(true).optional(),
    aimedLocation: z.enum(AIMED_LOCATIONS).optional(),
    calledShotDirection: z.enum(CALLED_SHOTS_DIRECTIONS).optional(),
    rangeBracket: z.enum(['short', 'medium', 'long', 'extreme']).optional(),
    toHitNumber: finiteNumber.nullable().optional(),
    landsTurn: finiteNumber.optional(),
    homing: z.literal(true).optional(),
    round: z.enum(ARTILLERY_ROUNDS).optional(),
    homingTargetId: z.string().optional(),
    flakTargetId: z.string().optional(),
    modifiers: z.array(toHitModifierSchema).optional(),
    nemesisShots: z
      .array(
        z
          .object({
            targetId: z.string(),
            toHitNumber: finiteNumber,
            modifiers: z.array(toHitModifierSchema),
          })
          .strict(),
      )
      .optional(),
  })
  .strict();

const selectedAMSWeaponMountDataSchema = z
  .object({
    weaponId: z.string(),
    weaponName: z.string(),
    heat: finiteNumber,
    ammoWeaponType: z.string().optional(),
    mountingArc: firingArcSchema.optional(),
    mountingArcs: z.array(firingArcSchema).optional(),
    vehicleMountLocation: z.string().optional(),
    amsMultiUse: z.boolean().optional(),
  })
  .strict();

const hitGroupsSchema = z.array(
  z.object({ location: z.string().optional(), damage: finiteNumber }).strict(),
);

/** Public `IAttackResolvedPayload` mirror. */
const attackResolvedPublicSchema = z
  .object({
    attackerId: z.string(),
    targetId: z.string(),
    weaponId: z.string(),
    roll: finiteNumber,
    toHitNumber: finiteNumber,
    hit: z.boolean(),
    location: z.string().optional(),
    damage: finiteNumber.optional(),
    targetHeat: finiteNumber.optional(),
    heat: finiteNumber.optional(),
    shotsFired: finiteNumber.optional(),
    attackerArc: arcLiteralSchema.optional(),
    ammoBinId: z.string().nullable().optional(),
    visualCategory: z
      .enum(['laser', 'missile', 'ballistic', 'physical', 'energy'])
      .optional(),
    visualSubtype: z.string().optional(),
    projectileCount: finiteNumber.optional(),
    hitGroups: hitGroupsSchema.optional(),
    rolls: z.array(finiteNumber).optional(),
    edgeReroll: z.boolean().optional(),
    edgeSuperseded: z.boolean().optional(),
    edgeTrigger: z.string().optional(),
    edgePointsRemaining: finiteNumber.optional(),
    edgeSupersededLocation: z.string().optional(),
    edgeSupersededRoll: finiteNumber.optional(),
  })
  .strict();

/**
 * Fog-of-war redacted `IRedactedAttackResolvedPayload` mirror — the
 * attacker/weapon identifiers are intentionally absent. A genuine stored
 * form of the same discriminant.
 */
const attackResolvedRedactedSchema = z
  .object({
    targetId: z.string(),
    roll: finiteNumber,
    // Recorded by older versions; the server no longer sends it.
    toHitNumber: finiteNumber.optional(),
    hit: z.boolean(),
    location: z.string().optional(),
    damage: finiteNumber.optional(),
    targetHeat: finiteNumber.optional(),
    hitGroups: hitGroupsSchema.optional(),
    rolls: z.array(finiteNumber).optional(),
  })
  .strict();

const amsInterceptionPublicSchema = z
  .object({
    defenderId: z.string(),
    targetId: z.string(),
    attackerId: z.string(),
    incomingWeaponId: z.string(),
    amsWeaponId: z.string(),
    resolution: z.enum(['cluster-table', 'single-missile', 'attack-value']),
    incomingProjectiles: finiteNumber,
    projectilesIntercepted: finiteNumber,
    projectilesRemaining: finiteNumber,
    ammoConsumed: finiteNumber,
    roll: z.array(finiteNumber),
    clusterRoll: finiteNumber.optional(),
    clusterModifier: finiteNumber.optional(),
    modifiedClusterRoll: finiteNumber.optional(),
    heat: finiteNumber.optional(),
    ammoBinId: z.string().optional(),
    ammoRemaining: finiteNumber.optional(),
  })
  .strict();

/** Fog-of-war redacted `IRedactedAMSInterceptionPayload` mirror. */
const amsInterceptionRedactedSchema = z
  .object({
    defenderId: z.string(),
    targetId: z.string(),
    amsWeaponId: z.string(),
    projectilesIntercepted: finiteNumber,
    ammoConsumed: finiteNumber,
    roll: z.array(finiteNumber),
    ammoBinId: z.string().optional(),
    ammoRemaining: finiteNumber.optional(),
  })
  .strict();

/** Shared indirect-fire base fields (IIndirectFireEventBase). */
const indirectFireBaseShape = {
  attackerId: z.string(),
  weaponId: z.string(),
  ammoId: z.string().optional(),
  targetHex: hexCoordinateSchema,
  toHitPenalty: finiteNumber,
  spotterAttackedThisTurn: z.boolean().optional(),
};

const COMBAT_RANGED_PAYLOAD_SCHEMAS = {
  [GameEventType.AttackDeclared]: z
    .object({
      attackerId: z.string(),
      targetId: z.string(),
      weapons: z.array(z.string()),
      weaponModes: z.record(z.string(), z.string()).optional(),
      selectedAMSWeaponIds: z.record(z.string(), z.string()).optional(),
      selectedAMSWeaponMounts: z
        .record(z.string(), selectedAMSWeaponMountDataSchema)
        .optional(),
      weaponAttacks: z.array(weaponAttackDataSchema).optional(),
      aimedLocation: z.enum(AIMED_LOCATIONS).optional(),
      toHitNumber: finiteNumber,
      modifiers: z.array(toHitModifierSchema),
      range: z.enum(['short', 'medium', 'long', 'extreme']).optional(),
      firingArc: arcLiteralSchema.optional(),
      strafing: z.literal(true).optional(),
    })
    .strict(),
  [GameEventType.AttackInvalid]: z
    .object({
      attackerId: z.string(),
      targetId: z.string(),
      weaponId: z.string().optional(),
      reason: z.enum([
        'OutOfAmmo',
        'SameHex',
        'OutOfRange',
        'OutOfArc',
        'NoLineOfSight',
        'TargetNotVisible',
        'InvalidTarget',
        'UnknownWeapon',
        'WeaponDestroyed',
        'WeaponJammed',
        'AttackerEvading',
        'AttackerSprinted',
        'AttackerCharging',
      ]),
      details: z.string().optional(),
    })
    .strict(),
  [GameEventType.AttackLocked]: z
    .object({
      unitId: z.string(),
      clearTurretJam: z.boolean().optional(),
      clearedWeaponJam: z.string().optional(),
    })
    .strict(),
  [GameEventType.AttacksRevealed]: z
    .object({
      unitIds: z.array(z.string()),
      attackCount: finiteNumber,
    })
    .strict(),
  [GameEventType.AttackResolved]: z.union([
    attackResolvedPublicSchema,
    attackResolvedRedactedSchema,
  ]),
  [GameEventType.HexAttackDeclared]: z
    .object({
      attackerId: z.string(),
      hex: hexCoordinateSchema,
      targetKind: z.enum([
        'woods',
        'ice',
        'building',
        'ignite',
        'artillery',
        'micro-bomb',
        'dive-bomb',
        'altitude-bomb',
      ]),
      range: finiteNumber,
      weaponAttacks: z.array(weaponAttackDataSchema),
      spotterIds: z.array(z.string()).optional(),
    })
    .strict(),
  [GameEventType.ArtilleryFired]: z
    .object({
      attackerId: z.string(),
      weaponId: z.string(),
      weaponName: z.string(),
      heat: finiteNumber,
      landsTurn: finiteNumber,
    })
    .strict(),
  [GameEventType.HexAttackResolved]: z
    .object({
      attackerId: z.string(),
      hex: hexCoordinateSchema,
      targetKind: z.enum([
        'woods',
        'ice',
        'building',
        'bridge',
        'fuel-tank',
        'ignite',
        'artillery',
        'micro-bomb',
        'dive-bomb',
        'altitude-bomb',
      ]),
      weaponId: z.string(),
      weaponName: z.string(),
      roll: finiteNumber,
      toHitNumber: finiteNumber,
      hit: z.boolean(),
      damage: finiteNumber,
      heat: finiteNumber,
      shotsFired: finiteNumber,
      landed: hexCoordinateSchema.optional(),
      firedTurn: finiteNumber.optional(),
      homing: z.object({ targetId: z.string().optional() }).strict().optional(),
      round: z.enum(ARTILLERY_ROUNDS).optional(),
      flak: z
        .object({
          targetId: z.string(),
          aircraft: z.literal(true).optional(),
          altitude: finiteNumber,
        })
        .strict()
        .optional(),
      spotter: z
        .object({
          forwardObserver: z.literal(true).optional(),
          commImplant: z.literal(true).optional(),
        })
        .strict()
        .optional(),
      ignitionRoll: finiteNumber.optional(),
      ignitionNumber: finiteNumber.optional(),
    })
    .strict(),
  [GameEventType.SpottingDeclared]: z
    .object({
      unitId: z.string(),
      targetId: z.string(),
      turn: finiteNumber,
      mayFire: z.literal(true).optional(),
    })
    .strict(),
  [GameEventType.IndirectFireSpotterSelected]: z
    .object({
      ...indirectFireBaseShape,
      basis: z.literal('los'),
      // Absent from the copy sent to a viewer who does not know the spotter.
      spotterId: z.string().optional(),
    })
    .strict(),
  [GameEventType.IndirectFireSpotterLost]: z
    .object({
      ...indirectFireBaseShape,
      basis: z.enum(['los', 'narc', 'inarc', 'semi-guided-tag']),
      spotterId: z.string().nullable().optional(),
      reason: z.string(),
    })
    .strict(),
  [GameEventType.IndirectFireForwardObserver]: z
    .object({
      ...indirectFireBaseShape,
      basis: z.enum(['los', 'narc', 'inarc', 'semi-guided-tag']),
      spotterId: z.string().nullable().optional(),
      penaltyCancelled: finiteNumber,
    })
    .strict(),
  [GameEventType.IndirectFireNarcOverride]: z
    .object({
      ...indirectFireBaseShape,
      basis: z.enum(['narc', 'inarc']),
      spotterId: z.null(),
    })
    .strict(),
  [GameEventType.AmmoConsumed]: z
    .object({
      unitId: z.string(),
      binId: z.string(),
      weaponType: z.string(),
      roundsConsumed: finiteNumber,
      roundsRemaining: finiteNumber,
    })
    .strict(),
  [GameEventType.AMSInterception]: z.union([
    amsInterceptionPublicSchema,
    amsInterceptionRedactedSchema,
  ]),
  [GameEventType.DesignatorMarkerApplied]: z
    .object({
      attackerId: z.string(),
      targetId: z.string(),
      weaponId: z.string(),
      marker: z.enum(['inarc', 'narc', 'tag']),
      podType: z.enum(['homing', 'ecm', 'haywire', 'nemesis']).optional(),
      persistent: z.boolean(),
      turn: finiteNumber,
      location: z.string().optional(),
      teamId: z.string().optional(),
      fromNextTurn: z.boolean().optional(),
    })
    .strict(),
  [GameEventType.WeaponJamChanged]: z
    .object({
      unitId: z.string(),
      weaponId: z.string(),
      weaponName: z.string(),
      jammed: z.boolean(),
      roll: finiteNumber,
      targetNumber: finiteNumber.optional(),
      edgeTrigger: z.string().optional(),
      edgePointsRemaining: finiteNumber.optional(),
    })
    .strict(),
} satisfies Record<CombatRangedEventType, z.ZodType>;

/** The fourteen runtime discriminant values this pack registers. */
export const COMBAT_RANGED_EVENT_TYPES: readonly GameEventType[] =
  Object.freeze(Object.keys(COMBAT_RANGED_PAYLOAD_SCHEMAS) as GameEventType[]);

/**
 * Every ranged/indirect variant registered at baseline v1, ready for
 * composition into a `ReplaySchemaRegistry`.
 */
export const COMBAT_RANGED_BASELINE_SCHEMA_PACK: readonly IReplayEventSchemaRegistration[] =
  baselinePack(COMBAT_RANGED_PAYLOAD_SCHEMAS, combatBaselineSchemaId);
