/**
 * Whether a prone unit of the computer stays down. MegaMek's computer ranks
 * lying where it is with its other moves (PathEnumerator.java:338-341,
 * MegaMek 48fcb2f64), and this compares it with the move the computer picked
 * and with standing up on the spot. It counts what the rank counts of the two
 * (BasicPathRanker.java:997, 2394): the harm it does, the harm it takes and the
 * way to the enemy. All enemies count from where they stand now.
 */
import {
  type Facing,
  GameEventType,
  type IHexCoordinate,
  type IHexGrid,
  type IMovementCapability,
  type IUnitGameState,
  MovementType,
} from '@/types/gameplay';
import { DEFAULT_COMPONENT_DAMAGE } from '@/utils/gameplay/componentDamage';
import { isBurning } from '@/utils/gameplay/hexFire';
import {
  angleToFacing,
  hexAngle,
  hexDistance,
  hexEquals,
} from '@/utils/gameplay/hexMath';
import { lostLocations } from '@/utils/gameplay/legDamage';
import { inPlaceStandUpPlan } from '@/utils/gameplay/movement/standInPlace';
import {
  calculatePhysicalDamage,
  calculatePhysicalToHit,
  type IPhysicalAttackInput,
} from '@/utils/gameplay/physicalAttacks';
import { physicalAttackCircumstances } from '@/utils/gameplay/physicalAttacks/circumstances';
import { terrainFeaturesAt } from '@/utils/gameplay/sessionTerrain';
import { getProbability } from '@/utils/gameplay/toHit';
import {
  buildWeaponAttackAttackerToHitState,
  buildWeaponAttackTargetToHitState,
} from '@/utils/gameplay/toHit/stateHydration';
import { getUnitOperability } from '@/utils/gameplay/unitOperability';

import type { IMovementEvent } from './AIPlayerEvents';
import type { IAIUnitState } from './types';

import { withVolleyFire } from './AIAttackSight';
import { turnToBestVolley } from './AttackAI.twist';
import {
  expectedVolleyDamage,
  type IVolleyRules,
  planVolley,
} from './BotPlayerVolley';

/** Princess's default bravery and aggression (BehaviorSettings.java:99-125). */
const BRAVERY = 1.5;
const AGGRESSION = 2.5;

/** Where and how the unit ends its move. */
interface IPose {
  readonly prone: boolean;
  readonly position: IHexCoordinate;
  readonly facing: Facing;
  readonly movementType: MovementType;
  readonly hexesMoved: number;
}

interface IStayDownQuestion {
  readonly unit: IAIUnitState;
  /** The enemies its side can see. */
  readonly enemies: readonly IAIUnitState[];
  readonly grid: IHexGrid;
  readonly capability: IMovementCapability;
  /** The move it would stand up for; none when it can only stand. */
  readonly move: IMovementEvent['payload'] | undefined;
  readonly rules: IVolleyRules;
  readonly optionalRules?: readonly string[];
}

/** The unit as it would be, for every rule that reads it. */
function posed(
  unit: IAIUnitState,
  state: IUnitGameState,
  pose: IPose,
  optionalRules: readonly string[] | undefined,
): IAIUnitState {
  const { prone, position, facing, movementType, hexesMoved } = pose;
  const as: IUnitGameState = {
    ...state,
    prone,
    position,
    facing,
    movementThisTurn: movementType,
    hexesMovedThisTurn: hexesMoved,
  };
  return withVolleyFire(
    {
      ...unit,
      ...pose,
      estimatedShotContext: unit.estimatedShotContext && {
        ...unit.estimatedShotContext,
        unit: as,
        attackerState: buildWeaponAttackAttackerToHitState(as, unit.gunnery),
        targetState: buildWeaponAttackTargetToHitState(as, false),
      },
    },
    as,
    optionalRules,
  );
}

/** What the best volley of `shooter` at `target` is expected to do. */
function volley(
  shooter: IAIUnitState,
  target: IAIUnitState,
  { grid, rules }: IStayDownQuestion,
): number {
  const worth = (turned: IAIUnitState) =>
    expectedVolleyDamage(
      turned,
      target,
      planVolley(turned, target, rules, grid).weapons,
      grid,
    );
  return worth(turnToBestVolley(shooter, worth));
}

/** What the better of a kick and two punches is expected to do. */
function blow(striker: IAIUnitState, target: IAIUnitState): number {
  const [by, at] = [striker, target].map(
    ({ estimatedShotContext }) => estimatedShotContext?.unit,
  );
  if (!by || !at || hexDistance(by.position, at.position) > 1) return 0;
  const expected = (
    attackType: 'kick' | 'punch',
    limb: IPhysicalAttackInput['limb'],
  ): number => {
    const input: IPhysicalAttackInput = {
      attackType,
      limb,
      attackerTonnage: by.tonnage ?? 0,
      pilotingSkill: by.piloting ?? 5,
      componentDamage: by.componentDamage ?? DEFAULT_COMPONENT_DAMAGE,
      attackerUnitType: by.unitType,
      attackerProne: by.prone,
      attackerStuck: by.isStuck,
      attackerIsQuad: by.isQuad,
      attackerDestroyedLocations: lostLocations(by),
      targetUnitType: at.unitType,
      ...physicalAttackCircumstances(by, at),
    };
    const { allowed, finalToHit } = calculatePhysicalToHit(input);
    return allowed
      ? getProbability(finalToHit) * calculatePhysicalDamage(input).targetDamage
      : 0;
  };
  return Math.max(
    expected('kick', 'rightLeg'),
    expected('kick', 'leftLeg'),
    expected('punch', 'rightArm') + expected('punch', 'leftArm'),
  );
}

/** The enemy nearest to `position`; the first of several. */
const nearest = (
  position: IHexCoordinate,
  enemies: readonly IAIUnitState[],
): IAIUnitState | undefined =>
  enemies.reduce<IAIUnitState | undefined>(
    (best, enemy) =>
      best &&
      hexDistance(position, best.position) <=
        hexDistance(position, enemy.position)
        ? best
        : enemy,
    undefined,
  );

/** Whether `at` lies within one hexside of where the unit faces. */
function isAhead(unit: IAIUnitState, at: IHexCoordinate): boolean {
  if (hexEquals(unit.position, at)) return true;
  const off =
    (angleToFacing(hexAngle(unit.position, at)) - unit.facing + 6) % 6;
  return off <= 1 || off === 5;
}

/** Whether it can shoot back: not shut down, and its pilot awake. */
function canAct({ estimatedShotContext }: IAIUnitState): boolean {
  const state = estimatedShotContext?.unit;
  return !state || getUnitOperability(state).canAct;
}

/** The order of a unit that stays down: no move, and no try to get up. */
export function createStayDownEvent(unit: IAIUnitState): IMovementEvent {
  return {
    type: GameEventType.MovementDeclared,
    payload: {
      unitId: unit.unitId,
      from: unit.position,
      to: unit.position,
      facing: unit.facing,
      movementType: MovementType.Stationary,
      mpUsed: 0,
      heatGenerated: 0,
      staysDown: true,
    },
  };
}

export function staysDown(question: IStayDownQuestion): boolean {
  const { capability, enemies, move, optionalRules, unit } = question;
  const state = unit.estimatedShotContext?.unit;
  const foe = nearest(unit.position, enemies);
  // It gets up on its way somewhere and out of a fire, and rather than turn on
  // the ground, which the computer never does.
  if (
    !state?.prone ||
    !foe ||
    unit.isRetreating ||
    unit.missionGoal ||
    isBurning(terrainFeaturesAt(question.grid, unit.position)) ||
    !isAhead(unit, foe.position)
  )
    return false;

  const enemiesAsTheyLie = enemies.map((enemy) =>
    withVolleyFire(enemy, enemy.estimatedShotContext?.unit, optionalRules),
  );
  const rank = (pose: IPose) => {
    const me = posed(unit, state, pose, optionalRules);
    const done = Math.max(
      ...enemiesAsTheyLie.map(
        (enemy) => volley(me, enemy, question) + blow(me, enemy),
      ),
    );
    const taken = enemiesAsTheyLie
      .filter(canAct)
      .reduce(
        (sum, enemy) => sum + volley(enemy, me, question) + blow(enemy, me),
        0,
      );
    // In its own hex an enemy counts as two away (BasicPathRanker.java:1001).
    const distance = Math.min(
      ...enemies.map(
        (enemy) => hexDistance(pose.position, enemy.position) || 2,
      ),
    );
    return { done, worth: done * BRAVERY - taken - distance * AGGRESSION };
  };

  const here = {
    position: unit.position,
    facing: unit.facing,
    movementType: unit.movementType,
    hexesMoved: unit.hexesMoved,
  };
  const down = rank({ ...here, prone: true });
  // It lies there only to shoot, so it never does for the rest of the battle.
  if (down.done <= 0) return false;
  const standing = rank({
    ...here,
    prone: false,
    movementType: inPlaceStandUpPlan(state, capability).movementType,
  });
  if (standing.worth >= down.worth) return false;
  return (
    !move ||
    rank({
      prone: false,
      position: move.to,
      facing: move.facing as Facing,
      movementType: move.movementType,
      hexesMoved: hexDistance(unit.position, move.to),
    }).worth < down.worth
  );
}
