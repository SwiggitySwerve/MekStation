import { deserialize, serialize } from 'node:v8';

/**
 * The review page's preview of a battle's salvage and repair work, held
 * against what applying the battle and advancing the day really give.
 */
import type { IRepairTicket } from '@/types/campaign/RepairTicket';

import { MissionStatus } from '@/types/campaign/enums/MissionStatus';
import { createContract } from '@/types/campaign/Mission';
import {
  PilotFinalStatus,
  UnitFinalStatus,
} from '@/types/combat/CombatOutcome';
import { GameSide } from '@/types/gameplay/GameSessionInterfaces';
import { logger } from '@/utils/logger';

import type { IPlanBattleOutcomeInput } from '../planBattleOutcome';

import {
  campaignDayStores,
  useCampaignRosterStore,
  usePilotStore,
} from '../../__tests__/campaignDayStores.test-helpers';
import { DayPipelineRegistry } from '../../dayPipeline';
import { salvageReport } from '../../salvage/storedSalvage';
import { applyPostBattle } from '../postBattleProcessor';
import { previewBattleSettlement } from '../previewBattleSettlement';
import { builtinProcessors } from '../processorRegistration';
import { repairQueueBuilderProcessor } from '../repairQueueBuilderProcessor';
import { salvageProcessor } from '../salvageProcessor';
import {
  campaignFixture,
  NOW_ISO,
  outcomeFixture,
  rosterEntry,
  unitDelta,
  vaultPilot,
} from './planBattleOutcome.scenarios';

const MATCH = 'match-preview';

/** A contract battle: the player's unit is damaged and one enemy is wrecked. */
function battle(): IPlanBattleOutcomeInput {
  const contract = createContract({
    id: 'contract-1',
    name: 'Contract contract-1',
    employerId: 'davion',
    targetId: 'liao',
    status: MissionStatus.ACTIVE,
    salvageRights: 'Integrated',
    paymentTerms: {
      ...createContract({
        id: 'terms',
        name: 'terms',
        employerId: 'davion',
        targetId: 'liao',
      }).paymentTerms,
      salvagePercent: 60,
    },
  });
  return {
    campaign: campaignFixture({
      missions: new Map([[contract.id, contract]]),
      unitMaxStates: {
        'unit-A': {
          unitId: 'unit-A',
          maxArmorPerLocation: { CT: 30, LT: 20, RT: 20 },
          maxStructurePerLocation: { CT: 16, LT: 12, RT: 12 },
          maxAmmoPerBin: { 'srm6-1': 15 },
        },
      },
    }),
    outcome: outcomeFixture({
      matchId: MATCH,
      contractId: contract.id,
      opponentNewPrices: { 'enemy-design': { cBills: 3_000_000 } },
      unitDeltas: [
        unitDelta('unit-A', {
          pilotRef: 'pilot-1',
          destroyedComponents: ['Medium Laser'],
        }),
        unitDelta('enemy-1', {
          side: GameSide.Opponent,
          unitRef: 'enemy-design',
          destroyed: true,
          finalStatus: UnitFinalStatus.Destroyed,
          destroyedComponents: ['SRM 6'],
          pilotState: {
            conscious: false,
            wounds: 6,
            killed: true,
            finalStatus: PilotFinalStatus.KIA,
          },
        }),
      ],
    }),
    roster: [rosterEntry('pilot-1')],
    pilots: [vaultPilot('pilot-1')],
    nowIso: NOW_ISO,
    writesVault: true,
  };
}

/** What a day's shift does not change about a ticket. */
const work = (tickets: readonly IRepairTicket[] = []) =>
  tickets
    .filter((ticket) => ticket.matchId === MATCH)
    .map(({ ticketId, kind, location, expectedHours, partsRequired }) => ({
      ticketId,
      kind,
      location,
      expectedHours,
      parts: partsRequired.map(({ partId, quantity }) => ({
        partId,
        quantity,
      })),
    }));

function seedStores({ roster, pilots }: IPlanBattleOutcomeInput): void {
  useCampaignRosterStore.setState({
    campaignId: 'camp-1',
    units: [],
    pilots: [...roster],
    missions: [],
    activeMissionId: null,
    missionCount: 0,
  });
  usePilotStore.setState({ pilots: [...pilots], vaultLoaded: true });
}

beforeEach(() => {
  jest.spyOn(logger, 'warn').mockImplementation(() => {});
  jest.spyOn(logger, 'error').mockImplementation(() => {});
});
afterEach(() => jest.restoreAllMocks());

describe('previewBattleSettlement', () => {
  it('gives the report and tickets that apply, salvage and repair give, and changes nothing', () => {
    const input = battle();
    // jsdom has no structuredClone; v8 serialization keeps Maps and Dates.
    const before: unknown = deserialize(serialize(input));
    const preview = previewBattleSettlement(input);
    expect(input).toEqual(before);

    seedStores(input);
    const day = input.campaign.currentDate;
    const applied = applyPostBattle(
      input.outcome,
      input.campaign,
      campaignDayStores,
    ).campaign;
    const real = repairQueueBuilderProcessor.process(
      salvageProcessor.process(applied, day).campaign,
      day,
    ).campaign;

    expect(preview?.salvageReport?.candidates.length).toBeGreaterThan(0);
    expect(preview?.repairTickets.length).toBeGreaterThan(0);
    expect(preview?.salvageReport).toEqual(salvageReport(real, MATCH));
    expect(preview?.repairTickets).toEqual(
      real.repairQueue?.filter((ticket) => ticket.matchId === MATCH),
    );
    // Applied and not yet advanced: the same figures.
    expect(previewBattleSettlement({ ...input, campaign: applied })).toEqual(
      preview,
    );
  });

  it('matches a whole campaign day, apart from the work its shift does', () => {
    const input = battle();
    const preview = previewBattleSettlement(input);

    seedStores(input);
    const pipeline = new DayPipelineRegistry();
    builtinProcessors(campaignDayStores).forEach(pipeline.register);
    const day = pipeline.processDay({
      ...input.campaign,
      pendingBattleOutcomes: [input.outcome],
    } as IPlanBattleOutcomeInput['campaign']);

    expect('failure' in day).toBe(false);
    expect(preview?.salvageReport).toEqual(salvageReport(day.campaign, MATCH));
    expect(work(preview?.repairTickets)).toEqual(
      work(day.campaign.repairQueue),
    );
  });

  it('counts what the other waiting battles do to the same unit', () => {
    const input = battle();
    const other = (matchId: string, CT: number) =>
      outcomeFixture({
        matchId,
        unitDeltas: [
          unitDelta('unit-A', {
            pilotRef: 'pilot-1',
            armorRemaining: { CT, LT: 18, RT: 20 },
            internalsRemaining: { CT: 16, LT: 12, RT: 12 },
          }),
        ],
      });
    const waiting = {
      ...input,
      campaign: {
        ...input.campaign,
        pendingBattleOutcomes: [
          other('match-before', 25),
          input.outcome,
          other('match-after', 22),
        ],
      },
    };
    const before: unknown = deserialize(serialize(waiting));
    const preview = previewBattleSettlement(waiting);
    expect(waiting).toEqual(before);
    expect(preview?.repairTickets).not.toEqual(
      previewBattleSettlement(input)?.repairTickets,
    );

    // Apply on the page, then the day with the battles that still wait.
    seedStores(input);
    const applied = applyPostBattle(
      input.outcome,
      waiting.campaign,
      campaignDayStores,
    ).campaign;
    const pipeline = new DayPipelineRegistry();
    builtinProcessors(campaignDayStores).forEach(pipeline.register);
    const day = pipeline.processDay(applied);

    expect('failure' in day).toBe(false);
    expect(work(preview?.repairTickets).length).toBeGreaterThan(0);
    expect(work(preview?.repairTickets)).toEqual(
      work(day.campaign.repairQueue),
    );
    expect(preview?.salvageReport).toEqual(salvageReport(day.campaign, MATCH));
    // Applied and not yet advanced: the same figures.
    expect(previewBattleSettlement({ ...input, campaign: applied })).toEqual(
      preview,
    );
  });

  it('leaves out a waiting battle that cannot be worked out', () => {
    const input = battle();
    const broken = outcomeFixture({
      matchId: 'broken',
      unitDeltas: [unitDelta('unit-A', { pilotState: null as never })],
    });
    const preview = previewBattleSettlement({
      ...input,
      campaign: {
        ...input.campaign,
        pendingBattleOutcomes: [broken, input.outcome],
      },
    });
    expect(logger.warn).toHaveBeenCalled();
    expect(preview).toEqual(previewBattleSettlement(input));
  });

  it('gives no preview when the battle cannot be worked out', () => {
    const input = battle();
    expect(
      previewBattleSettlement({
        ...input,
        outcome: { ...input.outcome, unitDeltas: null } as never,
      }),
    ).toBeNull();
  });
});
