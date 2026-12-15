/**
 * Fast-forward packs and campaign saves share the roster projection.
 *
 * @spec openspec/specs/scenario-packs/spec.md
 * @spec openspec/specs/campaign-persistence/spec.md
 */
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';

import { serializeRosterEntry } from '@/lib/campaign/persistence/rosterEntry';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import { CampaignPilotStatus } from '@/types/campaign/CampaignInterfaces.types';
import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';
import { Money } from '@/types/campaign/Money';

import { buildFastForwardRosterProjectionSnapshot } from '../mintFastForwardPack';

const CAMPAIGN = 'salary-mint-campaign';

/** `salary` is unknown so a reloaded copy's bare number can be seeded. */
function pilot(pilotId: string, salary?: unknown): ICampaignRosterEntry {
  const entry = {
    pilotId,
    pilotName: pilotId,
    status: CampaignPilotStatus.Active,
    wounds: 0,
    recoveryTime: 0,
    xp: 0,
    campaignXpEarned: 0,
    campaignKills: 0,
    campaignMissions: 0,
    primaryRole: CampaignPersonnelRole.PILOT,
    rankIndex: 0,
    hireDate: new Date('3025-01-01T00:00:00.000Z'),
    lastPromotionDate: new Date('3025-06-01T00:00:00.000Z'),
    ...(salary === undefined ? {} : { salary }),
  };
  return entry as ICampaignRosterEntry;
}

describe('fast-forward roster projection salaries', () => {
  afterEach(() => {
    useCampaignRosterStore.getState().reset();
    localStorage.clear();
  });

  it('projects each salary, zero included, exactly as a campaign save sends it', () => {
    const pilots = [
      pilot('paid', new Money(5000)),
      pilot('unpaid', new Money(0)),
      pilot('paid-after-reload', 5000),
      pilot('unpaid-after-reload', 0),
      pilot('role-default'),
    ];
    useCampaignRosterStore.setState({
      campaignId: CAMPAIGN,
      units: [],
      pilots,
      missions: [],
      activeMissionId: null,
      missionCount: 0,
    });

    const projected = buildFastForwardRosterProjectionSnapshot(CAMPAIGN).pilots;

    expect(projected.map((entry) => entry.salary)).toEqual([
      5000,
      0,
      5000,
      0,
      undefined,
    ]);
    expect('salary' in projected[4]).toBe(false);
    expect(projected).toEqual(pilots.map(serializeRosterEntry));
  });

  it('keeps mission and date fields detached from the live roster', () => {
    const deployedUnitIds = ['alpha'];
    const mission = {
      id: 'm1',
      name: 'First mission',
      missionNumber: 1,
      result: 'pending' as const,
      campaignId: CAMPAIGN,
      deployedUnitIds,
    };
    const hired = pilot('pilot', new Money(1234.56));
    const { lastPromotionDate: _absent, ...unknown } = pilot('unknown');
    useCampaignRosterStore.setState({
      campaignId: CAMPAIGN,
      units: [],
      pilots: [
        hired,
        {
          ...unknown,
          hireDate: new Date(NaN),
          lastPromotionDate: new Date(NaN),
        },
      ],
      missions: [mission],
      activeMissionId: mission.id,
      missionCount: 1,
    });
    const copy = buildFastForwardRosterProjectionSnapshot(CAMPAIGN);
    deployedUnitIds.push('bravo');
    expect(copy).toStrictEqual({
      campaignId: CAMPAIGN,
      units: [],
      pilots: [
        {
          ...hired,
          hireDate: '3025-01-01T00:00:00.000Z',
          lastPromotionDate: '3025-06-01T00:00:00.000Z',
          salary: 1234.56,
        },
        { ...unknown, hireDate: '1970-01-01T00:00:00.000Z' },
      ],
      missions: [{ ...mission, deployedUnitIds: ['alpha'] }],
      activeMissionId: mission.id,
      missionCount: 1,
    });
  });

  it('refuses to copy another campaign’s roster', () => {
    useCampaignRosterStore.setState({ campaignId: 'other' });
    expect(() => buildFastForwardRosterProjectionSnapshot(CAMPAIGN)).toThrow(
      /"other" does not match requested "salary-mint-campaign"/,
    );
  });
});
