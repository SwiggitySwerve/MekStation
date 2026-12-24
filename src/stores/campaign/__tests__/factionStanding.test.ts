/**
 * Faction standing through the real store: a contract ends by its date or by a
 * battle, standing moves once, survives a reload and changes later offers.
 */
import type { ICampaignWithCommand } from '@/types/campaign/CampaignCommandExtensions';
import type { IContract } from '@/types/campaign/Mission';

import { generateAtBContracts } from '@/lib/campaign/contractMarket';
import { applyContractStanding } from '@/lib/campaign/factionStanding/contractStanding';
import { applyPreset } from '@/lib/campaign/presetService';
import { registerBuiltinProcessors } from '@/lib/campaign/processors';
import { contractProcessor } from '@/lib/campaign/processors/contractProcessor';
import { createDailyRandom } from '@/lib/campaign/utils/campaignRng';
import { CampaignPreset } from '@/types/campaign/CampaignPreset';
import { CampaignType } from '@/types/campaign/CampaignType';
import { CONTRACT_TERMS } from '@/types/campaign/contracts/contractTerms';
import { MissionStatus } from '@/types/campaign/enums';
import { createContract } from '@/types/campaign/Mission';
import { Money } from '@/types/campaign/Money';
import { createPaymentTerms } from '@/types/campaign/PaymentTerms';
import {
  COMBAT_OUTCOME_VERSION,
  CombatEndReason,
} from '@/types/combat/CombatOutcome';
import { GameSide } from '@/types/gameplay/GameSessionInterfaces';

import { acceptContractOffer } from '../campaignCommandActions';
import { campaignDayStores } from '../campaignDayStores';
import { useCampaignPersistenceStore } from '../useCampaignPersistenceStore';
import { useCampaignRosterStore } from '../useCampaignRosterStore';
import {
  resetCampaignStore,
  useCampaignStore as campaignStore,
} from '../useCampaignStore';

const CONTRACT = 'contract-1';
// A two-month contract: 1 + ln(1 + sqrt(2 / 6)) (FactionStandings.java:1321-1323).
const TWO_MONTHS = 1 + Math.log1p(Math.sqrt(2 / 6));
const state = () => campaignStore().getState();
const campaign = () => state().campaign!;
const contract = () => campaign().missions.get(CONTRACT) as IContract;
const regard = (faction: string) =>
  campaign().factionStandings[faction]?.regard;

function davionContract(status = MissionStatus.PENDING): IContract {
  return createContract({
    id: CONTRACT,
    name: 'Border Raid',
    employerId: 'Davion',
    targetId: 'Kurita',
    status,
    startDate: '3025-01-01T00:00:00.000Z',
    endDate: '3025-03-02T00:00:00.000Z',
    paymentTerms: createPaymentTerms({
      basePayment: new Money(1000),
      successPayment: new Money(1000),
      partialPayment: new Money(500),
      failurePayment: new Money(0),
    }),
  });
}

/** A new campaign on 1 January 3025 with one offer and no weekly battles. */
function start(trackFactionStanding = true): void {
  window.localStorage.clear();
  resetCampaignStore();
  useCampaignRosterStore.getState().reset();
  useCampaignPersistenceStore.getState().reset();
  state().createCampaign('Gray Dawn', 'mercenary', {
    ...applyPreset(CampaignPreset.STANDARD, CampaignType.MERCENARY),
    trackFactionStanding,
    useAtBScenarios: false,
    useTurnover: false,
  });
  state().switchCampaign({
    ...campaign(),
    rngSeed: 7,
    currentDate: new Date('3025-01-01T00:00:00.000Z'),
    contractMarket: { offers: [davionContract()], declinedOfferIds: [] },
  } as ICampaignWithCommand);
}

async function untilEnd(): Promise<void> {
  for (
    let day = 0;
    day < 70 && contract().status === MissionStatus.ACTIVE;
    day++
  )
    await state().advanceDay();
}

function offers() {
  return generateAtBContracts(
    campaign(),
    20,
    0,
    0,
    createDailyRandom(campaign(), campaign().currentDate, 'standing-test'),
    (index) => `offer-${index}`,
  );
}

beforeEach(() => {
  jest.useFakeTimers();
  registerBuiltinProcessors(campaignDayStores);
});
afterEach(() => {
  jest.useRealTimers();
  resetCampaignStore();
});

it('raises the employer and lowers the target once when a contract ends, also after a reload', async () => {
  start();
  expect(acceptContractOffer(CONTRACT)).toEqual({ applied: true });
  // Signing already costs the target's regard; the yearly step on 1 January
  // gives 0.375 of it back.
  expect(regard('Kurita')).toBeCloseTo(-1.875 * TWO_MONTHS, 5);
  await untilEnd();

  expect(contract().status).toBe(MissionStatus.SUCCESS);
  expect(regard('Davion')).toBeCloseTo(1.875 * TWO_MONTHS, 5);
  expect(regard('Kurita')).toBeCloseTo(0.375 - 2.8125 * TWO_MONTHS, 5);

  state().saveCampaign();
  resetCampaignStore();
  const reloaded = campaign();
  expect(reloaded.factionStandings.Davion.history).toMatchObject([
    { contractId: CONTRACT, reason: 'Contract success: Border Raid' },
  ]);
  expect(
    applyContractStanding(reloaded, contract(), reloaded.currentDate),
  ).toBe(reloaded);
});

it('counts a contract that a battle ends', () => {
  start();
  state().switchCampaign({
    ...campaign(),
    missions: new Map([[CONTRACT, davionContract(MissionStatus.ACTIVE)]]),
  });
  state().enqueueOutcome({
    version: COMBAT_OUTCOME_VERSION,
    matchId: 'match-1',
    contractId: CONTRACT,
    scenarioId: null,
    endReason: CombatEndReason.ObjectiveMet,
    capturedAt: '2026-01-01T00:00:00.000Z',
    report: {
      version: 1,
      matchId: 'match-1',
      winner: GameSide.Opponent,
      reason: 'objective',
      turnCount: 3,
      units: [],
      mvpUnitId: null,
      log: [],
    },
    unitDeltas: [],
  });
  state().retryOutcomeApplication('match-1');

  expect(contract().status).toBe(MissionStatus.FAILED);
  expect(regard('Davion')).toBeCloseTo(-1.875 * TWO_MONTHS, 5);
});

it('ends a contract without stages by its date and says so', () => {
  start();
  const ended = contractProcessor.process(
    {
      ...campaign(),
      currentDate: new Date('3025-03-02T00:00:00.000Z'),
      missions: new Map([[CONTRACT, davionContract(MissionStatus.ACTIVE)]]),
    },
    new Date('3025-03-02T00:00:00.000Z'),
  );

  expect(ended.campaign.factionStandings.Davion.history).toHaveLength(1);
  expect(ended.events.map((event) => event.description)).toEqual(
    expect.arrayContaining([
      'Standing with Davion rose to 2.7 (Neutral)',
      'Standing with Kurita fell to -1.4 (Neutral)',
    ]),
  );
});

it('records nothing with the option off', async () => {
  start(false);
  acceptContractOffer(CONTRACT);
  await untilEnd();
  expect(campaign().factionStandings).toEqual({});
});

it('pays and negotiates each offer by its own employer, with the same draws', () => {
  start();
  const neutral = offers();
  state().updateCampaign({
    factionStandings: applyContractStanding(
      campaign(),
      { ...davionContract(MissionStatus.SUCCESS), endDate: undefined },
      campaign().currentDate,
    ).factionStandings,
  });
  state().updateCampaign({
    factionStandings: {
      ...campaign().factionStandings,
      Davion: {
        ...campaign().factionStandings.Davion,
        regard: 55,
      },
    },
  });
  const friendly = offers();

  expect(friendly.map((o) => [o.employerId, o.targetId, o.systemId])).toEqual(
    neutral.map((o) => [o.employerId, o.targetId, o.systemId]),
  );
  expect(neutral.some((o) => o.employerId === 'Davion')).toBe(true);
  friendly.forEach((offer, index) => {
    const before = neutral[index];
    if (offer.employerId !== 'Davion') {
      // Kurita stands below zero but still inside Neutral.
      expect(offer).toEqual(before);
      return;
    }
    expect(offer.paymentTerms.basePayment.amount).toBeCloseTo(
      before.paymentTerms.basePayment.amount * 1.2,
      2,
    );
    for (const term of CONTRACT_TERMS)
      expect(offer.terms!.agreed[term]).toBeGreaterThanOrEqual(
        before.terms!.agreed[term],
      );
  });
  expect(friendly).not.toEqual(neutral);
});

it('moves standing toward zero once a year, not every day', async () => {
  start();
  acceptContractOffer(CONTRACT);
  await untilEnd();
  const earned = regard('Davion')!;
  await state().advanceDay();
  expect(regard('Davion')).toBe(earned);

  state().updateCampaign({
    currentDate: new Date('3026-01-01T00:00:00.000Z'),
  });
  await state().advanceDay();
  await state().advanceDay();
  expect(regard('Davion')).toBeCloseTo(earned - 0.375, 5);
});
