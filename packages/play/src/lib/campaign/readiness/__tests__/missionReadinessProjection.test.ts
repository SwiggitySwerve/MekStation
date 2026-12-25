import type { IRepairBayItem } from '@/types/campaign/CampaignInventory';
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { IRosterUnitProjection } from '@/types/campaign/RosterUnitProjection';

import { stagedContract } from '@/lib/campaign/contracts/__tests__/contractCompletion.fixtures';
import { readyCanonicalCatalog } from '@/lib/campaign/readiness/canonicalCatalogAdmission';
import { buildMissionReadinessProjection } from '@/lib/campaign/readiness/missionReadinessProjection';
import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';
import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';
import { MissionStatus } from '@/types/campaign/enums/MissionStatus';
import { createMission } from '@/types/campaign/Mission';

function makeUnit(
  overrides: Partial<IRosterUnitProjection> = {},
): IRosterUnitProjection {
  return {
    unitId: 'unit-ready',
    unitName: 'Atlas',
    chassisVariant: 'AS7-D',
    pilotId: 'pilot-ready',
    unitRef: 'atlas-as7-d',
    readiness: 'Ready',
    ...overrides,
  };
}

function makePilot(
  overrides: Partial<ICampaignRosterEntry> = {},
): ICampaignRosterEntry {
  return {
    pilotId: 'pilot-ready',
    pilotName: 'Ari Valen',
    status: CampaignPilotStatus.Active,
    wounds: 0,
    recoveryTime: 0,
    xp: 0,
    campaignXpEarned: 0,
    campaignKills: 0,
    campaignMissions: 0,
    hireDate: new Date('3025-01-01T00:00:00.000Z'),
    primaryRole: CampaignPersonnelRole.PILOT,
    rankIndex: 0,
    ...overrides,
  };
}

function makeRepairTicket(
  overrides: Partial<IRepairBayItem> = {},
): IRepairBayItem {
  return {
    ticketId: 'ticket-1',
    unitId: 'unit-ready',
    kind: 'armor',
    location: 'CT',
    expectedHours: 4,
    partsReady: true,
    status: 'queued',
    ...overrides,
  };
}

const mission = createMission({
  id: 'mission-alpha',
  name: 'Border Probe',
  status: MissionStatus.ACTIVE,
});

const readyCatalog = readyCanonicalCatalog(['atlas-as7-d']);

describe('buildMissionReadinessProjection', () => {
  it('launches nothing for a contract before its first day', () => {
    const contract = {
      ...stagedContract(),
      systemId: 'Dieron',
      lifecycleRulesVersion: 3,
      startDate: '3025-01-19T00:00:00.000Z',
    };
    const on = (day: string) =>
      buildMissionReadinessProjection({
        campaignId: 'campaign-1',
        mission: contract,
        today: new Date(`${day}T00:00:00.000Z`),
        units: [makeUnit()],
        pilots: [makePilot()],
        catalog: readyCatalog,
      });
    expect(on('3025-01-18')).toMatchObject({
      canLaunch: false,
      unresolvedBlockers: [
        {
          code: 'contract_not_started',
          message:
            'This contract has not started. Its battles come once the company is at Dieron.',
        },
      ],
    });
    expect(on('3025-01-19').canLaunch).toBe(true);
  });

  it('leaves out who would die in the air, and waits until that is known', () => {
    const units = [makeUnit(), makeUnit({ unitId: 'tank' })];
    const project = (airRefusals: ReadonlyMap<string, string> | null) =>
      buildMissionReadinessProjection({
        campaignId: 'campaign-1',
        mission,
        units,
        pilots: [makePilot()],
        catalog: readyCatalog,
        airRefusals,
      });
    const known = project(new Map([['tank', 'Cannot fight in toxic air.']]));
    expect(known.selectedRosterUnitIds).toEqual(['unit-ready']);
    expect(known.canLaunch).toBe(true);
    expect(known.units[1]).toMatchObject({
      status: 'blocked',
      reasons: [{ message: 'Cannot fight in toxic air.' }],
    });
    expect(project(null)).toMatchObject({ loading: true, canLaunch: false });
  });

  it.each([false, true])(
    'admits never-deployed mirrored wizard units with maxima=%s',
    (hasMaxima) => {
      const units = [1, 2].map((index) =>
        makeUnit({
          unitId: `unit-${index}`,
          pilotId: `vault-pilot-${index}`,
          sourceVersion: 1,
        }),
      );
      const pilots = units.map((unit, index) =>
        makePilot({
          pilotId: unit.pilotId,
          pilotName: `MechWarrior ${index + 1}`,
          assignedUnitId: unit.unitId,
        }),
      );
      const projection = buildMissionReadinessProjection({
        campaignId: 'campaign-fresh',
        mission,
        units,
        pilots,
        catalog: readyCatalog,
        authority: { kind: 'snapshot' },
        campaign: {
          unitCombatStates: {},
          repairQueue: [],
          unitMaxStates: hasMaxima
            ? Object.fromEntries(
                units.map((unit) => [
                  unit.unitId,
                  {
                    unitId: unit.unitId,
                    maxArmorPerLocation: { CT: 30, HD: 9 },
                    maxStructurePerLocation: { CT: 20, HD: 3 },
                    maxAmmoPerBin: {},
                  },
                ]),
              )
            : {},
        },
      });
      expect(projection.eligibleUnitIds).toEqual(['unit-1', 'unit-2']);
      expect(projection.selectedRosterUnitIds).toEqual(['unit-1', 'unit-2']);
      expect(projection.units.every((unit) => unit.reasons.length === 0)).toBe(
        true,
      );
      expect(projection.canLaunch).toBe(true);
      expect(projection.loading).toBe(false);
    },
  );

  it.each(['catalog', 'authority'] as const)(
    'keeps a pending %s read distinct from a completed readiness decision',
    (pending) => {
      const projection = buildMissionReadinessProjection({
        campaignId: 'campaign-fresh',
        mission,
        units: [makeUnit()],
        pilots: [makePilot()],
        catalog: pending === 'catalog' ? { status: 'loading' } : readyCatalog,
        authority:
          pending === 'authority' ? { kind: 'loading' } : { kind: 'snapshot' },
      });
      expect(projection.loading).toBe(true);
      expect(projection.canLaunch).toBe(false);
    },
  );

  it('ticks only units of the battle’s own force, if one of them can go', () => {
    const ticked = (present?: ReadonlySet<string>) =>
      buildMissionReadinessProjection({
        campaignId: 'campaign-1',
        mission,
        units: [
          makeUnit({ unitId: 'elsewhere' }),
          makeUnit(),
          makeUnit({ unitId: 'wreck', readiness: 'Destroyed' }),
        ],
        pilots: [makePilot()],
        catalog: readyCatalog,
        present,
      }).selectedRosterUnitIds;
    expect(ticked()).toEqual(['elsewhere', 'unit-ready']);
    expect(ticked(new Set(['unit-ready', 'wreck']))).toEqual(['unit-ready']);
    // With the whole force in repair, whoever can go goes.
    expect(ticked(new Set(['wreck']))).toEqual(['elsewhere', 'unit-ready']);
  });

  it('keeps the units sent to a battle, and drops those turned back', () => {
    const projection = buildMissionReadinessProjection({
      campaignId: 'campaign-1',
      mission,
      units: ['own', 'sent', 'back'].map((unitId) => makeUnit({ unitId })),
      pilots: [makePilot()],
      catalog: readyCatalog,
      selectedRosterUnitIds: ['own', 'back'],
      committed: new Set(['sent']),
      unreachable: new Map([['back', 'It was turned back.']]),
    });
    expect(projection.selectedRosterUnitIds).toEqual(['own', 'sent']);
    expect(projection.blockedUnitIds).toEqual(['back']);
    expect(projection.canLaunch).toBe(true);
    expect(projection.units.map(({ committed }) => committed)).toEqual([
      undefined,
      true,
      undefined,
    ]);
  });

  it('excludes done tickets from readiness counts and queued warnings', () => {
    const projection = buildMissionReadinessProjection({
      campaignId: 'campaign-1',
      mission,
      catalog: readyCatalog,
      units: [makeUnit()],
      pilots: [makePilot()],
      repairBay: [makeRepairTicket({ status: 'done' })],
    });
    expect(projection.units[0].repairTicketCount).toBe(0);
    expect(projection.warnings).toEqual([]);
    expect(projection.canLaunch).toBe(true);
  });

  it('selects a default deployable roster', () => {
    const projection = buildMissionReadinessProjection({
      campaignId: 'campaign-1',
      mission,
      catalog: readyCatalog,
      units: [
        makeUnit(),
        makeUnit({
          unitId: 'unit-damaged',
          unitName: 'Centurion',
          pilotId: 'pilot-ready',
          readiness: 'Damaged',
        }),
        makeUnit({
          unitId: 'unit-destroyed',
          unitName: 'Locust',
          pilotId: undefined,
          readiness: 'Destroyed',
        }),
      ],
      pilots: [makePilot()],
      baseCampaignHref: '/gameplay/campaigns/campaign-1',
    });

    expect(projection.canLaunch).toBe(true);
    expect(projection.selectedRosterUnitIds).toEqual([
      'unit-ready',
      'unit-damaged',
    ]);
    expect(projection.blockedUnitIds).toEqual(['unit-destroyed']);
    expect(projection.warnings.map((reason) => reason.code)).toEqual([
      'unit_damaged',
    ]);
  });

  it('blocks launch when the selected unit is destroyed or under blocking repair', () => {
    const projection = buildMissionReadinessProjection({
      campaignId: 'campaign-1',
      mission,
      catalog: readyCatalog,
      units: [
        makeUnit({
          unitId: 'unit-destroyed',
          pilotId: undefined,
          readiness: 'Destroyed',
        }),
        makeUnit({ unitId: 'unit-ready' }),
      ],
      pilots: [makePilot()],
      repairBay: [
        makeRepairTicket({
          unitId: 'unit-ready',
          status: 'in-progress',
        }),
      ],
      selectedRosterUnitIds: ['unit-destroyed', 'unit-ready'],
      baseCampaignHref: '/gameplay/campaigns/campaign-1',
    });

    expect(projection.canLaunch).toBe(false);
    expect(projection.unresolvedBlockers.map((reason) => reason.code)).toEqual([
      'unit_destroyed',
      'pilot_unassigned',
      'repair_blocking',
    ]);
    expect(projection.units[0]?.reasons[0]?.actionHref).toBe(
      '/gameplay/campaigns/campaign-1/repair-bay?unit=unit-destroyed',
    );
  });

  it('blocks missing roster ids and unavailable pilots before materialization', () => {
    const projection = buildMissionReadinessProjection({
      campaignId: 'campaign-1',
      mission,
      catalog: readyCatalog,
      units: [makeUnit()],
      pilots: [
        makePilot({
          status: CampaignPilotStatus.Critical,
        }),
      ],
      selectedRosterUnitIds: ['unit-ready', 'unit-missing'],
    });

    expect(projection.canLaunch).toBe(false);
    expect(projection.unresolvedBlockers.map((reason) => reason.code)).toEqual([
      'selected_unit_missing',
      'pilot_unavailable',
    ]);
  });

  it('blocks launch when a selected unit has no canonical unitRef', () => {
    const projection = buildMissionReadinessProjection({
      campaignId: 'campaign-1',
      mission,
      catalog: readyCatalog,
      units: [
        {
          unitId: 'unit-legacy',
          unitName: 'Legacy Shadow Hawk',
          chassisVariant: 'SHD-2H',
          pilotId: 'pilot-ready',
          readiness: 'Ready',
        },
      ],
      pilots: [makePilot()],
      selectedRosterUnitIds: ['unit-legacy'],
    });

    expect(projection.canLaunch).toBe(false);
    expect(projection.blockedUnitIds).toEqual(['unit-legacy']);
    expect(projection.unresolvedBlockers).toEqual([
      expect.objectContaining({
        code: 'unit_ref_unresolved',
        severity: 'blocker',
        subjectId: 'unit-legacy',
        message:
          'Legacy Shadow Hawk has no canonical record; recreate the campaign or edit the unit in Mech Bay before launch.',
      }),
    ]);
  });
});

describe('departed pilot launch exclusion', () => {
  it.each([
    { status: CampaignPilotStatus.Retired },
    { status: CampaignPilotStatus.Deserted },
    { departureReason: 'retired' },
    { departureReason: 'deserted' },
    { departureReason: 'unknown-legacy-reason' },
  ])('blocks an assigned departed pilot: %j', (departure) => {
    const projection = buildMissionReadinessProjection({
      campaignId: 'campaign-1',
      mission,
      catalog: readyCatalog,
      units: [makeUnit()],
      pilots: [makePilot(departure)],
      selectedRosterUnitIds: ['unit-ready'],
    });
    expect(projection.canLaunch).toBe(false);
    expect(projection.blockedUnitIds).toEqual(['unit-ready']);
    expect(
      projection.unresolvedBlockers.map((reason) => reason.code),
    ).toContain('pilot_unavailable');
  });
});
