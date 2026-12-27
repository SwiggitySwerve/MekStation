/**
 * Tests for forceSummaryBuilder (page-side glue layer).
 */

import type { IFullUnit } from '@/services/units/CanonicalUnitService';

import {
  ForcePosition,
  ForceStatus,
  ForceType,
  type IForce,
} from '@/types/force';
import { GameSide } from '@/types/gameplay';
import { PilotStatus, PilotType, type IPilot } from '@/types/pilot';
import { calculateUnitBV } from '@/utils/construction/bvAdapter';

import {
  buildForceSummary,
  buildForceSummaryInput,
} from '../forceSummaryBuilder';

const fullUnit = (
  id: string,
  overrides: Partial<IFullUnit> & { bv?: number; heatSinks?: unknown } = {},
): IFullUnit =>
  ({
    id,
    chassis: 'Locust',
    variant: 'LCT-1V',
    tonnage: 20,
    techBase: 'INNER_SPHERE',
    era: 'AGE_OF_WAR',
    unitType: 'BattleMech',
    bv: 432,
    heatSinks: { type: 'SINGLE', count: 10 },
    movement: { walk: 8, jump: 0 },
    engine: { type: 'FUSION', rating: 160 },
    equipment: [{ id: 'medium-laser', location: 'CT' }],
    armor: {
      type: 'STANDARD',
      allocation: {
        LEFT_ARM: 4,
        RIGHT_ARM: 4,
        LEFT_TORSO: { front: 6, rear: 2 },
        RIGHT_TORSO: { front: 6, rear: 2 },
        CENTER_TORSO: { front: 8, rear: 3 },
        HEAD: 5,
        LEFT_LEG: 6,
        RIGHT_LEG: 6,
      },
    },
    ...overrides,
  }) as IFullUnit;

const fixtureBV = calculateUnitBV(fullUnit('locust'));

const pilot = (
  id: string,
  gunnery: number,
  piloting: number,
  abilityIds: string[] = [],
): IPilot => ({
  id,
  name: `Pilot ${id}`,
  type: PilotType.Persistent,
  status: PilotStatus.Active,
  skills: { gunnery, piloting },
  wounds: 0,
  abilities: abilityIds.map((abilityId) => ({
    abilityId,
    acquiredDate: '2026-01-01',
  })),
  createdAt: '2026-01-01',
  updatedAt: '2026-01-01',
});

const force = (
  units: { unitId: string; pilotId: string | null }[],
): IForce => ({
  id: 'force-1',
  name: 'Player Lance',
  forceType: ForceType.Lance,
  status: ForceStatus.Active,
  childIds: [],
  assignments: units.map((u, idx) => ({
    id: `slot-${idx + 1}`,
    pilotId: u.pilotId,
    unitId: u.unitId,
    position: idx === 0 ? ForcePosition.Lead : ForcePosition.Member,
    slot: idx + 1,
  })),
  stats: {
    totalBV: 0,
    totalTonnage: 0,
    assignedPilots: 0,
    assignedUnits: 0,
    emptySlots: 0,
    averageSkill: null,
  },
  createdAt: '2026-01-01',
  updatedAt: '2026-01-01',
});

describe('buildForceSummaryInput', () => {
  it.each([undefined, 1])(
    'uses shared mech BV instead of a stale stored figure (%s)',
    async (bv) => {
      const input = await buildForceSummaryInput({
        side: GameSide.Player,
        force: force([{ unitId: 'locust', pilotId: null }]),
        pilots: [],
        preloadedUnits: new Map([['locust', fullUnit('locust', { bv })]]),
      });
      expect(input.units[0].battleValue).toBe(fixtureBV);
    },
  );
  it('returns empty units when force is undefined', async () => {
    const input = await buildForceSummaryInput({
      side: GameSide.Player,
      force: undefined,
      pilots: [],
    });
    expect(input.side).toBe(GameSide.Player);
    expect(input.units).toEqual([]);
  });

  it('builds inputs from preloaded units (no network)', async () => {
    const preloaded = new Map<string, IFullUnit>([
      ['locust', fullUnit('locust', { tonnage: 20, bv: 432 })],
      [
        'wasp',
        fullUnit('wasp', {
          chassis: 'Wasp',
          variant: 'WSP-1A',
          tonnage: 20,
          bv: 580,
        }),
      ],
    ]);
    const pilots = [pilot('p-1', 4, 5, ['marksman']), pilot('p-2', 3, 4)];
    const f = force([
      { unitId: 'locust', pilotId: 'p-1' },
      { unitId: 'wasp', pilotId: 'p-2' },
    ]);

    const input = await buildForceSummaryInput({
      side: GameSide.Player,
      force: f,
      pilots,
      preloadedUnits: preloaded,
    });

    expect(input.units).toHaveLength(2);
    expect(input.units[0].battleValue).toBe(fixtureBV);
    expect(input.units[1].battleValue).toBe(fixtureBV);
    expect(input.units[0].tonnage).toBe(20);
    expect(input.units[0].gunnery).toBe(4);
    expect(input.units[0].piloting).toBe(5);
    expect(input.units[1].gunnery).toBe(3);
    // SPA aggregation: marksman from pilot 1
    expect(input.units[0].spas.map((s) => s.spaId)).toContain('marksman');
  });

  it('names every owned ability and marks the ones no battle reads', async () => {
    const input = await buildForceSummaryInput({
      side: GameSide.Player,
      force: force([{ unitId: 'locust', pilotId: 'p-1' }]),
      pilots: [
        pilot('p-1', 4, 5, ['weapon_specialist', 'hvy_lifter', 'marksman']),
      ],
      preloadedUnits: new Map([['locust', fullUnit('locust')]]),
    });
    expect(input.units[0].spas.map((s) => s.name)).toEqual([
      'Weapon Specialist',
      'Heavy Lifter (No Effect Yet)',
      'Marksman (No Effect)',
    ]);
  });

  it('marks units invalid when no canonical record exists', async () => {
    const f = force([{ unitId: 'unknown-id', pilotId: 'p-1' }]);
    const input = await buildForceSummaryInput({
      side: GameSide.Player,
      force: f,
      pilots: [pilot('p-1', 4, 5)],
      preloadedUnits: new Map(), // empty → all units invalid
    });
    expect(input.units).toHaveLength(1);
    expect(input.units[0].invalid).toBe(true);
  });

  it.each([
    ['DOUBLE', 10, 20],
    ['SINGLE', 12, 12],
  ])(
    'derives heat dissipation from %s heat sinks (%i of them: %i)',
    async (type, count, heatDissipation) => {
      const summary = await buildForceSummary({
        side: GameSide.Player,
        force: force([{ unitId: 'heat', pilotId: null }]),
        pilots: [],
        preloadedUnits: new Map([
          ['heat', fullUnit('heat', { heatSinks: { type, count } })],
        ]),
      });
      expect(summary.heatDissipation).toBe(heatDissipation);
    },
  );

  it('makes up no skills for an assigned pilot who is not loaded', async () => {
    const preloaded = new Map<string, IFullUnit>([
      ['locust', fullUnit('locust')],
    ]);
    const summary = await buildForceSummary({
      side: GameSide.Player,
      force: force([{ unitId: 'locust', pilotId: 'unknown-pilot' }]),
      pilots: [],
      preloadedUnits: preloaded,
    });
    expect(summary.avgGunnery).toBeNull();
    expect(summary.avgPiloting).toBeNull();
    expect(summary.warnings).toEqual([
      'Average skills leave out pilots who are not loaded',
    ]);
  });
});

describe('buildForceSummary', () => {
  const baseUnits = new Map<string, IFullUnit>([
    ['locust', fullUnit('locust', { tonnage: 20, bv: 432 })],
    [
      'wasp',
      fullUnit('wasp', {
        chassis: 'Wasp',
        variant: 'WSP-1A',
        tonnage: 20,
        bv: 580,
      }),
    ],
  ]);

  it('re-derives with the new unit when a mech is added to the player force', async () => {
    const pilots = [pilot('p-1', 4, 5), pilot('p-2', 3, 4)];

    const before = await buildForceSummary({
      side: GameSide.Player,
      force: force([{ unitId: 'locust', pilotId: 'p-1' }]),
      pilots,
      preloadedUnits: baseUnits,
    });
    expect(before.unitCount).toBe(1);
    expect(before.totalBV).toBe(fixtureBV);

    const after = await buildForceSummary({
      side: GameSide.Player,
      force: force([
        { unitId: 'locust', pilotId: 'p-1' },
        { unitId: 'wasp', pilotId: 'p-2' },
      ]),
      pilots,
      preloadedUnits: baseUnits,
    });
    expect(after.unitCount).toBe(2);
    expect(after.totalBV).toBe(fixtureBV * 2);
    // A new object, so React sees the change.
    expect(after).not.toBe(before);
  });

  it('re-derives with the new pilot skills when the pilot on a mech is swapped', async () => {
    const initialPilots = [pilot('p-1', 4, 5)];
    const swappedPilots = [pilot('p-2', 2, 3)];

    const before = await buildForceSummary({
      side: GameSide.Player,
      force: force([{ unitId: 'locust', pilotId: 'p-1' }]),
      pilots: initialPilots,
      preloadedUnits: baseUnits,
    });
    expect(before.avgGunnery).toBe(4);
    expect(before.avgPiloting).toBe(5);

    const after = await buildForceSummary({
      side: GameSide.Player,
      force: force([{ unitId: 'locust', pilotId: 'p-2' }]),
      pilots: swappedPilots,
      preloadedUnits: baseUnits,
    });
    expect(after.avgGunnery).toBe(2);
    expect(after.avgPiloting).toBe(3);
  });

  it('emitted summaries are immutable — mutation does not affect a subsequent emission', async () => {
    const first = await buildForceSummary({
      side: GameSide.Player,
      force: force([{ unitId: 'locust', pilotId: 'p-1' }]),
      pilots: [pilot('p-1', 4, 5)],
      preloadedUnits: baseUnits,
    });

    expect(Object.isFrozen(first)).toBe(true);
    expect(Object.isFrozen(first.warnings)).toBe(true);
  });
});
