/** Cheaper maintenance and refits on planets with a hiring hall. */
import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICampaignOptions } from '@/types/campaign/CampaignOptions';
import type { IForce } from '@/types/campaign/Force';

import { loadStarMap } from '@/lib/starmap/starMap';
import { createCampaign } from '@/types/campaign/Campaign';
import { CampaignType } from '@/types/campaign/CampaignType';
import { MissionStatus } from '@/types/campaign/enums/MissionStatus';
import { createContract } from '@/types/campaign/Mission';

import { selectDailyCostProjection } from '../dailyCostProjection';
import { planetaryCostShare } from '../planetaryCostReductions';

const ON = {
  usePlanetaryCostReductions: true,
  planetaryCostReductionsForMaintenance: true,
};

/** A company of one unit on Galatea, whose hiring hall is a great one. */
function company(
  options: Partial<ICampaignOptions>,
  extra: Partial<ICampaign> = {},
): ICampaign {
  const base = createCampaign('Test', 'davion', {}, CampaignType.MERCENARY);
  const root = {
    id: base.rootForceId,
    unitIds: ['unit'],
    subForceIds: [],
  } as unknown as IForce;
  return {
    ...base,
    currentDate: new Date('3025-01-01T00:00:00.000Z'),
    currentSystemId: 'galatea',
    forces: new Map([[root.id, root]]),
    options: { ...base.options, ...options },
    ...extra,
  };
}

const onContract: Partial<ICampaign> = {
  missions: new Map([
    [
      'job',
      createContract({
        id: 'job',
        name: 'Job',
        status: MissionStatus.ACTIVE,
        employerId: 'davion',
        targetId: 'liao',
        systemId: 'galatea',
      }),
    ],
  ]),
};

beforeAll(async () => {
  await loadStarMap();
});

describe('planetary cost reductions', () => {
  it('cuts by the hiring hall of the system, and only when turned on', () => {
    expect(planetaryCostShare(company(ON), 'refit')).toBe(0.5);
    expect(planetaryCostShare(company(ON), 'maintenance')).toBe(0.5);
    // Terra has none under ComStar in 3025.
    expect(
      planetaryCostShare(company(ON, { currentSystemId: 'terra' }), 'refit'),
    ).toBe(1);
    expect(planetaryCostShare(company({}), 'refit')).toBe(1);
    expect(
      planetaryCostShare(
        company({ usePlanetaryCostReductions: true }),
        'maintenance',
      ),
    ).toBe(1);
  });

  it('never cuts maintenance on contract, and refits only when asked', () => {
    const working = company(ON, onContract);
    expect(planetaryCostShare(working, 'refit')).toBe(1);
    const asked = company(
      { ...ON, planetaryCostReductionsOnContract: true },
      onContract,
    );
    expect(planetaryCostShare(asked, 'refit')).toBe(0.5);
    expect(planetaryCostShare(asked, 'maintenance')).toBe(1);
  });

  it('cuts nothing on the way to a planet', () => {
    const traveling = company(ON, { arrivesOn: '3025-01-05T00:00:00.000Z' });
    expect(planetaryCostShare(traveling, 'refit')).toBe(1);
  });

  const maintenanceShown = (campaign: ICampaign) =>
    selectDailyCostProjection(campaign, [], new Map()).perDay.find(
      ({ id }) => id === 'maintenance',
    )?.amount ?? 0;

  it('shows the cheaper maintenance in the daily forecast', () => {
    const full = maintenanceShown(company({}));
    expect(full).toBeGreaterThan(0);
    expect(maintenanceShown(company(ON))).toBe(full / 2);
  });
});
