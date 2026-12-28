/** A new campaign that signed one Border Raid offer. */
import type { ICampaignWithCommand } from '@/types/campaign/CampaignCommandExtensions';

import { applyPreset } from '@/lib/campaign/presetService';
import { CampaignPreset } from '@/types/campaign/CampaignPreset';
import { CampaignType } from '@/types/campaign/CampaignType';
import { MissionStatus } from '@/types/campaign/enums';
import { createContract } from '@/types/campaign/Mission';
import { Money } from '@/types/campaign/Money';
import { createPaymentTerms } from '@/types/campaign/PaymentTerms';

import { acceptContractOffer } from '../campaignCommandActions';
import { useCampaignPersistenceStore } from '../useCampaignPersistenceStore';
import { useCampaignRosterStore } from '../useCampaignRosterStore';
import {
  resetCampaignStore,
  useCampaignStore as campaignStore,
} from '../useCampaignStore';

export interface ISignedContract {
  /** Laid over the standard mercenary preset. */
  readonly options: Record<string, unknown>;
  readonly seed: number;
  readonly start: Date;
  readonly end: string;
  /** Base, success and partial payments; a failure pays nothing. */
  readonly payments: readonly [number, number, number];
  /** The units of the root force, which replaces every other force. */
  readonly unitIds: string[];
  /** Runs after the offer is on the market and before it is accepted. */
  readonly beforeAccept?: () => void;
}

/** Signs contract `contract-1` for a new company, Gray Dawn. */
export function signBorderRaid(signing: ISignedContract): void {
  const { start, payments } = signing;
  const [base, success, partial] = payments;
  const state = () => campaignStore().getState();
  window.localStorage.clear();
  resetCampaignStore();
  useCampaignRosterStore.getState().reset();
  useCampaignPersistenceStore.getState().reset();
  state().createCampaign('Gray Dawn', 'mercenary', {
    ...applyPreset(CampaignPreset.STANDARD, CampaignType.MERCENARY),
    ...signing.options,
  });
  const campaign = state().campaign!;
  const root = campaign.forces.get(campaign.rootForceId)!;
  // Switching installs the forces in their own store too, as a load does.
  state().switchCampaign({
    ...campaign,
    rngSeed: signing.seed,
    currentDate: start,
    forces: new Map([[root.id, { ...root, unitIds: signing.unitIds }]]),
    contractMarket: {
      offers: [
        createContract({
          id: 'contract-1',
          name: 'Border Raid',
          employerId: 'Davion',
          targetId: 'Kurita',
          status: MissionStatus.PENDING,
          startDate: start.toISOString(),
          endDate: signing.end,
          paymentTerms: createPaymentTerms({
            basePayment: new Money(base),
            successPayment: new Money(success),
            partialPayment: new Money(partial),
            failurePayment: new Money(0),
          }),
        }),
      ],
      declinedOfferIds: [],
    },
  } as ICampaignWithCommand);
  signing.beforeAccept?.();
  expect(acceptContractOffer('contract-1')).toEqual({ applied: true });
}
