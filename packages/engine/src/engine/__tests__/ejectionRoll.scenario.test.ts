/**
 * The roll a pilot makes to leave a 'Mech or a fighter, and what a bad one
 * costs. MegaMek 48fcb2f64 TWGameManager.java:30031-30300,30584-30697.
 */
import type { IGameUnit, IUnitGameState } from '@/types/gameplay';

import { deriveUnitCombatDeltas } from '@/lib/battle-session/outcome/combatOutcome';
import { PilotFinalStatus } from '@/types/combat/CombatOutcome';
import {
  GameEventType,
  type IPilotHitPayload,
  type IUnitEjectedPayload,
} from '@/types/gameplay';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { ejectionTargetNumber } from '@/utils/gameplay/ejection';
import { DEFAULT_ENVIRONMENTAL_CONDITIONS } from '@/utils/gameplay/environmentalModifiers';
import { createHexGrid } from '@/utils/gameplay/hexGrid';
import { coordToKey, hexNeighbor } from '@/utils/gameplay/hexMath';
import { terrainStringFromFeatures } from '@/utils/gameplay/terrainEncoding';

import {
  catalogBattle,
  catalogUnitFiles,
  type CatalogUnitFile,
} from './catalogBattle';
import { ATLAS, find, payloads, plain } from './catalogQuirks.test-helpers';

const UNIT = 'Firestarter FS9-H';
const WATER = terrainStringFromFeatures([
  { type: TerrainType.Water, level: 1 },
]);

function eject(
  dice: readonly number[],
  source: string | CatalogUnitFile = plain(UNIT),
  pilot: Partial<IGameUnit> = {},
) {
  const battle = catalogBattle(source, 5, ATLAS, [], { attackerPilot: pilot });
  battle.load(dice);
  battle.session.ejectUnit('attacker');
  const session = battle.session.getSession();
  return {
    state: session.currentState.units.attacker!,
    ejected: payloads<IUnitEjectedPayload>(
      battle,
      GameEventType.UnitEjected,
    )[0],
    hits: payloads<IPilotHitPayload>(battle, GameEventType.PilotHit),
    pilot: deriveUnitCombatDeltas(session).find(
      ({ unitId }) => unitId === 'attacker',
    )!.pilotState,
  };
}

describe('leaving a unit', () => {
  // Piloting 5, and 2 less for the clear ground behind the unit.
  it.each([
    ['makes the roll', [1, 2]],
    ['misses it by one', [1, 1]],
  ])('costs nothing when the pilot %s', (_name, dice) => {
    const { ejected, hits, state } = eject(dice);
    expect(ejected).toEqual({
      unitId: 'attacker',
      turn: expect.any(Number),
      reason: 'player_declared',
      targetNumber: 3,
      roll: dice[0]! + dice[1]!,
    });
    expect(hits).toEqual([]);
    expect(state.hasEjected).toBe(true);
  });

  // Piloting 8 needs a 6; a 2 misses by 4.
  it.each([
    ['half the margin', [], 2],
    ['one more with Difficult Ejection', ['difficult_eject'], 3],
  ])('hurts after a bad roll: %s', (_name, quirks, wounds) => {
    const { hits, pilot, state } = eject(
      [1, 1, 6, 6, 6, 6, 6, 6],
      { ...plain(UNIT), quirks },
      { piloting: 8 },
    );
    expect(hits).toMatchObject([
      { wounds, totalWounds: wounds, source: 'ejection' },
    ]);
    expect(state).toMatchObject({ hasEjected: true, destroyed: false });
    expect(pilot.finalStatus).toBe(PilotFinalStatus.Wounded);
  });

  it('can kill, and leaves the unit standing empty', () => {
    const { pilot, state } = eject([1, 1], plain(UNIT), { piloting: 16 });
    expect(state).toMatchObject({ hasEjected: true, destroyed: false });
    expect(pilot).toMatchObject({
      killed: true,
      finalStatus: PilotFinalStatus.KIA,
    });
  });

  it('rolls a failure again with Edge, once', () => {
    const edge = {
      abilities: ['edge_when_eject_fails'],
      edgePointsRemaining: 1,
    };
    const saved = eject([1, 1, 4, 4], plain(UNIT), { ...edge, piloting: 8 });
    expect(saved.ejected).toMatchObject({
      roll: 8,
      targetNumber: 6,
      edgeTrigger: 'edge_when_eject_fails',
      edgeSupersededRoll: 2,
      edgePointsRemaining: 0,
    });
    expect(saved.hits).toEqual([]);
    expect(saved.state.edgePointsRemaining).toBe(0);
    // The second roll stands, a good first one costs no point, and neither
    // does a pilot without the ability.
    const twice = eject([1, 1, 1, 1, 6, 6], plain(UNIT), {
      ...edge,
      piloting: 8,
    });
    expect(twice.hits).toMatchObject([{ wounds: 2 }]);
    expect(eject([4, 4], plain(UNIT), edge).state.edgePointsRemaining).toBe(1);
    expect(
      eject([1, 1, 4, 4], plain(UNIT), { edgePointsRemaining: 1, piloting: 8 })
        .ejected!.roll,
    ).toBe(2);
  });

  it('takes the whole margin in a fighter', () => {
    const { hits } = eject(
      [1, 1, 6, 6, 6, 6, 6, 6],
      find('Ahab AHB-443', 'aerospace'),
    );
    expect(hits).toMatchObject([{ wounds: 3 }]);
  });

  it('takes no roll from a vehicle crew', () => {
    const { ejected, hits, state } = eject(
      [1, 1],
      catalogUnitFiles('vehicles')[0]!,
    );
    expect(Object.keys(ejected!).sort()).toEqual(['reason', 'turn', 'unitId']);
    expect(hits).toEqual([]);
    expect(state.hasEjected).toBe(true);
  });
});

describe('the roll needed', () => {
  const state = (): IUnitGameState =>
    catalogBattle(plain(UNIT), 5, ATLAS).session.getSession().currentState.units
      .attacker!;
  const on = (terrain: string) => {
    const unit = state();
    const grid = createHexGrid({ radius: 20 });
    const behind = coordToKey(
      hexNeighbor(unit.position, (unit.facing + 3) % 6),
    );
    const hexes = new Map(grid.hexes);
    hexes.set(behind, { ...hexes.get(behind)!, terrain });
    return { ...grid, hexes };
  };
  const needs = (
    change: Partial<IUnitGameState> = {},
    battle: Partial<Parameters<typeof ejectionTargetNumber>[1]> = {},
  ): number =>
    ejectionTargetNumber(
      { ...state(), ...change },
      { reason: 'player_declared', ...battle },
    );

  it('starts from piloting on clear ground', () => expect(needs()).toBe(3));

  it.each([
    ['prone', { prone: true }, 5],
    ['knocked out', { pilotConscious: false }, 3],
    ['missing two points of the head', { structure: { head: 1 } }, 2],
  ])('is higher %s', (_name, change, more) => {
    expect(needs(change)).toBe(3 + more);
  });

  it('is one higher when the seat fires by itself', () => {
    expect(needs({}, { reason: 'automatic' })).toBe(4);
  });

  it.each([
    ['rough', 5],
    ['light_woods', 7],
    ['heavy_woods', 8],
    [WATER, 4],
  ])('counts %s behind the unit', (terrain, target) => {
    expect(needs({}, { grid: on(terrain) })).toBe(target);
  });

  it.each([
    [{ gravity: 0 }, 3],
    [{ gravity: 0.5 }, 2],
    [{ gravity: 1.3 }, 2],
    [{ atmosphere: 'vacuum' as const }, 3],
    [{ atmosphere: 'trace' as const }, 2],
    [{ wind: 'strong' as const }, 2],
  ])('counts %o', (change, more) => {
    expect(
      needs(
        {},
        { conditions: { ...DEFAULT_ENVIRONMENTAL_CONDITIONS, ...change } },
      ),
    ).toBe(3 + more);
  });
});
