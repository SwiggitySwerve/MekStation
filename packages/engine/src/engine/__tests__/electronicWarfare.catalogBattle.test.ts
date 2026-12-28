/**
 * Electronic warfare in a player's battle: catalog units, the compendium
 * adapter, then `InteractiveSession`.
 */
import type { IAdaptedUnit } from '@/engine/types';
import type {
  IAttackDeclaredPayload,
  IAttackResolvedPayload,
  IGameEvent,
  IUnitGameState,
} from '@/types/gameplay';

import { SeededRandom } from '@/simulation/core';
import {
  Facing,
  GameEventType,
  GamePhase,
  GameSide,
  MovementType,
} from '@/types/gameplay';
import { electronicWarfareFromUnits } from '@/utils/gameplay/electronicWarfare';
import { getEnemyECMSources } from '@/utils/gameplay/electronicWarfare/ecmSources';
import { hexDistance } from '@/utils/gameplay/hexMath';

import { createMinimalGrid } from '../GameEngine.helpers';
import { InteractiveSession } from '../InteractiveSession';
import { adapted, catalogBattle, pilot } from './catalogBattle';

/** C3 slave; ER medium laser with ranges 4/8/12. */
const C3_SHOOTER = 'battlemechs/4-clan-invasion/advanced/Centurion CN9-D5';
/** C3 master. */
const C3_SPOTTER = 'battlemechs/4-clan-invasion/advanced/BattleMaster BLR-CM';
/** Guardian ECM suite and Beagle active probe. */
const ECM_RAVEN = 'battlemechs/3-succession-wars/advanced/Raven RVN-3L';
const NO_ECM = 'battlemechs/2-star-league/standard/Atlas AS7-D';
/** Electronic Warfare equipment: ECM out to three hexes. */
const EW_RAVEN = 'battlemechs/3-succession-wars/standard/Raven RVN-3X';
/** ATM 9, no probe. */
const ATM_SHOOTER = 'battlemechs/4-clan-invasion/advanced/Battle Cobra C';
/** ATM 6 and a Clan active probe. */
const PROBE_SHOOTER = 'battlemechs/4-clan-invasion/advanced/Koshi E';

/**
 * Catalog units set up as `InteractiveSession` does. The first is the player's,
 * the last is the enemy it fires at ten hexes away, and any between are named
 * by their side.
 */
function threeUnits(thirdFile: string, thirdSide: GameSide, target: string) {
  const units = (
    [
      [ATM_SHOOTER, GameSide.Player, 'shooter'],
      [thirdFile, thirdSide, 'third'],
      [target, GameSide.Opponent, 'target'],
    ] as const
  ).map(([file, side, id]) => adapted(file, side, id));
  return battle(units);
}

function battle(units: readonly IAdaptedUnit[]) {
  const queue: number[] = [];
  const session = new InteractiveSession(
    20,
    0,
    new SeededRandom(7),
    createMinimalGrid(20),
    units.filter((unit) => unit.side === GameSide.Player),
    units.filter((unit) => unit.side === GameSide.Opponent),
    units.map(({ id, side }) => pilot(id, side)),
    {},
    () => queue.shift() ?? 3,
    [],
    ['elimination'],
    7,
  );
  const state = () => session.getSession().currentState;
  const reach = (phase: GamePhase): void => {
    while (state().phase !== phase) session.advancePhase();
  };
  const walk = (id: string, step: number, facing: Facing): void => {
    const { q, r } = state().units[id].position;
    session.applyMovement(id, { q, r: r + step }, facing, MovementType.Walk);
  };
  return { session, queue, state, reach, walk };
}

/**
 * Damage of one ATM 9 volley at ten hexes after an enemy third unit has walked
 * eight hexes up, to within six of the shooter and beyond six of the target.
 * The dice are a hit and a 7 on the cluster table.
 */
function atmDamageWithEnemyNearShooter(thirdFile: string): number {
  const { session, queue, reach, walk } = threeUnits(
    thirdFile,
    GameSide.Opponent,
    NO_ECM,
  );
  reach(GamePhase.Movement);
  walk('third', 6, Facing.South);
  session.advancePhase();
  reach(GamePhase.Movement);
  walk('third', 2, Facing.South);
  reach(GamePhase.WeaponAttack);
  session.applyAttack('shooter', 'target', ['battle-cobra-c-atm-9-1']);
  queue.push(6, 6, 3, 4);
  session.advancePhase();
  return resolvedDamage(session.getSession().events);
}

function resolvedDamage(events: readonly IGameEvent[]): number {
  const resolved = events.find(
    (event) => event.type === GameEventType.AttackResolved,
  );
  return (resolved?.payload as IAttackResolvedPayload).damage ?? 0;
}

/** Declare the Centurion's laser shot and read the number it must roll. */
function declareLaser(session: InteractiveSession): number {
  session.applyAttack('shooter', 'target', [
    'centurion-cn9-d5-er-medium-laser-1',
  ]);
  const declared = session
    .getSession()
    .events.find((event) => event.type === GameEventType.AttackDeclared);
  return (declared?.payload as IAttackDeclaredPayload).toHitNumber;
}

/**
 * Fire the shooter's laser at the target after the target has walked three
 * hexes forward and the spotter four, over two turns: the shooter is then
 * seven hexes away and the spotter four.
 */
function c3Shot(targetFile: string) {
  const units = (
    [
      [C3_SHOOTER, GameSide.Player, 'shooter'],
      [C3_SPOTTER, GameSide.Player, 'spotter'],
      [targetFile, GameSide.Opponent, 'target'],
    ] as const
  ).map(([file, side, id]) => adapted(file, side, id));
  const { session, state, reach, walk } = battle(units);
  reach(GamePhase.Movement);
  walk('spotter', -3, Facing.North);
  walk('target', 3, Facing.South);
  session.advancePhase();
  reach(GamePhase.Movement);
  walk('spotter', -1, Facing.North);
  reach(GamePhase.WeaponAttack);
  const toHitNumber = declareLaser(session);
  return { units: state().units, toHitNumber };
}

/**
 * Fire the shooter's laser at a target ten hexes away while the C3 spotter
 * stands two hexes from it and an enemy stands halfway between the two, four
 * hexes from each.
 */
function c3ShotPast(enemyFile: string): number | undefined {
  const units = (
    [
      [C3_SHOOTER, GameSide.Player, 'shooter'],
      [C3_SPOTTER, GameSide.Player, 'spotter'],
      [enemyFile, GameSide.Opponent, 'between'],
      [NO_ECM, GameSide.Opponent, 'target'],
    ] as const
  ).map(([file, side, id]) => adapted(file, side, id));
  const { session, state, reach, walk } = battle(units);
  for (const [spotterStep, enemyStep] of [
    [-3, 3],
    [-3, 3],
    [-2, 0],
  ]) {
    reach(GamePhase.Movement);
    walk('spotter', spotterStep, Facing.North);
    if (enemyStep) walk('between', enemyStep, Facing.South);
    session.advancePhase();
  }
  reach(GamePhase.WeaponAttack);
  const at = (id: string) => state().units[id].position;
  expect([
    hexDistance(at('shooter'), at('target')),
    hexDistance(at('spotter'), at('target')),
    hexDistance(at('between'), at('shooter')) > 3,
    hexDistance(at('between'), at('spotter')) > 3,
  ]).toEqual([10, 2, true, true]);
  return declareLaser(session);
}

describe('ECM in a player battle', () => {
  it('cuts a C3 line that only passes through the bubble', () => {
    // The spotter's range is short; the shooter's own is long (+4) and loses
    // its Improved Targeting quirk (-1).
    expect(c3ShotPast(NO_ECM)).toBe(2);
    expect(c3ShotPast(EW_RAVEN)).toBe(7);
  });

  it('records one mounted suite and probe however many slots they fill', () => {
    const { session, attacker } = catalogBattle(ECM_RAVEN, 10);
    const unit = session.getSession().currentState.units[attacker.id];

    expect(unit.ecmSuites).toEqual([
      {
        type: 'guardian',
        sourceEquipmentId: 'ISGuardianECMSuite',
        sourceLocation: 'LEFT_TORSO',
      },
    ]);
    expect(unit.activeProbes).toEqual([
      {
        type: 'beagle',
        sourceEquipmentId: 'BeagleActiveProbe',
        sourceLocation: 'CENTER_TORSO',
      },
    ]);
  });

  it('cuts an enemy C3 spotter off once the carrier has walked close to it', () => {
    expect(c3Shot(NO_ECM).toHitNumber).toBe(2);
    expect(c3Shot(ECM_RAVEN).toHitNumber).toBe(5);
  });

  it('follows the carrier and stops when the suite cannot work', () => {
    const { units } = c3Shot(ECM_RAVEN);
    const suites = (patch: Partial<IUnitGameState>) =>
      electronicWarfareFromUnits({
        ...units,
        target: { ...units.target, ...patch },
      }).ecmSuites;

    expect(suites({})).toMatchObject([
      { teamId: GameSide.Opponent, position: units.target.position },
    ]);
    expect(suites({ destroyed: true })).toEqual([]);
    expect(suites({ hasEjected: true })).toEqual([]);
    expect(suites({ hasRetreated: true })).toEqual([]);
    expect(suites({ shutdown: true })).toEqual([]);
    expect(suites({ destroyedLocations: ['left_torso'] })).toEqual([]);
    expect(suites({ destroyedEquipment: ['ISGuardianECMSuite'] })).toEqual([]);
    expect(suites({ destroyedEquipment: ['BeagleActiveProbe'] })).toHaveLength(
      1,
    );
    expect(
      suites({
        criticalSlotManifest: {
          left_torso: units.target.criticalSlotManifest!.left_torso.map(
            (slot) =>
              slot.componentName === 'ISGuardianECMSuite'
                ? { ...slot, destroyed: true }
                : slot,
          ),
        },
      }),
    ).toEqual([]);
  });

  it('gives Electronic Warfare equipment a three-hex bubble', () => {
    const { fire } = catalogBattle(PROBE_SHOOTER, 5, EW_RAVEN);
    const shot = fire(['koshi-e-atm-6-1'], [6, 6, 3, 4]);

    // The target is inside its own bubble, so the ATM loses its guidance.
    expect(resolvedDamage(shot.events)).toBe(8);
    const carrier = c3Shot(EW_RAVEN);
    expect(electronicWarfareFromUnits(carrier.units).ecmSuites).toMatchObject([
      { type: 'guardian', range: 3 },
    ]);
    // The C3 spotter stands four hexes off, so it still works.
    expect(carrier.toHitNumber).toBe(2);
  });

  it('spoils ATM guidance when the enemy ECM covers the shooter alone', () => {
    // Without ECM the +2 reads 9 on the ATM 9 column: seven missiles.
    expect(atmDamageWithEnemyNearShooter(C3_SHOOTER)).toBe(14);
    expect(atmDamageWithEnemyNearShooter(ECM_RAVEN)).toBe(10);
  });

  it('does not let the shooter’s active probe cancel the target’s ECM', () => {
    const damage = (target: string): number => {
      const { fire } = catalogBattle(PROBE_SHOOTER, 5, target);
      return resolvedDamage(fire(['koshi-e-atm-6-1'], [6, 6, 3, 4]).events);
    };

    // ATM 6 with a 7 on the cluster table: five missiles guided, four not.
    expect(damage(NO_ECM)).toBe(10);
    expect(damage(ECM_RAVEN)).toBe(8);
  });
});

/** Total Warfare p. 228 and Entity.java:6818-6831 at 48fcb2f64a1b. */
describe('the ECM field of a catalog battle armor squad', () => {
  it.each([
    ['the Clan suite', 'Constable Pacification Suit [ECM] (Sqd4)', 0],
    ['the Inner Sphere suite', 'Achileus Light Battle Armor (WoB)(Sqd4)', 0],
    ['an Angel suite', 'Leonidas Battle Armor (MG)(Sqd4)', 2],
  ])('reaches as far as %s does', (_, squad, reach) => {
    const { session, target } = catalogBattle(
      NO_ECM,
      10,
      `battlearmor/${squad}`,
    );
    const { units } = session.getSession().currentState;
    const { q, r } = units[target.id].position;
    const field = electronicWarfareFromUnits(units);
    const covers = (hexes: number): boolean =>
      getEnemyECMSources({ q, r: r + hexes }, GameSide.Player, field).length >
      0;

    expect(covers(reach)).toBe(true);
    expect(covers(reach + 1)).toBe(false);
  });
});
