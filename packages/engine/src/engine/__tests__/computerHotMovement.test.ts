import { BotPlayer } from '@/simulation/ai/BotPlayer';
import { SeededRandom } from '@/simulation/core/SeededRandom';
import { runMovementUnitTurn } from '@/simulation/runner/phases/movementUnitTurn';
import { createInitialState } from '@/simulation/runner/SimulationRunnerState';
import { GameEventType, type IGameEvent } from '@/types/gameplay';
import { createHexGrid } from '@/utils/gameplay/hexGrid';

import { battle, MOVER, playLiveTurn, profiles } from './computerTurnFixtures';

const SEEDS = Array.from({ length: 20 }, (_, seed) => seed);
/** Every five points of heat cost one walking MP, and running follows. */
const HOT = [5, 10, 15, 20];

const count = (events: readonly IGameEvent[], type: GameEventType): number =>
  events.filter((event) => event.type === type).length;

describe('a hot computer unit only orders moves it can still pay for', () => {
  it.each(HOT)('in a simulation at heat %i', (heat) => {
    for (const seed of SEEDS) {
      const start = createInitialState({
        seed,
        turnLimit: 10,
        unitCount: { player: 1, opponent: 1 },
        mapRadius: 12,
      });
      const events: IGameEvent[] = [];
      runMovementUnitTurn({
        currentState: {
          ...start,
          units: {
            ...start.units,
            [MOVER]: { ...start.units[MOVER], heat },
          },
        },
        unitId: MOVER,
        botPlayer: new BotPlayer(new SeededRandom(seed)),
        grid: createHexGrid({ radius: 12 }),
        events,
        gameId: 'hot',
        movementCapabilitiesByUnit: new Map([
          [MOVER, { walkMP: 5, runMP: 8, jumpMP: 0 }],
        ]),
        d6Roller: () => 6,
      });
      expect(count(events, GameEventType.MovementInvalid)).toBe(0);
      expect(count(events, GameEventType.MovementDeclared)).toBe(1);
    }
  });

  it.each(HOT)('in a live battle at heat %i', (heat) => {
    const start = battle({ q: 0, r: -8 }, { moverHeat: heat });
    const before = start.currentState.units[MOVER];
    expect(before.heat).toBe(heat);
    for (const seed of SEEDS) {
      const after = playLiveTurn(start, profiles(seed));
      expect(after.currentState.units[MOVER].position).not.toEqual(
        before.position,
      );
    }
  });
});
