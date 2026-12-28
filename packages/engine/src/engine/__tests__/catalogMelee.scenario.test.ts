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

import { physicalOptionsByTarget } from '@/lib/battle-session/planning/physicalAttackOptions';
import { GameEventType, MovementType, TerrainType } from '@/types/gameplay';
import {
  createMovementDeclaredEvent,
  createUnitStuckEvent,
} from '@/utils/gameplay/gameEvents';
import { createRecoveredGridFromSession } from '@/utils/gameplay/sessionTerrain';

import type { InteractiveSession } from '../InteractiveSession';

import { type ICatalogBattleSetting } from './catalogBattle';
import {
  closeQuarters,
  computerAttacks,
  type MeleeBattle,
} from './meleeBattle';
import { recordEvent } from './recordEvent';
import { simulatedDuel } from './simulatedDuel';
import { hasFallen, hasMoved, hasShutDown } from './unitCircumstances';

const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';
/** Walks 10, so it crosses the map while its target stays where it deploys. */
const DASHER = 'battlemechs/3-succession-wars/advanced/Dasher Prime';
const DEMOLISHER = 'vehicles/Demolisher Heavy Tank (Defensive)';

/** Kick with the right leg; `dice` start with the attack roll. */
function kick({ session, load }: MeleeBattle, dice: readonly number[]) {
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
    const { choice, events: simulated } = computerAttacks(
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
    const { events: simulated } = computerAttacks(battle);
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
    const { events: simulated } = computerAttacks(battle);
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

// ThrashAttackAction.java:142-151: only a clear or pavement hex.
it.each([
  ['open ground', []],
  [
    'heavy woods stored with a level',
    [{ type: TerrainType.HeavyWoods, level: 2 }],
  ],
  ['light woods', [{ type: TerrainType.LightWoods, level: 1 }]],
  ['rough', [{ type: TerrainType.Rough, level: 1 }]],
  ['rubble', [{ type: TerrainType.Rubble, level: 1 }]],
  [
    'a building',
    [{ type: TerrainType.Building, level: 1, constructionFactor: 40 }],
  ],
])('offers and takes a thrash at a platoon in %s', (name, features) => {
  const clear = name === 'open ground';
  const platoon = 'infantry/clan-foot-point-anti-mech-rifle';
  const own = closeQuarters(ATLAS, platoon).session.getSession().currentState
    .units.attacker.position;
  const battle = closeQuarters(ATLAS, platoon, {
    terrain: features.length ? [{ ...own, features }] : [],
  });
  const { session, load } = battle;
  // The platoon has walked into the prone 'Mech's hex.
  hasMoved(session, 'attacker', MovementType.Stationary, 0);
  recordEvent(session, (game, sequence) => {
    const { position, facing } = game.currentState.units.target;
    return createMovementDeclaredEvent({
      gameId: game.id,
      sequence,
      turn: game.currentState.turn,
      unitId: 'target',
      from: position,
      to: own,
      facing,
      movementType: MovementType.Walk,
      mpUsed: 1,
      heatGenerated: 0,
    });
  });
  hasFallen(session, 'attacker');
  session.completePhysicalAttack('target');

  const live = session.getSession();
  const offered = physicalOptionsByTarget(
    live,
    new Map(
      ['attacker', 'target'].map((id) => [id, session.getUnitTonnage(id)!]),
    ),
    'attacker',
    createRecoveredGridFromSession(live),
  ).target?.find(({ attackType }) => attackType === 'thrash');
  expect(offered?.toHit.allowed).toBe(clear);

  const from = session.getSession().events.length;
  session.applyPhysicalAttack('attacker', 'target', 'thrash');
  const ordered = session.getSession().events.slice(from);
  expect(declaredNumber(ordered) !== undefined).toBe(clear);
  load([3, 3, 3, 3]);
  session.advancePhase();

  const resolved = session
    .getSession()
    .events.slice(from)
    .find(({ type }) => type === GameEventType.PhysicalAttackResolved);
  // A refused blow records why where a hit would name its location.
  expect(resolved?.payload).toMatchObject(
    clear
      ? { hit: true }
      : { hit: false, location: 'TerrainNotClearOrPavement' },
  );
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
