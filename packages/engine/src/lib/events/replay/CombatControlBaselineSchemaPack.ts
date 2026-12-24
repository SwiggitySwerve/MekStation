/**
 * Baseline v1 replay schemas for the control events: `UnitControlChanged`
 * says which player commands a unit of a shared battle, and
 * `GmCorrectionApplied` holds the values a game master set. A reader that
 * does not register an event type refuses the whole history.
 */
import { z } from 'zod';

import { GameEventType } from '@/types/gameplay/GameSessionCoreTypes';
import { gmCorrectionSchema } from '@/types/gameplay/GmCorrectionSchema';

import type { IReplayEventSchemaRegistration } from './ReplaySchemaRegistry';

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
          parse: (payload: unknown) => gmCorrectionSchema.parse(payload),
        },
      ],
      transitions: [],
    }),
  ]);
