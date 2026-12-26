/**
 * Defaulting on an overdue loan: the player hands over units and parts worth
 * what the loan pledges, or refuses. Either way the rest of the debt is gone.
 *
 * MekHQ e7adc2c6f asks for property worth the whole collateral, at its sale
 * value (PayCollateralDialog.java:335-372, LoanTableMouseAdapter.java:82-113).
 * Three rules are OURS and not MekHQ's:
 * - only an overdue loan can be defaulted on, where MekHQ takes any, and only
 *   while the company cannot pay the instalment. So nobody sells the good units,
 *   keeps the money and hands over what is left;
 * - refusing counts like a broken contract (`companyReputation.ts`). MekHQ warns
 *   that the unit rating falls, but it only counts defaults and reads the count
 *   nowhere (Finances.java:703);
 * - a company that owns less than the collateral hands over everything, units
 *   without a known price too. MekHQ leaves it no way to pay. Parts on order
 *   are not asked for.
 */
import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICampaignWithCommand } from '@/types/campaign/CampaignCommandExtensions';
import type { ICampaignLoan } from '@/types/campaign/CampaignLoan';
import type { IRosterUnitProjection } from '@/types/campaign/RosterUnitProjection';

import { canPayInstalment } from '@/types/campaign/CampaignLoan';

import { unitTradeRefusal } from '../markets/offerLifecycle';
import {
  partSalePrice,
  storedParts,
  type IStoredPart,
} from '../markets/partSale';
import { campaignWithoutUnit } from '../markets/unitDeparture';
import { unitLeaveRefusal } from '../markets/unitSale';
import { consumeRequiredParts } from '../partsInventory';
import { unitWorth } from './companyValue';

/** What the player hands over. */
export interface IHandOver {
  readonly unitIds: readonly string[];
  readonly parts: readonly {
    readonly partId: string;
    readonly quantity: number;
  }[];
}

export interface IPledgeUnit {
  readonly unitId: string;
  readonly unitName: string;
  /** Its sale value; 0 when the campaign knows no price for it. */
  readonly value: number;
  /** Why it cannot be handed over now. */
  readonly blocked?: string;
}

/** What the company has that a lender would take. */
export interface IPledge {
  readonly units: readonly IPledgeUnit[];
  /** Only parts no open repair needs and that sell for something. */
  readonly parts: readonly IStoredPart[];
}

type LiveState = Parameters<typeof unitLeaveRefusal>[2];

export function companyPledge(
  campaign: ICampaign,
  roster: readonly Pick<IRosterUnitProjection, 'unitId' | 'unitName'>[],
  live: LiveState,
): IPledge {
  return {
    units: roster.map(({ unitId, unitName }) => {
      const blocked = unitLeaveRefusal(campaign, unitId, live);
      return {
        unitId,
        unitName,
        value: unitWorth(campaign, unitId),
        ...(blocked && { blocked }),
      };
    }),
    parts: storedParts(campaign).filter(
      ({ partId, forSale }) =>
        forSale > 0 && partSalePrice(campaign, partId, forSale) > 0,
    ),
  };
}

export function handOverValue(
  campaign: ICampaign,
  { unitIds, parts }: IHandOver,
): number {
  return (
    unitIds.reduce((sum, id) => sum + unitWorth(campaign, id), 0) +
    parts.reduce(
      (sum, { partId, quantity }) =>
        sum + partSalePrice(campaign, partId, quantity),
      0,
    )
  );
}

/** Says so when `funds` cover the payment an overdue loan waits for. */
export const paymentPossible = (
  loan: ICampaignLoan,
  funds: number,
): string | undefined =>
  canPayInstalment(loan, funds)
    ? 'There is money for the missed payment. Advance the day to pay it.'
    : undefined;

/** Why nobody can default on this loan now; undefined when the player can. */
export function loanDefaultRefusal(
  campaign: ICampaignWithCommand,
  loanId: string,
  dayAdvanceInFlight: boolean,
): string | undefined {
  const blocked = unitTradeRefusal(campaign, dayAdvanceInFlight);
  if (blocked) return blocked;
  const loan = campaign.loans?.find(({ id }) => id === loanId);
  if (loan?.status !== 'active') return 'This loan is already closed.';
  if (!loan.overdue) return 'Only an overdue loan can be defaulted on.';
  return paymentPossible(loan, campaign.finances.balance.amount);
}

/** Why the lender does not take this for the loan; undefined when it does. */
export function handOverRefusal(
  campaign: ICampaign,
  { collateral = 0 }: Pick<ICampaignLoan, 'collateral'>,
  pledge: IPledge,
  choice: IHandOver,
): string | undefined {
  if (collateral <= 0) return 'This loan pledges nothing.';
  if (pledge.units.length + pledge.parts.length === 0)
    return 'The company has nothing to hand over.';
  const units = new Set(choice.unitIds);
  const parts = new Map(
    choice.parts.map(({ partId, quantity }) => [partId, quantity]),
  );
  if (
    units.size !== choice.unitIds.length ||
    parts.size !== choice.parts.length
  )
    return 'Something is chosen twice.';
  for (const unitId of units) {
    const unit = pledge.units.find((one) => one.unitId === unitId);
    if (!unit) return 'A chosen unit is no longer on the roster.';
    if (unit.blocked) return `${unit.unitName}: ${unit.blocked}`;
  }
  for (const [partId, quantity] of parts) {
    const { forSale = 0, partName = partId } =
      pledge.parts.find((one) => one.partId === partId) ?? {};
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > forSale)
      return `${partName}: ${forSale} can be handed over.`;
  }
  const value = handOverValue(campaign, choice);
  if (value >= collateral) return undefined;
  const all =
    pledge.units.every(({ unitId, blocked }) => blocked || units.has(unitId)) &&
    pledge.parts.every(({ partId, forSale }) => parts.get(partId) === forSale);
  const kept = pledge.units.filter(({ blocked }) => blocked);
  const something = units.size + parts.size > 0;
  if (something && all && kept.length === 0) return undefined;
  const short = 'That is less than the collateral.';
  return all && kept.length > 0
    ? `${short} Units that cannot be handed over now would have to come too: ${kept.map(({ unitName }) => unitName).join(', ')}.`
    : `${short} Choose more, or everything you have.`;
}

/**
 * The campaign after the default. Crews are the roster's matter
 * (`rosterWithoutUnit`). Nothing is owed any more, so the balance left is 0.
 */
export function campaignAfterDefault(
  campaign: ICampaignWithCommand,
  loanId: string,
  /** Absent when the player refuses. */
  choice?: IHandOver,
): Partial<ICampaignWithCommand> & Pick<ICampaign, 'forces'> {
  const changes = (choice?.unitIds ?? []).reduce<
    Partial<ICampaign> & Pick<ICampaign, 'forces'>
  >(
    (done, unitId) => ({
      ...done,
      ...campaignWithoutUnit({ ...campaign, ...done }, unitId),
    }),
    { forces: campaign.forces },
  );
  return {
    ...changes,
    ...(choice?.parts.length && {
      partsInventory: consumeRequiredParts(
        campaign.partsInventory,
        choice.parts.map((part) => ({ ...part, matched: false })),
      ),
    }),
    loans: campaign.loans?.map((loan): ICampaignLoan => {
      if (loan.id !== loanId) return loan;
      const { overdue: _, ...rest } = loan;
      return {
        ...rest,
        status: 'defaulted',
        remainingBalance: 0,
        defaultedOn: campaign.currentDate.toISOString(),
        ...(!choice && { collateralRefused: true }),
      };
    }),
  };
}
