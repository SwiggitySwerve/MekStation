/**
 * Materialization admits a roster unit through its verified stored copy
 * when the library design was deleted (task 1.2.2), and refuses an
 * assignment refusal before any force or encounter write.
 */

import type { IAssignedDesignAdmissions } from '@/lib/campaign/readiness/assignedDesignVerdict';
import type { ICampaign } from '@/types/campaign/Campaign';
import type { IRosterUnitProjection } from '@/types/campaign/RosterUnitProjection';

import { materializeCampaignMissionEncounter } from '@/lib/campaign/encounter/materializeCampaignMissionEncounter';
import { readyCanonicalCatalog } from '@/lib/campaign/readiness/canonicalCatalogAdmission';
import { loadStarMap } from '@/lib/starmap/starMap';
import { MissionStatus } from '@/types/campaign/enums/MissionStatus';
import { createContract } from '@/types/campaign/Mission';

// The enemy is drawn from the faction tables, loaded with the star map.
beforeAll(loadStarMap);

const CUSTOM_REF = 'custom-deleted-atlas';
// The library no longer lists the design.
const catalog = readyCanonicalCatalog(['atlas-as7-d'], ['custom-live']);

const deleted: IRosterUnitProjection = {
  unitId: 'u-pinned',
  unitName: 'Pinned Atlas',
  chassisVariant: 'AS7-D',
  pilotId: 'pilot-1',
  unitRef: CUSTOM_REF,
  unitSource: 'custom',
  sourceVersion: 2,
  readiness: 'Ready',
};

function campaign(): Pick<
  ICampaign,
  'id' | 'name' | 'currentDate' | 'missions'
> {
  const mission = createContract({
    id: 'contract-1',
    name: 'Border Raid',
    employerId: 'davion',
    targetId: 'liao',
    status: MissionStatus.ACTIVE,
    scenarioIds: [],
    description: 'Raid across the border.',
  });
  return {
    id: 'campaign-1',
    name: 'Gray Dawn',
    currentDate: new Date('3025-06-15T00:00:00.000Z'),
    missions: new Map([[mission.id, mission]]),
  };
}

function admissions(
  verdict: { kind: 'bound' } | { kind: 'refused'; message: string },
  campaignId = 'campaign-1',
  unit: IRosterUnitProjection = deleted,
): IAssignedDesignAdmissions {
  const { unitId, unitRef, unitSource, sourceVersion } = unit;
  return {
    campaignId,
    units: new Map([
      [
        unitId,
        { unit: { unitId, unitRef, unitSource, sourceVersion }, verdict },
      ],
    ]),
  };
}

function json(payload: unknown, status = 200): Response {
  return {
    ok: status < 300,
    status,
    json: async () => payload,
  } as Response;
}

function recordingFetch(urls: string[]): typeof fetch {
  let forces = 0;
  return jest.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    urls.push(`${init?.method ?? 'GET'} ${url}`);
    if (url === '/api/forces') {
      forces += 1;
      return json(
        {
          success: true,
          id: `force-${forces}`,
          force: {
            id: `force-${forces}`,
            assignments: [1, 2, 3, 4].map((n) => ({ id: `a-${forces}-${n}` })),
          },
        },
        201,
      );
    }
    if (url === '/api/forces/force-1')
      return json({ force: { stats: { totalBV: 1000 } } });
    if (url === '/api/encounters')
      return json(
        { success: true, id: 'enc-1', encounter: { id: 'enc-1' } },
        201,
      );
    return json({ success: true });
  }) as unknown as typeof fetch;
}

describe('materializeCampaignMissionEncounter with assigned designs', () => {
  it('fields a unit whose library design was deleted through its verified copy', async () => {
    const urls: string[] = [];
    const result = await materializeCampaignMissionEncounter({
      campaign: campaign(),
      missionId: 'contract-1',
      rosterUnits: [deleted],
      catalog,
      assignedDesigns: admissions({ kind: 'bound' }),
      fetchImpl: recordingFetch(urls),
    });

    expect(result.encounterId).toBe('enc-1');
    expect(urls).toContain('POST /api/forces');
  });

  it('keeps the catalog refusal without a copy, for another campaign, or for another instance', async () => {
    const twin = { ...deleted, unitId: 'u-twin' };
    for (const [rosterUnits, assignedDesigns] of [
      [[deleted], undefined],
      [[deleted], admissions({ kind: 'bound' }, 'campaign-2')],
      [[twin], admissions({ kind: 'bound' })],
    ] as const) {
      const urls: string[] = [];
      await expect(
        materializeCampaignMissionEncounter({
          campaign: campaign(),
          missionId: 'contract-1',
          rosterUnits,
          catalog,
          assignedDesigns,
          fetchImpl: recordingFetch(urls),
        }),
      ).rejects.toThrow('saved custom design and cannot launch yet');
      expect(urls).toEqual([]);
    }
  });

  it('refuses an assignment refusal before any write, even for a listed unit', async () => {
    const listed = { ...deleted, unitRef: 'custom-live' };
    const urls: string[] = [];
    await expect(
      materializeCampaignMissionEncounter({
        campaign: campaign(),
        missionId: 'contract-1',
        rosterUnits: [listed],
        catalog,
        assignedDesigns: admissions(
          { kind: 'refused', message: 'copy digest mismatch' },
          'campaign-1',
          listed,
        ),
        fetchImpl: recordingFetch(urls),
      }),
    ).rejects.toThrow('copy digest mismatch');
    expect(urls).toEqual([]);
  });
});
