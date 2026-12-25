/**
 * Better repair bays, rented by the week for single units: a maintenance
 * facility or factory conditions. MekHQ `FacilityRentals.java`,
 * `UnitSiteChange.java` and `Unit.java:1577-1586` (e7adc2c). Only a company
 * without a contract, or with a garrison contract, finds one, and only on a
 * planet. The first week is paid on renting, the next ones every Monday. MekHQ
 * puts every unit back to the usual site when a contract starts or the company
 * leaves; here the rental ends then. Without a price MekHQ gives the bays away;
 * here nobody offers them, as with the other rentals.
 */
import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICampaignOptions } from '@/types/campaign/CampaignOptions';
import type {
  IRentedBay,
  IRentedBays,
  RepairBayKind,
} from '@/types/campaign/RentedBays';

import { isBeyondRepair } from '@/lib/finances/beyondRepair';
import { recordTransaction } from '@/lib/finances/FinanceService';
import { CONTRACT_TYPE_DEFINITIONS } from '@/types/campaign/contracts/contractTypes';
import { TransactionType } from '@/types/campaign/enums/TransactionType';
import { Money } from '@/types/campaign/Money';
import { plural } from '@/utils/formatting/plural';

import type { IRentNews } from './rentals';

import { selectActiveContracts } from '../campaignCommandSelectors';

const MONDAY = 1;

export interface IRepairBay {
  readonly kind: RepairBayKind;
  readonly label: string;
  /** What it adds to the target of maintenance and refit rolls. */
  readonly modifier: number;
  /** Its price as a multiple of the option (`FacilityRentals.java:78`). */
  readonly times: number;
}

export const REPAIR_BAYS: Readonly<Record<RepairBayKind, IRepairBay>> = {
  maintenance: {
    kind: 'maintenance',
    label: 'Maintenance Facility',
    modifier: -2,
    times: 1,
  },
  factory: {
    kind: 'factory',
    label: 'Factory Conditions',
    modifier: -4,
    times: 20,
  },
};

/** The weekly price for one unit; 0 means nobody offers it. */
export function bayPrice(
  options: ICampaignOptions,
  kind: RepairBayKind,
): number {
  const price = Number(options.rentedRepairBayPrice ?? 0);
  return price > 0 ? price * REPAIR_BAYS[kind].times : 0;
}

/** Why the company finds no bay now; undefined when it does. */
export function bayRefusal(campaign: ICampaign): string | undefined {
  if (!bayPrice(campaign.options, 'maintenance'))
    return 'Nobody rents out repair bays here.';
  if (campaign.arrivesOn && campaign.arrivesOn.slice(0, 10) > dayOf(campaign))
    return 'Repair bays can be rented once you have arrived.';
  const contracts = selectActiveContracts(campaign);
  const garrison = contracts.some(
    ({ atbContractType: type }) =>
      type && CONTRACT_TYPE_DEFINITIONS[type].group === 'garrison',
  );
  return contracts.length === 0 || garrison
    ? undefined
    : 'Repair bays are for rent only without a contract or on garrison, cadre, security or riot duty or a retainer.';
}

const dayOf = ({ currentDate }: ICampaign): string =>
  currentDate.toISOString().slice(0, 10);

/** A unit nobody can repair any more needs no bay. */
export function needsNoBay(campaign: ICampaign, unitId: string): boolean {
  const state = campaign.unitCombatStates?.[unitId];
  return !!state && isBeyondRepair(state, campaign.unitMaxStates?.[unitId]);
}

/** The rented bays of units worth one, unless the company has moved on since. */
function standingBays(campaign: ICampaign): IRentedBays['units'] {
  const { rentedBays, currentSystemId } = campaign;
  if (
    !rentedBays ||
    rentedBays.systemId !== currentSystemId ||
    bayRefusal(campaign) ||
    selectActiveContracts(campaign).some(
      ({ id }) => !rentedBays.contractIds.includes(id),
    )
  )
    return {};
  return Object.fromEntries(
    Object.entries(rentedBays.units).filter(
      ([unitId]) => !needsNoBay(campaign, unitId),
    ),
  );
}

/** The bay a unit stands in; undefined at the usual site. */
export function rentedBay(
  campaign: ICampaign,
  unitId: string,
): IRepairBay | undefined {
  const bay = standingBays(campaign)[unitId];
  return bay && REPAIR_BAYS[bay.kind];
}

const withBays = (
  campaign: ICampaign,
  units: IRentedBays['units'],
): Pick<ICampaign, 'rentedBays'> => ({
  rentedBays: Object.keys(units).length
    ? {
        ...(campaign.currentSystemId && { systemId: campaign.currentSystemId }),
        contractIds: selectActiveContracts(campaign).map(({ id }) => id),
        units,
      }
    : undefined,
});

const bill = (campaign: ICampaign, bays: readonly RepairBayKind[]): Money =>
  new Money(
    bays.reduce((sum, kind) => sum + bayPrice(campaign.options, kind), 0),
  ).rounded();

/** What a week costs for these bays. */
export const weeklyBill = (
  campaign: ICampaign,
  bays: readonly RepairBayKind[],
): number => bill(campaign, bays).amount;

/**
 * Moves units into rented bays, or back to the usual site with `null`, and
 * pays the first week of each new bay; or why not. Going back is always
 * allowed and gives no money back.
 */
export function changeBays(
  campaign: ICampaign,
  wanted: Readonly<Record<string, RepairBayKind | null>>,
): Pick<ICampaign, 'rentedBays' | 'finances'> | string {
  const units: Record<string, IRentedBay> = { ...standingBays(campaign) };
  const added: RepairBayKind[] = [];
  for (const [unitId, kind] of Object.entries(wanted)) {
    if (kind === (units[unitId]?.kind ?? null)) continue;
    if (kind) {
      units[unitId] = { kind, paidOn: dayOf(campaign) };
      added.push(kind);
    } else delete units[unitId];
  }
  const { finances, currentDate } = campaign;
  const next = withBays(campaign, units);
  if (!added.length) return { ...next, finances };
  const refusal = bayRefusal(campaign);
  if (refusal) return refusal;
  const amount = bill(campaign, added);
  if (finances.balance.amount < amount.amount)
    return `The first week costs ${amount.format()}, more than you have.`;
  return {
    ...next,
    finances: recordTransaction(finances, {
      id: `tx-rent-bays-new-${dayOf(campaign)}-${finances.transactions.length}`,
      type: TransactionType.Rent,
      amount,
      date: currentDate,
      description: `First week's rent: ${plural(added.length, 'repair bay')}`,
    }),
  };
}

/**
 * Pays every rented bay on a Monday, unit by unit: a unit whose week cannot be
 * paid goes back to the usual site, and the bay of a unit beyond repair is no
 * longer paid. When no bay stands any more the rental ends, on any day.
 */
export function payBays(
  campaign: ICampaign,
  date: Date,
): { readonly campaign: ICampaign; readonly news: readonly IRentNews[] } {
  if (!campaign.rentedBays) return { campaign, news: [] };
  const today = date.toISOString().slice(0, 10);
  const standing = Object.entries(
    standingBays({ ...campaign, currentDate: date }),
  );
  if (!standing.length)
    return {
      campaign: { ...campaign, rentedBays: undefined },
      news: Object.keys(campaign.rentedBays.units).length
        ? [{ text: 'The rental of the repair bays has ended.' }]
        : [],
    };
  if (date.getUTCDay() !== MONDAY) return { campaign, news: [] };

  const units: Record<string, IRentedBay> = {};
  const paid: RepairBayKind[] = [];
  let lost = 0;
  for (const [unitId, bay] of standing) {
    if (bay.paidOn >= today) units[unitId] = bay;
    else if (
      bill(campaign, [...paid, bay.kind]).amount <=
      campaign.finances.balance.amount
    ) {
      units[unitId] = { ...bay, paidOn: today };
      paid.push(bay.kind);
    } else lost += 1;
  }
  const news: IRentNews[] = [];
  let { finances } = campaign;
  if (paid.length) {
    const amount = bill(campaign, paid);
    const description = `Rent for ${plural(paid.length, 'repair bay')}`;
    finances = recordTransaction(finances, {
      id: `tx-rent-bays-${today}`,
      type: TransactionType.Rent,
      amount,
      date,
      description,
    });
    news.push({
      text: `${description}: ${amount.format()}`,
      amount: amount.amount,
    });
  }
  if (lost)
    news.push({
      text: `Rent for ${plural(lost, 'repair bay')} could not be paid, so the rental has ended.`,
    });
  // Where they were rented stays as it is; only the units change.
  const rentedBays = Object.keys(units).length
    ? { ...campaign.rentedBays, units }
    : undefined;
  return { campaign: { ...campaign, finances, rentedBays }, news };
}
