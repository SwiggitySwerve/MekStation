/** Who rides in a vehicle that is hit or lost (MegaMek 48fcb2f64). */
import type {
  IGameEvent,
  IGameSession,
  IVehicleCombatState,
} from '@/types/gameplay';
import type { ICargoField } from '@/utils/gameplay/transport/cargoOrder';

import {
  Facing,
  GameEventType,
  GamePhase,
  GameStatus,
  MovementType,
} from '@/types/gameplay';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { stampFoldRevision } from '@/utils/gameplay/gameState/foldRevision';
import { withPassengerLosses } from '@/utils/gameplay/transport/passengerLosses';

import { catalogBattle, type ICatalogBattle } from './catalogBattle';
import { expectReloads } from './expectReloads';

const APC = 'vehicles/Heavy Tracked APC';
const PLATOON = 'infantry/clan-foot-point-rifle';
const AWESOME = 'battlemechs/2-star-league/standard/Awesome AWS-8Q';

const session = ({ session: battle }: ICatalogBattle): IGameSession =>
  battle.getSession();
const state = (battle: ICatalogBattle) => session(battle).currentState;

/**
 * An Awesome about to fire at an APC (`target`) with a platoon (`foe`) aboard.
 * The APC shows its front unless it turned to `facing` as it moved.
 */
function awesomeAndLoadedApc(facing?: Facing): ICatalogBattle {
  const battle = catalogBattle(AWESOME, 10, APC, [], { foe: PLATOON });
  board(battle, facing);
  return battle;
}

/** The target drives to the platoon and takes it aboard. */
function board(battle: ICatalogBattle, facing?: Facing): void {
  do battle.session.advancePhase();
  while (state(battle).phase !== GamePhase.Movement);
  battle.session.applyMovement(
    'target',
    state(battle).units.foe.position,
    facing ?? state(battle).units.target.facing,
    MovementType.Walk,
    undefined,
    undefined,
    { cargo: { kind: 'load', unitIds: ['foe'] } },
  );
  expect(state(battle).units.target.passengersAboard).toBe(1);
  battle.nextWeaponPhase();
}

type Apc = ReturnType<typeof state>['units'][string];

/** Changes the APC, or another unit, where it stands. */
function change(
  battle: ICatalogBattle,
  to: (unit: Apc) => Partial<Apc>,
  id = 'target',
): void {
  const held = battle.session as unknown as { session: IGameSession };
  const { currentState, events } = held.session;
  const unit = currentState.units[id];
  const units = { ...currentState.units, [id]: { ...unit, ...to(unit) } };
  const changed = { ...currentState, units };
  stampFoldRevision(changed, events);
  held.session = { ...held.session, currentState: changed };
}

/** The APC's combat state with other values in it. */
const vehicleWith = (
  { combatState }: Apc,
  to: (vehicle: IVehicleCombatState) => Partial<IVehicleCombatState>,
): Pick<Apc, 'combatState'> => {
  if (combatState?.kind !== 'vehicle') throw new Error('Not a vehicle');
  const { state: vehicle } = combatState;
  return {
    combatState: { ...combatState, state: { ...vehicle, ...to(vehicle) } },
  };
};

/** Leaves the APC no armor and one point of structure on every side. */
function wearDown(battle: ICatalogBattle): void {
  const each = <T extends object>(sides: T, points: number): T =>
    Object.fromEntries(Object.keys(sides).map((side) => [side, points])) as T;
  change(battle, (apc) => ({
    armor: each(apc.armor, 0),
    structure: each(apc.structure, 1),
    ...vehicleWith(apc, ({ armor, structure }) => ({
      armor: each(armor, 0),
      structure: each(structure, 1),
    })),
  }));
}

const HIT = [6, 6];

/** A shot with a PPC; `dice` follow the attack roll. */
function shoot(battle: ICatalogBattle, ...dice: readonly number[]) {
  const gun = battle.attacker.weapons.find(({ name }) => /ppc/i.test(name));
  if (!gun) throw new Error('No PPC');
  return battle.fire([gun.id], [...HIT, ...dice]).events;
}

const ofType = (events: readonly IGameEvent[], type: GameEventType) =>
  events
    .filter((event) => event.type === type)
    .map(({ payload }) => payload as unknown as Record<string, unknown>);

it('passes the damage of a cargo hit on to the platoon', () => {
  // From behind: through the armor, and the cargo.
  const battle = awesomeAndLoadedApc(Facing.North);
  const troopers = () => {
    const { foe } = state(battle).passengers ?? {};
    return Object.values(foe.unit.structure).reduce((sum, men) => sum + men, 0);
  };
  const before = troopers();
  const events = shoot(battle, 1, 1, 3, 4, 3, 4);
  expect(ofType(events, GameEventType.CriticalHitResolved)).toEqual([
    expect.objectContaining({ componentType: 'cargo', cargoDamage: 10 }),
  ]);
  const { units } = state(battle);
  // Ten points, halved by its armor and not doubled as in the open.
  expect(troopers()).toBe(before - 5);
  expect(units.target.passengersAboard).toBe(1);
  expectReloads(session(battle));
});

it('lets the platoon out of a wreck on 4 or less', () => {
  const battle = awesomeAndLoadedApc();
  wearDown(battle);
  const events = shoot(battle, 3, 4, 4);
  expect(ofType(events, GameEventType.UnitGotOff)).toEqual([
    expect.objectContaining({ unitId: 'foe', escapeRoll: 4 }),
  ]);
  const { target, foe } = state(battle).units;
  expect(target.destroyed).toBe(true);
  expect(target.passengersAboard).toBeUndefined();
  expect(foe).toMatchObject({ position: target.position, destroyed: false });
  expect(state(battle).passengers).toBeUndefined();
  expect(session(battle).currentState.status).toBe(GameStatus.Active);
});

it('loses the platoon with the wreck on 5 or more', () => {
  const battle = awesomeAndLoadedApc();
  wearDown(battle);
  const events = shoot(battle, 3, 4, 5);
  expect(ofType(events, GameEventType.UnitGotOff)).toEqual([]);
  expect(
    ofType(events, GameEventType.UnitDestroyed).map(({ unitId }) => unitId),
  ).toEqual(['target', 'foe']);
  const { target, foe } = state(battle).units;
  expect(foe).toMatchObject({ position: target.position, destroyed: true });
  expect(state(battle).passengers).toBeUndefined();
});

it('gives nobody a roll when a gun blows the vehicle up', () => {
  const battle = catalogBattle(
    'battlemechs/2-star-league/standard/Atlas AS7-D',
    3,
    'vehicles/Challenger MBT Mk. XV',
    [],
    { foe: PLATOON },
  );
  // No tank with a Gauss rifle has room for a platoon, so this one gets it.
  change(battle, () => ({ troopRooms: [{ kind: 'compartment', space: 10 }] }));
  // It is too slow to drive to the platoon.
  const { position } = state(battle).units.target;
  change(battle, () => ({ position }), 'foe');
  board(battle);
  const laser = battle.attacker.weapons.find(({ name }) =>
    /medium laser/i.test(name),
  );
  if (!laser) throw new Error('No laser');
  // Through the turret; "weapon destroyed" takes the Gauss rifle.
  const { events } = battle.fire(
    [laser.id],
    [...HIT, 6, 6, 5, 3, 5, 3, 4, 3, 1, 1],
  );
  expect(ofType(events, GameEventType.CriticalHitResolved)[0]).toMatchObject({
    explosionDamage: 20,
  });
  expect(
    ofType(events, GameEventType.UnitDestroyed).map(({ unitId }) => unitId),
  ).toEqual(['target', 'foe']);
});

describe('a wreck', () => {
  const lost = (cause = 'damage'): Partial<IGameEvent> =>
    ({
      type: GameEventType.UnitDestroyed,
      payload: { unitId: 'target', cause },
    }) as never;

  /** Where the platoon is after these events, with this die for its escape. */
  function platoonAfter(
    battle: ICatalogBattle,
    events: readonly Partial<IGameEvent>[],
    die = 1,
  ) {
    const held = session(battle);
    const from = held.events.length;
    const { grid, movementByUnit } = battle.session as unknown as Pick<
      ICargoField,
      'grid' | 'movementByUnit'
    >;
    const now = {
      ...held,
      events: [...held.events, ...(events as IGameEvent[])],
      currentState: { ...held.currentState },
    };
    stampFoldRevision(now.currentState, now.events);
    const { foe } = withPassengerLosses(now, from, {
      grid,
      movementByUnit,
      d6Roller: () => die,
    }).currentState.units;
    return foe.destroyed ? 'lost' : foe.position;
  }

  it.each([
    ['of a hit', [lost()], false],
    ['of its ammunition', [lost('ammo_explosion')], true],
    ['of a fire', [lost('fire')], true],
    [
      'of a gun that blew up',
      [
        {
          type: GameEventType.CriticalHitResolved,
          payload: { unitId: 'target', explosionDamage: 20 },
        },
        { type: GameEventType.DamageApplied, payload: { unitId: 'target' } },
        { type: GameEventType.LocationDestroyed, payload: {} },
        lost(),
      ] as never,
      true,
    ],
  ])('%s', (_name, events, hopeless) => {
    const battle = awesomeAndLoadedApc();
    expect(platoonAfter(battle, events)).toEqual(
      hopeless ? 'lost' : state(battle).units.target.position,
    );
  });

  it('of its fuel takes everyone', () => {
    const battle = awesomeAndLoadedApc();
    change(battle, (apc) =>
      vehicleWith(apc, () => ({ destructionCause: 'fuel_tank_explosion' })),
    );
    expect(platoonAfter(battle, [lost()])).toBe('lost');
  });

  it('of a ship takes a platoon on foot, whatever the die', () => {
    const battle = awesomeAndLoadedApc();
    change(battle, (apc) =>
      vehicleWith(apc, () => ({ motionType: GroundMotionType.NAVAL })),
    );
    expect(platoonAfter(battle, [lost()])).toBe('lost');
  });

  it('in water takes a platoon that cannot stand there', () => {
    const battle = awesomeAndLoadedApc();
    const { q, r } = state(battle).units.target.position;
    const { grid } = battle.session as unknown as {
      grid: { hexes: Map<string, { terrain: string }> };
    };
    const hex = grid.hexes.get(`${q},${r}`);
    if (!hex) throw new Error('No hex');
    grid.hexes.set(`${q},${r}`, { ...hex, terrain: 'water' });
    expect(platoonAfter(battle, [lost()])).toBe('lost');
    // From a large support vehicle it reaches a hex beside the wreck.
    change(battle, () => ({ tonnage: 200, unitType: 'Support Vehicle' }));
    expect(platoonAfter(battle, [lost()])).not.toBe('lost');
  });
});
