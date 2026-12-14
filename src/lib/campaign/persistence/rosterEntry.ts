/** @spec openspec/specs/campaign-persistence/spec.md */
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

export function serializeRosterEntry(
  entry: ICampaignRosterEntry,
): SerializedCampaignRosterEntry {
  const { hireDate, lastPromotionDate, salary, ...rest } = entry;
  const serialized: SerializedCampaignRosterEntry = {
    ...rest,
    hireDate: dateToIso(hireDate) ?? new Date(0).toISOString(),
  };
  const promotionDate = dateToIso(lastPromotionDate);
  return {
    ...serialized,
    ...(salary ? { salary: salary.amount } : {}),
    ...(promotionDate ? { lastPromotionDate: promotionDate } : {}),
  };
}

export function deserializeRosterEntry(
  entry: SerializedCampaignRosterEntry,
): ICampaignRosterEntry {
  const { hireDate, lastPromotionDate, salary, ...rest } = entry;
  return {
    ...rest,
    hireDate: deserializeOptionalDate(hireDate) ?? new Date(0),
    ...(salary !== undefined ? { salary: new Money(salary) } : {}),
    ...(lastPromotionDate
      ? { lastPromotionDate: deserializeOptionalDate(lastPromotionDate) }
      : {}),
  };
}
