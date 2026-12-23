/**
 * Melee in a player's battle between units of the catalog: against a vehicle,
 * and with the target's hex counted (PhysicalAttackAction.java:219-226,
 * Compute.java:3184-3337, MegaMek 48fcb2f64a1b).
 */
import type {
  IDamageAppliedPayload,
  IGameEvent,
  IPhysicalAttackDeclaredPayload,
} from '@/types/gameplay';

import { BotPlayer } from '@/simulation/ai/BotPlayer';
import { SeededRandom } from '@/simulation/core/SeededRandom';
import { runPhysicalAttackForUnit } from '@/simulation/runner/phases/physicalAttackTurn';
import { GameEventType, GamePhase } from '@/types/gameplay';
import { createUnitStuckEvent } from '@/utils/gameplay/gameEvents';
import { createRecoveredGridFromSession } from '@/utils/gameplay/sessionTerrain';

import { chooseAIPhysicalAttack } from '../aiPhysicalAttack';
import { toAIUnitState } from '../GameEngine.helpers';
import { catalogBattle, type ICatalogBattleSetting } from './catalogBattle';
import { recordEvent } from './recordEvent';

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
      expect.objectContaining({ unitId: 'target', location: 'Turret' }),
    ]);
  });
});

describe.each([
  ['tank', DEMOLISHER],
  ['Mech', ATLAS],
])('a kick at a %s', (_name, target) => {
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
    ['heavy woods', { woods: [home] }, false, 2],
    ['a swamp that holds it', {}, true, -2],
  ])('in %s', (_place, setting, stuck, change) => {
    const { player, simulator } = numbers(setting, stuck);
    expect(player).toBe(plain.player! + change);
    expect(simulator).toBe(plain.simulator! + change);
  });
});
