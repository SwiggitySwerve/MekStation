import type {
  ISalvageAllocation,
  ISalvageCandidate,
  ISalvageReport,
} from '@/types/campaign/Salvage';
import type { IUnitCombatDelta } from '@/types/combat/CombatOutcome';
import type { IGameUnit } from '@/types/gameplay/GameSessionUnitTypes';

import { DamageLevel } from '@/types/campaign/Salvage';
import { GameSide } from '@/types/gameplay/GameSessionInterfaces';

import {
  labelSoloSalvage,
  soloOpponentDesignations,
} from '../soloSalvageDesignation';

const unit = (id: string, unitRef: string, extra: Partial<IGameUnit> = {}) =>
  ({
    id,
    name: 'Derek',
    side: GameSide.Opponent,
    unitRef,
    ...extra,
  }) as IGameUnit;
const delta = (
  unitId: string,
  unitRef: string,
  extra: Partial<IUnitCombatDelta> = {},
) =>
  ({ unitId, unitRef, side: GameSide.Opponent, ...extra }) as IUnitCombatDelta;

const names = {
  'locust-lct-1v': 'Locust LCT-1V',
  'atlas-as7-d': 'Atlas AS7-D',
};

describe('soloOpponentDesignations', () => {
  it('names a canonical opponent by design, never by the pilot label', () => {
    expect(
      soloOpponentDesignations(
        [unit('o1', 'locust-lct-1v')],
        [delta('o1', 'locust-lct-1v')],
        names,
      ),
    ).toEqual(new Map([['o1', 'Locust LCT-1V']]));
  });

  it.each([
    [
      'a player unit',
      [unit('o1', 'locust-lct-1v', { side: GameSide.Player })],
      [delta('o1', 'locust-lct-1v')],
    ],
    [
      'a player delta',
      [unit('o1', 'locust-lct-1v')],
      [delta('o1', 'locust-lct-1v', { side: GameSide.Player })],
    ],
    [
      'a custom construction',
      [
        unit('o1', 'locust-lct-1v', {
          customUnitDefinition: {} as IGameUnit['customUnitDefinition'],
        }),
      ],
      [delta('o1', 'locust-lct-1v')],
    ],
    [
      'a recorded custom source',
      [unit('o1', 'locust-lct-1v')],
      [delta('o1', 'locust-lct-1v', { unitSource: 'custom' })],
    ],
    [
      'a disagreeing outcome reference',
      [unit('o1', 'locust-lct-1v')],
      [delta('o1', 'atlas-as7-d')],
    ],
    [
      'a missing outcome reference',
      [unit('o1', 'locust-lct-1v')],
      [delta('o1', undefined as unknown as string)],
    ],
    [
      'a repeated outcome row',
      [unit('o1', 'locust-lct-1v')],
      [delta('o1', 'locust-lct-1v'), delta('o1', 'locust-lct-1v')],
    ],
    [
      'a design the catalog does not name',
      [unit('o1', 'griffin-grf-1n')],
      [delta('o1', 'griffin-grf-1n')],
    ],
    ['no outcome row', [unit('o1', 'locust-lct-1v')], []],
  ])('leaves %s unnamed', (_label, units, deltas) => {
    expect(soloOpponentDesignations(units, deltas, names).size).toBe(0);
  });
});

const candidate = (
  source: ISalvageCandidate['source'],
  unitId: string,
  designation: string,
  value: number,
): ISalvageCandidate => ({
  source,
  unitId,
  designation,
  destroyedFromBattle: 'm',
  finalStatus: 'destroyed',
  damageLevel: DamageLevel.Heavy,
  originalValue: value * 2,
  recoveredValue: value,
  recoveryPercentage: 0.5,
  repairCostEstimate: 7,
  disposition: 'mercenary',
  status: 'awarded',
});

it('relabels only named unit candidates and keeps order and amounts', () => {
  // Sorted by value; a relabel would reorder these if anything re-sorted.
  const pool = [
    candidate('unit', 'o1', 'Unknown Mech', 300),
    candidate('part', 'o1', 'Medium Laser', 200),
    candidate('unit', 'o2', 'Unknown Mech', 100),
  ];
  const allocation: ISalvageAllocation = {
    pool: {
      battleId: 'm',
      contractId: 'c',
      candidates: pool,
      totalEstimatedValue: 600,
      hostileTerritory: false,
    },
    mercenaryAward: {
      side: 'mercenary',
      candidates: [pool[0], pool[2]],
      totalValue: 400,
      estimatedRepairCost: 14,
    },
    employerAward: {
      side: 'employer',
      candidates: [pool[1]],
      totalValue: 200,
      estimatedRepairCost: 7,
    },
    splitMethod: 'contract',
    processed: true,
  };
  const report: ISalvageReport = {
    matchId: 'm',
    contractId: 'c',
    candidates: [pool[0], pool[2], pool[1]],
    totalValueEmployer: 200,
    totalValueMercenary: 400,
    hostileTerritoryPenalty: 1,
  };
  const frozen = JSON.stringify({ allocation, report });
  const named = new Map([['o1', 'Atlas AS7-D']]);
  const out = labelSoloSalvage(allocation, report, named);
  const atlas = { ...pool[0], designation: 'Atlas AS7-D' };
  expect(out.allocation).toEqual({
    ...allocation,
    pool: { ...allocation.pool, candidates: [atlas, pool[1], pool[2]] },
    mercenaryAward: {
      ...allocation.mercenaryAward,
      candidates: [atlas, pool[2]],
    },
    employerAward: { ...allocation.employerAward, candidates: [pool[1]] },
  });
  expect(out.report).toEqual({
    ...report,
    candidates: [atlas, pool[2], pool[1]],
  });
  expect(JSON.stringify({ allocation, report })).toBe(frozen);
  expect(labelSoloSalvage(out.allocation, out.report, named)).toEqual(out);
});
