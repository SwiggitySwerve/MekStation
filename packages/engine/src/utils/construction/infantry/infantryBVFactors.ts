import type { IInfantry } from '@/types/unit/PersonnelInterfaces';

import {
  ALL_PROSTHETIC_SLOTS,
  PROSTHETIC_DAMAGE_SLOTS,
} from '@/types/unit/InfantryInterfaces';
import { entryAt } from '@/utils/indexed';

import { calculateTMM } from '../battleValueMovement';
import { resolveInfantryArmorFlags } from './nativeArmorKits';

// Combat replay represents only the four flags used in defensive BV.
// InfantryBVCalculator.java:83-113 (48fcb2f64).
export function infantryBVArmorFlags(
  tags: Readonly<Record<string, string | string[]>>,
  kit?: string,
): readonly string[] {
  const kitFlags = resolveInfantryArmorFlags(kit);
  return ['dest', 'sneakcamo', 'sneakir', 'sneakecm'].filter((flag) =>
    kit ? kitFlags.includes(flag) : flag in tags,
  );
}
// InfantryBVCalculator.java:83-113; BVCalculator.java:650-688 at the pin.
export function infantryDefensiveFactor(
  source: IInfantry['bvOffense'],
  flags: readonly string[] = [],
  hasArmorKit = false,
): number {
  if (
    source?.runMP === undefined ||
    source.jumpMP === undefined ||
    source.umuMP === undefined
  )
    return 1;
  const tmm = Math.max(
    calculateTMM(Math.max(source.runMP, source.umuMP), source.jumpMP),
    source.dermalCamoEligible && !hasArmorKit ? 3 : 0,
  );
  return (
    1 +
    tmm / 10 +
    ['dest', 'sneakcamo', 'sneakir'].filter((flag) => flags.includes(flag))
      .length *
      0.2 +
    (flags.includes('sneakecm') ? 0.1 : 0)
  );
}
// InfantryBVCalculator.java:253-300: one additive modifier; engineer mask once.
export function infantrySpecializationModifier(mask: number): number {
  const modifiers = [
    [63, 0.1],
    [64, 0.3],
    [128, 0.2],
    [512, 0.1],
    [4096, 0.1],
    [2048, 0.1],
  ] as const;
  return modifiers.reduce<number>(
    (sum, [bits, bonus]) => sum + (mask & bits ? bonus : 0),
    1,
  );
}
// ProstheticEnhancementType.java:44-65; ConvInfantry.java:2318-2325.
export const PROSTHETIC_DAMAGE: Readonly<Record<string, number>> = {
  LASER: 0.11,
  BALLISTIC: 0.01,
  NEEDLER: 0.04,
  SHOTGUN: 0.05,
  SONIC_STUNNER: 0.05,
  SMG: 0.05,
  BLADE: 0.02,
  SHOCKER: 0.04,
  VIBROBLADE: 0.14,
  RUMAL_GARROTE: 0.14,
  GRAPPLER: 0,
  CLIMBING_CLAWS: 0.02,
};
type ProstheticSlot = (typeof ALL_PROSTHETIC_SLOTS)[number];

function firstProstheticTagText(raw: string | string[] | undefined): string {
  if (raw === undefined) return '';
  const head = Array.isArray(raw) ? raw[0] : raw.split(/\r?\n/)[0];
  return (head ?? '').trim();
}

/**
 * Parse infantry prosthetic enhancement tags into canonical enum names and counts.
 * Pinned MegaMek 48fcb2f64: BLKInfantryFile.java:277-339,
 * ProstheticEnhancementType.java:44-63,211-232, ConvInfantry.java:2247-2249,2284-2286.
 */
export function parseInfantryProstheticEnhancements(
  tags: Readonly<Record<string, string | string[]>>,
  slots: readonly ProstheticSlot[] = ALL_PROSTHETIC_SLOTS,
): {
  readonly prostheticEnhancements: Record<string, string>;
  readonly prostheticEnhancementCounts: Record<string, number>;
} {
  const prostheticEnhancements: Record<string, string> = {};
  const prostheticEnhancementCounts: Record<string, number> = {};
  for (const slot of slots) {
    const key =
      slot === 'prostheticEnhancement1' && !('prostheticEnhancement1' in tags)
        ? 'prostheticEnhancement'
        : slot;
    const rawName = firstProstheticTagText(tags[key]);
    if (!rawName) continue;
    const name = rawName.toUpperCase().replace(/[ /]/g, '_');
    if (!(name in PROSTHETIC_DAMAGE))
      throw new Error(`Unknown prosthetic enhancement: ${name}`);
    let count: number;
    if (slot.startsWith('extraneous')) {
      count = 2;
    } else {
      const rawCount = firstProstheticTagText(tags[`${key}Count`]);
      const parsed = rawCount ? Number(rawCount) : 1;
      if (!Number.isInteger(parsed))
        throw new Error(
          `Invalid prosthetic enhancement count for ${key}: ${rawCount}`,
        );
      count = Math.max(0, Math.min(2, parsed));
    }
    if (count === 0) continue;
    prostheticEnhancements[slot] = name;
    prostheticEnhancementCounts[slot] = count;
  }
  return { prostheticEnhancements, prostheticEnhancementCounts };
}

export function infantryProstheticDamage(
  tags: Readonly<Record<string, string | string[]>>,
  augmentations: readonly string[],
): number {
  if (!augmentations.some((a) => a === 'pl_enhanced' || a === 'pl_ienhanced'))
    return 0;
  const { prostheticEnhancements, prostheticEnhancementCounts } =
    parseInfantryProstheticEnhancements(tags, PROSTHETIC_DAMAGE_SLOTS);
  return PROSTHETIC_DAMAGE_SLOTS.reduce((sum, slot) => {
    const name = prostheticEnhancements[slot];
    return name
      ? sum +
          entryAt(PROSTHETIC_DAMAGE, name) *
            entryAt(prostheticEnhancementCounts, slot)
      : sum;
  }, 0);
}
