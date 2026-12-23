import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { SerializedCampaignRosterEntry } from '@/types/campaign/SerializedCampaign';

import { Money } from '@/types/campaign/Money';

function dateToIso(value: Date | string | undefined): string | undefined {
  if (!value) {
    return undefined;
  }
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
}

function deserializeOptionalDate(value: string | undefined): Date | undefined {
  if (!value) {
    return undefined;
  }
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? undefined : date;
}

/**
 * A roster salary as the C-bill number every stored copy carries.
 *
 * A live entry holds `Money`. The roster store's own browser copy is JSON,
 * so an entry read back after a reload holds the bare number instead. Both
 * are a salary, and so is zero: only an absent value means "use the role
 * default".
 */
export function rosterSalaryAmount(salary: unknown): number | undefined {
  if (salary instanceof Money) {
    return salary.amount;
  }
  return typeof salary === 'number' ? salary : undefined;
}

/** Injury dates come back from JSON as text. */
function reviveInjuries<T extends Pick<ICampaignRosterEntry, 'injuries'>>(
  entry: T,
): T {
  if (!entry.injuries?.some(({ acquired }) => !(acquired instanceof Date)))
    return entry;
  return {
    ...entry,
    injuries: entry.injuries.map((injury) => ({
      ...injury,
      acquired: new Date(injury.acquired),
    })),
  };
}

/**
 * Give an entry read from a JSON copy its `Money` salary and injury dates back. An entry that
 * needs no change is returned as it is.
 */
export function reviveRosterEntry(
  stored: ICampaignRosterEntry,
): ICampaignRosterEntry {
  const entry = reviveInjuries(stored);
  const salary: unknown = entry.salary;
  if (salary === undefined || salary instanceof Money) {
    return entry;
  }
  const amount = rosterSalaryAmount(salary);
  if (amount !== undefined) {
    return { ...entry, salary: new Money(amount) };
  }
  const { salary: _notASalary, ...withoutSalary } = entry;
  return withoutSalary;
}

export function serializeRosterEntry(
  entry: ICampaignRosterEntry,
): SerializedCampaignRosterEntry {
  const { hireDate, lastPromotionDate, salary, ...rest } = entry;
  const serialized: SerializedCampaignRosterEntry = {
    ...rest,
    hireDate: dateToIso(hireDate) ?? new Date(0).toISOString(),
  };
  const salaryAmount = rosterSalaryAmount(salary);
  const promotionDate = dateToIso(lastPromotionDate);
  return {
    ...serialized,
    ...(salaryAmount !== undefined ? { salary: salaryAmount } : {}),
    ...(promotionDate ? { lastPromotionDate: promotionDate } : {}),
  };
}

export function deserializeRosterEntry(
  entry: SerializedCampaignRosterEntry,
): ICampaignRosterEntry {
  const { hireDate, lastPromotionDate, salary, ...rest } = entry;
  const salaryAmount = rosterSalaryAmount(salary);
  return {
    ...reviveInjuries(rest),
    hireDate: deserializeOptionalDate(hireDate) ?? new Date(0),
    ...(salaryAmount !== undefined ? { salary: new Money(salaryAmount) } : {}),
    ...(lastPromotionDate
      ? { lastPromotionDate: deserializeOptionalDate(lastPromotionDate) }
      : {}),
  };
}
