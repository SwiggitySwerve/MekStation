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
import { gmCorrectionSchema } from '@/types/gameplay/GmCorrectionSchema';

import type { IReplayEventSchemaRegistration } from './ReplaySchemaRegistry';

import { baselinePack, combatBaselineSchemaId } from './baselinePack';

export type CombatControlEventType =
  | GameEventType.PlayerDeviceChanged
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
    toAll: z.boolean().optional(),
  })
  .strict();

const unitRevealedSchema = z
  .object({
    unitId: z.string().min(1),
    detail: z.enum(FOG_DETAILS),
    toSide: z.nativeEnum(GameSide).optional(),
  })
  .strict();

export const COMBAT_CONTROL_BASELINE_SCHEMA_PACK: readonly IReplayEventSchemaRegistration[] =
  baselinePack(
    {
      [GameEventType.PlayerDeviceChanged]: z
        .object({ displayName: z.string().min(1) })
        .strict(),
      [GameEventType.UnitControlChanged]: unitControlChangedSchema,
      [GameEventType.UnitRevealed]: unitRevealedSchema,
      [GameEventType.GmCorrectionApplied]: gmCorrectionSchema,
    },
    combatBaselineSchemaId,
  );
