/** The fatigue of a force that got away from an enemy that had caught it. */
import type { IForce } from '@/types/campaign/Force';

import { createCampaign, type ICampaign } from '@/types/campaign/Campaign';

import { rosterEntry } from '../../processors/__tests__/planBattleOutcome.scenarios';
import { evasionFatigue } from '../evasionFatigue';

const force = (id: string, subForceIds: string[] = []) =>
  ({ id, unitIds: [`${id}-unit`], subForceIds }) as unknown as IForce;
const person = (pilotId: string, fatigue?: number) =>
  rosterEntry(pilotId, { pilotName: pilotId, ...(fatigue && { fatigue }) });
const ROSTER = {
  units: [
    { unitId: 'fire-unit', pilotId: 'driver', crewIds: ['driver', 'gunner'] },
    { unitId: 'sub-unit', pilotId: 'scout' },
    { unitId: 'other-unit', pilotId: 'other' },
  ],
  pilots: [
    person('driver', 4),
    person('gunner'),
    person('scout'),
    person('other'),
  ],
};
const campaign = (options: Partial<ICampaign['options']>): ICampaign => ({
  ...createCampaign('Gray Dawn', 'mercenary', options),
  forces: new Map([
    ['fire', force('fire', ['sub'])],
    ['sub', force('sub')],
    ['other', force('other')],
  ]),
});

it('tires everyone aboard the force, by the campaign’s rate', () => {
  const tired = evasionFatigue(
    campaign({ useFatigue: true, fatigueRate: 2 }),
    ['fire'],
    ROSTER,
  );
  expect([...tired].map(([id, { fatigue }]) => [id, fatigue])).toEqual([
    ['driver', 6],
    ['gunner', 2],
    ['scout', 2],
  ]);
  expect(tired.get('driver')).toMatchObject({ recoveringFromFatigue: true });
});

it('tires nobody with fatigue off, or when no force got away', () => {
  expect(evasionFatigue(campaign({}), ['fire'], ROSTER).size).toBe(0);
  expect(evasionFatigue(campaign({ useFatigue: true }), [], ROSTER).size).toBe(
    0,
  );
});
