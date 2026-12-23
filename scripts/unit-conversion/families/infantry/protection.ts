/**
 * Armor, augmentations and prosthetics of a platoon, in the load order of
 * BLKInfantryFile and with ConvInfantry.calcDamageDivisor without crew skill.
 */
import {
  ALL_PROSTHETIC_SLOTS,
  INFANTRY_ARMOR_FLAG_TAGS,
} from '@/types/unit/InfantryInterfaces';
import armorKits from '@/utils/construction/infantry/armorKitDefinitions.json';
import { PROSTHETIC_DAMAGE } from '@/utils/construction/infantry/infantryBVFactors';
import {
  getInfantryKitDivisor,
  resolveInfantryArmorFlags,
} from '@/utils/construction/infantry/nativeArmorKits';

import type { BlkTags } from '../../source';

import { getText } from '../../blk-fields';
import { Float } from '../../json';
import { SourceError, filledLines, repr } from '../../python-values';
import { infantryNumber, infantryNumberOr } from './number';

const AUGMENTATIONS: ReadonlySet<string> = new Set(
  (
    'artificial_pain_shunt vdni bvdni pl_enhanced pl_ienhanced pl_masc pl_extra_limbs pl_tail pl_glider pl_flight ' +
    'cyber_imp_audio cyber_imp_visual cyber_imp_laser cyber_imp_tele mm_implants enh_mm_implants comm_implant ' +
    'boost_comm_implant dermal_armor tsm_implant filtration_implants gas_effuser_pheromone gas_effuser_toxin ' +
    'dermal_camo_armor triple_core_processor suicide_implants proto_dni ei_implant'
  ).split(' '),
);

/** The kit of a name or alias, with its generated damage divisor. */
function findKit(name: string) {
  const lower = name.toLowerCase();
  const divisor = getInfantryKitDivisor(name);
  const kit = armorKits.find((item) =>
    [item.name, ...item.aliases].some((alias) => alias.toLowerCase() === lower),
  );
  return kit && divisor !== undefined ? { name: kit.name, divisor } : undefined;
}

/** The divisor that the file states: `armordivisor` (with a fraction) wins over `InfantryArmor`. */
function customDivisor(tags: BlkTags): number | Float {
  const whole = infantryNumberOr(tags, 'InfantryArmor', 1);
  const divisor = tags.has('armordivisor')
    ? new Float(
        infantryNumber('armordivisor', tags.get('armordivisor'), {
          integer: false,
        }),
      )
    : whole;
  if ((divisor instanceof Float ? divisor.value : divisor) <= 0)
    throw new SourceError('Infantry armor damage divisor must be positive');
  return divisor;
}

function readAugmentations(tags: BlkTags): string[] {
  const names = filledLines(String(tags.get('augmentation') ?? ''));
  if (names.some((name) => !AUGMENTATIONS.has(name)))
    throw new SourceError(`Unsupported infantry augmentations: ${repr(names)}`);
  return names;
}

/** The prosthetic of each slot and its count; an extraneous pair is always two. */
function readProsthetics(tags: BlkTags) {
  const enhancements: Record<string, string> = {};
  const counts: Record<string, number> = {};
  for (const slot of ALL_PROSTHETIC_SLOTS) {
    const key =
      slot === 'prostheticEnhancement1' && !tags.has(slot)
        ? 'prostheticEnhancement'
        : slot;
    const value = tags.get(key);
    if (value === undefined) continue;
    const enhancement = String(value).toUpperCase().replace(/[/ ]/g, '_');
    if (!Object.hasOwn(PROSTHETIC_DAMAGE, enhancement))
      throw new SourceError(`Unsupported infantry ${key}: ${repr(value)}`);
    enhancements[slot] = enhancement;
    counts[slot] = slot.startsWith('extraneous')
      ? 2
      : infantryNumberOr(tags, `${key}Count`, 1, { minimum: 1 });
  }
  return { enhancements, counts };
}

interface Protection {
  readonly armorKit: string | null;
  readonly customArmorDamageDivisor: number | Float;
  readonly damageDivisor: Float;
  readonly armorFlags: readonly string[];
  readonly effectiveArmorFlags: readonly string[];
  readonly augmentations: readonly string[];
  readonly prostheticEnhancements: Readonly<Record<string, string>>;
  readonly prostheticEnhancementCounts: Readonly<Record<string, number>>;
}

/** The protection facts of a platoon, checked in the order that decides which error is reported. */
export function readProtection(
  tags: BlkTags,
  troopers: readonly string[],
  beastDivisor: number,
): Protection {
  const custom = customDivisor(tags);
  const customValue = custom instanceof Float ? custom.value : custom;
  const armorFlags = INFANTRY_ARMOR_FLAG_TAGS.filter((flag) => tags.has(flag));
  const augmentations = readAugmentations(tags);
  const prosthetics = readProsthetics(tags);

  const legacyKit = tags.has('armorKit')
    ? String(tags.get('armorKit'))
    : undefined;
  if (legacyKit !== undefined && !findKit(legacyKit))
    throw new SourceError(`Unknown infantry armor kit: ${repr(legacyKit)}`);
  // The legacy kit is equipped before Troopers Equipment; Java applies the first kit.
  const names = legacyKit === undefined ? troopers : [legacyKit, ...troopers];
  const kit = names.map(findKit).find((found) => found !== undefined);

  let divisor = kit ? kit.divisor : customValue;
  const hasArmor =
    kit !== undefined ||
    customValue !== 1 ||
    armorFlags.length > 0 ||
    getText(tags, 'armor_name') !== undefined;
  if (!hasArmor && augmentations.includes('tsm_implant')) divisor = 0.5;
  if (divisor === 0.5 && augmentations.includes('dermal_camo_armor'))
    divisor = 1;
  if (augmentations.includes('dermal_armor')) divisor += 1;

  return {
    armorKit: kit?.name ?? null,
    customArmorDamageDivisor: custom,
    damageDivisor: new Float(divisor * beastDivisor),
    armorFlags,
    effectiveArmorFlags: resolveInfantryArmorFlags(kit?.name, armorFlags),
    augmentations,
    prostheticEnhancements: prosthetics.enhancements,
    prostheticEnhancementCounts: prosthetics.counts,
  };
}
