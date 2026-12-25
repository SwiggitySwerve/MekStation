/** The automatic simulator lays pop-up mines by the rules of a player's battle
 * (`battlearmor/popUpMines.ts`). */
import { readCatalogUnit } from '@/engine/__tests__/catalogBattle';
import { createMinimalGrid } from '@/engine/GameEngine.helpers';
import {
  GameEventType,
  GamePhase,
  GameSide,
  GameStatus,
  type IAttackDeclaredPayload,
  type IAttackResolvedPayload,
  type IGameEvent,
  type IGameState,
} from '@/types/gameplay';

import { BotPlayer } from '../../ai/BotPlayer';
import { DEFAULT_BEHAVIOR } from '../../ai/types';
import { SeededRandom } from '../../core/SeededRandom';
import { InvariantRunner } from '../../invariants/InvariantRunner';
import { runAttackPhase } from '../phases';
import { runnerConstruction } from '../SimulationRunner.nativeUnits';

/** Every die is a 5. */
class Fives extends SeededRandom {
  override next(): number {
    return 4.5 / 6;
  }
}

const SLOTH = 'battlearmor/Sloth Battle Armor (Sqd4)';
const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';
const TANK = 'vehicles/Manticore Heavy Tank';
const isMine = (id: string) => id.includes('baminelauncher');

/** One weapon phase of a Sloth squad in its target's hex. */
function fire(target: string, onlyMines: boolean) {
  const build = (id: string, side: GameSide, file: string) =>
    runnerConstruction({
      runnerUnitId: id,
      side,
      position: { q: 0, r: 0 },
      fullUnit: readCatalogUnit(file),
    });
  const squad = build('squad', GameSide.Player, SLOTH);
  const other = build('target', GameSide.Opponent, target);
  const events: IGameEvent[] = [];
  const random = new Fives(1);
  const start: IGameState = {
    gameId: 'mines',
    status: GameStatus.Active,
    turn: 1,
    phase: GamePhase.WeaponAttack,
    activationIndex: 0,
    units: { squad: squad.state, target: other.state },
    turnEvents: [],
  };
  const after = runAttackPhase({
    botPlayer: new BotPlayer(random, DEFAULT_BEHAVIOR),
    invariantRunner: new InvariantRunner(),
    violations: [],
    events,
    gameId: 'mines',
    random,
    grid: createMinimalGrid(8),
    weaponsByUnit: new Map([
      ['squad', squad.weapons.filter(({ id }) => !onlyMines || isMine(id))],
      ['target', []],
    ]),
    movementCapabilitiesByUnit: new Map([
      ['squad', squad.movement],
      ['target', other.movement],
    ]),
    state: start,
  });
  const of = <T>(type: GameEventType) =>
    events
      .filter((event) => event.type === type)
      .map(({ payload }) => payload as T);
  return { start, after, of };
}

it.each([
  [ATLAS, 'center_torso'],
  [TANK, 'Front'],
])(
  '%s: one mine does 4 damage at the %s and rolls for a critical',
  (target, location) => {
    const { after, of, start } = fire(target, true);
    const [declared] = of<IAttackDeclaredPayload>(GameEventType.AttackDeclared);
    expect(declared.modifiers[0]).toMatchObject({
      name: 'Pop-up Mine',
      value: 8,
    });
    expect(of<IAttackResolvedPayload>(GameEventType.AttackResolved)).toEqual([
      expect.objectContaining({ hit: true, damage: 4, location }),
    ]);
    expect(of(GameEventType.CriticalHitResolved)).not.toHaveLength(0);
    const left = (state: IGameState) =>
      Object.values(state.units.squad.ammoState ?? {}).map(
        ({ remainingRounds }) => remainingRounds,
      );
    expect([left(start), left(after)]).toEqual([[4], [3]]);
  },
);

it('lays none under another squad', () => {
  expect(fire(SLOTH, true).of(GameEventType.AttackDeclared)).toEqual([]);
});

it('never lays mines beside its other weapons', () => {
  const fired = fire(ATLAS, false)
    .of<IAttackDeclaredPayload>(GameEventType.AttackDeclared)
    .flatMap(({ weapons }) => weapons);
  expect(fired.length).toBeGreaterThan(0);
  expect(new Set(fired.map(isMine)).size).toBe(1);
});
