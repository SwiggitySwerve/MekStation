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
 *
 * @spec openspec/specs/event-store/spec.md
 */

import { z } from 'zod';

import {
  AerospaceArc,
  isAerospaceHitArc,
} from '@/types/unit/AerospaceArcTypes';

/** Inclusive upper bound on events stored for one aerospace hit. */
export const MAX_AEROSPACE_EVENTS_PER_HIT = 8;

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

export const aerospaceCombatStateSchema = z
  .object({
    maxSI: amount,
    currentSI: amount,
    armorByArc: arcArmorSchema,
    armorByArcMax: arcArmorSchema,
    heat: amount,
    heatSinks: amount,
    fuelRemaining: amount,
    controlRollsFailed: count,
    thrustPenalty: count,
    engineHits: count.optional(),
    offMap: z.boolean(),
    /** `-1` is the factory's "not off-map" sentinel. */
    offMapReturnTurn: z.number().int().finite().min(-1),
    fuelDepleted: z.boolean(),
    avionicsDamaged: z.boolean(),
    crewStunned: z.boolean(),
    destroyed: z.boolean(),
    baseSafeThrust: amount,
    baseMaxThrust: amount,
    altitude: amount,
    currentVelocity: amount,
    nextVelocity: amount,
    airborneState: z.enum(['grounded', 'taking-off', 'airborne', 'landing']),
    dogfightWith: z.string().optional(),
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
      'crewStunned',
      'cargo',
      'fuel',
      'avionics',
      'engine',
      'controlSurfaces',
      'catastrophic',
    ]),
    arc: hitArcSchema.optional(),
  })
  .strict();

const unitDestroyedSchema = z
  .object({
    type: z.literal('UnitDestroyed'),
    unitId: z.string(),
    cause: z.enum(['si_zero', 'catastrophic_crit', 'engine_destroyed']),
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
  const arc = hitArcSchema.safeParse(payload.location);
  if (!arc.success) fail(['location'], 'Aerospace hit needs an armored arc');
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
