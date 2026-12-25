/**
 * Baseline v1 replay schemas for the control events: `UnitControlChanged`
 * says which player commands a unit of a shared battle, `UnitRevealed` what
 * a game master told the other side, and `GmCorrectionApplied` holds the
 * values a game master set. A reader that does not register an event type
 * refuses the whole history.
 */
import { z } from 'zod';

import { FOG_DETAILS } from '@/types/gameplay/FogView';
import { GameEventType, GameSide } from '@/types/gameplay/GameSessionCoreTypes';
import { Facing } from '@/types/gameplay/HexGridInterfaces';

import type { IReplayEventSchemaRegistration } from './ReplaySchemaRegistry';

import { hexCoordinateSchema } from './CombatLifecycleSharedSchemas';

export type CombatControlEventType =
  | GameEventType.UnitControlChanged
  | GameEventType.UnitRevealed
  | GameEventType.GmCorrectionApplied;

const unitControlChangedSchema = z
  .object({
    unitId: z.string().min(1),
    ownerPlayerId: z.string().min(1),
    controllerPlayerId: z.string().min(1),
    reason: z.enum([
      'owner-disconnected',
      'controller-disconnected',
      'owner-returned',
      'given-to-computer',
    ]),
  })
  .strict();

const unitRevealedSchema = z
  .object({ unitId: z.string().min(1), detail: z.enum(FOG_DETAILS) })
  .strict();

const gmCorrectionAppliedSchema = z.discriminatedUnion('family', [
  z
    .object({
      family: z.literal('heat'),
      unitId: z.string().min(1),
      heat: z.number().int().nonnegative(),
    })
    .strict(),
  z
    .object({
      family: z.literal('position-facing'),
      unitId: z.string().min(1),
      position: hexCoordinateSchema,
      facing: z.nativeEnum(Facing),
      secondaryFacing: z.nativeEnum(Facing),
    })
    .strict(),
  z
    .object({
      family: z.literal('damage'),
      unitId: z.string().min(1),
      location: z.string().min(1),
      armor: z.number().int().nonnegative(),
      structure: z.number().int().positive(),
    })
    .strict(),
  z
    .object({
      family: z.literal('ammo'),
      unitId: z.string().min(1),
      binId: z.string().min(1),
      remainingRounds: z.number().int().nonnegative(),
    })
    .strict(),
  z
    .object({
      family: z.literal('initiative'),
      winner: z.nativeEnum(GameSide),
      firstMover: z.nativeEnum(GameSide),
    })
    .strict(),
  z.object({ family: z.literal('rescue'), unitId: z.string().min(1) }).strict(),
  z
    .object({
      family: z.literal('objective'),
      objectiveId: z.string().min(1),
      controlSide: z.enum(['player', 'opponent', 'neutral']),
      holdProgress: z.number().int().nonnegative(),
    })
    .strict(),
]);

export const COMBAT_CONTROL_BASELINE_SCHEMA_PACK: readonly IReplayEventSchemaRegistration[] =
  Object.freeze([
    Object.freeze({
      eventType: GameEventType.UnitControlChanged,
      targetSchemaVersion: 1,
      schemas: [
        {
          schemaVersion: 1,
          schemaId: `combat.${GameEventType.UnitControlChanged}.v1`,
          parse: (payload: unknown) => unitControlChangedSchema.parse(payload),
        },
      ],
      transitions: [],
    }),
    Object.freeze({
      eventType: GameEventType.UnitRevealed,
      targetSchemaVersion: 1,
      schemas: [
        {
          schemaVersion: 1,
          schemaId: `combat.${GameEventType.UnitRevealed}.v1`,
          parse: (payload: unknown) => unitRevealedSchema.parse(payload),
        },
      ],
      transitions: [],
    }),
    Object.freeze({
      eventType: GameEventType.GmCorrectionApplied,
      targetSchemaVersion: 1,
      schemas: [
        {
          schemaVersion: 1,
          schemaId: `combat.${GameEventType.GmCorrectionApplied}.v1`,
          parse: (payload: unknown) => gmCorrectionAppliedSchema.parse(payload),
        },
      ],
      transitions: [],
    }),
  ]);
