/**
 * Baseline v1 replay schemas for the control events: `UnitControlChanged`
 * says which player commands a unit of a shared battle, and
 * `GmCorrectionApplied` holds the values a game master set. A reader that
 * does not register an event type refuses the whole history.
 */
import { z } from 'zod';

import { GameEventType } from '@/types/gameplay/GameSessionCoreTypes';
import { Facing } from '@/types/gameplay/HexGridInterfaces';

import type { IReplayEventSchemaRegistration } from './ReplaySchemaRegistry';

import { hexCoordinateSchema } from './CombatLifecycleSharedSchemas';

export type CombatControlEventType =
  | GameEventType.UnitControlChanged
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
    ]),
  })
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
