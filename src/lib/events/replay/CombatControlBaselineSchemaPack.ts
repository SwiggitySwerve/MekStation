/**
 * Baseline v1 replay schema for `UnitControlChanged`, the event that says
 * which player commands a co-op mission unit.
 *
 * @spec openspec/specs/multiplayer-server/spec.md
 */
import { z } from 'zod';

import { GameEventType } from '@/types/gameplay/GameSessionCoreTypes';

import type { IReplayEventSchemaRegistration } from './ReplaySchemaRegistry';

export type CombatControlEventType = GameEventType.UnitControlChanged;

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
  ]);
