/** The Cripple victory condition: who loses, and when it is not judged. */
import type { IUnitGameState } from '@/types/gameplay';

import { pilot } from '@/engine/__tests__/catalogBattle';
import { SimulationRunner } from '@/simulation/runner/SimulationRunner';
import {
  GameEventType,
  GameSide,
  type IGameEndedPayload,
  type IGameState,
} from '@/types/gameplay';
import { createGameCreatedEvent } from '@/utils/gameplay/gameEvents';
import { deriveState } from '@/utils/gameplay/gameState';

import { crippleThreshold, crippleVictoryToken } from '../crippleCondition';
import { battleGoal } from '../crippleVictory';
import { evaluateObjectiveOutcome } from '../objectiveEngine';

const { Player, Opponent } = GameSide;

function opened(token = crippleVictoryToken(50)): IGameState {
  const units = [Player, Player, Player, Player, Opponent, Opponent].map(
    (side, index) => pilot(`${side}-${index}`, side),
  );
  return deriveState('g', [
    createGameCreatedEvent({
      gameId: 'g',
      config: {
        mapRadius: 6,
        turnLimit: 0,
        victoryConditions: [token],
        optionalRules: [],
      },
      units,
    }),
  ]);
}

const change = (
  state: IGameState,
  ids: readonly string[],
  patch: Partial<IUnitGameState>,
): IGameState => ({
  ...state,
  units: {
    ...state.units,
    ...Object.fromEntries(
      ids.map((id) => [id, { ...state.units[id], ...patch }]),
    ),
  },
});
const CRIPPLED = { pilotWounds: 4 };

describe('the Cripple victory condition', () => {
  it('is lost by the side with that share of its units out, however they left', () => {
    let state = change(opened(), ['player-0'], CRIPPLED);
    expect(evaluateObjectiveOutcome(state)).toBeNull();
    state = change(state, ['player-1'], { hasRetreated: true });
    expect(evaluateObjectiveOutcome(state)).toMatchObject({
      winningSide: Opponent,
      objectiveType: 'cripple',
    });
  });

  it('is a draw when both forces reach it together', () => {
    const state = change(
      opened(),
      ['player-0', 'player-1', 'opponent-4'],
      CRIPPLED,
    );
    expect(evaluateObjectiveOutcome(state)?.winningSide).toBe('draw');
  });

  it('leaves a side with no unit left to elimination', () => {
    const state = change(opened(), ['opponent-4', 'opponent-5'], {
      destroyed: true,
    });
    expect(evaluateObjectiveOutcome(state)?.objectiveType).not.toBe('cripple');
  });

  it('counts units still on their way as fit', () => {
    const state = change(opened(), ['opponent-4', 'opponent-5'], {
      destroyed: true,
    });
    const waiting = (count: number): IGameState => ({
      ...state,
      reinforcements: Object.fromEntries(
        Array.from({ length: count }, (_, index) => [
          `late-${index}`,
          { turn: 3, unit: { ...state.units['opponent-4'], destroyed: false } },
        ]),
      ),
    });
    expect(evaluateObjectiveOutcome(waiting(3))).toBeNull();
    expect(evaluateObjectiveOutcome(waiting(2))).toMatchObject({
      winningSide: Player,
      objectiveType: 'cripple',
    });
  });

  it('counts a unit that deployed crippled only once it is off the field', () => {
    const hurt: IGameState = {
      ...change(opened(), ['opponent-4'], CRIPPLED),
      crippleVictory: { threshold: 50, crippledAtStart: ['opponent-4'] },
    };
    expect(evaluateObjectiveOutcome(hurt)).toBeNull();
    expect(
      evaluateObjectiveOutcome(
        change(hurt, ['opponent-4'], { destroyed: true }),
      )?.winningSide,
    ).toBe(Player);
  });

  it('is not judged in a battle recorded before it worked', () => {
    const state = change(opened('cripple:50'), ['opponent-4'], CRIPPLED);
    expect(evaluateObjectiveOutcome(state)).toBeNull();
    expect(battleGoal(state, 15).label).toBe('Destroy All · 15\u00a0Turns');
  });

  it.each([
    [['destroy_all', 'cripple_force:40'], 40],
    [['cripple_force:0'], undefined],
    [['cripple_force:x'], undefined],
    [[], undefined],
  ])('reads %j as %s', (conditions, share) => {
    expect(crippleThreshold(conditions)).toBe(share);
  });

  it('ends a simulated battle too', () => {
    const run = (crippleThreshold?: number) => {
      const config = {
        seed: 3,
        turnLimit: 40,
        unitCount: { player: 2, opponent: 2 },
        mapRadius: 6,
        ...(crippleThreshold && { crippleThreshold }),
      };
      const { events } = new SimulationRunner(config.seed).run(config);
      return events.find((e) => e.type === GameEventType.GameEnded)
        ?.payload as IGameEndedPayload;
    };
    const full = run();
    const crippled = run(50);
    expect(full.reason).not.toBe('objective');
    expect(crippled.reason).toBe('objective');
    expect(crippled.turns).toBeLessThanOrEqual(full.turns ?? 0);
  });
});
