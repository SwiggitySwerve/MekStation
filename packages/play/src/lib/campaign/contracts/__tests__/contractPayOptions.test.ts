/**
 * The five contract multipliers: each changes its own term of a new offer,
 * once. Repair support then follows the option of today; travel and pay keep
 * what the offer had.
 */
import type { ICampaignOptions } from '@/types/campaign/CampaignOptions';
import type { IContractTermSteps } from '@/types/campaign/contracts/contractTerms';

import { loadStarMap, starMap } from '@/lib/starmap/starMap';
import {
  type ICampaign,
  createDefaultCampaignOptions,
} from '@/types/campaign/Campaign';
import { MissionStatus } from '@/types/campaign/enums/MissionStatus';

import { generateAtBContracts } from '../../contractMarket';
import { scaledShare, withContractPayOptions } from '../contractPayOptions';
import {
  battleLossShare,
  contractFieldsFromTerms,
  describeTerm,
  termShare,
} from '../contractTerms';
import { repairSupportShare, transportShareTo } from '../employerSupport';

// Support step 11 pays repairs in full and 30% of lost units.
const STEPS: IContractTermSteps = {
  pay: 7,
  support: 5,
  transport: 7,
  salvage: 9,
  command: 7,
};
const LOSS_STEP = 11;

const plain = {
  offered: STEPS,
  agreed: STEPS,
  fullPay: 1_000_001,
};

/** Every share and amount a signed offer on these terms is worth. */
function worth(options: Partial<ICampaignOptions>) {
  const terms = withContractPayOptions(options, plain);
  const fields = contractFieldsFromTerms(terms);
  return {
    pay: fields.paymentTerms.basePayment.amount,
    win: fields.paymentTerms.successPayment.amount,
    salvage: fields.salvagePercent,
    support: scaledShare(terms, 'support', termShare('support', 5)),
    transport: scaledShare(terms, 'transport', termShare('transport', 7)),
    battleLoss: scaledShare(terms, 'battleLoss', battleLossShare(LOSS_STEP)),
  };
}

const TODAY = {
  pay: 1_000_001,
  win: 2_000_002,
  salvage: 60,
  support: 0.7,
  transport: 0.5,
  battleLoss: 0.3,
};

describe('contract pay multipliers', () => {
  it('leave an offer as it was at 1 or when an older save has none', () => {
    expect(worth({})).toEqual(TODAY);
    const options = createDefaultCampaignOptions();
    expect(worth(options)).toEqual(TODAY);
    expect(withContractPayOptions(options, plain)).toEqual(plain);
  });

  it.each([
    ['contractBasePayMultiplier', { pay: 1_500_002, win: 3_000_004 }],
    ['contractSalvageMultiplier', { salvage: 90 }],
    ['contractSupportMultiplier', { support: 1 }],
    ['contractTransportMultiplier', { transport: 0.75 }],
    ['contractBattleLossMultiplier', { battleLoss: 0.3 * 1.5 }],
  ] as const)('%s changes its own term only', (key, changed) => {
    expect(worth({ [key]: 1.5 })).toEqual({ ...TODAY, ...changed });
  });

  it.each([
    ['contractBasePayMultiplier', { pay: 0, win: 0 }],
    ['contractSalvageMultiplier', { salvage: 0 }],
    ['contractSupportMultiplier', { support: 0 }],
    ['contractTransportMultiplier', { transport: 0 }],
    ['contractBattleLossMultiplier', { battleLoss: 0 }],
  ] as const)('%s at 0 gives none', (key, changed) => {
    expect(worth({ [key]: 0 })).toEqual({ ...TODAY, ...changed });
  });

  it('never gives more than the whole share', () => {
    const options = {
      contractSalvageMultiplier: 10,
      contractSupportMultiplier: 10,
      contractTransportMultiplier: 10,
      contractBattleLossMultiplier: 10,
    };
    expect(worth(options)).toMatchObject({
      salvage: 100,
      support: 1,
      transport: 1,
      battleLoss: 1,
    });
  });

  it('shows the multiplied shares, and the steps alone without an offer', () => {
    const terms = withContractPayOptions(
      { contractSupportMultiplier: 0, contractSalvageMultiplier: 0 },
      plain,
    );
    expect(describeTerm('support', LOSS_STEP, terms)).toBe(
      '0% + 30% of Lost Units',
    );
    expect(describeTerm('support', 5, terms)).toBe('None');
    expect(describeTerm('salvage', 9, terms)).toBe('None');
    expect(describeTerm('support', LOSS_STEP)).toBe('100% + 30% of Lost Units');
    expect(contractFieldsFromTerms(terms).salvageRights).toBe('None');
  });

  describe('on market offers', () => {
    beforeAll(loadStarMap);

    it('locks no term where the campaign turned that off', () => {
      // The same draws lock every term with the option on.
      const locked = (options: Partial<ICampaignOptions>) =>
        offers(options, () => 0).terms!.locked;
      expect(locked({})).toHaveLength(5);
      expect(locked({ useNonNegotiableTerms: false })).toBeUndefined();
    });

    const offers = (options: Partial<ICampaignOptions>, random = () => 0.5) =>
      generateAtBContracts(
        {
          options: {
            ...createDefaultCampaignOptions(),
            ...options,
          },
          currentDate: new Date('3025-01-01T00:00:00.000Z'),
          factionStandings: {},
          currentSystemId: 'galatea',
          factionId: 'MERC',
          forces: new Map(),
          missions: new Map(),
        } as unknown as ICampaign,
        1,
        0,
        0,
        random,
        () => 'contract-1',
      )[0];

    it('pays repairs by the option of today and travel by the offer', () => {
      const shares = (
        options: Partial<ICampaignOptions>,
        today: Partial<ICampaignOptions> = {},
      ) => {
        const contract = offers(options);
        const campaign = {
          options: { ...createDefaultCampaignOptions(), ...today },
          currentDate: new Date('3025-01-02T00:00:00.000Z'),
          missions: new Map([
            [contract.id, { ...contract, status: MissionStatus.ACTIVE }],
          ]),
        } as unknown as ICampaign;
        const system = starMap().resolveId(contract.systemId)!;
        return [
          repairSupportShare(campaign),
          transportShareTo(campaign, system),
        ];
      };
      const [support, transport] = shares({});
      expect(support).toBeGreaterThan(0);
      expect(transport).toBeGreaterThan(0);
      const changed = {
        contractSupportMultiplier: 0.5,
        contractTransportMultiplier: 0,
      };
      // Signed at 1, the option changed since.
      expect(shares({}, changed)).toEqual([support / 2, transport]);
      // Signed at the changed options, both back at 1 since.
      expect(shares(changed)).toEqual([support, 0]);
    });

    it('takes pay and salvage once and keeps them on the offer', () => {
      const before = offers({});
      const after = offers({
        contractBasePayMultiplier: 2,
        contractSalvageMultiplier: 0.5,
      });
      expect(after.terms!.fullPay).toBe(before.terms!.fullPay * 2);
      expect(after.paymentTerms.basePayment.amount).toBe(
        before.paymentTerms.basePayment.amount * 2,
      );
      expect(after.salvagePercent).toBe(Math.round(before.salvagePercent! / 2));
      // Bargaining works from the saved terms: nothing is multiplied again.
      const again = contractFieldsFromTerms(after.terms!);
      expect(again.paymentTerms).toEqual(after.paymentTerms);
      expect(again.salvagePercent).toBe(after.salvagePercent);
    });
  });
});
