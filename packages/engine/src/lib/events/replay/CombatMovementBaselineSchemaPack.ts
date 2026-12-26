/**
 * Combat movement, locks, and facing baseline schema pack.
 *
 * Strict concrete v1 payload schemas for the six movement discriminants
 * the frozen schema-pack-inventory row assigns to this pack:
 * `MovementDeclared`, `MovementInvalid`, `MovementLocked`,
 * `RuntimeMovementStateChanged`, `MovementEnhancementActivated`,
 * `FacingChanged` — registered at baseline v1 with no transitions, keyed
 * by the RUNTIME `GameEventType` values. Ranged `AttackLocked` stays
 * owned by task 6 (inventory ownership).
 *
 * Legacy movement compatibility is EXPLICIT in the baseline rather than
 * reconstructed from current movement rules: the decomposition fields
 * (`mode`, `path`, `hexesMoved`, `straightHexes`, `turningMpCost`,
 * `netDisplacement`, `steps`) are all optional exactly as the payload
 * interface declares for pre-enrichment event streams, and the
 * `IMovementStep` union is mirrored as a `kind`-discriminated union.
 *
 * Not wired to production replay until the task-11 composition proof.
 */

import { z } from 'zod';

import { GameEventType } from '@/types/gameplay/GameSessionCoreTypes';
import { bombLoadShape } from '@/types/gameplay/GameSessionHexAttackEvents';
import { UNIT_ORDERS } from '@/types/gameplay/GameSessionMovementEvents';
import { Facing, MovementType } from '@/types/gameplay/HexGridInterfaces';

import type { IReplayEventSchemaRegistration } from './ReplaySchemaRegistry';

import { baselinePack, combatBaselineSchemaId } from './baselinePack';
import {
  hexCoordinateSchema,
  movementConversionModeSchema,
} from './CombatLifecycleSharedSchemas';
import {
  fallOnUnitSchema,
  physicalDisplacementSchema,
} from './CombatPhysicalBaselineSchemaPack';

/** The eight movement discriminants this pack owns. */
export type CombatMovementEventType =
  | GameEventType.MovementDeclared
  | GameEventType.MovementInvalid
  | GameEventType.MovementLocked
  | GameEventType.MovementInterrupted
  | GameEventType.RuntimeMovementStateChanged
  | GameEventType.MovementEnhancementActivated
  | GameEventType.FacingChanged
  | GameEventType.StealthArmorSwitched
  | GameEventType.UnitOrderGiven
  | GameEventType.C3NetworkChosen
  | GameEventType.EquipmentSwitched
  | GameEventType.BlueShieldChecked
  | GameEventType.SearchlightChecked
  | GameEventType.GhostTargetRolled
  | GameEventType.RadicalHeatSinksChecked
  | GameEventType.CoolingFlawChecked
  | GameEventType.AircraftCrashed;

const finiteNumber = z.number().finite();
const finiteInt = z.number().int().finite();

const facingSchema = z.nativeEnum(Facing);
const movementTypeSchema = z.nativeEnum(MovementType);

/** MovementAnimationMode = MovementType.Walk | Run | Jump. */
const movementAnimationModeSchema = z.enum(['walk', 'run', 'jump']);

const standUpModeSchema = z.enum(['normal', 'careful']);

/** What an aircraft flew. Absent on every other move. */
const flownSchema = z
  .object({
    velocity: finiteInt,
    altitude: finiteInt,
    facings: z.array(facingSchema),
    straightHexes: finiteInt,
    thrustInOneHex: finiteInt,
    overThrust: z.literal(true).optional(),
    fuel: finiteInt.optional(),
    exit: z.enum(['return', 'for-good']).optional(),
    entered: z.literal(true).optional(),
    bombs: z.object(bombLoadShape(finiteInt)).strict().optional(),
    bayBombs: z.object(bombLoadShape(finiteInt)).strict().optional(),
  })
  .strict();

const takeOffSchema = z
  .object({
    kind: z.enum(['runway', 'vertical']),
    failed: z.literal(true).optional(),
    gearHit: z.literal(true).optional(),
  })
  .strict();

const landingSchema = z
  .object({
    kind: z.enum(['runway', 'vertical']),
    gearHit: z.literal(true).optional(),
  })
  .strict();

// IMovementStep discriminated union (12 kinds)

const forwardStepSchema = z
  .object({
    kind: z.literal('forward'),
    index: finiteInt,
    direction: z.enum(['forward', 'backward']),
    from: hexCoordinateSchema,
    to: hexCoordinateSchema,
    mpCost: finiteNumber,
    terrainEntered: z.string(),
    elevationDelta: finiteNumber,
  })
  .strict();

const turnStepSchema = z
  .object({
    kind: z.literal('turn'),
    index: finiteInt,
    at: hexCoordinateSchema,
    fromFacing: facingSchema,
    toFacing: facingSchema,
    mpCost: finiteNumber,
  })
  .strict();

const lateralStepSchema = z
  .object({
    kind: z.literal('lateral'),
    index: finiteInt,
    direction: z.enum(['left', 'right', 'left-backwards', 'right-backwards']),
    from: hexCoordinateSchema,
    to: hexCoordinateSchema,
    mpCost: finiteNumber,
    terrainEntered: z.string(),
  })
  .strict();

const jumpStepSchema = z
  .object({
    kind: z.literal('jump'),
    index: finiteInt,
    from: hexCoordinateSchema,
    to: hexCoordinateSchema,
    mpCost: finiteNumber,
    terrainEntered: z.string(),
    usesMechanicalJumpBooster: z.boolean().optional(),
  })
  .strict();

const standUpStepSchema = z
  .object({
    kind: z.literal('standUp'),
    index: finiteInt,
    at: hexCoordinateSchema,
    mpCost: finiteNumber,
    psrTriggered: z.boolean(),
    mode: standUpModeSchema.optional(),
  })
  .strict();

const goProneStepSchema = z
  .object({
    kind: z.literal('goProne'),
    index: finiteInt,
    at: hexCoordinateSchema,
    mpCost: finiteNumber,
  })
  .strict();

const hullDownStepSchema = z
  .object({
    kind: z.literal('hullDown'),
    index: finiteInt,
    at: hexCoordinateSchema,
    mpCost: finiteNumber,
  })
  .strict();

const convertModeStepSchema = z
  .object({
    kind: z.literal('convertMode'),
    index: finiteInt,
    at: hexCoordinateSchema,
    mpCost: finiteNumber,
    stepNumber: finiteInt,
    stepCount: finiteInt,
  })
  .strict();

const altitudeControlStepSchema = z
  .object({
    kind: z.literal('altitudeControl'),
    index: finiteInt,
    at: hexCoordinateSchema,
    mpCost: finiteNumber,
    direction: z.enum(['up', 'down']),
    stepNumber: finiteInt,
    stepCount: finiteInt,
  })
  .strict();

const chargeDeclaredStepSchema = z
  .object({
    kind: z.literal('chargeDeclared'),
    index: finiteInt,
    at: hexCoordinateSchema,
    targetId: z.string(),
    straightLineHexes: finiteNumber,
  })
  .strict();

const dfaDeclaredStepSchema = z
  .object({
    kind: z.literal('dfaDeclared'),
    index: finiteInt,
    at: hexCoordinateSchema,
    targetId: z.string(),
    jumpHeight: finiteNumber,
  })
  .strict();

const shakeOffSwarmStepSchema = z
  .object({
    kind: z.literal('shakeOffSwarm'),
    index: finiteInt,
    at: hexCoordinateSchema,
    psrTriggered: z.boolean(),
  })
  .strict();

const movementStepSchema = z.discriminatedUnion('kind', [
  forwardStepSchema,
  turnStepSchema,
  lateralStepSchema,
  jumpStepSchema,
  standUpStepSchema,
  goProneStepSchema,
  hullDownStepSchema,
  convertModeStepSchema,
  altitudeControlStepSchema,
  chargeDeclaredStepSchema,
  dfaDeclaredStepSchema,
  shakeOffSwarmStepSchema,
]);

// Payload schemas

const COMBAT_MOVEMENT_PAYLOAD_SCHEMAS = {
  [GameEventType.MovementDeclared]: z
    .object({
      unitId: z.string(),
      from: hexCoordinateSchema,
      to: hexCoordinateSchema,
      facing: facingSchema,
      movementType: movementTypeSchema,
      mode: movementAnimationModeSchema.optional(),
      path: z.array(hexCoordinateSchema).optional(),
      backward: z.literal(true).optional(),
      backwardHexes: z.array(finiteNumber).optional(),
      shakeOffSwarm: z.literal(true).optional(),
      mpUsed: finiteNumber,
      heatGenerated: finiteNumber,
      standUpAttempt: z.boolean().optional(),
      standUpSucceeded: z.boolean().optional(),
      standUpMode: standUpModeSchema.optional(),
      stayProne: z.literal(true).optional(),
      hullDownExitAttempt: z.boolean().optional(),
      afterFall: z.literal(true).optional(),
      hullDownEntryAttempt: z.boolean().optional(),
      goProneAttempt: z.boolean().optional(),
      conversionStepCount: finiteNumber.optional(),
      conversionMpCost: finiteNumber.optional(),
      altitudeControlStepCount: finiteNumber.optional(),
      altitudeControlMpCost: finiteNumber.optional(),
      hexesMoved: finiteNumber.optional(),
      straightHexes: finiteNumber.optional(),
      turningMpCost: finiteNumber.optional(),
      netDisplacement: finiteNumber.optional(),
      steps: z.array(movementStepSchema).optional(),
      flight: flownSchema.optional(),
      takeOff: takeOffSchema.optional(),
      landing: landingSchema.optional(),
    })
    .strict(),
  [GameEventType.MovementInvalid]: z
    .object({
      unitId: z.string(),
      from: hexCoordinateSchema,
      to: hexCoordinateSchema,
      facing: facingSchema,
      movementType: movementTypeSchema,
      reason: z.enum([
        'NoMovementCapability',
        'DestinationOutOfBounds',
        'DestinationOccupied',
        'JumpUnavailable',
        'NoLegalPath',
        'InsufficientMP',
        'UnitImmobile',
        'UnitAlreadyMoved',
        'InvalidPath',
        'TerrainBlocked',
        'InvalidDestination',
      ]),
      details: z.string().optional(),
      mpCost: finiteNumber.optional(),
      heatGenerated: finiteNumber.optional(),
    })
    .strict(),
  [GameEventType.MovementLocked]: z.object({ unitId: z.string() }).strict(),
  [GameEventType.MovementInterrupted]: z
    .object({
      unitId: z.string(),
      cause: z.enum([
        'fall',
        'skid',
        'sideslip',
        'bog-down',
        'backing',
        'destroyed',
        'mine',
        'probe',
      ]),
      at: hexCoordinateSchema,
      facing: facingSchema,
      hexesMoved: finiteInt,
      mpSpent: finiteInt.optional(),
      movementType: movementTypeSchema.optional(),
      heatChange: finiteNumber.optional(),
      roadBonusLost: z.literal(true).optional(),
      path: z.array(hexCoordinateSchema),
      displaced: z.array(physicalDisplacementSchema).optional(),
      fallOnUnit: fallOnUnitSchema.optional(),
    })
    .strict(),
  [GameEventType.RuntimeMovementStateChanged]: z
    .object({
      unitId: z.string(),
      source: z.enum([
        'conversion_action',
        'altitude_control_action',
        'automatic_wige_landing',
        'infantry_mount_action',
        'scenario_setup',
        'rules_correction',
      ]),
      conversionMode: z
        .union([movementConversionModeSchema, finiteNumber])
        .nullable()
        .optional(),
      conversionStepCount: finiteNumber.optional(),
      conversionMpCost: finiteNumber.optional(),
      unitHeight: finiteNumber.nullable().optional(),
      vehicleAltitude: finiteNumber.optional(),
      protoAltitude: finiteNumber.optional(),
      lamAirMekAltitude: finiteNumber.optional(),
      altitudeControlStepCount: finiteNumber.optional(),
      altitudeControlMpCost: finiteNumber.optional(),
      lamAirMekLandingControlRequired: z.boolean().optional(),
      lamAirMekLandingControlReason: z.string().optional(),
      lamAirMekLandingControlModifier: finiteNumber.optional(),
      lamAirMekLandingControlModifierDetails: z.array(z.string()).optional(),
      lamAirMekLandingControlFallHeight: finiteNumber.optional(),
      infantryMounted: z.boolean().nullable().optional(),
      infantryMountHeight: finiteNumber.nullable().optional(),
    })
    .strict(),
  [GameEventType.MovementEnhancementActivated]: z
    .object({
      unitId: z.string(),
      enhancement: z.enum(['MASC', 'Supercharger']),
    })
    .strict(),
  [GameEventType.StealthArmorSwitched]: z
    .object({ unitId: z.string(), on: z.boolean() })
    .strict(),
  [GameEventType.UnitOrderGiven]: z
    .object({
      unitId: z.string(),
      order: z.enum(UNIT_ORDERS),
      troopers: z.number().int().positive().optional(),
      charge: z
        .object({
          hex: hexCoordinateSchema,
          damage: z.number().int().positive(),
        })
        .strict()
        .optional(),
    })
    .strict(),
  [GameEventType.C3NetworkChosen]: z
    .object({ unitId: z.string(), peerId: z.string().nullable() })
    .strict(),
  [GameEventType.EquipmentSwitched]: z
    .object({
      unitId: z.string(),
      on: z.boolean(),
      weaponId: z.string().optional(),
      litUnitIds: z.array(z.string()).optional(),
    })
    .strict(),
  [GameEventType.SearchlightChecked]: z
    .object({
      unitId: z.string(),
      location: z.string(),
      roll: finiteInt,
      destroyed: z.boolean(),
    })
    .strict(),
  [GameEventType.GhostTargetRolled]: z
    .object({
      unitId: z.string(),
      gear: z.string(),
      targetId: z.string(),
      protects: z.boolean(),
      targetNumber: finiteInt.optional(),
      roll: finiteInt.optional(),
      result: z.enum([
        'success',
        'failed',
        'immune',
        'capped',
        'suppressed',
        'lapsed',
      ]),
      jamsItself: z.literal(true).optional(),
    })
    .strict(),
  [GameEventType.BlueShieldChecked]: z
    .object({
      unitId: z.string(),
      turnsUsed: finiteInt,
      targetNumber: finiteInt.optional(),
      roll: finiteInt.optional(),
      burnedOut: z.boolean().optional(),
    })
    .strict(),
  [GameEventType.RadicalHeatSinksChecked]: z
    .object({
      unitId: z.string(),
      uses: finiteInt,
      targetNumber: finiteInt,
      roll: finiteInt,
      failed: z.boolean(),
    })
    .strict(),
  [GameEventType.CoolingFlawChecked]: z
    .object({
      unitId: z.string(),
      reason: z.enum(['damage', 'fall', 'struck']),
      roll: finiteInt,
      active: z.boolean(),
    })
    .strict(),
  [GameEventType.AircraftCrashed]: z
    .object({
      unitId: z.string(),
      position: hexCoordinateSchema,
      landing: z
        .object({
          targetNumber: finiteInt,
          roll: finiteInt,
          passed: z.boolean(),
        })
        .strict()
        .optional(),
      damage: finiteInt,
      displacements: z.array(physicalDisplacementSchema).optional(),
      lost: z.enum(['water', 'off-map']).optional(),
      gearHit: z.literal(true).optional(),
    })
    .strict(),
  [GameEventType.FacingChanged]: z
    .object({
      unitId: z.string(),
      facing: facingSchema.optional(),
      secondaryFacing: facingSchema.optional(),
      frontTurretFacing: facingSchema.optional(),
      twist: z.enum(['left', 'right']).optional(),
      torsoTwist: z.enum(['left', 'right']).optional(),
    })
    .strict(),
} satisfies Record<CombatMovementEventType, z.ZodType>;

/** The eight runtime discriminant values this pack registers. */
export const COMBAT_MOVEMENT_EVENT_TYPES: readonly GameEventType[] =
  Object.freeze(
    Object.keys(COMBAT_MOVEMENT_PAYLOAD_SCHEMAS) as GameEventType[],
  );

/**
 * Every movement variant registered at baseline v1, ready for composition
 * into a `ReplaySchemaRegistry`.
 */
export const COMBAT_MOVEMENT_BASELINE_SCHEMA_PACK: readonly IReplayEventSchemaRegistration[] =
  baselinePack(COMBAT_MOVEMENT_PAYLOAD_SCHEMAS, combatBaselineSchemaId);
