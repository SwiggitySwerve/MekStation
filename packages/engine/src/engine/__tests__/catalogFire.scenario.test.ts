/** Fire under and around published units, in a battle and in the simulator. */
import type { IGameEvent, IGameUnit } from '@/types/gameplay';

import { runFires } from '@/simulation/runner/phases/runnerFires';
import { GameEventType, GamePhase, TerrainType } from '@/types/gameplay';
import { deriveState } from '@/utils/gameplay/gameState';
import { START_FIRES } from '@/utils/gameplay/hexFireId';
import { coordToKey } from '@/utils/gameplay/hexMath';
import { terrainFeaturesFromString } from '@/utils/gameplay/terrainEncoding';

import { catalogBattle } from './catalogBattle';

const PLATOON = 'infantry/foot-platoon-rifle';
const SALAMANDER = 'battlearmor/Salamander Battle Armor (Sqd4)';
const TANK = 'vehicles/Demolisher Heavy Tank (Defensive)';
const LOCUST = 'battlemechs/1-age-of-war/standard/Locust LCT-1V';

const payloads = (events: readonly IGameEvent[], type: GameEventType) =>
  events.filter((event) => event.type === type).map((event) => event.payload);

/** `unit` stands in burning woods while the Movement Phase ends on `dice`. */
function inFire(
  unit: string,
  dice: readonly number[],
  rules = [START_FIRES],
  attackerPilot: Partial<IGameUnit> = {},
) {
  const battle = catalogBattle(unit, 6, undefined, rules, {
    attackerPilot,
  });
  const session = () => battle.session.getSession();
  while (session().currentState.phase !== GamePhase.Movement)
    battle.session.advancePhase();
  const grid = battle.session.getGrid();
  const key = coordToKey(
    session().currentState.units[battle.attacker.id].position,
  );
  const hex = grid.hexes.get(key);
  if (!hex) throw new Error('No hex');
  grid.hexes.set(key, {
    ...hex,
    terrain: JSON.stringify([
      { type: TerrainType.LightWoods, level: 1 },
      { type: TerrainType.Fire, level: 1 },
    ]),
  });

  const { id, currentState } = session();
  const queue = [...dice];
  const simulated: IGameEvent[] = [...session().events];
  const before = simulated.length;
  runFires(
    currentState,
    { events: simulated, gameId: id, grid, optionalRules: rules },
    'movementEnd',
    () => queue.shift() ?? 3,
  );

  battle.load(dice);
  battle.session.advancePhase();
  const events = session().events.slice(before);
  return { battle, session, events, simulated: simulated.slice(before) };
}

describe('a unit in a fire when movement ends', () => {
  it('burns a platoon that rolls less than 8', () => {
    const { events, simulated, session } = inFire(PLATOON, [4, 3]);
    const burned = [expect.objectContaining({ cause: 'fire' })];
    expect(payloads(events, GameEventType.UnitDestroyed)).toEqual(burned);
    expect(payloads(simulated, GameEventType.UnitDestroyed)).toEqual(burned);
    const { id, events: log, currentState } = session();
    expect(deriveState(id, log)).toEqual(currentState);
  });

  it('spares it on 8, without the rule, and in fire-resistant armor', () => {
    const lost = (...args: Parameters<typeof inFire>) =>
      payloads(inFire(...args).events, GameEventType.UnitDestroyed);
    expect(lost(PLATOON, [4, 4])).toEqual([]);
    expect(lost(PLATOON, [1, 1], [])).toEqual([]);
    expect(lost(SALAMANDER, [1, 1])).toEqual([]);
  });

  it('gives a tank a critical on its front at -2 and a Mech nothing', () => {
    // 7 is not safe; the critical roll is 12, 10 after the modifier.
    const { events, simulated } = inFire(TANK, [4, 3, 6, 6]);
    const criticals = payloads(events, GameEventType.CriticalHitResolved);
    expect(criticals).toEqual([expect.objectContaining({ location: 'Front' })]);
    expect(payloads(simulated, GameEventType.CriticalHitResolved)).toEqual(
      criticals,
    );
    const mech = inFire(LOCUST, [1, 1]);
    expect(mech.simulated).toEqual([]);
  });
});

describe('Edge on the roll to come through a fire', () => {
  const EDGE = { abilities: ['edge_when_fire'], edgePointsRemaining: 1 };
  const reroll = (roll: number, passed: boolean) =>
    expect.objectContaining({
      unitId: 'attacker',
      targetNumber: 8,
      roll,
      passed,
      edgeReroll: true,
      edgeTrigger: 'edge_when_fire',
      edgePointsRemaining: 0,
    });

  it.each([
    ['spares the platoon', [4, 3, 4, 4], 8, 0],
    ['is spent for nothing', [4, 3, 1, 1], 2, 1],
  ])('%s', (_name, dice, roll, lost) => {
    const { events, simulated, session } = inFire(
      PLATOON,
      dice,
      undefined,
      EDGE,
    );
    for (const log of [events, simulated]) {
      expect(payloads(log, GameEventType.PSRResolved)).toEqual([
        reroll(roll, lost === 0),
      ]);
      expect(payloads(log, GameEventType.UnitDestroyed)).toHaveLength(lost);
    }
    const { id, events: all, currentState } = session();
    expect(currentState.units.attacker.edgePointsRemaining).toBe(0);
    expect(deriveState(id, all)).toEqual(currentState);
  });

  it('is kept when the first roll is good enough', () => {
    const { events, session } = inFire(PLATOON, [4, 4], undefined, EDGE);
    expect(payloads(events, GameEventType.PSRResolved)).toEqual([]);
    expect(session().currentState.units.attacker.edgePointsRemaining).toBe(1);
  });
});

describe('a shot that misses', () => {
  const play = (dice: readonly number[]) => {
    const battle = catalogBattle(LOCUST, 3, undefined, [START_FIRES]);
    const { units } = battle.session.getSession().currentState;
    const grid = battle.session.getGrid();
    const key = coordToKey(units[battle.target.id].position);
    const hex = grid.hexes.get(key);
    if (!hex) throw new Error('No hex');
    grid.hexes.set(key, { ...hex, terrain: TerrainType.LightWoods });
    const laser = battle.attacker.weapons.find(({ name }) =>
      /medium laser/i.test(name),
    );
    if (!laser) throw new Error('No laser');
    const { events } = battle.fire([laser.id], dice);
    return {
      changes: payloads(events, GameEventType.TerrainChanged),
      types: terrainFeaturesFromString(grid.hexes.get(key)?.terrain ?? '').map(
        ({ type }) => type,
      ),
    };
  };

  it('lights the woods of its target on 3 or less and then 9', () => {
    // Miss on 2, accident on 3, a laser needs 7 + 2.
    expect(play([1, 1, 1, 2, 5, 4])).toMatchObject({
      changes: [{ reason: 'fire', sourceUnitId: 'attacker' }],
      types: [TerrainType.LightWoods, TerrainType.Fire],
    });
    expect(play([1, 1, 1, 2, 4, 4]).changes).toEqual([]);
    expect(play([1, 1, 2, 2]).changes).toEqual([]);
  });
});
