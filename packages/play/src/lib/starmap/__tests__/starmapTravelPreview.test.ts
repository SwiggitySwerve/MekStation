import type { IRepairTicket } from '@/types/campaign/RepairTicket';

import { stagedContract } from '@/lib/campaign/contracts/__tests__/contractCompletion.fixtures';
import { createCampaign, createContract } from '@/types/campaign/Campaign';
import { CampaignType } from '@/types/campaign/CampaignType';
import { MissionStatus } from '@/types/campaign/enums/MissionStatus';
import { PersonnelMarketStyle } from '@/types/campaign/markets/marketTypes';
import { createInitialCombatState } from '@/types/campaign/UnitCombatState';

import { campaignDayStores } from '../../campaign/__tests__/campaignDayStores.test-helpers';
import {
  deserializeCampaignBody,
  serializeCampaign,
} from '../../campaign/persistence/serializeCampaign';
import { loadStarMap } from '../starMap';
import { buildStarmapSystemLens } from '../starmapTravelLenses';
import {
  buildStarmapTravelPreview,
  departForSystem,
} from '../starmapTravelPreview';
import { DEFAULT_STARMAP_TRAVEL_RULES } from '../starmapTravelRules';

function makeCampaign() {
  return {
    ...createCampaign('Preview Company', 'Davion', {
      startingFunds: 1_000_000,
      payForMaintenance: false,
      payForSalaries: false,
      unitMarketMethod: 'none',
      personnelMarketStyle: PersonnelMarketStyle.DISABLED,
      contractMarketMethod: 'none',
    }),
    id: 'campaign-preview',
    currentDate: new Date('3025-01-01T00:00:00.000Z'),
    currentSystemId: 'terra',
    updatedAt: '3025-01-01T00:00:00.000Z',
  };
}

beforeAll(loadStarMap);

describe('starmap travel preview', () => {
  it('builds a pure rules-backed route preview without mutating campaign state', () => {
    const campaign = makeCampaign();
    const preview = buildStarmapTravelPreview(
      campaign,
      'luthien',
      campaignDayStores,
      {
        generatedAt: '3025-01-01T12:00:00.000Z',
      },
    );

    expect(preview.status).toBe('ready');
    expect(preview.fromSystem.name).toBe('Terra');
    expect(preview.destinationSystem?.name).toBe('Luthien');
    expect(preview.jumpCount).toBe(14);
    // 9.1 days out from Terra, 2,287 recharge hours at 13 stops and 10.4 days
    // in to Luthien: 114.8 days, rounded up once.
    expect(preview.elapsedDays).toBe(115);
    expect(preview.routeLegs).toHaveLength(14);
    for (const leg of preview.routeLegs) {
      expect(leg.distanceLy).toBeLessThanOrEqual(30);
    }
    expect(preview.routeLegs[0].fromLabel).toBe('Terra');
    expect(preview.routeLegs.at(-1)?.toLabel).toBe('Luthien');
    expect(campaign.currentSystemId).toBe('terra');
    expect(campaign.currentDate.toISOString()).toBe('3025-01-01T00:00:00.000Z');
    expect(campaign.finances.balance.amount).toBe(1_000_000);
  });

  it('departs with the fee paid and the destination set, on the same date', () => {
    const campaign = makeCampaign();
    const preview = buildStarmapTravelPreview(
      campaign,
      'luthien',
      campaignDayStores,
      {
        generatedAt: '3025-01-01T12:00:00.000Z',
      },
    );

    const departed = departForSystem(campaign, preview);
    expect(departed.currentSystemId).toBe('luthien');
    expect(departed.currentDate).toBe(campaign.currentDate);
    expect(departed.finances.transactions.at(-1)).toMatchObject({
      type: 'overhead',
      description: expect.stringContaining('Travel fee from Terra to Luthien'),
    });
    // Money keeps cents; plain subtraction does not round to them.
    expect(departed.finances.balance.amount).toBeCloseTo(
      campaign.finances.balance.amount - preview.travelFees.amount,
      2,
    );
    expect(preview.projectedFunds.amount).toBeLessThan(
      campaign.finances.balance.amount,
    );
  });

  it.each([
    { pay: false, free: true },
    { pay: true, free: false },
    { pay: undefined, free: false },
  ])('charges by payForTransport $pay', ({ pay, free }) => {
    const base = makeCampaign();
    const campaign = {
      ...base,
      options: { ...base.options, payForTransport: pay },
    };
    const preview = buildStarmapTravelPreview(
      campaign,
      'luthien',
      campaignDayStores,
    );
    const departed = departForSystem(campaign, preview);

    expect(preview.status).toBe('ready');
    expect(preview.travelFees.isZero()).toBe(free);
    expect(departed.finances.transactions).toHaveLength(free ? 0 : 1);
    expect(departed.finances.balance.amount).toBeCloseTo(
      1_000_000 - preview.travelFees.amount,
      2,
    );
    expect(preview.projectedFunds.amount === 1_000_000).toBe(free);
  });

  it('takes the way out and the way in for a single jump', () => {
    const preview = buildStarmapTravelPreview(
      makeCampaign(),
      'dieron',
      campaignDayStores,
    );

    expect(preview.jumpCount).toBe(1);
    // 9.1 days from Terra to its jump point, 8.5 days in to Dieron.
    expect(preview.elapsedDays).toBe(18);
    expect(preview.routeLegs[0].rechargeHours).toBeUndefined();
  });

  it('flies less of the way out while still coming in to the start', () => {
    const preview = buildStarmapTravelPreview(
      { ...makeCampaign(), arrivesOn: '3025-01-06T00:00:00.000Z' },
      'dieron',
      campaignDayStores,
    );

    expect(preview.elapsedDays).toBe(13);
  });

  it('keeps the arrival date of a saved journey', () => {
    // As saved when every jump took seven days: 14 jumps, 100 days.
    const underWay = {
      ...makeCampaign(),
      currentSystemId: 'luthien',
      arrivesOn: '3025-04-11T00:00:00.000Z',
    };

    const loaded = deserializeCampaignBody(
      JSON.parse(JSON.stringify(serializeCampaign(underWay))),
    );

    expect(loaded.arrivesOn).toBe('3025-04-11T00:00:00.000Z');
  });

  it('counts a unit whose repairs wait for parts once, not once a job and day', () => {
    const job = {
      unitId: 'atlas-1',
      kind: 'armor' as const,
      expectedHours: 16,
      partsRequired: [
        { partId: 'standard-armor-pt', quantity: 4, matched: false },
      ],
      source: 'combat' as const,
      matchId: 'match-1',
      createdAt: '3025-01-01T00:00:00.000Z',
      status: 'parts-needed' as const,
    };
    const preview = buildStarmapTravelPreview(
      {
        ...makeCampaign(),
        repairQueue: [
          { ...job, ticketId: 'one' },
          { ...job, ticketId: 'two' },
        ],
      },
      'outreach',
      campaignDayStores,
      { generatedAt: '3025-01-01T12:00:00.000Z' },
    );

    expect(preview.elapsedDays).toBeGreaterThan(1);
    expect(preview.progressSummary.repairBlockedUnits).toBe(1);
    expect(preview.progressSummary.repairProgressUnits).toBe(0);
  });

  it('summarizes repair progress from pure travel-day processors', () => {
    const repairTicket: IRepairTicket = {
      ticketId: 'repair-rt',
      unitId: 'atlas-1',
      kind: 'armor',
      location: 'RT',
      pointsToRestore: 4,
      expectedHours: 16,
      remainingHours: 16,
      partsRequired: [],
      source: 'combat',
      matchId: 'match-1',
      createdAt: '3025-01-01T00:00:00.000Z',
      status: 'queued',
    };
    const campaign = {
      ...makeCampaign(),
      repairQueue: [repairTicket],
      unitCombatStates: {
        'atlas-1': createInitialCombatState({
          unitId: 'atlas-1',
          armorPerLocation: { RT: 6 },
          structurePerLocation: { RT: 5 },
        }),
      },
      unitMaxStates: {
        'atlas-1': {
          unitId: 'atlas-1',
          maxArmorPerLocation: { RT: 10 },
          maxStructurePerLocation: { RT: 5 },
          maxAmmoPerBin: {},
        },
      },
    };

    const preview = buildStarmapTravelPreview(
      campaign,
      'outreach',
      campaignDayStores,
      {
        generatedAt: '3025-01-01T12:00:00.000Z',
      },
    );

    expect(preview.status).toBe('ready');
    expect(preview.progressSummary.repairProgressUnits).toBe(1);
    expect(preview.progressSummary.repairCompletedEvents).toBe(1);
    expect(preview.progressSummary.medicalSummary).toBe(
      'Pilots recover during the journey; this estimate does not show it.',
    );
    // Completion is a travel event; the active queue may be pruned on later days.
    expect(preview.elapsedDays).toBeGreaterThan(2);
    expect(
      preview.generatedEvents.filter(
        (event) => event.type === 'repair_completed',
      ),
    ).toEqual([
      expect.objectContaining({
        data: { ticketId: 'repair-rt', unitId: 'atlas-1' },
      }),
    ]);
    expect(campaign.repairQueue[0]).toMatchObject({
      status: 'queued',
      remainingHours: 16,
    });
    expect(
      campaign.unitCombatStates['atlas-1'].currentArmorPerLocation.RT,
    ).toBe(6);
  });

  it('warns when arrival misses a destination contract deadline', () => {
    const contract = createContract({
      id: 'contract-luthien',
      name: 'Luthien Relief',
      employerId: 'Davion',
      targetId: 'Kurita',
      systemId: 'luthien',
      status: MissionStatus.ACTIVE,
      endDate: '3025-01-15',
    });
    const campaign = {
      ...makeCampaign(),
      missions: new Map([[contract.id, contract]]),
    };

    const preview = buildStarmapTravelPreview(
      campaign,
      'luthien',
      campaignDayStores,
      {
        generatedAt: '3025-01-01T12:00:00.000Z',
      },
    );

    expect(preview.deadlineWarnings).toHaveLength(1);
    expect(preview.deadlineWarnings[0]).toMatchObject({
      missionId: 'contract-luthien',
      missionName: 'Luthien Relief',
      systemId: 'luthien',
    });
    expect(preview.deadlineWarnings[0].daysLate).toBeGreaterThan(0);
  });

  it('never calls the company late for a contract that waits, and warns before leaving it', () => {
    const waiting = {
      ...stagedContract(),
      systemId: 'Luthien',
      lifecycleRulesVersion: 3,
      startDate: '3025-01-01T00:00:00.000Z',
      endDate: '3025-01-15T00:00:00.000Z',
    };
    const previewFrom = (currentSystemId: string, to: string, version = 3) =>
      buildStarmapTravelPreview(
        {
          ...makeCampaign(),
          currentSystemId,
          missions: new Map([
            [waiting.id, { ...waiting, lifecycleRulesVersion: version }],
          ]),
        },
        to,
        campaignDayStores,
      );
    const there = previewFrom('terra', 'luthien');
    expect(there.deadlineWarnings).toEqual([]);
    expect(there.contractsLeft).toEqual([]);
    expect(previewFrom('terra', 'luthien', 2).deadlineWarnings).toHaveLength(1);
    expect(previewFrom('luthien', 'terra').contractsLeft).toEqual(['S1']);
    expect(previewFrom('luthien', 'terra', 2).contractsLeft).toEqual([]);
  });

  it('names the contracts on the way and at the destination, in order', () => {
    const plain = makeCampaign();
    const previewWith = (missions: ReturnType<typeof createContract>[]) =>
      buildStarmapTravelPreview(
        {
          ...plain,
          missions: new Map(missions.map((mission) => [mission.id, mission])),
        },
        'luthien',
        campaignDayStores,
      );
    // Contracts are saved with the system's name.
    const stop = previewWith([]).route[3].name;
    const contractAt = (
      id: string,
      systemId: string,
      status = MissionStatus.ACTIVE,
    ) =>
      createContract({
        id,
        name: id,
        employerId: 'Davion',
        targetId: 'Kurita',
        systemId,
        status,
      });

    const { routeContracts } = previewWith([
      contractAt('end', 'Luthien'),
      contractAt('way', stop),
      contractAt('done', stop, MissionStatus.SUCCESS),
      contractAt('start', 'Terra'),
      contractAt('elsewhere', 'New Avalon'),
    ]);
    expect(routeContracts).toEqual([
      {
        missionId: 'way',
        missionName: 'way',
        systemName: stop,
        jump: 3,
        isAtDestination: false,
      },
      {
        missionId: 'end',
        missionName: 'end',
        systemName: 'Luthien',
        jump: 14,
        isAtDestination: true,
      },
    ]);
  });

  it('blocks route approval when custom travel rules make the order illegal', () => {
    const campaign = makeCampaign();
    const preview = buildStarmapTravelPreview(
      campaign,
      'luthien',
      campaignDayStores,
      {
        generatedAt: '3025-01-01T12:00:00.000Z',
        rules: {
          ...DEFAULT_STARMAP_TRAVEL_RULES,
          maxJumpsPerTravelOrder: 1,
        },
      },
    );

    expect(preview.status).toBe('blocked');
    expect(preview.reasons).toEqual([
      expect.stringMatching(
        /^jump-limit: Route requires \d+ jumps, above the 1-jump/,
      ),
    ]);
  });

  it('blocks current-system destinations with a zero-day same-date preview', () => {
    const campaign = makeCampaign();
    const preview = buildStarmapTravelPreview(
      campaign,
      'terra',
      campaignDayStores,
      {
        generatedAt: '3025-01-01T12:00:00.000Z',
      },
    );

    expect(preview.status).toBe('blocked');
    expect(preview.jumpCount).toBe(0);
    expect(preview.elapsedDays).toBe(0);
    expect(preview.departureDate).toBe('3025-01-01T00:00:00.000Z');
    expect(preview.arrivalDate).toBe(preview.departureDate);
    expect(preview.travelFees.isZero()).toBe(true);
    expect(preview.dailyCosts.isZero()).toBe(true);
    expect(preview.reasons).toEqual([
      'destination-current-system: Terra is already the campaign location.',
    ]);
  });

  it('builds starmap lenses for range, contracts, market quality, and risk', () => {
    const contract = createContract({
      id: 'contract-luthien',
      name: 'Luthien Relief',
      employerId: 'Davion',
      targetId: 'Kurita',
      systemId: 'luthien',
      status: MissionStatus.ACTIVE,
      endDate: '3025-01-15',
    });
    const campaign = {
      ...makeCampaign(),
      // Own space is low risk to a House command only.
      campaignType: CampaignType.HOUSE_COMMAND,
      missions: new Map([[contract.id, contract]]),
    };

    expect(buildStarmapSystemLens(campaign, 'terra')).toMatchObject({
      systemName: 'Terra',
      jumpsRequired: 0,
      riskLevel: 'low',
    });
    expect(buildStarmapSystemLens(campaign, 'luthien')).toMatchObject({
      jumpsRequired: 14,
      contractCount: 1,
      nearestDeadlineDate: '3025-01-15',
      riskLevel: 'high',
      marketQuality: 'industrial',
    });
    expect(buildStarmapSystemLens(campaign, 'new-avalon')).toMatchObject({
      faction: 'Federated Suns',
      riskLevel: 'low',
    });
  });
});
