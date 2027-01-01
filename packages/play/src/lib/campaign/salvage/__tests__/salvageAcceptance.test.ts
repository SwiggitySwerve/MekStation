import type { ISalvageCandidate } from '@/types/campaign/Salvage';

import { unitSaleId } from '@/lib/campaign/markets/unitSale';
import { createCampaign } from '@/types/campaign/Campaign';
import { ForceRole, FormationLevel } from '@/types/campaign/enums';
import { TransactionType } from '@/types/campaign/enums/TransactionType';
import { Money } from '@/types/campaign/Money';
import { DamageLevel } from '@/types/campaign/Salvage';

import {
  isSalvageUnitEnrolled,
  salvageAcceptanceStatus,
  salvageLotId,
} from '../salvageAcceptance';

function enrolledCampaign() {
  const campaign = createCampaign('Salvage', 'mercenary');
  return {
    ...campaign,
    forces: new Map([
      [
        'lance',
        {
          id: 'lance',
          name: 'Recovery lance',
          parentForceId: campaign.rootForceId,
          subForceIds: [],
          unitIds: [candidate.unitId],
          forceType: ForceRole.STANDARD,
          formationLevel: FormationLevel.LANCE,
          createdAt: campaign.createdAt,
          updatedAt: campaign.updatedAt,
        },
      ],
    ]),
  };
}

const candidate: ISalvageCandidate = {
  source: 'unit',
  unitId: 'recovered-atlas',
  designation: 'Atlas AS7-D',
  destroyedFromBattle: 'battle-1',
  finalStatus: 'crippled',
  damageLevel: DamageLevel.Heavy,
  originalValue: 400_000,
  recoveredValue: 100_000,
  recoveryPercentage: 0.25,
  repairCostEstimate: 300_000,
  disposition: 'mercenary',
  status: 'awarded',
};

const bayEntry = (item: ISalvageCandidate) => ({
  itemId: item.partId ?? item.unitId,
  candidate: item,
});

it('does not treat an award or recovered damage alone as enrollment', () => {
  const campaign = createCampaign('Salvage', 'mercenary');
  expect(isSalvageUnitEnrolled(campaign, candidate)).toBe(false);
  expect(salvageAcceptanceStatus(campaign, bayEntry(candidate))).toBe(
    'pending',
  );
});

it.each(['awarded', 'declined', 'pending'] as const)(
  'recognizes enrollment in a non-root force despite %s candidate status',
  (status) => {
    const enrolled = enrolledCampaign();
    const item = { ...candidate, status };
    expect(isSalvageUnitEnrolled(enrolled, item)).toBe(true);
    expect(salvageAcceptanceStatus(enrolled, bayEntry(item))).toBe('accepted');
  },
);

it('recognizes only the owning campaign roster at the decision boundary', () => {
  const campaign = createCampaign('Salvage', 'mercenary');
  const roster = {
    campaignId: campaign.id,
    units: [{ unitId: candidate.unitId }],
  };
  expect(isSalvageUnitEnrolled(campaign, candidate, roster)).toBe(true);
  expect(
    isSalvageUnitEnrolled(campaign, candidate, {
      ...roster,
      campaignId: 'other',
    }),
  ).toBe(false);
});

it('keeps a declined unenrolled unit available for later acceptance', () => {
  expect(
    salvageAcceptanceStatus(
      createCampaign('Salvage', 'mercenary'),
      bayEntry({ ...candidate, status: 'declined' }),
    ),
  ).toBe('declined');
});

it('keeps an awarded part pending until it is taken, even if its donor is enrolled', () => {
  const campaign = createCampaign('Salvage', 'mercenary');
  const enrolled = enrolledCampaign();
  const part = { ...candidate, source: 'part' as const, partId: 'ac20' };
  const statusOf = (status: ISalvageCandidate['status'], owner = campaign) =>
    salvageAcceptanceStatus(owner, bayEntry({ ...part, status }));
  expect(isSalvageUnitEnrolled(enrolled, part)).toBe(false);
  expect(statusOf('awarded')).toBe('pending');
  expect(statusOf('awarded', enrolled)).toBe('pending');
  expect(statusOf('accepted')).toBe('accepted');
  expect(statusOf('declined', enrolled)).toBe('declined');
});

it('keeps a part an older save already stored as accepted', () => {
  const part = { ...candidate, source: 'part' as const, partId: 'ac20' };
  const campaign = {
    ...createCampaign('Salvage', 'mercenary'),
    partsInventory: [
      {
        inventoryId: salvageLotId(bayEntry(part)),
        partId: 'ac20',
        partName: 'AC/20',
        quantity: 1,
        source: 'salvage' as const,
        acquiredAt: '3025-01-01T00:00:00.000Z',
      },
    ],
  };
  expect(salvageLotId(bayEntry(part))).toBe('salvage-battle-1-ac20');
  expect(salvageAcceptanceStatus(campaign, bayEntry(part))).toBe('accepted');
});

it('keeps a unit that was taken accepted after it left the company', () => {
  expect(
    salvageAcceptanceStatus(
      createCampaign('Salvage', 'mercenary'),
      bayEntry({ ...candidate, status: 'accepted' }),
    ),
  ).toBe('accepted');
});

it.each([
  [1, 'accepted'],
  // The sale does not say which battle its unit came from.
  [2, 'pending'],
])(
  'reads the sale of a unit an older save kept awarded with %d awards of its id as %s',
  (awards, status) => {
    const base = createCampaign('Salvage', 'mercenary');
    const award = {
      side: 'mercenary' as const,
      candidates: [candidate],
      totalValue: 0,
      estimatedRepairCost: 0,
    };
    const campaign = {
      ...base,
      finances: {
        ...base.finances,
        transactions: [
          {
            id: unitSaleId(candidate.unitId),
            type: TransactionType.Income,
            amount: new Money(1),
            date: base.currentDate,
            description: 'Sold Atlas AS7-D',
          },
        ],
      },
      salvageAllocations: Object.fromEntries(
        Array.from({ length: awards }, (_, n) => [
          `battle-${n + 1}`,
          {
            pool: {
              battleId: `battle-${n + 1}`,
              contractId: null,
              candidates: [],
              totalEstimatedValue: 0,
              hostileTerritory: false,
            },
            mercenaryAward: award,
            employerAward: {
              ...award,
              side: 'employer' as const,
              candidates: [],
            },
            splitMethod: 'contract' as const,
            processed: true,
          },
        ]),
      ),
    };
    expect(salvageAcceptanceStatus(campaign, bayEntry(candidate))).toBe(status);
  },
);
