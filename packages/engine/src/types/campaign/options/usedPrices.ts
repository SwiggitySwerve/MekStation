/** What something used sells for, as a share of its new price, by quality. */
import type { ICampaignOptions } from '@/types/campaign/CampaignOptions';

export type UsedPriceQuality = 'A' | 'B' | 'C' | 'D' | 'E' | 'F';

/**
 * Older saves have one number, the price for standard quality (D); the others
 * keep MekHQ's distance from it.
 */
export const LEGACY_QUALITY_PRICE: Readonly<Record<UsedPriceQuality, number>> =
  { A: 0.2, B: 0.4, C: 0.6, D: 1, E: 1.4, F: 1.8 };

export const usedPriceShare = (
  options: Partial<ICampaignOptions>,
  quality: UsedPriceQuality,
): number =>
  options[`usedPriceQuality${quality}`] ??
  (options.usedEquipmentMultiplier ?? 0.5) * LEGACY_QUALITY_PRICE[quality];
