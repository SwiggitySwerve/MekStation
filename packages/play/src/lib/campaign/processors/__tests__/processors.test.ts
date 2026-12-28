import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { IForce } from '@/types/campaign/Force';
import type { IInjury } from '@/types/campaign/Person';

import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';
import { MissionStatus, CampaignPersonnelRole } from '@/types/campaign/enums';
import { TransactionType } from '@/types/campaign/enums/TransactionType';
import { type IMission, createContract } from '@/types/campaign/Mission';
import { Money } from '@/types/campaign/Money';
import { createPaymentTerms } from '@/types/campaign/PaymentTerms';

import type { ICampaignWithBattleState } from '../planBattleOutcome';

import {
  campaignDayStores,
  useCampaignRosterStore,
  usePilotStore,
} from '../../__tests__/campaignDayStores.test-helpers';
import { DayPhase, getDayPipeline, _resetDayPipeline } from '../../dayPipeline';
import { contractProcessor } from '../contractProcessor';
import { createDailyCostsProcessor } from '../dailyCostsProcessor';
import { createHealingProcessor } from '../healingProcessor';
import { registerBuiltinProcessors, _resetBuiltinRegistration } from '../index';
import { closureLoans } from './postBattleFixtures.test-helpers';
import {
  createTestCampaign,
  createTestForce,
} from './processorSuite.test-helpers';
import { makeRosterPilot } from './rosterPilot.test-helpers';

const healingProcessor = createHealingProcessor(campaignDayStores);
const dailyCostsProcessor = createDailyCostsProcessor(campaignDayStores);

const makeRosterEntry = (
  id: string,
  overrides: Partial<ICampaignRosterEntry> = {},
): ICampaignRosterEntry =>
  makeRosterPilot(id, {
    hireDate: new Date('3025-01-01'),
    injuries: [],
    ...overrides,
  });

/** Resets both Zustand stores to empty state between tests. */
function clearStores(): void {
  useCampaignRosterStore.getState().reset();
  usePilotStore.setState({ pilots: [] });
}

describe('healingProcessor', () => {
  afterEach(() => clearStores());

  it('should return healing events for wounded personnel', () => {
    // Guarantee the 2d6 medicine roll always succeeds (TN = 7, roll = 12).
    const randomSpy = jest.spyOn(Math, 'random').mockReturnValue(0.99);

    const injury: IInjury = {
      id: 'inj-1',
      type: 'Broken Arm',
      location: 'Left Arm',
      severity: 2,
      daysToHeal: 1,
      permanent: false,
      acquired: new Date('3025-01-01'),
    };

    // Populate roster store so healingProcessor sees the Wounded entry.
    useCampaignRosterStore.setState({
      campaignId: 'campaign-001',
      units: [],
      pilots: [
        makeRosterEntry('p1', {
          pilotName: 'Jane',
          status: CampaignPilotStatus.Wounded,
          injuries: [injury],
          recoveryTime: 0,
        }),
        makeRosterEntry('doc-1', {
          pilotName: 'Doc',
          primaryRole: CampaignPersonnelRole.DOCTOR,
        }),
      ],
      missions: [],
      activeMissionId: null,
      missionCount: 0,
    });

    const campaign = createTestCampaign({});
    const result = healingProcessor.process(campaign, campaign.currentDate);

    randomSpy.mockRestore();

    expect(result.events).toHaveLength(1);
    expect(result.events[0].type).toBe('healing');
    expect(
      useCampaignRosterStore.getState().pilots.find((p) => p.pilotId === 'p1')!
        .status,
    ).toBe(CampaignPilotStatus.Active);
  });

  it('should return empty events when no healing occurs', () => {
    const campaign = createTestCampaign();
    const result = healingProcessor.process(campaign, campaign.currentDate);

    expect(result.events).toHaveLength(0);
  });
});

/** A contract already won, paying 400 base and 600 on success. */
const fulfilledContract = (id: string, name: string) =>
  createContract({
    id,
    name,
    employerId: 'davion',
    targetId: 'liao',
    status: MissionStatus.SUCCESS,
    paymentTerms: createPaymentTerms({
      basePayment: new Money(400),
      successPayment: new Money(600),
    }),
  });

describe('contractProcessor', () => {
  it('should return events for expired contracts', () => {
    const missions = new Map<string, IMission>();
    missions.set(
      'c1',
      createContract({
        id: 'c1',
        name: 'Garrison',
        employerId: 'davion',
        targetId: 'liao',
        status: MissionStatus.ACTIVE,
        endDate: '3025-01-01',
      }),
    );

    const campaign = createTestCampaign({ missions });
    const result = contractProcessor.process(campaign, campaign.currentDate);

    expect(result.events.map((event) => event.type)).toEqual([
      'contract_expired',
      'faction_standing_changed',
      'faction_standing_changed',
    ]);
    expect(result.campaign.missions.get('c1')!.status).toBe(
      MissionStatus.SUCCESS,
    );
  });

  it('drains an unposted legacy fulfillment exactly once', () => {
    const contract = fulfilledContract(
      'legacy-fulfilled-contract',
      'Legacy Fulfilled Contract',
    );
    const campaign: ICampaignWithBattleState = {
      ...createTestCampaign({
        missions: new Map([[contract.id, contract]]),
      }),
      pendingFulfilledContractIds: [contract.id],
      processedFulfilledContractIds: [],
    };

    const drained = contractProcessor.process(campaign, campaign.currentDate)
      .campaign as ICampaignWithBattleState;
    const afterRetry = contractProcessor.process(
      drained,
      drained.currentDate,
    ).campaign;
    const payoutTransactions = afterRetry.finances.transactions.filter(
      (transaction) =>
        transaction.type === TransactionType.Income &&
        transaction.id.startsWith(`tx-contract-close-${contract.id}-`),
    );

    expect(drained.finances.balance.amount).toBe(1001000);
    expect(drained.pendingFulfilledContractIds).toEqual([]);
    expect(drained.processedFulfilledContractIds).toContain(contract.id);
    expect(payoutTransactions).toHaveLength(1);
    expect(afterRetry.finances.balance.amount).toBe(
      drained.finances.balance.amount,
    );
  });

  it('preserves the loan ledger while draining an unposted legacy fulfillment', () => {
    const loans = closureLoans('loan-drain-closure');
    const contract = fulfilledContract(
      'legacy-fulfilled-contract-preserve-loans',
      'Legacy Fulfilled Contract Preserves Loans',
    );
    const campaign: ICampaignWithBattleState = {
      ...createTestCampaign({
        missions: new Map([[contract.id, contract]]),
        finances: { transactions: [], balance: new Money(1000000), loans },
      }),
      pendingFulfilledContractIds: [contract.id],
      processedFulfilledContractIds: [],
    };
    const drained = contractProcessor.process(
      campaign,
      campaign.currentDate,
    ).campaign;
    const paymentTransactions = drained.finances.transactions.filter(
      (transaction) =>
        transaction.type === TransactionType.Income &&
        transaction.id.startsWith(`tx-contract-close-${contract.id}-`),
    );

    expect(drained.finances.balance.amount).toBe(1001000);
    expect(paymentTransactions).toHaveLength(1);
    expect(drained.finances.loans).toEqual(loans);
  });
});

describe('dailyCostsProcessor', () => {
  afterEach(() => clearStores());

  it('should return cost events when there are costs', () => {
    // "cost events" test relies on unit maintenance from forces (not personnel
    // salary), so store setup is not required here — unit cost path reads
    // campaign.forces, not the roster store.

    const forces = new Map<string, IForce>();
    forces.set('force-root', createTestForce('force-root', ['unit-1']));

    const campaign = createTestCampaign({ forces });
    const result = dailyCostsProcessor.process(campaign, campaign.currentDate);

    expect(result.events).toHaveLength(1);
    expect(result.events[0].type).toBe('daily_costs');
    expect(result.events[0].severity).toBe('info');
  });

  it('should return warning severity when balance goes negative', () => {
    // Populate roster store so personnel salary is counted and drives
    // balance negative (store is the read-side since PR3 migration).
    useCampaignRosterStore.setState({
      campaignId: 'campaign-001',
      units: [],
      pilots: [makeRosterEntry('p1')],
      missions: [],
      activeMissionId: null,
      missionCount: 0,
    });

    const campaign = createTestCampaign({
      finances: { transactions: [], balance: new Money(0) },
    });
    const result = dailyCostsProcessor.process(campaign, campaign.currentDate);

    expect(result.events[0].severity).toBe('warning');
  });

  it('should return empty events when no costs', () => {
    const campaign = createTestCampaign();
    const result = dailyCostsProcessor.process(campaign, campaign.currentDate);

    expect(result.events).toHaveLength(0);
  });
});

describe('registerBuiltinProcessors', () => {
  afterEach(() => {
    _resetDayPipeline();
    _resetBuiltinRegistration();
  });

  it('should register all builtin processors', () => {
    registerBuiltinProcessors(campaignDayStores);
    const processors = getDayPipeline().getProcessors();

    // Listed in full: finished processors were once never registered.
    expect(processors.map((p) => p.id).sort()).toEqual(
      [
        'healing',
        'fatigue',
        'auto-awards',
        'turnover',
        'unit-market',
        'personnel-market',
        'contract-market',
        'post-battle',
        'salvage',
        'contracts',
        'contract-morale',
        'contract-events',
        'repair-queue-builder',
        'maintenance',
        'repair-progress',
        'dailyCosts',
        'financial',
        'financialYear',
        'restock',
        'acquisition',
        'random-events',
        'vocational-training',
        'scenario-generation',
        'faction-standing',
        'scenario-encounter-bridge',
        'inventory-projection',
        'lapsed-commanders',
        'refit',
        'morale',
        'aging',
        'profit-shares',
        'service',
      ].sort(),
    );
  });

  it('should be idempotent (calling twice registers once)', () => {
    registerBuiltinProcessors(campaignDayStores);
    registerBuiltinProcessors(campaignDayStores);

    const processors = getDayPipeline().getProcessors();
    expect(processors).toHaveLength(32);
  });

  it('should register processors in correct phase order', () => {
    registerBuiltinProcessors(campaignDayStores);
    const processors = getDayPipeline().getProcessors();

    // Salvage and repair run before contracts, so contracts see their state.
    expect(processors[0].phase).toBe(DayPhase.PERSONNEL);
    expect(processors[1].phase).toBe(DayPhase.PERSONNEL);
    expect(processors[2].phase).toBe(DayPhase.PERSONNEL);
    expect(processors[3].phase).toBe(DayPhase.PERSONNEL);
    expect(processors[4].phase).toBe(DayPhase.PERSONNEL);
    expect(processors[5].phase).toBe(DayPhase.MARKETS);
    expect(processors[6].phase).toBe(DayPhase.MARKETS);
    expect(processors[7].phase).toBe(DayPhase.MARKETS);
    expect(processors[8].phase).toBe(DayPhase.MISSIONS - 50);
    expect(processors[9].phase).toBe(DayPhase.MISSIONS - 25);
    expect(processors[10].phase).toBe(DayPhase.MISSIONS - 10);
    expect(processors[11].phase).toBe(DayPhase.MISSIONS);
    expect(processors[12].phase).toBe(DayPhase.MISSIONS + 10);
    expect(processors[13].id).toBe('contract-events');
    // Maintenance takes its hours before repairs use the rest.
    expect(processors[14].id).toBe('maintenance');
    expect(processors[15].id).toBe('repair-progress');
    expect(processors[16].phase).toBe(DayPhase.UNITS);
    expect(processors[17].id).toBe('service');
    expect(processors[18].phase).toBe(DayPhase.FINANCES);
    expect(processors[19].id).toBe('financialYear');
    expect(processors[20].phase).toBe(DayPhase.FINANCES);
    expect(processors[21].phase).toBe(DayPhase.FINANCES);
    expect(processors[22].phase).toBe(DayPhase.EVENTS);
    expect(processors[23].phase).toBe(DayPhase.EVENTS);
    expect(processors[24].phase).toBe(DayPhase.EVENTS);
    expect(processors[25].phase).toBe(DayPhase.EVENTS);
    expect(processors[26].phase).toBe(DayPhase.EVENTS);
    expect(processors[27].phase).toBe(DayPhase.EVENTS);
    expect(processors[28].phase).toBe(DayPhase.EVENTS);
    expect(processors[29].phase).toBe(DayPhase.EVENTS + 10);
    expect(processors[30].phase).toBe(DayPhase.CLEANUP);
  });
});
