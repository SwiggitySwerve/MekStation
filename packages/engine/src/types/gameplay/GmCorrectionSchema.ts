/**
 * The values a game master can set in a battle: read from a stored
 * `GmCorrectionApplied` event, and from a host's order over the wire.
 */
import { z } from 'zod';

import { GameSide } from './GameSessionCoreTypes';
import { Facing } from './HexGridInterfaces';

const count = z.number().int().nonnegative();

const heat = z
  .object({
    family: z.literal('heat'),
    unitId: z.string().min(1),
    heat: z.number().int().nonnegative(),
  })
  .strict();

const ammo = z
  .object({
    family: z.literal('ammo'),
    unitId: z.string().min(1),
    binId: z.string().min(1),
    remainingRounds: z.number().int().nonnegative(),
  })
  .strict();

/** One battle event, as stored. */
export const gmCorrectionSchema = z.discriminatedUnion('family', [
  heat,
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
  ammo,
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
      groups: z
        .array(
          z
            .object({
              location: z.string().min(1),
              damage: z.number().int().positive(),
            })
            .strict(),
        )
        .min(2)
        .optional(),
      was: z
        .object({
          hit: z.boolean(),
          location: z.string().min(1).optional(),
          damage: z.number().nonnegative().optional(),
          groups: z
            .array(
              z
                .object({
                  location: z.string().min(1),
                  damage: z.number().nonnegative(),
                })
                .strict(),
            )
            .optional(),
        })
        .strict()
        .optional(),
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
  z
    .object({
      family: z.literal('equipment'),
      unitId: z.string().min(1),
      hitSequence: count,
      location: z.string().min(1),
      componentName: z.string().min(1),
      componentDamage: z
        .object({
          engineHits: count,
          gyroHits: count,
          sensorHits: count,
          lifeSupport: count,
          actuators: z.record(z.string(), z.boolean()),
          actuatorsByLocation: z.record(
            z.string(),
            z.record(z.string(), z.boolean()),
          ),
          weaponsDestroyed: z.array(z.string()),
          heatSinksDestroyed: count,
          jumpJetsDestroyed: count,
          superCooledMyomerHits: count,
          emergencyCoolantSystemDamaged: z.boolean(),
          playtestAutocannonFirstCrits: z.array(z.string()),
          breachedLocations: z.array(z.string()),
          vehicleCriticalsByLocation: z.record(
            z.string(),
            z
              .object({
                weaponsDestroyed: count,
                weaponsJammed: count,
                jammedWeaponIds: z.array(z.string()),
                stabilizerHit: z.boolean(),
                flightStabilizerHit: z.boolean(),
              })
              .partial()
              .strict(),
          ),
        })
        .partial()
        .strict(),
      gear: z
        .object({
          destroyedEquipment: z.array(z.string()),
          destroyedArtemisFcs: z.array(
            z
              .object({
                kind: z.enum([
                  'artemis_iv',
                  'prototype_artemis_iv',
                  'artemis_v',
                  'apollo',
                ]),
                location: z.string(),
                linkedWeaponId: z.string().optional(),
                componentName: z.string(),
              })
              .strict(),
          ),
          leftArmHasClaw: z.boolean(),
          rightArmHasClaw: z.boolean(),
          leftArmHasTalons: z.boolean(),
          rightArmHasTalons: z.boolean(),
          leftLegHasTalons: z.boolean(),
          rightLegHasTalons: z.boolean(),
          targetingComputerEquipment: z.boolean(),
          partialWingJumpBonus: z.number(),
          ppcCapacitors: z.record(
            z.string(),
            z.enum(['charging', 'charged', 'discharging', 'fired']),
          ),
        })
        .partial()
        .strict(),
      slots: z.array(
        z.object({ location: z.string().min(1), slotIndex: count }).strict(),
      ),
      droppedRoll: count.optional(),
    })
    .strict(),
]);

/**
 * What a host orders: one value, or the heat and one bin's rounds together,
 * which become two events. A server from before the pair cannot read it and
 * refuses the whole order.
 */
export const gmCorrectionOrderSchema = z.union([
  gmCorrectionSchema,
  z.tuple([heat, ammo]),
]);
