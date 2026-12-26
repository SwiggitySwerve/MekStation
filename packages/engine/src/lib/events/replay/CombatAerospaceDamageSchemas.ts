/**
 * Strict nested schemas for the native aerospace fields on
 * `DamageApplied` (`aerospaceState`, `aerospaceEvents`).
 *
 * The live producer, `emitAerospaceAttackHit`, stores the resolved
 * `IAerospaceCombatState` and the `AerospaceEvent`s from
 * `aerospaceResolveDamage` so replay never rerolls control or crit dice.
 * Only the event arms that resolver can emit are accepted: SI loss, the
 * control roll, a crit component, and SI-zero or catastrophic
 * destruction. Movement, fuel, fly-over and off-board events are not
 * damage outcomes and fail closed here.
 *
 * Checks are structural and cross-field only: the stored state must agree
 * with the payload it rides on (unit, arc, SI, destruction). No hit
 * table, armor arithmetic or roll formula is re-derived.
 *
 * Runtime imports stay inside the replay boundary (`zod`, `@/types`).
 * Field alignment with the producer types is held by the contract test.
 */

import { z } from 'zod';

import { bombLoadShape } from '@/types/gameplay/GameSessionHexAttackEvents';
import { Facing } from '@/types/gameplay/HexGridInterfaces';
import {
  AerospaceArc,
  isAerospaceHitArc,
  STRUCTURE_ALONE,
} from '@/types/unit/AerospaceArcTypes';

import { hexCoordinateSchema } from './CombatLifecycleSharedSchemas';

/** Inclusive upper bound on events stored for one aerospace hit. */
const MAX_AEROSPACE_EVENTS_PER_HIT = 8;

const amount = z.number().finite().min(0);
const count = z.number().int().finite().min(0);
const die = z.number().int().min(1).max(6);

/** Arcs a hit can land on; fuselage is a firing arc, never a hit arc. */
const hitArcSchema = z
  .nativeEnum(AerospaceArc)
  .refine(isAerospaceHitArc, 'Fuselage is not a hit arc');

const arcArmorSchema = z
  .object({
    nose: amount,
    leftWing: amount.optional(),
    rightWing: amount.optional(),
    leftSide: amount.optional(),
    rightSide: amount.optional(),
    aft: amount,
  })
  .strict();

type ArcArmor = z.infer<typeof arcArmorSchema>;

/** Current armor must use the construction arcs and stay at or under them. */
function armorWithinMax(current: ArcArmor, max: ArcArmor): boolean {
  return (Object.keys(current) as (keyof ArcArmor)[]).every((arc) => {
    const ceiling = max[arc];
    const value = current[arc];
    return ceiling !== undefined && value !== undefined && value <= ceiling;
  });
}

export const flightStateSchema = z
  .object({
    path: z.array(hexCoordinateSchema),
    facings: z.array(z.nativeEnum(Facing)),
    straightHexes: count,
    thrust: count,
    thrustInOneHex: count,
    overThrust: z.literal(true).optional(),
    descent: count,
    exit: z.enum(['return', 'for-good']).optional(),
    struck: z.string().optional(),
    pulledUp: z.literal(true).optional(),
    strafing: z.object({ terrain: count }).strict().optional(),
    bombed: z.enum(['dive-bomb', 'altitude-bomb']).optional(),
    bayOpened: z.literal(true).optional(),
  })
  .strict();

export const aerospaceCombatStateSchema = z
  .object({
    maxSI: amount,
    currentSI: amount,
    armorByArc: arcArmorSchema,
    armorByArcMax: arcArmorSchema,
    heat: amount,
    heatSinks: amount,
    fuelRemaining: amount,
    fuelRate: z.union([z.literal(1), z.literal(0.5)]).optional(),
    bombCapacity: count.optional(),
    bayCapacity: count.optional(),
    bombStock: z.object(bombLoadShape(count)).strict().optional(),
    bombs: z.object(bombLoadShape(count)).strict().optional(),
    bayBombs: z.object(bombLoadShape(count)).strict().optional(),
    controlRollsFailed: count,
    outOfControl: z.boolean().optional(),
    thrustPenalty: count,
    engineHits: count.optional(),
    offMap: z.boolean(),
    /** `-1` is the factory's "not off-map" sentinel. */
    offMapReturnTurn: z.number().int().finite().min(-1),
    fuelDepleted: z.boolean(),
    avionicsDamaged: z.boolean(),
    avionicsHits: count.optional(),
    crewStunned: z.boolean(),
    // Absent on recordings made before sensor and FCS criticals.
    sensorHits: count.optional(),
    fcsHits: count.optional(),
    gearHit: z.literal(true).optional(),
    thrusterHits: count.optional(),
    destroyed: z.boolean(),
    baseSafeThrust: amount,
    baseMaxThrust: amount,
    altitude: amount,
    currentVelocity: amount,
    nextVelocity: amount,
    airborneState: z.enum(['grounded', 'taking-off', 'airborne', 'landing']),
    dogfightWith: z.string().optional(),
    spheroid: z.literal(true).optional(),
    vstol: z.literal(true).optional(),
    stol: z.literal(true).optional(),
    cameDown: z.literal(true).optional(),
    flight: flightStateSchema.optional(),
    returning: z.literal(true).optional(),
  })
  .strict()
  .refine((state) => state.currentSI <= state.maxSI, {
    message: 'currentSI exceeds maxSI',
    path: ['currentSI'],
  })
  .refine((state) => armorWithinMax(state.armorByArc, state.armorByArcMax), {
    message: 'armorByArc exceeds or leaves armorByArcMax',
    path: ['armorByArc'],
  });

const siReducedSchema = z
  .object({
    type: z.literal('SIReduced'),
    unitId: z.string(),
    previousSI: amount,
    newSI: amount,
    damageApplied: amount,
    // Absent on a gun's explosion and on recordings made before the halving.
    halvedFrom: amount.optional(),
  })
  .strict()
  .refine((event) => event.newSI <= event.previousSI, {
    message: 'SIReduced cannot raise SI',
    path: ['newSI'],
  });

const controlRollSchema = z
  .object({
    type: z.literal('ControlRoll'),
    unitId: z.string(),
    targetNumber: z.number().int().finite(),
    rollTotal: z.number().int().finite(),
    dice: z.tuple([die, die]),
    passed: z.boolean(),
    modifier: count,
  })
  .strict();

const componentDestroyedSchema = z
  .object({
    type: z.literal('ComponentDestroyed'),
    unitId: z.string(),
    component: z.enum([
      'crew',
      'fcs',
      'weapon',
      'controlSurfaces',
      'sensor',
      'bomb',
      'engine',
      'fuel',
      'avionics',
      'gear',
      'heatSink',
      'cargo',
      'dockCollar',
      'door',
      'kfBoom',
      'lifeSupport',
      'leftThruster',
      'rightThruster',
      // Only old recordings hold these two.
      'crewStunned',
      'catastrophic',
    ]),
    arc: hitArcSchema.optional(),
    weaponId: z.string().optional(),
    weaponName: z.string().optional(),
    noLastingDamage: z.literal(true).optional(),
  })
  .strict();

const unitDestroyedSchema = z
  .object({
    type: z.literal('UnitDestroyed'),
    unitId: z.string(),
    cause: z.enum([
      'si_zero',
      'catastrophic_crit',
      'engine_destroyed',
      'fuel_explosion',
    ]),
  })
  .strict();

/**
 * One damage-resolution event. `z.union` (not `discriminatedUnion`)
 * because the SI arm carries a refinement.
 */
export const aerospaceDamageEventSchema = z.union([
  siReducedSchema,
  controlRollSchema,
  componentDestroyedSchema,
  unitDestroyedSchema,
]);

export const aerospaceDamageEventsSchema = z
  .array(aerospaceDamageEventSchema)
  .max(MAX_AEROSPACE_EVENTS_PER_HIT);

type AerospaceCombatState = z.infer<typeof aerospaceCombatStateSchema>;
type AerospaceDamageEvent = z.infer<typeof aerospaceDamageEventSchema>;

/** The `DamageApplied` fields the aerospace refinement reads. */
interface IDamageAppliedAerospaceView {
  readonly unitId: string;
  readonly location: string;
  readonly structureRemaining: number;
  readonly locationDestroyed: boolean;
  readonly aerospaceState?: AerospaceCombatState;
  readonly aerospaceEvents?: readonly AerospaceDamageEvent[];
}

/**
 * Cross-field checks binding the stored aerospace outcome to the
 * `DamageApplied` envelope. A payload without `aerospaceState` is a
 * ground-unit (or historical) hit and is left to the base schema, except
 * that orphaned `aerospaceEvents` are refused.
 */
export function refineDamageAppliedAerospace(
  payload: IDamageAppliedAerospaceView,
  context: z.RefinementCtx,
): void {
  const fail = (path: (string | number)[], message: string): void => {
    context.addIssue({ code: 'custom', path, message });
  };
  const state = payload.aerospaceState;
  if (state === undefined) {
    if (payload.aerospaceEvents !== undefined)
      fail(['aerospaceEvents'], 'aerospaceEvents require aerospaceState');
    return;
  }
  const struck =
    payload.location === STRUCTURE_ALONE ||
    hitArcSchema.safeParse(payload.location).success;
  if (!struck) fail(['location'], 'Aerospace hit needs an armored arc');
  if (state.currentSI !== payload.structureRemaining)
    fail(['structureRemaining'], 'structureRemaining must equal currentSI');
  if (payload.locationDestroyed && !state.destroyed)
    fail(['aerospaceState', 'destroyed'], 'Destroying hit left unit intact');
  (payload.aerospaceEvents ?? []).forEach((event, index) => {
    if (event.unitId !== payload.unitId)
      fail(['aerospaceEvents', index, 'unitId'], 'Event names another unit');
    if (
      event.type === 'ComponentDestroyed' &&
      event.arc !== undefined &&
      event.arc !== payload.location
    )
      fail(['aerospaceEvents', index, 'arc'], 'Crit arc differs from hit arc');
    if (event.type === 'UnitDestroyed' && !state.destroyed)
      fail(['aerospaceEvents', index], 'UnitDestroyed on an intact unit');
  });
}
