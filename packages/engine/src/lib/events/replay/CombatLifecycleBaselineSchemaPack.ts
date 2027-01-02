/**
 * Combat lifecycle and initiative baseline schema pack.
 *
 * Strict concrete v1 payload schemas for the `CombatLifecycleEventType` events,
 * registered at baseline v1 with no transitions, keyed by the RUNTIME
 * `GameEventType` values. The `satisfies` clause makes the pack exhaustive
 * against that union at compile time.
 *
 * Resolved setup/initiative inputs are RETAINED data: `InitiativeRolled`
 * keeps the raw 2d6 values, modifiers, totals, Tactical Genius audit
 * fields, and the consumed `rolls` array as stored payload — validation
 * needs no catalog, clock, or RNG lookup (the contract test pins the
 * import surface).
 */

import { z } from 'zod';

import { ammoCapacityByBin } from '@/types/gameplay/AmmoTypes';
import { campaignConditionSchema } from '@/types/gameplay/CampaignCondition';
import { crewFatigueSchema } from '@/types/gameplay/CrewFatigue';
import { GameEventType } from '@/types/gameplay/GameSessionCoreTypes';
import {
  BATTLEFIELD_RELEASE,
  LIVE_TURN_RELEASE,
  RECORDED_BATTLE_RELEASE,
  validateReplayFidelityVersion,
} from '@/types/gameplay/ReplayFidelityVersion';

import type { IReplayEventSchemaRegistration } from './ReplaySchemaRegistry';

import { baselinePack } from './baselinePack';
import {
  c3NetworkStateSchema,
  encounterMetaSchema,
  gameConfigSchema,
  hexCoordinateSchema,
  recordedGameConfigSchema,
  gamePhaseSchema,
  gameSideSchema,
  gameUnitSchema,
  groundWithoutFieldWorksSchema,
  hexTerrainSchema,
  battleMissionSchema,
  objectiveMarkerSchema,
  representedGroundObjectStateSchema,
  representedMinefieldStateSchema,
  tunnelSchema,
} from './CombatLifecycleSharedSchemas';

/** The eight lifecycle/initiative discriminants this pack owns. */
export type CombatLifecycleEventType =
  | GameEventType.GameCreated
  | GameEventType.GameStarted
  | GameEventType.GameEnded
  | GameEventType.TurnStarted
  | GameEventType.TurnEnded
  | GameEventType.PhaseChanged
  | GameEventType.InitiativeRolled
  | GameEventType.InitiativeOrderSet;

const finiteNumber = z.number().finite();

const winnerOrDrawSchema = z.union([gameSideSchema, z.literal('draw')]);

const COMBAT_LIFECYCLE_PAYLOAD_SCHEMAS = {
  [GameEventType.GameCreated]: z
    .object({
      config: gameConfigSchema,
      replayFidelityVersion: z
        .custom((value) => {
          try {
            // This immutable registration predates recorded choices.
            validateReplayFidelityVersion(value, 2);
            return true;
          } catch {
            return false;
          }
        })
        .optional(),
      units: z.array(gameUnitSchema),
      directResolution: z.literal(true).optional(),
      searchlights: z.literal(true).optional(),
      wholeTorsoLoss: z.literal(true).optional(),
      meleeDamageOnce: z.literal(true).optional(),
      minesMetOnTheWay: z.literal(true).optional(),
      badAirGetsIn: z.literal(true).optional(),
      movementHeatWaits: z.literal(true).optional(),
      flightSight: z.literal(true).optional(),
      hexTerrain: z.array(groundWithoutFieldWorksSchema).optional(),
      c3Network: c3NetworkStateSchema.optional(),
      encounterMeta: encounterMetaSchema.optional(),
      // Retain the recorded #2134 metadata. Unknown keys still fail closed;
      // the schemaId below changes so prior checkpoints cannot reuse this parser.
      quickMeta: z
        .object({ bvTotal: finiteNumber.nonnegative() })
        .strict()
        .optional(),
      objectives: z.record(z.string(), objectiveMarkerSchema).optional(),
      mission: battleMissionSchema.optional(),
      groundObjects: z
        .record(z.string(), representedGroundObjectStateSchema)
        .optional(),
      minefields: z
        .record(z.string(), representedMinefieldStateSchema)
        .optional(),
    })
    .strict(),
  [GameEventType.GameStarted]: z.object({ firstSide: gameSideSchema }).strict(),
  [GameEventType.GameEnded]: z
    .object({
      winner: winnerOrDrawSchema,
      reason: z.enum([
        'destruction',
        'concede',
        'turn_limit',
        'objective',
        'aborted',
      ]),
      turns: finiteNumber.optional(),
    })
    .strict(),
  [GameEventType.TurnStarted]: z
    .object({
      _type: z.literal('turn_started').optional(),
      sweptINarcPods: z.array(z.string()).optional(),
    })
    .strict(),
  [GameEventType.TurnEnded]: z
    .object({ _type: z.literal('turn_ended').optional() })
    .strict(),
  [GameEventType.PhaseChanged]: z
    .object({
      fromPhase: gamePhaseSchema,
      toPhase: gamePhaseSchema,
      sweptINarcPods: z.array(z.string()).optional(),
      sittingOut: z.array(z.string()).optional(),
    })
    .strict(),
  [GameEventType.InitiativeRolled]: z
    .object({
      playerRoll: finiteNumber,
      opponentRoll: finiteNumber,
      playerModifier: finiteNumber.optional(),
      opponentModifier: finiteNumber.optional(),
      playerTotal: finiteNumber.optional(),
      opponentTotal: finiteNumber.optional(),
      tacticalGeniusRerollSide: gameSideSchema.optional(),
      tacticalGeniusSecondRerollSide: gameSideSchema.optional(),
      playerOriginalRoll: finiteNumber.optional(),
      opponentOriginalRoll: finiteNumber.optional(),
      winner: gameSideSchema,
      movesFirst: gameSideSchema,
      sideRolls: z
        .array(
          z
            .object({
              side: gameSideSchema,
              rolls: z.array(finiteNumber),
              modifier: finiteNumber,
            })
            .strict(),
        )
        .optional(),
      rolls: z.array(finiteNumber).optional(),
    })
    .strict(),
  [GameEventType.InitiativeOrderSet]: z
    .object({
      winner: gameSideSchema,
      firstMover: gameSideSchema,
      secondMover: gameSideSchema,
      order: z.array(gameSideSchema).optional(),
    })
    .strict(),
} satisfies Record<CombatLifecycleEventType, z.ZodType>;

/** Development reader. The published schema, ID and checkpoint registry stay intact. */
const recordedGameUnitSchema = gameUnitSchema
  .safeExtend({
    campaignCondition: campaignConditionSchema.optional(),
    crewFatigue: crewFatigueSchema.optional(),
    arrivesOnTurn: z.number().int().min(2).optional(),
    playedBy: z.literal('computer').optional(),
    startHex: hexCoordinateSchema.optional(),
    aboard: z
      .object({
        carrierId: z.string(),
        room: z.number().int().min(0),
        space: finiteNumber,
      })
      .strict()
      .optional(),
  })
  .superRefine((unit, ctx) => {
    const ammo = ammoCapacityByBin(unit.ammoConstruction);
    if (!ammo) {
      ctx.addIssue({
        code: 'custom',
        path: ['ammoConstruction'],
        message: 'Invalid or duplicate ammunition bin',
      });
      return;
    }
    const condition = unit.campaignCondition;
    if (!condition) return;
    if (unit.vehicleInit && unit.aerospaceInit) {
      ctx.addIssue({
        code: 'custom',
        path: ['campaignCondition'],
        message: 'Conflicting vehicle and aerospace construction',
      });
      return;
    }
    const limits = {
      armor: unit.armorByLocation ?? {},
      structure: unit.structureByLocation ?? {},
      ammo,
    };
    // The campaign and the family damage model must describe the same
    // construction before applying a single set of remaining points.
    const family =
      unit.vehicleInit ??
      (unit.aerospaceInit && {
        armor: unit.aerospaceInit.armorByArc,
        structure: { si: unit.aerospaceInit.maxSI },
      });
    for (const field of ['armor', 'structure', 'ammo'] as const) {
      const current = condition[field];
      const maximum = limits[field];
      const native = field === 'ammo' ? undefined : family?.[field];
      if (
        (native &&
          (Object.keys(native).length !== Object.keys(maximum).length ||
            Object.entries(native).some(
              ([key, value]) => maximum[key] !== value,
            ))) ||
        Object.keys(maximum).length !== Object.keys(current).length ||
        Object.entries(current).some(([key, value]) => {
          const limit = Object.hasOwn(maximum, key) ? maximum[key] : undefined;
          return limit === undefined || value > limit;
        })
      )
        ctx.addIssue({
          code: 'custom',
          path: ['campaignCondition', field],
          message:
            'Condition must match the recorded construction and its limits',
        });
    }
    // An aircraft has one structure and is hit in its armored arcs.
    const hitPlaces = unit.aerospaceInit ? limits.armor : limits.structure;
    if (
      condition.destroyedLocations?.some(
        (place) => !Object.hasOwn(limits.structure, place),
      ) ||
      condition.criticalHits?.some(
        ({ location }) => !Object.hasOwn(hitPlaces, location),
      )
    )
      ctx.addIssue({
        code: 'custom',
        path: ['campaignCondition'],
        message: 'Carried damage must name a location of the construction',
      });
  });

export const recordedGameCreatedSchema = COMBAT_LIFECYCLE_PAYLOAD_SCHEMAS[
  GameEventType.GameCreated
].extend({
  replayFidelityVersion: z.literal(RECORDED_BATTLE_RELEASE.writer),
  config: recordedGameConfigSchema,
  units: z.array(recordedGameUnitSchema),
});

/** Keep the producer 3 schema fixed. Require explicit consent to the new order. */
export const liveGameCreatedSchema = recordedGameCreatedSchema.extend({
  replayFidelityVersion: z.literal(LIVE_TURN_RELEASE.writer),
  turnSequence: z.literal('alternating'),
});

/** A battlefield of producer 5. It names its order of play, whichever it is. */
export const battlefieldGameCreatedSchema = recordedGameCreatedSchema.extend({
  replayFidelityVersion: z.literal(BATTLEFIELD_RELEASE.writer),
  turnSequence: z.enum(['alternating', 'six-phase']),
  hexTerrain: z.array(hexTerrainSchema).optional(),
  tunnels: z.array(tunnelSchema).min(1).optional(),
});

/** The eight runtime discriminant values this pack registers. */
export const COMBAT_LIFECYCLE_EVENT_TYPES: readonly GameEventType[] =
  Object.freeze(
    Object.keys(COMBAT_LIFECYCLE_PAYLOAD_SCHEMAS) as GameEventType[],
  );

/**
 * Every lifecycle/initiative variant registered at baseline v1, ready for
 * composition into a `ReplaySchemaRegistry`.
 */
export const COMBAT_LIFECYCLE_BASELINE_SCHEMA_PACK: readonly IReplayEventSchemaRegistration[] =
  baselinePack(COMBAT_LIFECYCLE_PAYLOAD_SCHEMAS, (eventType) =>
    eventType === GameEventType.GameCreated
      ? 'combat.game_created.v1.custom-construction-1.quick-meta-1.native-snapshots-1.native-dni-transport-1.replay-fidelity-1.direct-resolution-1.searchlights-1.whole-torso-loss-1.melee-damage-once-1.start-hex-1'
      : `combat.${eventType}.v1`,
  );
