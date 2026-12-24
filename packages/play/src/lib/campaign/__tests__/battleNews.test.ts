import type { ICampaign } from '@/types/campaign/Campaign';

import { Money } from '@/types/campaign/Money';
import { createInitialCombatState } from '@/types/campaign/UnitCombatState';

import { battleNews } from '../battleNews';
import { convertToLegacyDayReport } from '../dayAdvancement';

const DAY = new Date('3025-01-14T00:00:00.000Z');
const state = (unitId: string, center: number) => ({
  ...createInitialCombatState({
    unitId,
    armorPerLocation: {},
    structurePerLocation: { center_torso: center },
  }),
});
const outcome = (matchId: string, appliedOn: string) => ({
  matchId,
  contractId: 'm1',
  appliedOn,
  unitManifest: {
    'player-1': { rosterUnitId: 'u1' },
    'player-2': { rosterUnitId: 'u2' },
  },
});
const campaign = {
  currentDate: DAY,
  missions: new Map([['m1', { id: 'm1', name: 'Mission 1' }]]),
  unitCombatStates: { u1: state('u1', 0), u2: state('u2', 20) },
  recentlyAppliedOutcomes: [
    outcome('old', '3025-01-13T00:00:00.000Z'),
    outcome('new', '3025-01-14T00:00:00.000Z'),
  ],
} as unknown as ICampaign;
const units = [
  { unitId: 'u1', unitName: 'Marauder MAD-3R' },
  { unitId: 'u2', unitName: 'Atlas AS7-D' },
];

it("tells the day's battle and what it destroyed, once", () => {
  expect(battleNews(campaign, DAY, units)).toEqual([
    'Battle fought for "Mission 1". Destroyed: Marauder MAD-3R.',
  ]);
});

it.each(['refit-completed', 'scenario_generated'])(
  'puts %s in the day report',
  (type) => {
    const report = convertToLegacyDayReport({
      date: DAY,
      campaign: { ...campaign, finances: { balance: Money.ZERO } },
      events: [{ type, description: 'It happened.', severity: 'info' }],
      processorsRun: [],
    } as never);
    expect(report.news).toEqual(['It happened.']);
  },
);
