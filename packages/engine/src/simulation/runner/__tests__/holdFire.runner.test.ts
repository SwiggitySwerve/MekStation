/** In the automatic simulator too, a unit that withdraws and was not attacked on
 * its way neither shoots nor strikes (`aiHoldFire.ts`). */
import { readCatalogUnit } from '@/engine/__tests__/catalogBattle';
import { createMinimalGrid } from '@/engine/GameEngine.helpers';
import {
  Facing,
  GameEventType,
  GamePhase,
  GameSide,
  GameStatus,
  type IGameEvent,
  type IGameState,
} from '@/types/gameplay';

import { BotPlayer } from '../../ai/BotPlayer';
import { DEFAULT_BEHAVIOR } from '../../ai/types';
import { SeededRandom } from '../../core/SeededRandom';
import { InvariantRunner } from '../../invariants/InvariantRunner';
import { runAttackPhase, runPhysicalAttackPhase } from '../phases';
import { runnerConstruction } from '../SimulationRunner.nativeUnits';

/** What two Atlases side by side order in the phase. */
function ordersIn(
  phase: GamePhase.WeaponAttack | GamePhase.PhysicalAttack,
  leaves: boolean,
) {
  const atlas = (id: string, side: GameSide, r: number) =>
    runnerConstruction({
      runnerUnitId: id,
      side,
      position: { q: 0, r },
      fullUnit: readCatalogUnit(
        'battlemechs/2-star-league/standard/Atlas AS7-D',
      ),
    });
  const own = atlas('player-1', GameSide.Player, 0);
  const enemy = atlas('opponent-1', GameSide.Opponent, -1);
  const state: IGameState = {
    gameId: 'leaving',
    status: GameStatus.Active,
    turn: 1,
    phase,
    activationIndex: 0,
    units: {
      'player-1': {
        ...own.state,
        facing: Facing.North,
        secondaryFacing: Facing.North,
        ...(leaves
          ? { isRetreating: true, retreatTargetEdge: 'south' as const }
          : {}),
      },
      'opponent-1': enemy.state,
    },
    turnEvents: [],
  };
  const events: IGameEvent[] = [];
  const random = new SeededRandom(3);
  const options = {
    botPlayer: new BotPlayer(random, DEFAULT_BEHAVIOR),
    invariantRunner: new InvariantRunner(),
    violations: [],
    events,
    gameId: 'leaving',
    random,
    grid: createMinimalGrid(5),
    weaponsByUnit: new Map([
      ['player-1', own.weapons],
      ['opponent-1', enemy.weapons],
    ]),
    state,
  };
  if (phase === GamePhase.WeaponAttack) runAttackPhase(options);
  else runPhysicalAttackPhase(options);
  return events.filter(
    ({ type, actorId }) =>
      actorId === 'player-1' &&
      (type === GameEventType.AttackDeclared ||
        type === GameEventType.PhysicalAttackDeclared),
  );
}

it.each([GamePhase.WeaponAttack, GamePhase.PhysicalAttack] as const)(
  'orders nothing in the %s phase while it leaves in peace',
  (phase) => {
    expect(ordersIn(phase, false)).not.toEqual([]);
    expect(ordersIn(phase, true)).toEqual([]);
  },
);
