/**
 * Contract Market - Generates random contracts for campaign system
 *
 * Provides contract generation with random type, employer, target, system,
 * and payment calculation based on force BV. Contracts can be accepted
 * and added to a campaign.
 *
 * Based on MekHQ AbstractContractMarket.java, simplified for MVP.
 *
 * The static lookup tables and tuning constants live in
 * ./contracts/contractMarketConstants, the seeded-randomness primitives in
 * ./contracts/contractRandomHelpers, and the per-attribute random selectors in
 * ./contracts/contractSelection. They are re-exported here so the public API
 * of this module remains unchanged for all existing importers and tests.
 *
 * @module lib/campaign/contractMarket
 */

import type {
  CampaignArtifactUseConsult,
  InvalidatedCampaignArtifactRefusal,
} from '@/lib/interventions/GmCampaignArtifactUseGuard';
import type { ICampaign } from '@/types/campaign/Campaign';
import type { IContract } from '@/types/campaign/Mission';

import { isStarMapLoaded } from '@/lib/starmap/starMap';
import { isContractInert } from '@/types/campaign/ContractLifecycleRules';
import {
  type AtBContractType,
  CONTRACT_TYPE_DEFINITIONS,
} from '@/types/campaign/contracts/contractTypes';
import { MissionStatus } from '@/types/campaign/enums/MissionStatus';
import { getAllUnits } from '@/types/campaign/Force';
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
  CBILLS_PER_BV,
  employersOn,
  PLACEHOLDER_BV_PER_UNIT,
} from './contracts/contractMarketConstants';
import {
  buildContractRecord,
  buildOutcomePaymentTerms,
} from './contracts/contractPayment';
import { withContractPayOptions } from './contracts/contractPayOptions';
import {
  defaultRandom,
  type RandomFn,
} from './contracts/contractRandomHelpers';
import {
  generateContractId,
  generateContractName,
  generateRandomDuration,
  generateRandomSalvagePercent,
  randomContractType,
  randomTarget,
  selectAtBContractType,
  selectFollowupContractType,
} from './contracts/contractSelection';
import { contractEmployer, contractTarget } from './contracts/contractSides';
import {
  contractFieldsFromTerms,
  rollContractTerms,
} from './contracts/contractTerms';
import {
  getContractNegotiationModifier,
  getContractPayMultiplier,
} from './markets/marketStandingIntegration';
import { missionTransitionRefusal } from './missionStatusMachine';

// =============================================================================
// Re-exports - preserve the historical public API of this module
// =============================================================================

export {
  CBILLS_PER_BV,
  CONTRACT_GROUP_WEIGHTS,
  CONTRACT_TYPES,
  DURATION_MAX_DAYS,
  DURATION_MIN_DAYS,
  EMPLOYER_FACTIONS,
  PAYMENT_MULTIPLIERS,
  PLACEHOLDER_BV_PER_UNIT,
  SALVAGE_MAX_PERCENT,
  SALVAGE_MIN_PERCENT,
} from './contracts/contractMarketConstants';
export type { RandomFn } from './contracts/contractRandomHelpers';
export {
  generateContractName,
  generateRandomDuration,
  generateRandomSalvagePercent,
  randomContractType,
  randomTarget,
  selectAtBContractType,
} from './contracts/contractSelection';

// =============================================================================
// Core Functions
// =============================================================================

/**
 * Calculate total BV of all units in campaign forces.
 *
 * Uses placeholder BV (1000 per unit) as a fallback.
 * Note: Full BV calculation requires access to unit data which is not available
 * in this context. For accurate BV, use ForceRepository.calculateStats() which
 * has database access to fetch unit data.
 *
 * @param campaign - Campaign to calculate BV for
 * @returns Total BV (placeholder: 1000 per unit)
 */
export function calculateForceBV(campaign: ICampaign): number {
  const rootForce = campaign.forces.get(campaign.rootForceId);
  if (!rootForce) {
    return 0;
  }

  const allUnitIds = getAllUnits(rootForce, campaign.forces);
  return allUnitIds.length * PLACEHOLDER_BV_PER_UNIT;
}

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
 * Generate random contracts for a campaign.
 *
 * Creates contracts with random types, sides near the company, a system on
 * their border and payment terms scaled to the campaign's force BV. Needs the
 * star map (loadStarMap).
 *
 * @param campaign - Campaign to generate contracts for
 * @param count - Number of contracts to generate (default 5)
 * @param random - Random function for testability (default: Math.random)
 * @returns Array of generated contracts
 *
 * @example
 * const contracts = generateContracts(campaign);
 * // Returns 5 random contracts with payment scaled to force BV
 *
 * @example
 * const contracts = generateContracts(campaign, 3);
 * // Returns 3 random contracts
 */
export function generateContracts(
  campaign: ICampaign,
  count: number = 5,
  random: RandomFn = defaultRandom,
): IContract[] {
  const contracts: IContract[] = [];
  const forceBV = calculateForceBV(campaign);

  for (let i = 0; i < count; i++) {
    const type = randomContractType(random);
    const employer = contractEmployer(campaign, random());
    const target = contractTarget(campaign, { employer }, random());
    const system = contractSystem(
      campaign,
      { employer, target, typeName: type },
      random(),
    );
    const duration = generateRandomDuration(random);
    const salvagePercent = generateRandomSalvagePercent(random);

    const basePayment = new Money(forceBV * CBILLS_PER_BV);
    const paymentTerms = buildOutcomePaymentTerms(basePayment, salvagePercent);

    const contract = buildContractRecord({
      id: generateContractId(),
      name: generateContractName(type, employer),
      system,
      employer,
      target,
      paymentTerms,
      startDate: campaign.currentDate,
      durationDays: duration,
    });

    contracts.push(contract);
  }

  return contracts;
}

/**
 * Generate AtB contracts with 19 contract types, variable lengths, and negotiated clauses.
 *
 * This is the expanded version that uses AtB contract types instead of the 5 legacy types.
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

    // Add AtB-specific fields
    const atbContract: IContract = {
      ...contract,
      ...terms,
      atbContractType: atbType,
    };

    contracts.push(atbContract);
  }

  return contracts;
}

/**
 * Accept a contract and add it to the campaign.
 *
 * Sets the contract status to ACTIVE and adds it to the campaign's
 * missions Map. Returns a new campaign instance (immutable update).
 *
 * @param campaign - Campaign to add contract to
 * @param contract - Contract to accept
 * @returns Updated campaign with contract added
 * @throws Error if contract already exists in campaign
 *
 * @example
 * const contracts = generateContracts(campaign);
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
  };
}

// =============================================================================
// Followup Functions
// =============================================================================

/**
 * Generate a followup contract based on a completed contract.
 *
 * There is a 50% chance to generate a followup. If generated, the followup
 * retains the same employer and system but uses a different contract type
 * (from the same group if AtB) and scales payment up by 10%.
 *
 * @param campaign - Campaign context for BV and date calculations
 * @param completedContract - The contract that was just completed
 * @param random - Random function for testability (default: Math.random)
 * @returns A new followup contract, or null if chance fails
 */
export function generateFollowupContract(
  campaign: ICampaign,
  completedContract: IContract,
  random: RandomFn = defaultRandom,
): IContract | null {
  // 50% chance to generate a followup
  if (random() >= 0.5) {
    return null;
  }

  const employer = completedContract.employerId;
  const system = completedContract.systemId;
  // Drawn here and used below, once the type of work says whom it can be.
  const targetRoll = random();
  const _forceBV = calculateForceBV(campaign);

  // Determine contract type - different from the completed one
  const { typeName, atbType } = selectFollowupContractType(
    completedContract,
    random,
  );

  // Without the star map there is no diplomacy to ask.
  const target = isStarMapLoaded()
    ? contractTarget(campaign, { employer, type: atbType }, targetRoll)
    : randomTarget(
        employer,
        () => targetRoll,
        employersOn(campaign.currentDate),
      );

  // Scale payment up by 10%
  const baseAmount = completedContract.paymentTerms.basePayment.amount;
  const scaledPayment = new Money(Math.round(baseAmount * 1.1 * 100) / 100);

  const salvagePercent = generateRandomSalvagePercent(random);
  const paymentTerms = buildOutcomePaymentTerms(scaledPayment, salvagePercent);

  // Duration: use AtB length if applicable, otherwise legacy random
  let durationDays: number;
  if (atbType) {
    const lengthMonths = calculateContractLength(
      atbType,
      random,
      campaign.options.variableContractLength,
    );
    durationDays = contractLengthToDays(lengthMonths);
  } else {
    durationDays = generateRandomDuration(random);
  }

  const contract = buildContractRecord({
    id: generateContractId(),
    name: generateContractName(typeName, employer),
    system,
    employer,
    target,
    paymentTerms,
    startDate: campaign.currentDate,
    durationDays,
  });

  if (atbType) {
    return {
      ...contract,
      atbContractType: atbType,
    };
  }

  return contract;
}
