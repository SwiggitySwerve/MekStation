import type { HexTargetKind, IHexTerrain } from '@/types/gameplay';

import { COMBAT_MISSION_BASELINE_SCHEMA_PACK } from '@/lib/events/replay/CombatMissionBaselineSchemaPack';
import { COMBAT_RANGED_BASELINE_SCHEMA_PACK } from '@/lib/events/replay/CombatRangedBaselineSchemaPack';
import { SeededRandom } from '@/simulation/core/SeededRandom';
import { GameEventType, GamePhase, TerrainType } from '@/types/gameplay';
import { deriveState } from '@/utils/gameplay/gameState/gameStateReducer';
import { START_FIRES } from '@/utils/gameplay/hexFireId';
import {
  createGridFromHexTerrain,
  createRecoveredGridFromSession,
} from '@/utils/gameplay/sessionTerrain';

import { InteractiveSession } from '../GameEngine';
import {
  adjacent,
  changes,
  depot,
  features,
  placements,
  roster,
  units,
} from './damageableCover.test-helpers';

const woods: IHexTerrain = {
  coordinate: adjacent,
  elevation: 0,
  features: [{ type: TerrainType.LightWoods, level: 1 }],
};

/** A battle in the weapon phase; `dice` follow the initiative roll. */
function battle(
  tile: IHexTerrain,
  dice: number[],
  weaponCount = 1,
  rules: readonly string[] = [],
) {
  const grid = createGridFromHexTerrain(7, [tile]);
  const [attacker, defender] = units(weaponCount);
  const queue = [6, 6, 1, 1, ...dice];
  const roller = jest.fn(() => {
    const die = queue.shift();
    if (die === undefined) throw new Error('Unexpected die');
    return die;
  });
  const live = new InteractiveSession(
    7,
    10,
    new SeededRandom(42),
    grid,
    [attacker],
    [defender],
    roster,
    {},
    roller,
    rules,
  );
  live.advancePhase();
  live.advancePhase();
  return { live, grid, roller };
}

const order = (targetKind: HexTargetKind, weaponIds = ['ml-0']) => ({
  attackerId: 'attacker',
  hex: adjacent,
  targetKind,
  weaponIds,
});

const types = (live: InteractiveSession) =>
  live.getSession().events.map((event) => event.type);

describe('shooting at a hex in a battle', () => {
  it('sets the woods on fire, which smoke from the end of that turn', () => {
    // Hit on 12, then 7 lights them with a laser; the wind blows north.
    const { live, grid } = battle(woods, [6, 6, 4, 3, 1], 1, [START_FIRES]);
    live.applyHexAttack(order('ignite'));
    live.advancePhase();
    expect(features(grid, woods).map(({ type }) => type)).toEqual([
      TerrainType.LightWoods,
      TerrainType.Fire,
    ]);
    expect(live.getSession().events).toContainEqual(
      expect.objectContaining({
        type: GameEventType.HexAttackResolved,
        payload: expect.objectContaining({
          damage: 0,
          ignitionRoll: 7,
          ignitionNumber: 7,
        }),
      }),
    );
    live.advancePhase();
    live.advancePhase();
    live.advancePhase();
    const { id, events, currentState } = live.getSession();
    expect(currentState.turn).toBe(2);
    expect(currentState.windDirection).toBe(0);
    expect(deriveState(id, events)).toEqual(currentState);
    expect(changes(live.getSession()).map(({ reason }) => reason)).toContain(
      'smoke',
    );
    expect(createRecoveredGridFromSession(live.getSession()).hexes).toEqual(
      grid.hexes,
    );
    for (const event of events) {
      if (event.type !== GameEventType.TerrainChanged) continue;
      const registered = COMBAT_MISSION_BASELINE_SCHEMA_PACK.find(
        (entry) => entry.eventType === event.type,
      );
      expect(() => registered?.schemas[0]?.parse(event.payload)).not.toThrow();
    }
  });

  it('does not offer to light a hex without the rule', () => {
    const { live } = battle(woods, []);
    expect(() => live.applyHexAttack(order('ignite'))).toThrow(
      'That hex cannot be set on fire',
    );
  });

  it('damages the woods, makes heat and replays from the events', () => {
    const { live, grid, roller } = battle(woods, [6, 6]);
    live.applyHexAttack(order('woods'));
    live.advancePhase();

    expect(roller).toHaveBeenCalledTimes(6);
    expect(changes(live.getSession())).toEqual([
      expect.objectContaining({ hex: adjacent, reason: 'weapons_fire' }),
    ]);
    const damaged = [
      { type: TerrainType.LightWoods, level: 1, terrainFactor: 45 },
    ];
    expect(features(grid, woods)).toEqual(damaged);
    expect(
      features(createRecoveredGridFromSession(live.getSession()), woods),
    ).toEqual(damaged);
    const { id, events, currentState } = live.getSession();
    expect(deriveState(id, events)).toEqual(currentState);
    expect(currentState.units.attacker.weaponsFiredThisTurn).toEqual(['ml-0']);

    for (const event of events) {
      const registered = COMBAT_RANGED_BASELINE_SCHEMA_PACK.find(
        (entry) => entry.eventType === event.type,
      );
      if (event.type.startsWith('hex_attack'))
        expect(() =>
          registered?.schemas[0]?.parse(event.payload),
        ).not.toThrow();
    }

    live.advancePhase();
    expect(live.getSession().currentState.phase).toBe(GamePhase.Heat);
    live.advancePhase();
    expect(live.getSession().events).toContainEqual(
      expect.objectContaining({
        type: GameEventType.HeatGenerated,
        payload: expect.objectContaining({ amount: 3, source: 'firing' }),
      }),
    );
  });

  it('brings a building down once its construction factor is gone', () => {
    const { live, grid } = battle(depot, [1, 1, 1, 1, 1, 1], 3);
    live.applyHexAttack(order('building', ['ml-0', 'ml-1', 'ml-2']));
    live.advancePhase();
    // CF 12 takes 5 and 5, then the rest. Gunnery 2 against an immobile
    // target needs no more than a 2.
    expect(changes(live.getSession())).toHaveLength(3);
    expect(features(grid)).toEqual([{ type: TerrainType.Rubble, level: 1 }]);
  });

  it('hits a building next door without regard to the range modifiers', () => {
    const from = placements[0].position;
    const nextDoor = { q: from.q, r: from.r - 1 };
    const { live } = battle({ ...depot, coordinate: nextDoor }, []);
    live.applyHexAttack({ ...order('building'), hex: nextDoor });
    expect(live.getSession().events).toContainEqual(
      expect.objectContaining({
        type: GameEventType.HexAttackDeclared,
        payload: expect.objectContaining({
          range: 1,
          weaponAttacks: [expect.objectContaining({ toHitNumber: 2 })],
        }),
      }),
    );
  });

  it('refuses a second order, an open hex and an unknown weapon', () => {
    const { live } = battle(woods, []);
    const before = live.getSession();
    expect(() => live.applyHexAttack(order('building'))).toThrow(
      'No building in that hex',
    );
    expect(() => live.applyHexAttack(order('woods', ['ml-9']))).toThrow(
      'Invalid weapon selection',
    );
    expect(live.getSession()).toBe(before);
    live.applyHexAttack(order('woods'));
    expect(types(live)).toContain(GameEventType.HexAttackDeclared);
    expect(types(live)).toContain(GameEventType.AttackLocked);
    expect(() => live.applyHexAttack(order('woods'))).toThrow(
      'already declared',
    );
  });

  it('rolls nothing extra in a battle without such an order', () => {
    const { live, roller } = battle(woods, []);
    live.advancePhase();
    expect(roller).toHaveBeenCalledTimes(4);
    expect(types(live)).not.toContain(GameEventType.HexAttackResolved);
  });
});
