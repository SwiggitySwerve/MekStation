import { BotPlayer } from '@/simulation/ai/BotPlayer';
import { SeededRandom } from '@/simulation/core/SeededRandom';
import { weaponLookup } from '@/simulation/runner/__tests__/weaponAttackEvents.test-helpers';
import { runMovementUnitTurn } from '@/simulation/runner/phases/movementUnitTurn';
import { createInitialState } from '@/simulation/runner/SimulationRunnerState';
import {
  toAIWeapon,
  type ICatalogWeaponStats,
} from '@/simulation/runner/UnitHydration';
import {
  GameEventType,
  GamePhase,
  MovementType,
  type IGameEvent,
  type IUnitGameState,
} from '@/types/gameplay';
import { hydrateGameSessionFromEvents } from '@/utils/gameplay/gameSessionCore';
import { createHexGrid } from '@/utils/gameplay/hexGrid';
/**
 * A crew may walk while it clears a jammed Rotary autocannon, but not run,
 * evade or jump (MegaMek 48fcb2f64a1b MoveStep.java:2861-2869). A prone unit
 * and a vehicle may clear too (Entity.java:3625-3660).
 */
import { resolveRuntimeMovementCapability } from '@/utils/gameplay/movement/runtimeCapability';
import { availableUnitOrders } from '@/utils/gameplay/unitOrders';

import { catalogBattle, type ICatalogBattle } from './catalogBattle';

const ARGUS = 'battlemechs/4-clan-invasion/advanced/Argus AGS-4D';
const VEDETTE = 'vehicles/Vedette Medium Tank (RAC)';

const stateOf = (battle: ICatalogBattle): IUnitGameState =>
  battle.session.getSession().currentState.units[battle.attacker.id];

const offered = (battle: ICatalogBattle) =>
  availableUnitOrders(battle.session.getSession(), 'attacker').includes(
    'clear-jam',
  );

const jamRolls = (events: readonly IGameEvent[]) =>
  events.filter(
    ({ type, payload }) =>
      type === GameEventType.WeaponJamChanged &&
      'targetNumber' in (payload as object),
  ).length;

/** The unit with its Rotary jammed, about to move. */
function jammed(file: string) {
  const battle = catalogBattle(file, 4);
  const gun = battle.attacker.weapons.find(({ name }) =>
    /rotary|rac/i.test(name),
  )!;
  battle.fire([gun.id], [1, 1], { [gun.id]: 'Burst6' });
  while (battle.session.getSession().currentState.phase !== GamePhase.Movement)
    battle.session.advancePhase();
  return { battle, gun };
}

/** Order the move one hex back, away from the target. */
function move(battle: ICatalogBattle, type: MovementType) {
  const { position, facing } = stateOf(battle);
  battle.session.applyMovement(
    'attacker',
    { q: position.q, r: position.r + 1 },
    facing,
    type,
  );
  return stateOf(battle);
}

/** Walking backwards from facing north keeps the facing. */
function walkBack(battle: ICatalogBattle) {
  const { position, facing } = stateOf(battle);
  battle.session.applyMovement(
    'attacker',
    { q: position.q, r: position.r + 1 },
    facing,
    MovementType.Walk,
    undefined,
    undefined,
    { backward: true },
  );
  return stateOf(battle);
}

describe.each([
  ['a Mek', ARGUS],
  ['a vehicle', VEDETTE],
])('clearing a jammed Rotary: %s', (_, file) => {
  it('may walk, and then rolls', () => {
    const { battle } = jammed(file);
    const before = stateOf(battle).position;
    expect(offered(battle)).toBe(true);
    battle.session.giveUnitOrder('attacker', 'clear-jam');
    expect(offered(battle)).toBe(false);
    const after = walkBack(battle);
    expect(after.position).not.toEqual(before);
    expect(after.movementThisTurn).toBe(MovementType.Walk);
    expect(after.clearingJams).toBe(true);
    const from = battle.session.getSession().events.length;
    battle.nextWeaponPhase();
    battle.fire([], [6, 6]);
    expect(jamRolls(battle.session.getSession().events.slice(from))).toBe(1);
  });

  it.each([MovementType.Run, MovementType.Jump, MovementType.Evade])(
    'may not %s',
    (type) => {
      const { battle } = jammed(file);
      const before = stateOf(battle).position;
      battle.session.giveUnitOrder('attacker', 'clear-jam');
      expect(move(battle, type).position).toEqual(before);
      const raw = battle.attacker;
      expect(
        resolveRuntimeMovementCapability(stateOf(battle), {
          walkMP: raw.walkMP,
          runMP: raw.runMP,
          jumpMP: 3,
        }),
      ).toMatchObject({ runMP: raw.walkMP, jumpMP: 0 });
    },
  );
});

describe('who may be told to clear', () => {
  it('a prone unit, but not a shut down one', () => {
    const { battle } = jammed(ARGUS);
    const session = battle.session.getSession();
    const unit = stateOf(battle);
    const as = (change: Partial<IUnitGameState>) =>
      availableUnitOrders(
        {
          ...session,
          currentState: {
            ...session.currentState,
            units: {
              ...session.currentState.units,
              attacker: { ...unit, ...change },
            },
          },
        },
        'attacker',
      ).includes('clear-jam');
    expect(as({ prone: true })).toBe(true);
    expect(as({ shutdown: true })).toBe(false);
  });
});

describe('a battle saved when clearing stood the unit still', () => {
  it('replays with the unit clearing where it stood', () => {
    const { battle } = jammed(ARGUS);
    const before = stateOf(battle).position;
    battle.session.giveUnitOrder('attacker', 'clear-jam');
    battle.session.applyMovement(
      'attacker',
      before,
      stateOf(battle).facing,
      MovementType.Stationary,
    );
    const { id, events } = battle.session.getSession();
    // Old logs locked the unit's move first and gave the order after it.
    const order = events.findIndex(
      ({ type }) => type === GameEventType.UnitOrderGiven,
    );
    const old = [
      ...events.slice(0, order),
      ...events.slice(order + 1),
      events[order],
    ].map((event, sequence) => ({ ...event, sequence }));
    const replayed = hydrateGameSessionFromEvents(id, old).currentState.units
      .attacker;
    expect(replayed.clearingJams).toBe(true);
    expect(replayed.position).toEqual(before);
  });
});

describe('a simulated crew', () => {
  it('is told to clear, then walks at most', () => {
    const gun = toAIWeapon(weaponLookup('rac-5') as ICatalogWeaponStats, 0);
    const start = createInitialState({
      seed: 3,
      turnLimit: 10,
      unitCount: { player: 1, opponent: 1 },
      mapRadius: 12,
    });
    const id = 'player-1';
    const events: IGameEvent[] = [];
    const after = runMovementUnitTurn({
      currentState: {
        ...start,
        units: {
          ...start.units,
          [id]: {
            ...start.units[id],
            jammedWeapons: [gun.id],
            rotaryJams: [{ weaponId: gun.id, weaponName: gun.name }],
          },
        },
      },
      unitId: id,
      botPlayer: new BotPlayer(new SeededRandom(3)),
      grid: createHexGrid({ radius: 12 }),
      events,
      gameId: 'jam',
      weaponsByUnit: new Map([[id, [gun]]]),
      movementCapabilitiesByUnit: new Map([
        [id, { walkMP: 5, runMP: 8, jumpMP: 5 }],
      ]),
      d6Roller: () => 6,
    });
    expect(events[0].type).toBe(GameEventType.UnitOrderGiven);
    expect(after.units[id].clearingJams).toBe(true);
    expect(after.units[id].movementThisTurn).toBe(MovementType.Walk);
  });
});
