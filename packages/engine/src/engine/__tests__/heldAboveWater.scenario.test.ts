/** Ice and a bridge hold a unit above the water of its hex. */
import {
  GameEventType,
  GamePhase,
  type IHeatPayload,
  TerrainType,
} from '@/types/gameplay';
import { getGridTerrainHeatEffect } from '@/utils/gameplay/heat';
import { coordToKey } from '@/utils/gameplay/hexMath';
import { buildPhysicalTerrainContext } from '@/utils/gameplay/physicalAttacks/terrain';
import { representedWaterAttackInvalidStateForWeapon } from '@/utils/gameplay/underwaterAttacks';

import { buildEnginePhysicalContext } from '../InteractiveSession.physicalAttackContext';
import { catalogBattle } from './catalogBattle';

const LOCUST = 'battlemechs/1-age-of-war/standard/Locust LCT-1V';

/** Two 'Mechs side by side, each in water of depth 2 under `cover`. */
function overWater(cover?: TerrainType, targetCover?: TerrainType) {
  const battle = catalogBattle(LOCUST, 1, LOCUST);
  const grid = battle.session.getGrid();
  const { attacker, target } = battle.session.getSession().currentState.units;
  for (const [{ position }, over] of [
    [attacker, cover],
    [target, targetCover],
  ] as const) {
    const hex = grid.hexes.get(coordToKey(position));
    if (!hex) throw new Error('No hex');
    grid.hexes.set(coordToKey(position), {
      ...hex,
      terrain: JSON.stringify([
        { type: TerrainType.Water, level: 2 },
        ...(over ? [{ type: over, level: 1 }] : []),
      ]),
    });
  }
  return { ...battle, grid, attacker, target };
}

/** Heat the attacker loses in the Heat Phase of this turn. */
function lostHeat({ session }: ReturnType<typeof overWater>): number {
  while (session.getSession().currentState.phase !== GamePhase.End)
    session.advancePhase();
  const lost = session
    .getSession()
    .events.filter(
      ({ type, actorId, turn }) =>
        type === GameEventType.HeatDissipated &&
        actorId === 'attacker' &&
        turn === session.getSession().currentState.turn,
    )
    .map(({ payload }) => payload as IHeatPayload);
  return lost[0]?.breakdown?.waterBonus ?? 0;
}

describe.each([
  ['open water', undefined, 2],
  ['ice', TerrainType.Ice, 0],
  ['a bridge', TerrainType.Bridge, 0],
])('a unit on %s', (_, cover, depth) => {
  it('is cooled by the water only when it stands in it', () => {
    const battle = overWater(cover, cover);
    expect(
      getGridTerrainHeatEffect(battle.grid, battle.attacker.position, 10) < 0,
    ).toBe(depth > 0);
    expect(lostHeat(battle) > 0).toBe(depth > 0);
  });

  it('strikes and is struck under water only when it stands in it', () => {
    const { grid, attacker, target } = overWater(cover, cover);
    expect(buildPhysicalTerrainContext(attacker, target, grid)).toMatchObject({
      attackerWaterDepth: depth,
      targetWaterDepth: depth,
    });
    expect(
      buildEnginePhysicalContext({ unit: attacker, target, grid }).isUnderwater,
    ).toBe(depth > 0);
  });

  it.each([
    ['fires', cover, undefined],
    ['is hit by', undefined, cover],
  ])('%s torpedoes only when it stands in the water', (_verb, ours, theirs) => {
    const { grid, attacker, target } = overWater(ours, theirs);
    const refused = representedWaterAttackInvalidStateForWeapon({
      grid,
      attackerPosition: attacker.position,
      targetPosition: target.position,
      target,
      weapon: { isTorpedo: true },
    });
    expect(refused === undefined).toBe(depth > 0);
  });
});
