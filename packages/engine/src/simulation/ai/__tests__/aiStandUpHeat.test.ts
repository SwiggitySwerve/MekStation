/**
 * The computer's heat plan counts the 1 heat of getting up, from the ground
 * or from hull-down (MegaMek 48fcb2f64 MovePathHandler.java:3037-3047).
 */
import type { IGameEvent, IUnitGameState } from '@/types/gameplay';

import { SeededRandom } from '@/simulation/core/SeededRandom';
import {
  createMinimalUnitState,
  toAIUnitState,
} from '@/simulation/runner/SimulationRunnerSupport';
import { GamePhase, GameSide, MovementType } from '@/types/gameplay';
import { createUnitStoodEvent } from '@/utils/gameplay/gameEvents';

import type { IAIUnitState } from '../types';

import { makeMediumLaser } from '../../../engine/__tests__/attackSessionFixtures';
import { withAttackSight } from '../AIAttackSight';
import {
  resolveResourceParameters,
  resolveTierParameters,
  resolveAdvancedParameters,
} from '../AITierRegistry';
import { BotPlayer } from '../BotPlayer';
import { selectMovementType } from '../BotPlayerMovementDecision';
import { DEFAULT_BEHAVIOR } from '../types';

const mech = (changes: Partial<IUnitGameState> = {}): IUnitGameState => ({
  ...createMinimalUnitState('mover', GameSide.Player, { q: 0, r: 0 }),
  ...changes,
});

/** The kinds of move rolled when only a run's own heat fits the budget. */
function rolled(changes: Partial<IAIUnitState>): Set<MovementType> {
  const unit = { ...toAIUnitState(mech()), ...changes };
  const tier = resolveTierParameters(DEFAULT_BEHAVIOR.tier);
  return new Set(
    Array.from({ length: 40 }, (_, seed) =>
      selectMovementType({
        unit,
        capability: { walkMP: 5, runMP: 8, jumpMP: 0 },
        grid: { config: { radius: 5 }, hexes: new Map() },
        enemies: [],
        advanced: resolveAdvancedParameters(tier),
        resource: resolveResourceParameters(tier),
        random: new SeededRandom(seed),
        heatBudget: 2,
      }),
    ),
  );
}

it('does not run when the stand would not fit beside it', () => {
  expect(rolled({})).toContain(MovementType.Run);
  for (const posture of [
    { prone: true },
    { hullDown: true },
    { hasJustStood: true },
  ]) {
    expect(rolled(posture)).toEqual(new Set([MovementType.Walk]));
  }
  expect(rolled({ prone: true, heatPerStand: 0 })).toContain(MovementType.Run);
});

it('fires less after it stood up this turn', () => {
  const guns = [makeMediumLaser('a'), makeMediumLaser('b')];
  // Walking heat 1 and two lasers come to 7; the sinks remove no more.
  const unit = mech({
    movementThisTurn: MovementType.Walk,
    heatSinks: 0,
    heat: 0,
  });
  const stoodFree = createUnitStoodEvent(
    'g',
    0,
    1,
    GamePhase.Movement,
    'mover',
    9,
    5,
    'four legs',
  );
  const fired = (events: readonly IGameEvent[]) => {
    const target = {
      ...toAIUnitState(mech({ id: 'foe', side: GameSide.Opponent })),
      position: { q: 0, r: -2 },
    };
    const shooter = withAttackSight(
      { ...toAIUnitState(unit, guns), heatDissipation: 0 },
      [target],
      undefined,
      {
        currentState: {
          gameId: 'g',
          turn: 1,
          units: { mover: unit },
        } as never,
        events,
      },
    );
    return new BotPlayer(new SeededRandom(1), {
      ...DEFAULT_BEHAVIOR,
      safeHeatThreshold: 7,
    }).playAttackPhase(shooter, [target])?.payload.weapons.length;
  };
  expect(fired([])).toBe(2);
  expect(fired([stoodFree])).toBe(1);
});
