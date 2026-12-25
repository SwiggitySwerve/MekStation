/**
 * Infantry Combat State
 *
 * Per-platoon combat state carried by infantry units during a battle.
 * Kept separate from the construction-side `IInfantry` interface (which lives
 * in `packages/engine/src/types/unit/PersonnelInterfaces.ts`) so the construction types stay
 * pure — the combat engine owns this struct.
 */

import type { IInfantry } from '../../../types/unit/PersonnelInterfaces';
import type { InfantryArmorKit } from '../../../types/unit/PersonnelInterfaces';

import { SquadMotionType } from '../../../types/unit/BaseUnitInterfaces';

// ============================================================================
// Morale enum
// ============================================================================

/**
 * Morale status tracked across the battle. `normal` is the default; `shaken`
 * is a transient "recent casualty" flag that callers may set. `pinned` skips
 * firing/movement for one phase; `routed` removes the platoon from play.
 */
export enum InfantryMorale {
  NORMAL = 'normal',
  SHAKEN = 'shaken',
  PINNED = 'pinned',
  ROUTED = 'routed',
}

// ============================================================================
// Combat state
// ============================================================================

/**
 * Infantry platoon combat state.
 *
 * Spec requires: `survivingTroopers`, `morale`, `pinned`, `routed`,
 * `fieldGunOperational`.
 *
 * We extend that minimum with fields the damage / morale / field-gun resolvers
 * need: `startingTroopers` (reference for the 25% morale threshold),
 * `fieldGunCrew` (damage tracks individual crew), `fieldGunAmmo` (firing
 * depletes it), `moraleCheckPending` (casualty resolver queues one for the
 * morale step to consume), `hasAntiMechTraining` (set once at init from the
 * construction unit).
 */
export interface IInfantryCombatState {
  /** A platoon that may land: 0 landed, 1 flying. Absent means flying. */
  readonly altitude?: number;
  /** Platoon strength at battle start; never changes during combat. */
  readonly startingTroopers: number;
  /** Current surviving trooper count (0..startingTroopers). */
  survivingTroopers: number;
  /** Rides vehicles into battle, which changes what each weapon does to it. */
  readonly mechanized: boolean;
  /** Divides the casualties of every hit: armor, implants and mount. */
  readonly damageDivisor: number;
  /** Space suits, which keep gas out. */
  readonly sealedSuits?: boolean;
  /** Carries demolition charges to lay in buildings. */
  readonly demolitionCharges?: true;
  /** A pheromone cloud took it: +1 to its fire for the rest of the battle. */
  readonly pheromoneImpaired?: boolean;
  /** Armor kit (affects Flak ballistic reduction). */
  readonly armorKit: InfantryArmorKit;
  /** Morale status. */
  morale: InfantryMorale;
  /** True when the platoon is pinned this phase (no firing / movement). */
  pinned: boolean;
  /** True when the platoon has routed off-board. Once true, stays true. */
  routed: boolean;
  /** True while a morale check is queued (cleared once resolved). */
  moraleCheckPending: boolean;
  /** True when the field gun is present AND has surviving crew AND is intact. */
  fieldGunOperational: boolean;
  /** Surviving field-gun crew (0..original crew). Always ≤ surviving troopers. */
  fieldGunCrew: number;
  /** Remaining field-gun ammo rounds. */
  fieldGunAmmo: number;
  /** Preserved anti-mech training flag from construction. */
  readonly hasAntiMechTraining: boolean;
  /** Leg infantry with prosthetic MASC, which is harder to hit. */
  readonly legMasc?: boolean;
  /** What the size of the beast it rides adds to hit it; absent when nothing. */
  readonly mountSizeToHit?: number;
  /** Set at the start for a platoon that may never attack legs. */
  readonly cannotLegAttack?: true;
  /** Set at the start for a platoon barred from swarming: very large beasts. */
  readonly cannotSwarm?: true;
  readonly mountainTroops?: true;
  /** Extreme temperatures do not slow it. */
  readonly xct?: true;
  /** How the platoon moves when it does not go on the ground. */
  readonly motion?: 'umu' | 'hover' | 'vtol';
  /** The platoon's damage per trooper; without it the platoon cannot swarm. */
  readonly damagePerTrooper?: number;
  /** The unit the platoon is attached to, while it swarms one. */
  swarmingUnitId?: string;
  /** True when `survivingTroopers === 0` OR the platoon has routed. */
  destroyed: boolean;
}

/** Motion types of mechanized platoons (Infantry.java:683-685). */
const MECHANIZED_MOTION: ReadonlySet<SquadMotionType> = new Set([
  SquadMotionType.MECHANIZED,
  SquadMotionType.WHEELED,
  SquadMotionType.TRACKED,
  SquadMotionType.HOVER,
  SquadMotionType.VTOL,
]);

/** The motions a battle rule asks for. */
const SPECIAL_MOTION: Partial<
  Record<SquadMotionType, IInfantryCombatState['motion']>
> = {
  [SquadMotionType.UMU]: 'umu',
  [SquadMotionType.HOVER]: 'hover',
  [SquadMotionType.VTOL]: 'vtol',
};

// ============================================================================
// State construction
// ============================================================================

/**
 * Parameters for building a fresh combat state.
 * `fieldGunCrew` and `fieldGunAmmo` are optional (zero when absent); when
 * both are > 0 the field gun starts operational.
 */
interface ICreateInfantryCombatStateParams {
  readonly startingTroopers: number;
  readonly mechanized?: boolean;
  readonly damageDivisor?: number;
  readonly armorKit: InfantryArmorKit;
  readonly hasAntiMechTraining: boolean;
  readonly fieldGunCrew?: number;
  readonly fieldGunAmmo?: number;
  readonly cannotLegAttack?: true;
  readonly cannotSwarm?: true;
  readonly mountainTroops?: true;
  readonly motion?: 'umu' | 'hover' | 'vtol';
  readonly damagePerTrooper?: number;
}

/**
 * Build a fresh infantry combat state at battle start.
 */
export function createInfantryCombatState(
  params: ICreateInfantryCombatStateParams,
): IInfantryCombatState {
  const fieldGunCrew = params.fieldGunCrew ?? 0;
  const fieldGunAmmo = params.fieldGunAmmo ?? 0;
  const fieldGunOperational = fieldGunCrew > 0 && fieldGunAmmo > 0;

  return {
    startingTroopers: params.startingTroopers,
    survivingTroopers: params.startingTroopers,
    mechanized: params.mechanized ?? false,
    damageDivisor: params.damageDivisor ?? 1,
    armorKit: params.armorKit,
    morale: InfantryMorale.NORMAL,
    pinned: false,
    routed: false,
    moraleCheckPending: false,
    fieldGunOperational,
    fieldGunCrew,
    fieldGunAmmo,
    hasAntiMechTraining: params.hasAntiMechTraining,
    ...(params.cannotLegAttack && { cannotLegAttack: true }),
    ...(params.cannotSwarm && { cannotSwarm: true }),
    ...(params.mountainTroops && { mountainTroops: true }),
    ...(params.motion && { motion: params.motion }),
    ...(params.damagePerTrooper !== undefined && {
      damagePerTrooper: params.damagePerTrooper,
    }),
    destroyed: false,
  };
}

/**
 * Convenience factory that pulls starting troopers + armor kit + anti-mech
 * training straight off an `IInfantry`. Field gun crew / ammo default to the
 * totals implied by the first field gun in the platoon (ammo defaulting to
 * 10 rounds, matching the TW default bin size used in
 * `packages/engine/src/utils/construction/infantry/fieldGuns.ts`).
 */
export function createInfantryCombatStateFromUnit(
  unit: IInfantry,
  overrides?: {
    readonly fieldGunCrew?: number;
    readonly fieldGunAmmo?: number;
  },
): IInfantryCombatState {
  const gun = unit.fieldGuns[0];
  const crew = overrides?.fieldGunCrew ?? gun?.crew ?? 0;
  const ammo = overrides?.fieldGunAmmo ?? (gun !== undefined ? 10 : 0);
  const created = createInfantryCombatState({
    startingTroopers: unit.platoonStrength,
    mechanized: MECHANIZED_MOTION.has(unit.motionType),
    damageDivisor: unit.damageDivisor,
    armorKit: unit.armorKit,
    hasAntiMechTraining: unit.hasAntiMechTraining,
    cannotLegAttack: unit.canLegAttack ? undefined : true,
    cannotSwarm: unit.cannotSwarm,
    mountainTroops: unit.isMountainTroops ? true : undefined,
    motion: SPECIAL_MOTION[unit.motionType],
    damagePerTrooper: unit.damagePerTrooper,
    fieldGunCrew: crew,
    fieldGunAmmo: ammo,
  });
  return {
    ...created,
    ...(unit.sealedSuits && { sealedSuits: true }),
    ...(unit.demolitionCharges && { demolitionCharges: true }),
    ...(unit.isXct && { xct: true }),
  };
}

// ============================================================================
// Derived helpers
// ============================================================================

/**
 * The 25% morale threshold — when `survivingTroopers` drops below this value
 * a morale check is triggered. Uses strict `<` (below, not at-or-below) so a
 * platoon reduced to exactly 25% does NOT yet check morale.
 */
export function moraleThreshold(state: IInfantryCombatState): number {
  return Math.floor(state.startingTroopers * 0.25);
}

/**
 * True when a freshly-applied casualty event should queue a morale check.
 * (i.e. `survivingTroopers < 25%` and the platoon hasn't already routed.)
 */
export function shouldTriggerMoraleCheck(state: IInfantryCombatState): boolean {
  if (state.routed) return false;
  return state.survivingTroopers < moraleThreshold(state);
}

/**
 * True if the platoon has been eliminated (all troopers lost) OR routed.
 */
export function isPlatoonDestroyed(state: IInfantryCombatState): boolean {
  return state.destroyed || state.routed || state.survivingTroopers <= 0;
}
