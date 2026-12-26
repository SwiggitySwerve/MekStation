/** A unit shoved into a building goes through its wall as one that walks in
 * does (MegaMek 48fcb2f64 TWGameManager.java:9737-9771). */
import {
  Facing,
  GameEventType,
  GamePhase,
  type IGameEvent,
  type IPSRResolvedPayload,
  MovementType,
  PSRTrigger,
} from '@/types/gameplay';
import {
  TerrainType,
  type ITerrainFeature,
} from '@/types/gameplay/TerrainTypes';
import { deriveState } from '@/utils/gameplay/gameState';
import { coordToKey } from '@/utils/gameplay/hexMath';
import {
  terrainFeaturesFromString,
  terrainStringFromFeatures,
} from '@/utils/gameplay/terrainEncoding';

import { catalogBattle, type ICatalogBattle } from './catalogBattle';

const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';
const LOCUST = 'battlemechs/1-age-of-war/standard/Locust LCT-1V';

const of = <T>(events: readonly IGameEvent[], type: GameEventType) =>
  events.filter((event) => event.type === type).map((e) => e.payload as T);

interface IPushed {
  readonly battle: ICatalogBattle;
  readonly events: readonly IGameEvent[];
}

/** An Atlas pushes the target north, into a building of factor `cf`. */
function pushed(
  cf: number,
  dice: readonly number[],
  { target = ATLAS, level = 2, ledge = 0 } = {},
): IPushed {
  const battle = catalogBattle(ATLAS, 1, target);
  const { session } = battle;
  const grid = session.getGrid();
  const { q, r } = session.getSession().currentState.units.target.position;
  const hexes = grid.hexes as Map<
    string,
    { terrain: string; elevation: number }
  >;
  const behind = coordToKey({ q, r: r - 1 });
  hexes.set(behind, {
    ...hexes.get(behind)!,
    terrain: terrainStringFromFeatures([
      { type: TerrainType.Building, level, constructionFactor: cf },
    ]),
  });
  for (const row of [r, r + 1]) {
    const key = coordToKey({ q, r: row });
    hexes.set(key, { ...hexes.get(key)!, elevation: ledge });
  }
  while (session.getSession().currentState.phase !== GamePhase.PhysicalAttack)
    session.advancePhase();
  session.completePhysicalAttack('target');
  session.applyPhysicalAttack('attacker', 'target', 'push');
  battle.load(dice);
  const from = session.getSession().events.length;
  session.advancePhase();
  return { battle, events: session.getSession().events.slice(from) };
}

const wallRolls = (events: readonly IGameEvent[]) =>
  of<IPSRResolvedPayload>(events, GameEventType.PSRResolved)
    .filter(({ reasonCode }) => reasonCode === PSRTrigger.EnteringBuilding)
    .map(({ unitId, targetNumber, passed }) => ({
      unitId,
      targetNumber,
      passed,
    }));

const harm = (events: readonly IGameEvent[]) =>
  of<{ unitId: string; damage: number }>(events, GameEventType.DamageApplied)
    .filter(({ unitId }) => unitId === 'target')
    .map(({ damage }) => damage);

const factors = (events: readonly IGameEvent[]) =>
  of<{ terrain: string }>(events, GameEventType.TerrainChanged).map(
    ({ terrain }) =>
      terrainFeaturesFromString(terrain).find(
        ({ type }) => type === TerrainType.Building,
      )?.constructionFactor ?? 0,
  );

function expectReplay({ battle }: IPushed): void {
  const { id, events, currentState } = battle.session.getSession();
  expect(deriveState(id, events)).toEqual(currentState);
}

const dice = (value: number) => Array<number>(60).fill(value);

describe('a unit pushed into a building', () => {
  it('breaks the wall and rolls once for it', () => {
    const fight = pushed(40, dice(6));
    // Piloting 5 and 1 for a medium building; one hex adds nothing.
    expect(wallRolls(fight.events)).toEqual([
      { unitId: 'target', targetNumber: 6, passed: true },
    ]);
    expect(harm(fight.events)).toEqual([]);
    expect(factors(fight.events)).toEqual([30]);
    expectReplay(fight);
  });

  it('still rolls for the push itself', () => {
    const { events } = pushed(40, dice(6));
    expect(
      of<IPSRResolvedPayload>(events, GameEventType.PSRResolved).filter(
        ({ reasonCode }) => reasonCode === PSRTrigger.Pushed,
      ),
    ).toMatchObject([{ unitId: 'target', passed: true }]);
  });

  it('takes a tenth of the factor when it fails', () => {
    // The push takes four draws of 6, the wall fails on 2.
    const fight = pushed(40, [6, 6, 6, 6, 1, 1, 1, 1, ...dice(6)]);
    expect(wallRolls(fight.events)).toMatchObject([{ passed: false }]);
    expect(harm(fight.events)).toEqual([4]);
    expect(factors(fight.events)).toEqual([30]);
    expectReplay(fight);
  });

  it('is under a building its weight brings down, once', () => {
    const fight = pushed(10, dice(6), { level: 3 });
    expect(factors(fight.events)).toEqual([0]);
    // Ten of factor on three floors.
    expect(harm(fight.events)).toEqual([3]);
    expectReplay(fight);
  });

  it('steps onto a roof one level down', () => {
    // Three levels down to the ground, one to the roof: no fall, but MegaMek
    // counts the unit as at the wall all the same.
    const fight = pushed(40, dice(6), { ledge: 3, target: LOCUST });
    expect(of(fight.events, GameEventType.UnitFell)).toEqual([]);
    expect(wallRolls(fight.events)).toHaveLength(1);
  });

  it('falls the levels down to the roof and breaks no wall', () => {
    const fight = pushed(40, dice(6), { ledge: 5, target: LOCUST });
    // Three levels: 2 points for 20 tons, four times.
    expect(
      of<{ fallDamage: number }>(fight.events, GameEventType.UnitFell),
    ).toMatchObject([{ fallDamage: 8 }]);
    expect(wallRolls(fight.events)).toEqual([]);
    expect(factors(fight.events)).toEqual([]);
    expectReplay(fight);
  });
});

/** A jump to a building's roof, `cf` strong. */
function jumped(
  cf: number,
  level = 2,
  source?: string,
  rolls = dice(6),
  ground: readonly ITerrainFeature[] = [],
): IPushed {
  const battle = catalogBattle(
    source ?? 'battlemechs/1-age-of-war/standard/Griffin GRF-1N',
    6,
  );
  const { session } = battle;
  do session.advancePhase();
  while (session.getSession().currentState.phase !== GamePhase.Movement);
  const { q, r } = session.getSession().currentState.units.attacker.position;
  const to = { q, r: r - 2 };
  const hexes = session.getGrid().hexes as Map<string, { terrain: string }>;
  hexes.set(coordToKey(to), {
    ...hexes.get(coordToKey(to))!,
    terrain: terrainStringFromFeatures([
      { type: TerrainType.Building, level, constructionFactor: cf },
      ...ground,
    ]),
  });
  const from = session.getSession().events.length;
  battle.load(rolls);
  session.applyMovement('attacker', to, Facing.North, MovementType.Jump);
  return { battle, events: session.getSession().events.slice(from) };
}

describe('a jump onto a roof', () => {
  // A Griffin weighs 55 tons.
  it('leaves a roof standing that bears the unit', () => {
    const { events } = jumped(55);
    expect(factors(events)).toEqual([]);
    expect(of(events, GameEventType.UnitFell)).toEqual([]);
  });

  it('brings down a building too weak for the unit, which falls with it', () => {
    const jump = jumped(54);
    expect(factors(jump.events)).toEqual([0]);
    const { attacker } = jump.battle.session.getSession().currentState.units;
    expect(attacker.prone).toBe(true);
    // The roof counts as the top floor: a tenth of 54, rounded up, in fives.
    const hits = of<{ unitId: string; damage: number }>(
      jump.events,
      GameEventType.DamageApplied,
    ).map(({ damage }) => damage);
    expect(hits.slice(0, 2)).toEqual([5, 1]);
    // Two levels down: 6 points for 55 tons, three times.
    expect(
      of<{ fallDamage: number }>(jump.events, GameEventType.UnitFell),
    ).toMatchObject([{ fallDamage: 18 }]);
    expectReplay(jump);
  });

  it.each([
    [6, 1],
    [7, 0],
  ])(
    'counts the mud below in the roll that spares the pilot: %i',
    (total, hurt) => {
      // Piloting 5, one for the second level and one for the mud.
      const pair = [Math.ceil(total / 2), Math.floor(total / 2)];
      const mud = [{ type: TerrainType.Mud, level: 1 }];
      const rolls = Array<number[]>(30).fill(pair).flat();
      const { events } = jumped(54, 2, undefined, rolls, mud);
      expect(of(events, GameEventType.PilotHit)).toHaveLength(hurt);
    },
  );
});
