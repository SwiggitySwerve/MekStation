/**
 * Contract Market - Generates random contracts for campaign system
 *
 * Provides contract generation with random type, employer, target, system,
 * and pay. Contracts can be accepted and added to a campaign.
 *
 * Based on MekHQ AbstractContractMarket.java, simplified for MVP.
 *
 * The static lookup tables and tuning constants live in
 * ./contracts/contractMarketConstants, the seeded-randomness primitives in
 * ./contracts/contractRandomHelpers, and the per-attribute random selectors in
 * ./contracts/contractSelection.
 *
 * @module lib/campaign/contractMarket
 */

import type {
  CampaignArtifactUseConsult,
  InvalidatedCampaignArtifactRefusal,
} from '@/lib/interventions/GmCampaignArtifactUseGuard';
import type { ICampaign } from '@/types/campaign/Campaign';
import type { IContract } from '@/types/campaign/Mission';

import { isContractInert } from '@/types/campaign/ContractLifecycleRules';
import {
  type AtBContractType,
  CONTRACT_TYPE_DEFINITIONS,
} from '@/types/campaign/contracts/contractTypes';
import { MissionStatus } from '@/types/campaign/enums/MissionStatus';
import { Money } from '@/types/campaign/Money';

import {
  type IContractCrew,
  monthlyContractBase,
} from './contracts/contractBase';
import {
  calculateContractLength,
  contractLengthToDays,
} from './contracts/contractLength';
import { contractSystem } from './contracts/contractLocation';
import {
  ATB_BASE_PAY_PER_MONTH_BY_TYPE,
  ATB_MIN_CONTRACT_BASE_PAY,
} from './contracts/contractMarketConstants';
import { buildContractRecord } from './contracts/contractPayment';
import { withContractPayOptions } from './contracts/contractPayOptions';
import {
  defaultRandom,
  type RandomFn,
} from './contracts/contractRandomHelpers';
import {
  generateContractId,
  generateContractName,
  selectAtBContractType,
} from './contracts/contractSelection';
import { contractEmployer, contractTarget } from './contracts/contractSides';
import {
  contractFieldsFromTerms,
  rollContractTerms,
} from './contracts/contractTerms';
import {
  contractEnemyEquipment,
  contractEnemySkill,
} from './contracts/enemySkill';
import { hasRealJourneys } from './contracts/journeyOption';
import { fullJourneyPay, withJourneyPay } from './contracts/journeyPay';
import {
  getContractNegotiationModifier,
  getContractPayMultiplier,
} from './markets/marketStandingIntegration';
import { missionTransitionRefusal } from './missionStatusMachine';

// Core Functions

export function calculateAtBBasePayment(
  contractType: AtBContractType,
  durationDays: number,
): Money {
  const monthlyRate = ATB_BASE_PAY_PER_MONTH_BY_TYPE[contractType];
  const durationMultiplier = Math.max(1, durationDays / 30);
  const amount = Math.max(
    ATB_MIN_CONTRACT_BASE_PAY,
    Math.round(monthlyRate * durationMultiplier),
  );
  return new Money(amount);
}

/**
 * Generate AtB contracts with 19 contract types, variable lengths, and negotiated clauses.
 *
 * Needs the star map (loadStarMap).
 *
 * @param campaign - Campaign to generate contracts for
 * @param count - Number of contracts to generate (default 5)
 * @param negotiatorSkill - Negotiation skill modifier (default 0)
 * @param factionStandingMod - Added to every offer's clause rolls (default 0),
 * on top of what each employer's own standing adds
 * @param random - Random function for testability
 * @param crew - The paid people, for a campaign whose pay rests on them
 * @returns Array of generated contracts with AtB types and clauses
 */
export function generateAtBContracts(
  campaign: ICampaign,
  count: number = 5,
  negotiatorSkill: number = 0,
  factionStandingMod: number = 0,
  random: RandomFn = defaultRandom,
  idForOffer: (index: number) => string = generateContractId,
  crew?: IContractCrew,
): IContract[] {
  const contracts: IContract[] = [];
  // Undefined keeps the monthly rate of the kind of work.
  const monthly = monthlyContractBase(campaign, crew);

  for (let i = 0; i < count; i++) {
    const atbType = selectAtBContractType(random);
    const typeDef = CONTRACT_TYPE_DEFINITIONS[atbType];
    const employer = contractEmployer(campaign, random());
    const target = contractTarget(
      campaign,
      { employer, type: atbType },
      random(),
    );
    const system = contractSystem(
      campaign,
      { employer, target, type: atbType },
      random(),
    );

    // Variable contract length
    const lengthMonths = calculateContractLength(
      atbType,
      random,
      campaign.options.variableContractLength,
    );
    const durationDays = contractLengthToDays(lengthMonths);

    const basePayment = (
      monthly === undefined
        ? calculateAtBBasePayment(atbType, durationDays)
        : new Money(Math.round((monthly * durationDays) / 30))
    ).multiply(getContractPayMultiplier(campaign, employer));
    const rolled = rollContractTerms(
      atbType,
      basePayment,
      negotiatorSkill +
        factionStandingMod +
        getContractNegotiationModifier(campaign, employer),
      random,
      campaign.options.useNonNegotiableTerms,
    );
    const terms = contractFieldsFromTerms(
      withContractPayOptions(campaign.options, rolled),
    );

    const contract = buildContractRecord({
      id: idForOffer(i),
      name: generateContractName(typeDef.name, employer),
      system,
      employer,
      target,
      paymentTerms: terms.paymentTerms,
      startDate: campaign.currentDate,
      durationDays,
    });

    const rated = {
      employer,
      target,
      system,
      type: atbType,
      hpgStations: campaign.options.hpgStations,
    };
    // Add AtB-specific fields
    const atbContract: IContract = {
      ...contract,
      ...terms,
      atbContractType: atbType,
      enemySkill: contractEnemySkill(campaign.currentDate, rated),
      enemyEquipment: contractEnemyEquipment(campaign.currentDate, rated),
    };

    contracts.push(
      hasRealJourneys(campaign.options)
        ? {
            ...atbContract,
            terms: {
              ...terms.terms,
              journeyPay: fullJourneyPay(campaign, atbContract),
            },
          }
        : atbContract,
    );
  }

  return contracts;
}

/**
 * Accept a contract and add it to the campaign.
 *
 * Sets the contract status to ACTIVE and adds it to the campaign's
 * missions Map, and books the employer's money for the journey, if the offer
 * has any. Returns a new campaign instance (immutable update).
 *
 * @param campaign - Campaign to add contract to
 * @param contract - Contract to accept
 * @returns Updated campaign with contract added
 * @throws Error if contract already exists in campaign
 *
 * @example
 * const contracts = generateAtBContracts(campaign);
 * const updatedCampaign = acceptContract(campaign, contracts[0]);
 */
export function acceptContract(
  campaign: ICampaign,
  contract: IContract,
  consultArtifactUse: CampaignArtifactUseConsult,
): ICampaign | InvalidatedCampaignArtifactRefusal;
export function acceptContract(
  campaign: ICampaign,
  contract: IContract,
): ICampaign;
export function acceptContract(
  campaign: ICampaign,
  contract: IContract,
  consultArtifactUse?: CampaignArtifactUseConsult,
): ICampaign | InvalidatedCampaignArtifactRefusal {
  // A correction that sealed this contractId must refuse re-entry before
  // the missions map grows. The duplicate throw below is unchanged.
  const refused = consultArtifactUse?.({
    artifactKind: 'contract',
    artifactId: contract.id,
  });
  if (refused) return refused;
  if (campaign.missions.has(contract.id)) {
    throw new Error(`Contract ${contract.id} already exists in campaign`);
  }
  // An offer this build cannot process must not be signed into the campaign
  // (S1b): it would be terminalized and paid by the legacy rules.
  if (isContractInert(contract)) {
    throw new Error(
      `Contract ${contract.id} is inert: it needs a newer version of MekStation`,
    );
  }

  // The durable accept command writes this same object without an
  // `updatedAt` stamp, so only the verdict comes from the guard.
  const refusal = missionTransitionRefusal(
    contract.status,
    MissionStatus.ACTIVE,
  );
  if (refusal !== null) {
    throw new Error(
      `Contract ${contract.id} cannot be accepted from status ${contract.status} (${refusal})`,
    );
  }

  const updatedContract: IContract = {
    ...contract,
    status: MissionStatus.ACTIVE,
  };

  const updatedMissions = new Map(campaign.missions);
  updatedMissions.set(updatedContract.id, updatedContract);

  return {
    ...campaign,
    missions: updatedMissions,
    finances: withJourneyPay(campaign, updatedContract),
  };
}
