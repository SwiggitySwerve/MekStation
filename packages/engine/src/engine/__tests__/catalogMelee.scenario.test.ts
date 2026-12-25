/**
 * Melee in a player's battle between units of the catalog: against a vehicle,
 * and with the target's hex counted (PhysicalAttackAction.java:219-226,
 * Compute.java:3184-3337, MegaMek 48fcb2f64a1b).
 */
import type {
  IDamageAppliedPayload,
  IGameEvent,
  IPhysicalAttackDeclaredPayload,
  IPhysicalAttackResolvedPayload,
} from '@/types/gameplay';

import { BotPlayer } from '@/simulation/ai/BotPlayer';
import { SeededRandom } from '@/simulation/core/SeededRandom';
import { GameEventType, GamePhase, MovementType } from '@/types/gameplay';
import { createUnitStuckEvent } from '@/utils/gameplay/gameEvents';
import { createRecoveredGridFromSession } from '@/utils/gameplay/sessionTerrain';

import type { InteractiveSession } from '../InteractiveSession';

import { chooseAIPhysicalAttack } from '../aiPhysicalAttack';
import { toAIUnitState } from '../GameEngine.helpers';
import { catalogBattle, type ICatalogBattleSetting } from './catalogBattle';
import { recordEvent } from './recordEvent';
import { runPhysicalAttackForUnit } from './runPhysicalAttackForUnit';
import { simulatedDuel } from './simulatedDuel';
import { hasFallen, hasMoved, hasShutDown } from './unitCircumstances';

const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';
/** Walks 10, so it crosses the map while its target stays where it deploys. */
const DASHER = 'battlemechs/3-succession-wars/advanced/Dasher Prime';
const DEMOLISHER = 'vehicles/Demolisher Heavy Tank (Defensive)';

function closeQuarters(
  attacker: string,
  target: string,
  setting?: ICatalogBattleSetting,
) {
  const battle = catalogBattle(attacker, 1, target, [], setting);
  const { session } = battle;
  while (session.getSession().currentState.phase !== GamePhase.PhysicalAttack) {
    session.advancePhase();
  }
  return battle;
}

type Battle = ReturnType<typeof closeQuarters>;

/** Kick with the right leg; `dice` start with the attack roll. */
function kick({ session, load }: Battle, dice: readonly number[]) {
  const from = session.getSession().events.length;
  // The other side may hold the first activation; it passes.
  session.completePhysicalAttack('target');
  session.applyPhysicalAttack('attacker', 'target', 'kick', 'rightLeg');
  load(dice.flatMap((die) => [die, 3]));
  session.advancePhase();
  return session.getSession().events.slice(from);
}

const declaredNumber = (events: readonly IGameEvent[]) =>
  (
    events.find(({ type }) => type === GameEventType.PhysicalAttackDeclared)
      ?.payload as IPhysicalAttackDeclaredPayload | undefined
  )?.toHitNumber;

const damages = (events: readonly IGameEvent[]) =>
  events
    .filter(({ type }) => type === GameEventType.DamageApplied)
    .map(({ payload }) => payload as IDamageAppliedPayload);

/** What the computer kicks with in the attacker's place: battle, simulator. */
function computerNumbers({ session, attacker }: Battle) {
  const live = session.getSession();
  const { units } = live.currentState;
  const grid = createRecoveredGridFromSession(live);
  const botPlayer = new BotPlayer(new SeededRandom(1));
  const choice = chooseAIPhysicalAttack({
    session: live,
    unit: units.attacker,
    enemies: [toAIUnitState(units.target, [], 4)],
    botPlayer,
    weaponsByUnit: new Map([['attacker', attacker.weapons]]),
    gunneryByUnit: new Map(),
    pilotingByUnit: new Map(),
    grid,
  });
  const simulated: IGameEvent[] = [];
  runPhysicalAttackForUnit({
    currentState: live.currentState,
    unitId: 'attacker',
    botPlayer,
    events: simulated,
    gameId: live.id,
    random: new SeededRandom(1),
    d6Roller: () => 6,
    grid,
  });
  return { choice: choice?.payload, simulated };
}

describe('a kick at a tank', () => {
  it('lands on the tank and does its damage', () => {
    // Attack roll 12, location 3 + 4.
    const events = kick(closeQuarters(ATLAS, DEMOLISHER), [6, 6, 3, 4]);
    expect(damages(events)).toEqual([
      expect.objectContaining({
        unitId: 'target',
        location: 'Front',
        damage: 20,
      }),
    ]);
  });

  it('is what the computer chooses too, here and in the simulator', () => {
    const { choice, simulated } = computerNumbers(
      closeQuarters(ATLAS, DEMOLISHER),
    );
    expect(choice).toMatchObject({ targetId: 'target', attackType: 'kick' });
    expect(damages(simulated)).toEqual([
      // A fifth of the Atlas's 100 tons.
      expect.objectContaining({
        unitId: 'target',
        location: 'Turret',
        damage: 20,
      }),
    ]);
  });
});

// Each in the densest woods it may enter: heavy ones are closed to a tank.
describe.each([
  ['tank', DEMOLISHER, 'light woods', 'lightWoods', 1],
  ['Mech', ATLAS, 'heavy woods', 'woods', 2],
] as const)('a kick at a %s', (_name, target, place, woods, penalty) => {
  const inTheOpen = closeQuarters(DASHER, target);
  const home =
    inTheOpen.session.getSession().currentState.units.target.position;
  const numbers = (setting: ICatalogBattleSetting, stuck: boolean) => {
    const battle = closeQuarters(DASHER, target, setting);
    const { currentState } = battle.session.getSession();
    expect(currentState.units.target.position).toEqual(home);
    if (stuck) {
      recordEvent(
        battle.session,
        ({ id, currentState: { turn, phase } }, sequence) =>
          createUnitStuckEvent({
            gameId: id,
            sequence,
            turn,
            phase,
            unitId: 'target',
          }),
      );
    }
    const { simulated } = computerNumbers(battle);
    return {
      player: declaredNumber(kick(battle, [1, 1])),
      simulator: declaredNumber(simulated),
    };
  };
  const plain = numbers({}, false);

  it.each([
    [place, { [woods]: [home] }, false, penalty],
    ['a swamp that holds it', {}, true, -2],
  ])('in %s', (_place, setting, stuck, change) => {
    const { player, simulator } = numbers(setting, stuck);
    expect(player).toBe(plain.player! + change);
    expect(simulator).toBe(plain.simulator! + change);
  });
});

describe('what both units did this turn', () => {
  const { Jump, Run, Stationary, Walk } = MovementType;
  type Change = (session: InteractiveSession) => void;
  const attackerMoved =
    (type: MovementType): Change =>
    (session) =>
      hasMoved(session, 'attacker', type, 3);
  const targetMoved =
    (type: MovementType, hexes: number): Change =>
    (session) =>
      hasMoved(session, 'target', type, hexes);

  /** The kick the player declares, and the one the simulator does. */
  const numbers = (...changes: readonly Change[]) => {
    const battle = closeQuarters(DASHER, ATLAS);
    const stood = [
      targetMoved(Stationary, 0),
      (session: InteractiveSession) =>
        hasMoved(session, 'attacker', Stationary, 0),
    ];
    for (const change of [...stood, ...changes]) change(battle.session);
    const { simulated } = computerNumbers(battle);
    return [declaredNumber(kick(battle, [1, 1])), declaredNumber(simulated)];
  };

  it.each<[string, readonly Change[], number]>([
    ['nothing', [], 3],
    ['the attacker walked', [attackerMoved(Walk)], 4],
    ['the attacker ran', [attackerMoved(Run)], 5],
    ['the attacker jumped', [attackerMoved(Jump)], 6],
    ['the target ran 5 hexes', [targetMoved(Run, 5)], 5],
    ['the target jumped 3 hexes', [targetMoved(Jump, 3)], 5],
    ['the target lies prone', [(on) => hasFallen(on, 'target')], 1],
    ['the target is shut down', [(on) => hasShutDown(on, 'target')], -1],
    ['both ran', [attackerMoved(Run), targetMoved(Run, 5)], 7],
  ])('%s: a kick on piloting 5', (_what, changes, number) => {
    expect(numbers(...changes)).toEqual([number, number]);
  });
});

it('kicks with its real weight in a simulated battle', () => {
  // Several battles: one alone may hold no kick that hits.
  const kicks = [1, 2, 3]
    .flatMap((seed) => simulatedDuel(seed, ATLAS))
    .filter(({ type }) => type === GameEventType.PhysicalAttackResolved)
    .map(({ payload }) => payload as IPhysicalAttackResolvedPayload)
    .filter(({ attackType, hit }) => attackType === 'kick' && hit);
  expect(kicks.length).toBeGreaterThan(0);
  expect(new Set(kicks.map(({ damage }) => damage))).toEqual(new Set([20]));
});
