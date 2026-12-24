/** The automatic simulator's squad attacks a 'Mech's legs, as the computer in a
 * player's battle does (`aiLegAttack.ts`). */
import { readCatalogUnit } from '@/engine/__tests__/catalogBattle';
import { createMinimalGrid } from '@/engine/GameEngine.helpers';
import {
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

/** Every die is a 5. */
class Fives extends SeededRandom {
  override next(): number {
    return 0.7;
  }
}

/** One melee turn of a squad and an Atlas that share a hex. */
function turnInOneHex(squad: string) {
  const build = (id: string, side: GameSide, file: string) =>
    runnerConstruction({
      runnerUnitId: id,
      side,
      position: { q: 0, r: 0 },
      fullUnit: readCatalogUnit(file),
    });
  const attacker = build('player-1', GameSide.Player, squad);
  const target = build(
    'opponent-1',
    GameSide.Opponent,
    'battlemechs/2-star-league/standard/Atlas AS7-D',
  );
  const state: IGameState = {
    gameId: 'leg',
    status: GameStatus.Active,
    turn: 1,
    phase: GamePhase.WeaponAttack,
    activationIndex: 0,
    units: {
      'player-1': attacker.state,
      // Shut down, so it neither shoots nor strikes back, and with another
      // squad on it, so it cannot be swarmed.
      'opponent-1': {
        ...target.state,
        shutdown: true,
        swarmedByUnitId: 'other',
      },
    },
    turnEvents: [],
  };
  const events: IGameEvent[] = [];
  const random = new Fives(1);
  const options = {
    botPlayer: new BotPlayer(random, DEFAULT_BEHAVIOR),
    invariantRunner: new InvariantRunner(),
    violations: [],
    events,
    gameId: 'leg',
    random,
    grid: createMinimalGrid(5),
    weaponsByUnit: new Map([['player-1', attacker.weapons]]),
  };
  const after = runPhysicalAttackPhase({
    ...options,
    state: runAttackPhase({ ...options, state }),
  });
  const of = (type: GameEventType) =>
    events.filter((event) => event.type === type);
  return { after, of, leg: target.state.armor };
}

it('holds its fire, hits a leg and rolls for criticals there', () => {
  // Its guns do less than a leg attack.
  const { after, of, leg } = turnInOneHex(
    'battlearmor/Sylph Battle Armor XR(Sqd4)',
  );
  expect(of(GameEventType.AttackDeclared)).toEqual([]);
  expect(
    of(GameEventType.PhysicalAttackDeclared).map(({ payload }) => payload),
  ).toEqual([expect.objectContaining({ attackType: 'leg-attack' })]);
  const armor = after.units['opponent-1'].armor;
  expect(armor.left_leg + armor.right_leg).toBeLessThan(
    leg.left_leg + leg.right_leg,
  );
  expect(of(GameEventType.CriticalHitResolved).length).toBeGreaterThan(0);
});

it('fires instead when its guns do more, and then has no leg attack', () => {
  const { of } = turnInOneHex(
    'battlearmor/Elemental Battle Armor [Laser](Sqd5)',
  );
  expect(of(GameEventType.AttackDeclared).length).toBeGreaterThan(0);
  expect(of(GameEventType.PhysicalAttackDeclared)).toEqual([]);
});
