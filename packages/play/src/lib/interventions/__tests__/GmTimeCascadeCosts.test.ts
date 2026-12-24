import type { ICampaign } from '@/types/campaign/Campaign';
/**
 * A game-master time jump charges what the same number of ordinary day
 * advances charges, on every campaign preset, and nothing twice.
 */
import type { ICampaignWithCommand } from '@/types/campaign/CampaignCommandExtensions';

import { _resetDayPipeline, getDayPipeline } from '@/lib/campaign/dayPipeline';
import { applyPreset } from '@/lib/campaign/presetService';
import {
  _resetBuiltinRegistration,
  registerBuiltinProcessors,
} from '@/lib/campaign/processors';
import { loadStarMap } from '@/lib/starmap/starMap';
import { createCampaign } from '@/types/campaign/Campaign';
import { CampaignPilotStatus } from '@/types/campaign/CampaignInterfaces.types';
import {
  ALL_PRESETS,
  type CampaignPreset,
} from '@/types/campaign/CampaignPreset';
import { CampaignType } from '@/types/campaign/CampaignType';
import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';
import { ForceRole } from '@/types/campaign/enums/ForceRole';
import { FormationLevel } from '@/types/campaign/enums/FormationLevel';
import { TransactionType } from '@/types/campaign/enums/TransactionType';
import { Money } from '@/types/campaign/Money';

import {
  campaignDayStores,
  useCampaignRosterStore,
} from '../../campaign/__tests__/campaignDayStores.test-helpers';
import { buildGmTimeCascadeProjectedEffect } from '../GmTimeCascadePreview';

// A month start draws contract offers, which need the map.
beforeAll(loadStarMap);

/** Processors whose charges a jump must repeat; the rest are left out of it. */
const UPKEEP_TYPES: ReadonlySet<TransactionType> = new Set([
  TransactionType.Expense,
  TransactionType.Salary,
  TransactionType.Overhead,
  TransactionType.FoodAndHousing,
  TransactionType.LoanPayment,
  TransactionType.Tax,
  TransactionType.Maintenance,
]);

/** Two pilots on the payroll, hired long enough ago to be billable. */
function seedRoster(): void {
  useCampaignRosterStore.setState({
    campaignId: 'campaign-costs',
    units: [],
    pilots: ['pilot-1', 'pilot-2'].map((pilotId) => ({
      pilotId,
      pilotName: pilotId,
      status: CampaignPilotStatus.Active,
      wounds: 0,
      recoveryTime: 0,
      xp: 0,
      campaignXpEarned: 0,
      campaignKills: 0,
      campaignMissions: 0,
      primaryRole: CampaignPersonnelRole.PILOT,
      rankIndex: 0,
      hireDate: new Date('3020-01-01T00:00:00.000Z'),
    })),
    missions: [],
    activeMissionId: null,
    missionCount: 0,
  });
}

/** A campaign on the preset with units, a loan of each kind and taxable income. */
function makeCampaign(
  preset: CampaignPreset,
  startDate: string,
): ICampaignWithCommand {
  const campaign = createCampaign(
    'Costs',
    'mercenary',
    applyPreset(preset, CampaignType.MERCENARY),
  );
  return {
    ...campaign,
    id: 'campaign-costs',
    rngSeed: 7,
    currentDate: new Date(startDate),
    campaignStartDate: new Date('3025-01-01T00:00:00.000Z'),
    forces: new Map([
      [
        campaign.rootForceId,
        {
          id: campaign.rootForceId,
          name: 'Root',
          subForceIds: [],
          unitIds: ['unit-1', 'unit-2', 'unit-3'],
          forceType: ForceRole.STANDARD,
          formationLevel: FormationLevel.LANCE,
          createdAt: startDate,
          updatedAt: startDate,
        },
      ],
    ]),
    finances: {
      balance: new Money(5_000_000),
      transactions: [],
      loans: [
        {
          id: 'amortized',
          principal: new Money(100_000),
          annualRate: 0.05,
          termMonths: 12,
          monthlyPayment: new Money(8_560.75),
          remainingPrincipal: new Money(100_000),
          startDate: new Date('3025-01-01T00:00:00.000Z'),
          nextPaymentDate: new Date('3025-02-01T00:00:00.000Z'),
          paymentsRemaining: 12,
          isDefaulted: false,
        },
      ],
    },
  };
}

/** The campaign after `days` runs of the registered day pipeline. */
function advanceOrdinaryDays(
  campaign: ICampaignWithCommand,
  days: number,
): ICampaignWithCommand {
  let current = campaign;
  for (let day = 0; day < days; day += 1) {
    current = getDayPipeline().processDay(current)
      .campaign as ICampaignWithCommand;
  }
  return current;
}

/** The campaign a game-master jump of `days` previews. */
function jump(
  campaign: ICampaignWithCommand,
  days: number,
): { readonly afterCampaign: ICampaign } {
  const result = buildGmTimeCascadeProjectedEffect(
    {
      correction: { family: 'time-advance', days },
      privateMetadata: { reason: 'test', defaultOutcome: 'none' },
    },
    campaign,
    campaignDayStores,
  );
  if (!result.effect) throw new Error(result.reason);
  const { afterCampaign } = result.effect;
  if (!afterCampaign) throw new Error('The preview carries no campaign');
  return { afterCampaign };
}

/** Each upkeep charge as type, amount and day, in the order it was made. */
function upkeep(campaign: ICampaign): readonly string[] {
  return campaign.finances.transactions
    .filter((tx) => UPKEEP_TYPES.has(tx.type))
    .map((tx) => `${tx.id} ${tx.type} ${tx.amount.amount}`);
}

describe('costs of a game-master time jump', () => {
  beforeEach(() => {
    _resetDayPipeline();
    _resetBuiltinRegistration();
    registerBuiltinProcessors(campaignDayStores);
    seedRoster();
  });

  afterEach(() => {
    _resetDayPipeline();
    _resetBuiltinRegistration();
    useCampaignRosterStore.getState().reset();
  });

  describe.each(ALL_PRESETS.map((preset) => preset.id))('%s preset', (id) => {
    it.each([
      ['across a payday', '3025-01-31T00:00:00.000Z'],
      ['between paydays', '3025-02-10T00:00:00.000Z'],
    ])('charges two ordinary days %s', (_name, startDate) => {
      const campaign = makeCampaign(id, startDate);
      const jumped = jump(campaign, 2).afterCampaign;
      const advanced = advanceOrdinaryDays(campaign, 2);

      expect(jumped.currentDate).toEqual(advanced.currentDate);
      expect(upkeep(advanced).length).toBeGreaterThan(0);
      expect(upkeep(jumped)).toEqual(upkeep(advanced));
      expect(jumped.finances.balance.amount).toBe(
        advanced.finances.balance.amount,
      );
    });

    it('charges each cost once a day', () => {
      const { afterCampaign } = jump(
        makeCampaign(id, '3025-01-31T00:00:00.000Z'),
        2,
      );
      const ids = afterCampaign.finances.transactions.map((tx) => tx.id);
      expect(new Set(ids).size).toBe(ids.length);
    });

    it('leaves every charge on the jumped campaign only', () => {
      const campaign = makeCampaign(id, '3025-01-31T00:00:00.000Z');
      const { afterCampaign } = jump(campaign, 2);

      expect(afterCampaign.finances.balance.amount).toBeLessThan(5_000_000);
      expect(campaign.finances.balance.amount).toBe(5_000_000);
      expect(campaign.finances.transactions).toEqual([]);
      expect(campaign.finances.loans?.[0].paymentsRemaining).toBe(12);
    });
  });
});
