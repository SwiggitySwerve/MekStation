import { describe, expect, it } from '@jest/globals';

import { selectBudgetOptions } from '@/lib/battle-session/planning/movementIntent';
import {
  Facing,
  GameEventType,
  GameSide,
  MovementType,
  PSRTrigger,
  type IGameSession,
  type IGameUnit,
  type IMovementCapability,
} from '@/types/gameplay';
import {
  advancePhase,
  createGameSession,
  rollInitiative,
  startGame,
} from '@/utils/gameplay/gameSession';
import { createHexGrid } from '@/utils/gameplay/hexGrid';
import { TACOPS_SPRINT } from '@/utils/gameplay/movement/movementRuleIds';
import { planSprintBoosterPSRs } from '@/utils/gameplay/movement/sprint';
import { movementBoosterChecks } from '@/utils/gameplay/movementBoosterCheck';
import { calculatePSRModifiers } from '@/utils/gameplay/pilotingSkillRolls';
import { buildPsrUnitModifierInputs } from '@/utils/gameplay/pilotingSkillRolls/unitModifierInputs';
import { appendUnitFall } from '@/utils/gameplay/unitFall';

import { applyInteractiveSessionMovement } from '../InteractiveSession.actions';

const WALKER: IMovementCapability = {
  walkMP: 4,
  runMP: 6,
  sprintMP: 8,
  jumpMP: 0,
  movementHeatProfile: 'mek',
};

const units: readonly IGameUnit[] = [GameSide.Player, GameSide.Opponent].map(
  (side) => ({
    id: `unit-${side}`,
    name: side,
    side,
    unitRef: 'atlas-as7-d',
    pilotRef: `pilot-${side}`,
    gunnery: 4,
    piloting: 5,
  }),
);
const moverId = `unit-${GameSide.Player}`;

function movementSession(optionalRules: string[]): IGameSession {
  let session = createGameSession(
    {
      mapRadius: 10,
      turnLimit: 30,
      victoryConditions: ['elimination'],
      optionalRules,
    },
    units,
  );
  session = startGame(session, GameSide.Player);
  session = rollInitiative(session, GameSide.Player, () => 6);
  return advancePhase(session);
}

function sprint(
  session: IGameSession,
  hexes: number,
  capability = WALKER,
): IGameSession {
  const from = session.currentState.units[moverId].position;
  return applyInteractiveSessionMovement({
    session,
    grid: createHexGrid({ radius: 14 }),
    movementByUnit: new Map([[moverId, capability]]),
    unitId: moverId,
    to: { q: from.q, r: from.r - hexes },
    facing: Facing.North,
    movementType: MovementType.Sprint,
    diceRoller: () => ({
      dice: [6, 6],
      total: 12,
      isSnakeEyes: false,
      isBoxcars: true,
    }),
  });
}

const moved = (session: IGameSession) =>
  session.currentState.units[moverId].movementThisTurn === MovementType.Sprint;

describe('TacOps sprinting', () => {
  it('is accepted and offered only under the optional rule', () => {
    expect(moved(sprint(movementSession([]), 7))).toBe(false);
    expect(moved(sprint(movementSession([TACOPS_SPRINT]), 7))).toBe(true);

    for (const offered of [false, true]) {
      const session = movementSession(offered ? [TACOPS_SPRINT] : []);
      const modes = selectBudgetOptions(
        { items: [], lockedMode: null },
        {
          capability: WALKER,
          currentHeat: 0,
          unit: session.currentState.units[moverId],
          unitId: moverId,
          session,
        },
      ).map((option) => option.mode);
      expect(modes.includes(MovementType.Sprint)).toBe(offered);
    }
  });

  it('is refused for a unit that can move no faster than a run', () => {
    const hipHit = { ...WALKER, sprintMP: WALKER.runMP };
    expect(moved(sprint(movementSession([TACOPS_SPRINT]), 5, hipHit))).toBe(
      false,
    );
  });

  it('owes three piloting rolls on MASC and Supercharger, each at +2', () => {
    const unit = {
      ...movementSession([TACOPS_SPRINT]).currentState.units[moverId],
      hasMASC: true,
      activeMASC: true,
      hasSupercharger: true,
      activeSupercharger: true,
      sprintedThisTurn: true,
    };
    const rolls = planSprintBoosterPSRs({
      unitId: moverId,
      unit,
      movementType: MovementType.Sprint,
      mpUsed: 12,
      capability: {
        ...WALKER,
        runMP: 10,
        unboostedRunMP: 6,
        sprintMP: 12,
      },
      heatPenalty: 0,
      stepIndex: 1,
    });

    expect(rolls.map((psr) => psr.reason)).toEqual([
      'Sprinting with MASC or Supercharger',
      'Sprinting with MASC and Supercharger',
      'Booster used in a sprint',
    ]);
    // MovePathHandler.java:1325-1327 reads no ground for the third.
    expect(rolls.map((psr) => psr.noGround)).toEqual([
      undefined,
      undefined,
      true,
    ]);
    expect(
      calculatePSRModifiers({
        psr: rolls[0],
        componentDamage: unit.componentDamage!,
        pilotWounds: 0,
        ...buildPsrUnitModifierInputs(unit, null, units[0]),
        pilotingSkill: 5,
      }),
    ).toContainEqual({ name: 'Sprinting', value: 2, source: 'movement' });
  });

  it('checks MASC for a sprint no farther than twice the walk', () => {
    const unit = {
      ...movementSession([TACOPS_SPRINT]).currentState.units[moverId],
      hasMASC: true,
      activeMASC: true,
    };
    const checks = (mpUsed: number) =>
      movementBoosterChecks({
        unit,
        capability: { ...WALKER, runMP: 8, unboostedRunMP: 6, sprintMP: 10 },
        movementType: MovementType.Sprint,
        mpUsed,
        heatPenalty: 0,
      }).map((check) => check.enhancement);

    expect(checks(8)).toEqual(['MASC']);
    expect(checks(6)).toEqual([]);
  });

  it('adds +2 to the stand-up roll of a sprint', () => {
    const prone = appendUnitFall(movementSession([TACOPS_SPRINT]), {
      unitId: moverId,
      pilotingTarget: 5,
      d6Roller: () => 6,
      reason: 'test fall',
      reasonCode: PSRTrigger.StandingUp,
    });
    const rolled = sprint(prone, 3).events.find(
      (event) => event.type === GameEventType.PSRResolved,
    );

    expect(rolled?.payload).toMatchObject({ targetNumber: 7, modifiers: 2 });
  });
});
