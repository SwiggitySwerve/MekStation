/**
 * Superheavy tanks and large support vehicles fight on six armor sides
 * (MegaMek 48fcb2f64 SuperHeavyTank.java, LargeSupportTank.java).
 */
import type { IAdaptedUnit } from '@/engine/types';
import type { IHexCoordinate, IUnitGameState } from '@/types/gameplay';

import { gameUnitSchema } from '@/lib/events/replay/CombatLifecycleSharedSchemas';
import {
  Facing,
  FiringArc,
  GameEventType,
  GameSide,
  GameStatus,
} from '@/types/gameplay';
import { hydrateGameSessionFromEvents } from '@/utils/gameplay/gameSession';
import { buildCombatStateForUnit } from '@/utils/gameplay/gameState/combatStateInitialization';
import { resolveNativeAttackHitEvents } from '@/utils/gameplay/nativeAttackHitEvents';
import { physicalAttackCircumstances } from '@/utils/gameplay/physicalAttacks/circumstances';
import { getVehicleWeaponArcs } from '@/utils/gameplay/vehicleFiringArc';
import { determineVehicleHitLocationFromRoll } from '@/utils/gameplay/vehicleHitLocation';

import { GameEngine } from '../GameEngine';
import {
  adapted,
  catalogBattle,
  catalogUnitFiles,
  pilot,
  readCatalogUnit,
} from './catalogBattle';

const SUPERHEAVY = 'vehicles/Devastator II Superheavy Tank';
const LARGE_SUPPORT =
  "vehicles/HMRV (Hazardous Materials Recovery Vehicle) 'Oppie' O-65";

const sixSided = catalogUnitFiles('vehicles').filter((file) =>
  JSON.stringify(readCatalogUnit(file)).includes('"FRONT_RIGHT"'),
);

const SIDE_NAMES: Readonly<Record<string, string>> = {
  FRONT: 'Front',
  FRONT_RIGHT: 'Front Right',
  FRONT_LEFT: 'Front Left',
  REAR_RIGHT: 'Rear Right',
  REAR_LEFT: 'Rear Left',
  REAR: 'Rear',
  TURRET: 'Turret',
  TURRET_2: 'Turret 2',
};

/** The hex one step from the origin, `turns` hexsides clockwise from north. */
const NEIGHBOR: readonly IHexCoordinate[] = [
  { q: 0, r: -1 },
  { q: 1, r: -1 },
  { q: 1, r: 0 },
  { q: 0, r: 1 },
  { q: -1, r: 1 },
  { q: -1, r: 0 },
];

/** One hit on `target`, facing north at the origin, from `from`. */
function hit(
  file: string,
  from: IHexCoordinate,
  damage: number,
  dice: readonly number[],
  facing: Facing = Facing.North,
) {
  const { session, target } = catalogBattle(
    'vehicles/Demolisher Heavy Tank (Defensive)',
    6,
    file,
  );
  const state = session.getSession().currentState;
  const targetState: IUnitGameState = {
    ...state.units[target.id],
    position: { q: 0, r: 0 },
    facing,
  };
  const queue = [...dice];
  const d6 = () => queue.shift() ?? 3;
  const events = resolveNativeAttackHitEvents({
    gameId: session.getSession().id,
    turn: 1,
    phase: state.phase,
    history: session.getSession().events,
    roster: session.getSession().units,
    attackerId: 'attacker',
    attackerPosition: from,
    targetId: target.id,
    targetState,
    weaponId: 'test-gun',
    weaponData: {
      weaponId: 'test-gun',
      weaponName: 'Autocannon/5',
      damage,
      heat: 0,
    },
    attackRollTotal: 12,
    toHitNumber: 4,
    attackDirection: 'front',
    diceRoller: () => {
      const pair = [d6(), d6()] as const;
      return {
        dice: pair,
        total: pair[0] + pair[1],
        isSnakeEyes: false,
        isBoxcars: false,
      };
    },
    d6Roller: d6,
  });
  return (events ?? []).flatMap((event) =>
    event.type === GameEventType.DamageApplied
      ? [event.payload as { location: string; locationDestroyed: boolean }]
      : [],
  );
}

it('loads all 37 catalog vehicles with their six sides unmerged', () => {
  expect(sixSided).toHaveLength(37);
  for (const file of sixSided) {
    const unit = adapted(file, GameSide.Player, 'unit');
    const stated = (
      readCatalogUnit(file) as unknown as {
        armor: { byLocation: Record<string, number> };
      }
    ).armor.byLocation;
    const expected = Object.fromEntries(
      Object.entries(stated).map(([tag, points]) => [SIDE_NAMES[tag], points]),
    );
    expect(unit.vehicleInit?.armor).toEqual(expected);
    expect(Object.keys(unit.vehicleInit?.structure ?? {}).sort()).toEqual(
      Object.keys(expected).sort(),
    );
    expect(unit.unitHeight).toBe(1);
  }
});

it('starts a battle with each of them, in a log the replay schema reads', () => {
  for (const file of sixSided) {
    const { session, attacker } = catalogBattle(file, 6);
    const recorded = session
      .getSession()
      .units.find(({ id }) => id === attacker.id);
    expect(() => gameUnitSchema.parse(recorded)).not.toThrow();
  }
});

it.each([SUPERHEAVY, LARGE_SUPPORT])(
  '%s is struck on the side that faces the attacker',
  (file) => {
    const struck = NEIGHBOR.map((from) => hit(file, from, 5, [3, 3])[0]);
    expect(struck.map(({ location }) => location)).toEqual([
      'Front',
      'Front Right',
      'Rear Right',
      'Rear',
      'Rear Left',
      'Front Left',
    ]);
    // A unit turned one hexside shows the next side to the same attacker.
    expect(
      hit(file, NEIGHBOR[0], 5, [3, 3], Facing.Northeast)[0].location,
    ).toBe('Front Left');
  },
);

it('a location without structure left destroys the vehicle', () => {
  const [damage] = hit(SUPERHEAVY, NEIGHBOR[5], 500, [3, 3]);
  expect(damage).toMatchObject({
    location: 'Front Left',
    locationDestroyed: true,
  });
});

/** Each side's row for rolls 2 to 12: location, then M motive, C critical. */
function table(sixSides: 'superheavy' | 'large_support') {
  const sides = [
    'front',
    'front_right',
    'rear_right',
    'rear',
    'rear_left',
    'front_left',
  ] as const;
  return Object.fromEntries(
    sides.map((side) => [
      side,
      Array.from({ length: 11 }, (_, index) => {
        const roll = index + 2;
        const first = Math.max(1, roll - 6);
        const result = determineVehicleHitLocationFromRoll(
          side,
          [first, roll - first],
          { sixSides, hasTurret: true },
        );
        const motive = result.motiveModifier;
        return `${result.location}${motive === undefined ? '' : ` M${motive}`}${result.isTAC ? ' C' : ''}`;
      }),
    ]),
  );
}

it('rolls the superheavy hit table (SuperHeavyTank.java:133-271)', () => {
  const T = 'turret';
  expect(table('superheavy')).toEqual({
    front: [
      'front C',
      'front_right M0',
      'front M0',
      'front M0',
      'front',
      'front',
      'front',
      'front M0',
      T,
      T,
      `${T} C`,
    ],
    front_right: [
      'front_right C',
      'front M2',
      'front_right M2',
      'front_right',
      'front_right',
      'front_right',
      'front_right C',
      'front_right M2',
      T,
      T,
      `${T} C`,
    ],
    rear_right: [
      'rear_right C',
      'rear_right M1',
      'rear_right M1',
      'rear_right',
      'rear_right',
      'rear_right',
      'rear_right C',
      'rear_right M1',
      T,
      T,
      `${T} C`,
    ],
    rear: [
      'rear C',
      'rear_left M1',
      'rear M1',
      'rear M1',
      'rear',
      'rear',
      'rear',
      'rear M1',
      T,
      T,
      `${T} C`,
    ],
    rear_left: [
      'rear_left C',
      'rear_left M1',
      'rear_left M1',
      'rear_left',
      'rear_left',
      'rear_left',
      'rear_left C',
      'rear_left M1',
      T,
      T,
      `${T} C`,
    ],
    front_left: [
      'front_left C',
      'front M2',
      'front_left M2',
      'front_left',
      'front_left',
      'front_left',
      'front_left C',
      'front_left M2',
      T,
      T,
      `${T} C`,
    ],
  });
});

it('adds 2 to the motive roll from a large support rear corner (Entity.java:13726-13739)', () => {
  const large = table('large_support');
  expect(large.rear_right[2]).toBe('rear_right M2');
  expect(large.rear_left[7]).toBe('rear_left M2');
  expect(large.rear[2]).toBe('rear M1');
});

it('picks the front or rear turret with another die on a superheavy only', () => {
  const turret = (sixSides: 'superheavy' | 'large_support') =>
    determineVehicleHitLocationFromRoll(
      'front',
      [5, 5],
      { sixSides, hasTurret: true, hasSecondTurret: true },
      () => 1,
    ).location;
  expect(turret('superheavy')).toBe('turret_2');
  expect(turret('large_support')).toBe('turret');
});

it('a corner weapon fires into its side arc (SuperHeavyTank.java:356-419)', () => {
  const corners = [
    ['Front Right', FiringArc.Right],
    ['Rear Right', FiringArc.Right],
    ['Front Left', FiringArc.Left],
    ['Rear Left', FiringArc.Left],
  ] as const;
  for (const [location, arc] of corners) {
    expect(
      getVehicleWeaponArcs({
        mountLocation: location as never,
        isTurretMounted: false,
        isSponsonMounted: false,
        turretLocked: false,
      }),
    ).toEqual([arc]);
  }
  const unit = adapted(SUPERHEAVY, GameSide.Player, 'unit');
  const mounted = unit.weapons.filter((weapon) =>
    ['Front Right', 'Front Left'].includes(String(weapon.vehicleMountLocation)),
  );
  expect(mounted.length).toBeGreaterThan(0);
  for (const weapon of mounted) {
    expect(weapon.mountingArcs).toEqual([
      weapon.vehicleMountLocation === ('Front Right' as never)
        ? FiringArc.Right
        : FiringArc.Left,
    ]);
  }
});

it('keeps all six sides of the damage carried into the next battle', () => {
  const { session, target } = catalogBattle(
    'vehicles/Demolisher Heavy Tank (Defensive)',
    6,
    SUPERHEAVY,
  );
  const unit = session.getSession().units.find(({ id }) => id === target.id)!;
  const init = unit.vehicleInit!;
  const armor = { ...init.armor, ['Rear Left' as never]: 1 };
  const combat = buildCombatStateForUnit(unit, {
    armor,
    structure: init.structure,
  } as never);
  expect(combat?.kind === 'vehicle' && combat.state.armor).toEqual(armor);
});

it.each([SUPERHEAVY, LARGE_SUPPORT])(
  '%s finishes an automatic battle that replays to the same state',
  (file) => {
    const units: IAdaptedUnit[] = [
      adapted(file, GameSide.Player, 'player'),
      adapted(
        'vehicles/Demolisher Heavy Tank (Defensive)',
        GameSide.Opponent,
        'opponent',
      ),
    ];
    const done = new GameEngine({
      mapRadius: 6,
      turnLimit: 40,
      seed: 17,
    }).runToCompletion(
      [units[0]],
      [units[1]],
      units.map(({ id, side }) => pilot(id, side)),
    );
    expect(done.currentState.status).toBe(GameStatus.Completed);
    const locations = done.events.flatMap((event) =>
      event.type === GameEventType.DamageApplied
        ? [(event.payload as { location: string }).location]
        : [],
    );
    expect(locations.length).toBeGreaterThan(0);
    expect(
      hydrateGameSessionFromEvents(done.id, done.events).currentState.units
        .player.combatState,
    ).toEqual(done.currentState.units.player.combatState);
  },
);

it.each([
  [SUPERHEAVY, -1, false],
  [LARGE_SUPPORT, -1, true],
  ['vehicles/Demolisher Heavy Tank (Defensive)', undefined, false],
])(
  '%s is a large target (TWRulesTarget.java:64, PhysicalAttackAction.java:275)',
  (file, shooting, largeSupport) => {
    const { session, attacker, target, fire } = catalogBattle(
      'battlemechs/2-star-league/standard/Atlas AS7-D',
      1,
      file,
    );
    const { units } = session.getSession().currentState;
    expect(
      physicalAttackCircumstances(units[attacker.id], units[target.id])
        .targetIsLargeSupport === true,
    ).toBe(largeSupport);
    const { events } = fire([attacker.weapons[0].id], [3, 3]);
    const declared = events.find(
      (event) => event.type === GameEventType.AttackDeclared,
    )?.payload as { modifiers: { name: string; value: number }[] };
    expect(
      declared.modifiers.find(({ name }) => name === 'Large Target')?.value,
    ).toBe(shooting);
  },
);
