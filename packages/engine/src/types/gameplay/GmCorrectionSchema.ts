/**
 * The values a game master can set in a battle: read from a stored
 * `GmCorrectionApplied` event, and from a host's order over the wire.
 */
import { z } from 'zod';

import { GameSide } from './GameSessionCoreTypes';
import { Facing } from './HexGridInterfaces';

export const gmCorrectionSchema = z.discriminatedUnion('family', [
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
      position: z.object({ q: z.number(), r: z.number() }).strict(),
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
      structure: z.number().int().nonnegative(),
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
  z
    .object({
      family: z.literal('attack'),
      unitId: z.string().min(1),
      attackerId: z.string().min(1),
      attackSequence: z.number().int().nonnegative(),
      weaponId: z.string().min(1).optional(),
      attackType: z.string().min(1).optional(),
      hit: z.boolean(),
      location: z.string().min(1).optional(),
      damage: z.number().int().positive().optional(),
      changes: z.array(
        z
          .object({
            location: z.string().min(1),
            // What support lasers leave is not always whole.
            armor: z.number().nonnegative(),
            structure: z.number().nonnegative(),
          })
          .strict(),
      ),
    })
    .strict(),
]);
