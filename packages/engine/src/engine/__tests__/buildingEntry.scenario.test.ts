/** Walking or driving through a building's wall: a roll, damage to the unit that
 * fails it, and damage to the building and the infantry inside either way. */
import {
  Facing,
  GameEventType,
  GamePhase,
  type IGameEvent,
  type IHex,
  type IMovementInterruptedPayload,
  type IPSRResolvedPayload,
  type IPSRTriggeredPayload,
  MovementType,
  PSRTrigger,
} from '@/types/gameplay';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { deriveState } from '@/utils/gameplay/gameState';
import { coordToKey } from '@/utils/gameplay/hexMath';
import {
  terrainFeaturesFromString,
  terrainStringFromFeatures,
} from '@/utils/gameplay/terrainEncoding';

import {
  catalogBattle,
  catalogUnitFiles,
  type CatalogUnitFile,
  type ICatalogBattle,
} from './catalogBattle';

const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';
const PLATOON = 'infantry/foot-platoon-rifle';

const at = ({ session }: ICatalogBattle, id = 'attacker') =>
  session.getSession().currentState.units[id];

/** The hex `ahead` hexes north of the attacker. */
const ahead = (battle: ICatalogBattle, hexes: number) => {
  const { q, r } = at(battle).position;
  return { q, r: r - hexes };
};

/** The attacker's movement, with a building of factor `cf` on some hexes. */
function facing(
  cf: number,
  {
    source = ATLAS,
    target = ATLAS,
    distance = 6,
    hexes = [1],
    level = 2,
  }: {
    readonly source?: string | CatalogUnitFile;
    readonly target?: string;
    readonly distance?: number;
    readonly hexes?: readonly number[];
    readonly level?: number;
  } = {},
): ICatalogBattle {
  const battle = catalogBattle(source, distance, target);
  do battle.session.advancePhase();
  while (battle.session.getSession().currentState.phase !== GamePhase.Movement);
  const grid = battle.session.getGrid();
  for (const hexesAhead of hexes) {
    const key = coordToKey(ahead(battle, hexesAhead));
    const hex = grid.hexes.get(key)!;
    (grid.hexes as Map<string, typeof hex>).set(key, {
      ...hex,
      terrain: terrainStringFromFeatures([
        { type: TerrainType.Building, level, constructionFactor: cf },
      ]),
    });
  }
  return battle;
}

/** Walk `hexes` north with `dice` and return what that recorded. */
function walk(
  battle: ICatalogBattle,
  hexes: number,
  dice: readonly number[],
  movementType = MovementType.Walk,
  backward = false,
): readonly IGameEvent[] {
  const before = battle.session.getSession().events.length;
  battle.load(dice);
  battle.session.applyMovement(
    'attacker',
    ahead(battle, hexes),
    Facing.North,
    movementType,
    undefined,
    undefined,
    { backward },
  );
  return battle.session.getSession().events.slice(before);
}

const of = <T>(events: readonly IGameEvent[], type: GameEventType) =>
  events.filter((event) => event.type === type).map((e) => e.payload as T);

const roll = (events: readonly IGameEvent[]) =>
  of<IPSRResolvedPayload>(events, GameEventType.PSRResolved).map(
    ({ reasonCode, targetNumber, passed }) => ({
      reasonCode,
      targetNumber,
      passed,
    }),
  );

const damage = (events: readonly IGameEvent[], unitId = 'attacker') =>
  of<{ unitId: string; damage: number }>(events, GameEventType.DamageApplied)
    .filter((hit) => hit.unitId === unitId)
    .map((hit) => hit.damage);

/** The factor of the building that stood `hex` as the log left it. */
const factorAfter = (events: readonly IGameEvent[]) =>
  of<{ terrain: string }>(events, GameEventType.TerrainChanged).map(
    ({ terrain }) =>
      terrainFeaturesFromString(terrain).find(
        ({ type }) => type === TerrainType.Building,
      )?.constructionFactor ?? 0,
  );

function expectReplay(battle: ICatalogBattle): void {
  const { id, events, currentState } = battle.session.getSession();
  expect(deriveState(id, events)).toEqual(currentState);
}

describe('a unit that breaks through a wall', () => {
  it('takes a tenth of the factor when it fails its roll, and moves on', () => {
    const battle = facing(40);
    const goal = ahead(battle, 2);
    // Piloting 5, +1 for a medium building: 5 fails.
    const events = walk(battle, 2, [2, 3, 3, 4]);
    expect(roll(events)).toEqual([
      {
        reasonCode: PSRTrigger.EnteringBuilding,
        targetNumber: 6,
        passed: false,
      },
    ]);
    expect(damage(events)).toEqual([4]);
    // An Atlas of 100 tons takes 10 off the building.
    expect(factorAfter(events)).toEqual([30]);
    expect(at(battle)).toMatchObject({ position: goal, prone: false });
    expectReplay(battle);
  });

  it('leaves the building weaker on the map for whoever comes next', () => {
    const battle = facing(40);
    const hex = coordToKey(ahead(battle, 1));
    walk(battle, 2, [3, 3]);
    expect(
      terrainFeaturesFromString(
        battle.session.getGrid().hexes.get(hex)!.terrain,
      ),
    ).toEqual([
      expect.objectContaining({
        type: TerrainType.Building,
        constructionFactor: 30,
      }),
    ]);
  });

  it('still harms the building when it makes the roll', () => {
    const battle = facing(40);
    const events = walk(battle, 1, [3, 3]);
    expect(roll(events)).toEqual([
      {
        reasonCode: PSRTrigger.EnteringBuilding,
        targetNumber: 6,
        passed: true,
      },
    ]);
    expect(damage(events)).toEqual([]);
    expect(factorAfter(events)).toEqual([30]);
  });

  it('rolls for each building hex, harder the further it has come', () => {
    // 5, a cramped cockpit, a medium building, and 0, 1 and 2 for the way.
    const source = 'battlemechs/1-age-of-war/standard/Locust LCT-1V';
    const battle = facing(40, { source, distance: 9, hexes: [1, 3, 5] });
    const events = walk(battle, 5, [6, 6, 6, 6, 6, 6], MovementType.Run);
    expect(roll(events).map(({ targetNumber }) => targetNumber)).toEqual([
      7, 8, 9,
    ]);
    // Two points for 20 tons.
    expect(factorAfter(events)).toEqual([38, 38, 38]);
  });

  it('takes the wall on its back when it walks in backwards', () => {
    const battle = facing(40, { hexes: [-1] });
    const events = walk(battle, -1, [2, 3, 3, 4], MovementType.Walk, true);
    expect(roll(events)).toMatchObject([{ passed: false }]);
    expect(
      of<{ location: string }>(events, GameEventType.DamageApplied),
    ).toMatchObject([{ location: 'right_torso_rear' }]);
  });

  it('meets a damaged building as the class it was built as', () => {
    const battle = facing(95);
    walk(battle, 1, [6, 6]);
    do battle.session.advancePhase();
    while (
      battle.session.getSession().currentState.phase !== GamePhase.Movement
    );
    walk(battle, -1, [], MovementType.Walk, true);
    do battle.session.advancePhase();
    while (
      battle.session.getSession().currentState.phase !== GamePhase.Movement
    );
    // 85 left is a heavy building's factor; hardened still adds 5.
    expect(roll(walk(battle, 1, [6, 6]))).toMatchObject([{ targetNumber: 10 }]);
  });

  it.each([
    // Omega: 150 tons, +4 for a superheavy.
    ['a superheavy', '5-civil-war/standard/Omega SHP-4X', 10, 25],
    // Mackie: 100 tons, +1 for Oversized.
    ['an Oversized unit', '1-age-of-war/standard/Mackie MSK-5S', 7, 30],
  ])('is harder for %s', (_, file, targetNumber, left) => {
    const battle = facing(40, { source: `battlemechs/${file}` });
    const events = walk(battle, 1, [6, 6]);
    expect(roll(events)).toMatchObject([{ targetNumber }]);
    expect(factorAfter(events)).toEqual([left]);
  });

  it('counts the hexes before a fall when it moves on', () => {
    const source = 'battlemechs/1-age-of-war/standard/Locust LCT-1V';
    const battle = facing(40, { source, distance: 9, hexes: [3] });
    const grid = battle.session.getGrid();
    const wet = coordToKey(ahead(battle, 2));
    (grid.hexes as Map<string, IHex>).set(wet, {
      ...grid.hexes.get(wet)!,
      terrain: terrainStringFromFeatures([
        { type: TerrainType.Rubble, level: 1 },
      ]),
    });
    walk(battle, 2, [1, 1]);
    expect(at(battle)).toMatchObject({
      prone: true,
      movingOnAfterFall: { hexesMoved: 2 },
    });
    // The fall may have turned it: walk one hex north all the same.
    const events = walk(battle, 1, [6, 6, 6, 6], MovementType.Run);
    // 5, a cramped cockpit, a medium building, and 1 for the third hex.
    expect(
      roll(events).filter(
        ({ reasonCode }) => reasonCode === PSRTrigger.EnteringBuilding,
      ),
    ).toMatchObject([{ targetNumber: 8 }]);
    expectReplay(battle);
  });

  it('is under the building when the wall was all that held it up', () => {
    const battle = facing(10, { level: 3 });
    const events = walk(battle, 2, [6, 6, 3, 3]);
    expect(factorAfter(events)).toEqual([0]);
    // Ten of factor on three floors: 3 points.
    expect(damage(events)).toEqual([3]);
    expectReplay(battle);
  });

  it('passes over the wall in a jump', () => {
    const source = 'battlemechs/1-age-of-war/standard/Griffin GRF-1N';
    const events = walk(facing(90, { source }), 1, [], MovementType.Jump);
    expect(of(events, GameEventType.MovementDeclared)).toHaveLength(1);
    expect(roll(events)).toEqual([]);
    expect(factorAfter(events)).toEqual([]);
  });

  it('harms the infantry inside', () => {
    const battle = facing(40, { target: PLATOON, distance: 1 });
    expect(coordToKey(ahead(battle, 1))).toBe(
      coordToKey(at(battle, 'target').position),
    );
    const events = walk(battle, 1, [6, 6]);
    expect(factorAfter(events)).toEqual([30]);
    // Half of 10 reaches it; a tenth of that kills, rounded up.
    const { combatState } = at(battle, 'target');
    if (combatState?.kind !== 'platoon') throw new Error('No platoon');
    const { startingTroopers, survivingTroopers } = combatState.state;
    expect(startingTroopers - survivingTroopers).toBe(1);
  });

  it('adds two for a heavy building', () => {
    const triggered = of<IPSRTriggeredPayload>(
      walk(facing(90), 1, [6, 6]),
      GameEventType.PSRTriggered,
    );
    expect(triggered).toEqual([
      expect.objectContaining({
        reasonCode: PSRTrigger.EnteringBuilding,
        additionalModifier: 2,
      }),
    ]);
  });
});

describe('a platoon', () => {
  it('walks in without a roll or a scratch on the wall', () => {
    const events = walk(facing(40, { source: PLATOON }), 1, []);
    expect(of(events, GameEventType.MovementDeclared)).toHaveLength(1);
    expect(roll(events)).toEqual([]);
    expect(factorAfter(events)).toEqual([]);
  });
});

describe('a ProtoMech', () => {
  it('takes one point off the building without a roll', () => {
    const [source] = catalogUnitFiles('protomechs');
    const events = walk(facing(40, { source }), 1, []);
    expect(roll(events)).toEqual([]);
    expect(factorAfter(events)).toEqual([39]);
  });
});

describe('a tank', () => {
  const source = 'vehicles/Manticore Heavy Tank';

  it('rolls once for its tracks when it fails, whatever the wall hit', () => {
    const battle = facing(40, { source });
    // 5 fails; the hit on 5 would roll for the tracks too.
    const events = walk(battle, 1, [2, 3, 2, 3, 6, 6]);
    expect(roll(events)).toMatchObject([{ passed: false }]);
    expect(damage(events)).toEqual([4]);
    expect(of(events, GameEventType.MotiveDamaged)).toHaveLength(1);
    expect(factorAfter(events)).toEqual([34]);
    expectReplay(battle);
  });
});

describe('a unit the wall destroys', () => {
  it('stays in that hex', () => {
    const battle = facing(120, { source: 'vehicles/Air Car' });
    const hex = ahead(battle, 1);
    const events = walk(battle, 2, [1, 1, 3, 4]);
    expect(
      of<IMovementInterruptedPayload>(
        events,
        GameEventType.MovementInterrupted,
      ),
    ).toMatchObject([{ cause: 'destroyed', at: hex, hexesMoved: 1 }]);
    expect(at(battle)).toMatchObject({ destroyed: true, position: hex });
    expectReplay(battle);
  });
});
