/**
 * Negotiated contract clauses, through the real store: a market offer is
 * signed, saved, reloaded and fought, and the salvage share the player reads
 * is the one the battle pays out.
 */
import type { ICampaignWithCommand } from '@/types/campaign/CampaignCommandExtensions';
import type { IContract } from '@/types/campaign/Mission';

import { generateAtBContracts } from '@/lib/campaign/contractMarket';
import {
  deserializeCampaignBody,
  serializeCampaign,
} from '@/lib/campaign/persistence/serializeCampaign';
import { applyPreset } from '@/lib/campaign/presetService';
import { registerBuiltinProcessors } from '@/lib/campaign/processors';
import { resolveSalvagePercent } from '@/lib/campaign/salvage/salvageEngine.allocation';
import { CampaignPreset } from '@/types/campaign/CampaignPreset';
import { CampaignType } from '@/types/campaign/CampaignType';
import { ContractClauseType } from '@/types/campaign/contracts/contractTypes';
import {
  COMBAT_OUTCOME_VERSION,
  CombatEndReason,
  PilotFinalStatus,
  UnitFinalStatus,
  type ICombatOutcome,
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
const MATCH = 'match-1';
const state = () => campaignStore().getState();
const contract = () => state().campaign!.missions.get(CONTRACT) as IContract;

/**
 * A new campaign signs one offer from the real market generator. A constant
 * die of 0.99 rolls every clause to level 3; 0 rolls every clause to level 0.
 */
function sign(die: number): IContract {
  window.localStorage.clear();
  resetCampaignStore();
  useCampaignRosterStore.getState().reset();
  useCampaignPersistenceStore.getState().reset();
  state().createCampaign(
    'Gray Dawn',
    'mercenary',
    applyPreset(CampaignPreset.STANDARD, CampaignType.MERCENARY),
  );
  const campaign = state().campaign!;
  const [offer] = generateAtBContracts(
    campaign,
    1,
    0,
    0,
    () => die,
    () => CONTRACT,
  );
  state().switchCampaign({
    ...campaign,
    contractMarket: { offers: [offer], declinedOfferIds: [] },
  } as ICampaignWithCommand);
  expect(acceptContractOffer(CONTRACT)).toEqual({ applied: true });
  return offer;
}

/** A won battle that crippled five enemy units, applied and salvaged. */
function winAndSalvage(): void {
  const outcome: ICombatOutcome = {
    version: COMBAT_OUTCOME_VERSION,
    matchId: MATCH,
    contractId: CONTRACT,
    scenarioId: 'scenario-1',
    endReason: CombatEndReason.Destruction,
    capturedAt: '2026-01-01T00:00:00.000Z',
    report: {
      version: 1,
      matchId: MATCH,
      winner: GameSide.Player,
      reason: 'destruction',
      turnCount: 3,
      units: [],
      mvpUnitId: null,
      log: [],
    },
    unitDeltas: [1, 2, 3, 4, 5].map((n) => ({
      unitId: `enemy-${n}`,
      side: GameSide.Opponent,
      destroyed: false,
      finalStatus: UnitFinalStatus.Crippled,
      armorRemaining: {},
      internalsRemaining: {},
      destroyedLocations: ['LL'],
      destroyedComponents: [],
      heatEnd: 0,
      ammoRemaining: {},
      pilotState: {
        conscious: false,
        wounds: 2,
        killed: false,
        finalStatus: PilotFinalStatus.Unconscious,
      },
    })),
  };
  state().enqueueOutcome(outcome);
  state().retryOutcomeApplication(MATCH);
  state().advanceDay();
}

/** What the player and the employer took from the battle. */
function split(): { player: number; total: number } {
  const allocation = (
    state().campaign as unknown as {
      salvageAllocations: Record<
        string,
        {
          mercenaryAward: { candidates: unknown[] };
          pool: { candidates: unknown[] };
        }
      >;
    }
  ).salvageAllocations[MATCH];
  return {
    player: allocation.mercenaryAward.candidates.length,
    total: allocation.pool.candidates.length,
  };
}

beforeEach(() => {
  jest.useFakeTimers();
  registerBuiltinProcessors(campaignDayStores);
});
afterEach(() => {
  jest.useRealTimers();
  resetCampaignStore();
});

it('pays the player the salvage share the signed offer showed', () => {
  const offer = sign(0.99);
  expect(offer.paymentTerms.salvagePercent).toBe(60);
  expect(offer).toMatchObject({
    salvagePercent: 60,
    salvageRights: 'Integrated',
    commandRights: 'Independent',
  });
  expect(offer.clauses).toContainEqual({
    type: ContractClauseType.SALVAGE,
    level: 3,
  });

  state().saveCampaign();
  resetCampaignStore();
  expect(contract()).toMatchObject({
    clauses: offer.clauses,
    salvagePercent: 60,
    salvageRights: 'Integrated',
    commandRights: 'Independent',
  });
  expect(resolveSalvagePercent(contract())).toBe(60);
  // The server stores and reloads this body.
  const stored = deserializeCampaignBody(
    JSON.parse(JSON.stringify(serializeCampaign(state().campaign!))),
  );
  expect(stored.missions.get(CONTRACT)).toMatchObject({
    clauses: offer.clauses,
    salvagePercent: 60,
    salvageRights: 'Integrated',
    commandRights: 'Independent',
  });

  winAndSalvage();
  expect(split()).toEqual({ player: 3, total: 5 });
});

it('gives no salvage and shows none when the employer keeps it all', () => {
  const offer = sign(0);
  expect(offer.paymentTerms.salvagePercent).toBe(0);
  expect(offer).toMatchObject({
    salvagePercent: 0,
    salvageRights: 'None',
    commandRights: 'Integrated',
  });

  winAndSalvage();
  expect(split()).toEqual({ player: 0, total: 5 });
});
