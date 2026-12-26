/**
 * Facilities rented for the length of a contract: MASH theatres, field
 * kitchens and guards, each at a monthly price the campaign sets. MekHQ
 * `FacilityRentals.java` and `CampaignNewDayManager.java:2202-2222` (e7adc2c).
 * It offers them when a contract is signed; here they can be rented while it
 * runs. A bill that cannot be paid ends the rental, as MekHQ's own notice
 * says, though its code leaves the facility in place.
 */
import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICampaignOptions } from '@/types/campaign/CampaignOptions';
import type { IContract, IRentedFacilities } from '@/types/campaign/Mission';

import { recordTransaction } from '@/lib/finances/FinanceService';
import { TransactionType } from '@/types/campaign/enums/TransactionType';
import { Money } from '@/types/campaign/Money';

import { selectActiveContracts } from '../campaignCommandSelectors';

export type RentalKind = keyof IRentedFacilities;

export interface IRental {
  readonly kind: RentalKind;
  readonly label: string;
  /** What one of them adds (`FacilityRentals.java:81-83`). */
  readonly adds: number;
  /** What it adds, after the number. */
  readonly unit: string;
  readonly priceOption: keyof ICampaignOptions;
}

export const RENTALS: readonly IRental[] = [
  {
    kind: 'hospitalBeds',
    label: 'MASH Theater',
    adds: 25,
    unit: 'hospital beds',
    priceOption: 'rentedHospitalPrice',
  },
  {
    kind: 'kitchens',
    label: 'Field Kitchen',
    adds: 150,
    unit: 'people fed',
    priceOption: 'rentedKitchenPrice',
  },
  {
    kind: 'holdingCells',
    label: 'Guard Detail',
    adds: 35,
    unit: 'prisoner places',
    priceOption: 'rentedGuardPrice',
  },
];

/** The most of one kind a contract can rent at a time. */
export const MOST_RENTED = 20;

/** The monthly price of one; 0 means nobody offers it. */
export function rentalPrice(
  options: ICampaignOptions,
  { priceOption }: IRental,
): number {
  const price = Number(options[priceOption] ?? 0);
  return price > 0 ? price : 0;
}

/**
 * The rentals worth offering: priced, and read by this campaign. Beds matter
 * only while theatres limit the doctors, kitchens only while people tire.
 */
export function offeredRentals(options: ICampaignOptions): readonly IRental[] {
  const read: Readonly<Record<RentalKind, boolean>> = {
    hospitalBeds: options.useMASHTheatres === true,
    kitchens: options.useFatigue === true,
    holdingCells: options.usePrisonerEvents !== false,
  };
  return RENTALS.filter(
    (one) => read[one.kind] && rentalPrice(options, one) > 0,
  );
}

const rentedCount = (campaign: ICampaign, kind: RentalKind): number =>
  selectActiveContracts(campaign).reduce(
    (count, contract) => count + (contract.rentedFacilities?.[kind] ?? 0),
    0,
  );

/** What the rented facilities of the running contracts add. */
export function rentedCapacity(campaign: ICampaign, kind: RentalKind): number {
  const rental = RENTALS.find((one) => one.kind === kind);
  return rental ? rentedCount(campaign, kind) * rental.adds : 0;
}

/**
 * These facilities rented on top of the contract's own, with the first month
 * paid now, or why not. MekHQ rents them only when the contract is signed;
 * paying in advance keeps a rental between two rent days from being free.
 */
export function rentFacilities(
  campaign: ICampaign,
  contract: IContract | undefined,
  more: Partial<IRentedFacilities>,
): Pick<ICampaign, 'missions' | 'finances'> | string {
  if (
    !contract ||
    !selectActiveContracts(campaign).some(({ id }) => id === contract.id)
  )
    return 'This contract is not running.';
  const offered = offeredRentals(campaign.options);
  const wanted = RENTALS.filter(({ kind }) => more[kind]);
  if (!wanted.length) return 'Choose how many to rent.';
  const rented: Partial<Record<RentalKind, number>> = {
    ...contract.rentedFacilities,
  };
  let price = 0;
  for (const rental of wanted) {
    const { kind, label } = rental;
    const count = more[kind] ?? 0;
    if (!offered.some((one) => one.kind === kind))
      return `Nobody rents out ${label} here.`;
    if (!Number.isInteger(count) || count < 0 || count > MOST_RENTED)
      return `Rent between 0 and ${MOST_RENTED} at a time.`;
    rented[kind] = (rented[kind] ?? 0) + count;
    price += count * rentalPrice(campaign.options, rental);
  }
  const { finances, currentDate } = campaign;
  const amount = new Money(price).rounded();
  if (finances.balance.amount < amount.amount)
    return `The first month costs ${amount.format()}, more than you have.`;
  const next: IContract = { ...contract, rentedFacilities: rented };
  return {
    missions: new Map(campaign.missions).set(contract.id, next),
    finances: recordTransaction(finances, {
      id: `tx-rent-new-${currentDate.toISOString().slice(0, 10)}-${finances.transactions.length}`,
      type: TransactionType.Rent,
      amount,
      date: currentDate,
      description: `First month's rent: ${wanted
        .map(({ kind, label }) => `${more[kind]} × ${label}`)
        .join(', ')}`,
    }),
  };
}

/** The contracts without the facilities of one kind. */
function evicted(campaign: ICampaign, kind: RentalKind): ICampaign {
  const missions = new Map(campaign.missions);
  for (const contract of selectActiveContracts(campaign)) {
    const { [kind]: gone, ...rest } = contract.rentedFacilities ?? {};
    if (!gone) continue;
    const kept: IContract = { ...contract, rentedFacilities: rest };
    missions.set(kept.id, kept);
  }
  return { ...campaign, missions };
}

/** What the rented facilities cost on the first of a month, in C-bills. */
export const monthlyRent = (campaign: ICampaign): number =>
  RENTALS.reduce(
    (sum, rental) =>
      sum +
      new Money(
        rentedCount(campaign, rental.kind) *
          rentalPrice(campaign.options, rental),
      ).rounded().amount,
    0,
  );

/** One line of the day report about a rent bill. */
export interface IRentNews {
  readonly text: string;
  /** What was paid, in C-bills; absent when the rental ended unpaid. */
  readonly amount?: number;
}

/**
 * Pays the rent on the first of a month, one bill a kind and once a month. A
 * company that cannot pay a bill in full pays nothing of it and loses those
 * facilities.
 */
export function payRent(
  campaign: ICampaign,
  date: Date,
): { readonly campaign: ICampaign; readonly news: readonly IRentNews[] } {
  if (date.getUTCDate() !== 1) return { campaign, news: [] };
  let next = campaign;
  const news: IRentNews[] = [];
  for (const rental of RENTALS) {
    const { kind, label } = rental;
    const count = rentedCount(campaign, kind);
    const price = count * rentalPrice(campaign.options, rental);
    const id = `tx-rent-${date.toISOString().slice(0, 7)}-${kind}`;
    if (!price || campaign.finances.transactions.some((one) => one.id === id))
      continue;
    const amount = new Money(price).rounded();
    const description = `Rent for ${count} × ${label}`;
    if (next.finances.balance.amount < amount.amount) {
      next = evicted(next, kind);
      news.push({
        text: `${description}: ${amount.format()} could not be paid, so the rental has ended.`,
      });
      continue;
    }
    next = {
      ...next,
      finances: recordTransaction(next.finances, {
        id,
        type: TransactionType.Rent,
        amount,
        date,
        description,
      }),
    };
    news.push({
      text: `${description}: ${amount.format()}`,
      amount: amount.amount,
    });
  }
  return { campaign: next, news };
}
