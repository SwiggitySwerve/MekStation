/** The stored contract offer and the accept intent the durable-acceptance suites share. */

import type { ICampaignIntent } from '@/types/campaign/CampaignSync';
import type { IContract } from '@/types/campaign/Mission';

import { AtBContractType } from '@/types/campaign/contracts/contractTypes';
import { type MissionStatus } from '@/types/campaign/enums/MissionStatus';
import { Money } from '@/types/campaign/Money';
import { createPaymentTerms } from '@/types/campaign/PaymentTerms';
import { AtBMoraleLevel } from '@/types/campaign/scenario/scenarioTypes';

/** A garrison offer in `status`, created and updated at `at`. */
export function garrisonOffer(
  id: string,
  status: MissionStatus,
  at: string,
  employerId = 'house-davion',
): IContract {
  return {
    id,
    name: `Garrison duty (${id})`,
    status,
    type: 'contract',
    systemId: 'galatea',
    scenarioIds: [],
    createdAt: at,
    updatedAt: at,
    employerId,
    targetId: 'house-liao',
    paymentTerms: createPaymentTerms({
      basePayment: new Money(1_250_000),
      successPayment: new Money(500_000),
      partialPayment: new Money(250_000),
      failurePayment: new Money(0),
      salvagePercent: 35,
      transportPayment: new Money(100_000),
      supportPayment: new Money(75_000),
    }),
    salvageRights: 'Integrated',
    commandRights: 'Independent',
    moraleLevel: AtBMoraleLevel.OVERWHELMING,
    atbContractType: AtBContractType.GARRISON_DUTY,
  } as IContract;
}

/**
 * The caller's claim, deliberately carrying a DIFFERENT name and employer
 * than the stored offer, so a compact fact derived from it is visible.
 */
export function acceptContractIntent(
  campaignId: string,
  contractId: string,
): ICampaignIntent {
  return {
    campaignId,
    intentId: `intent-${contractId}`,
    kind: 'AcceptContract',
    payload: {
      contract: {
        contractId,
        name: 'CALLER SUPPLIED NAME',
        employerFactionId: 'caller-supplied-employer',
      },
    },
  };
}
