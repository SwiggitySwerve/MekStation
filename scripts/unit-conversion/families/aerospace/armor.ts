/** Aircraft armor: the armor identity, its BAR rating and the per-arc codes of patchwork armor. */
import arcs from '@/types/formats/blk-aerospace-armor.json';

import type { JsonObject } from '../../json';
import type { BlkTags } from '../../source';

import {
  barArmorFields,
  loadArmorCode,
  parseArmorArray,
  parseSourceInteger,
} from '../../blk-fields';
import { blkArmorType } from '../../tables';

/** The arc order of a BLK `<armor>` block; Small Craft have sides instead of wings. */
export const FIGHTER_ARCS: readonly string[] = arcs.fighter;
export const SMALL_CRAFT_ARCS: readonly string[] = arcs.largeCraft;

/** The `<armor>` numbers by arc; an arc without a line is left out. */
export function armorByArc(
  tags: BlkTags,
  names: readonly string[],
): JsonObject {
  const values = parseArmorArray(tags.get('armor') || tags.get('Armor'));
  return Object.fromEntries(
    values.slice(0, names.length).map((value, index) => [names[index], value]),
  );
}

export interface AerospaceArmor extends JsonObject {
  readonly type: string;
  readonly typeByArc?: ReadonlyMap<string, number>;
}

const ARC_TYPE_SUFFIX = '_armor_type';

/** The raw armor code of each `<Arc_armor_type>` block, by arc. */
function typeByArc(tags: BlkTags): ReadonlyMap<string, number> | undefined {
  const codes = new Map<string, number>();
  for (const [name, value] of tags)
    if (name.endsWith(ARC_TYPE_SUFFIX))
      codes.set(
        name
          .slice(0, -ARC_TYPE_SUFFIX.length)
          .toUpperCase()
          .replaceAll(' ', '_'),
        parseSourceInteger(name, value),
      );
  // The unarmored fuselage keeps its raw -1 and is not decoded.
  for (const [arc, code] of codes) if (arc !== 'FUSELAGE') blkArmorType(code);
  return codes.size > 0 ? codes : undefined;
}

/** `readsBarRating` is true only for the loader of fixed-wing support units. */
export function aerospaceArmor(
  tags: BlkTags,
  readsBarRating = true,
): AerospaceArmor {
  const raw = tags.get('armor_type');
  const code = raw === undefined ? 0 : parseSourceInteger('armor_type', raw);
  return {
    type: blkArmorType(loadArmorCode(tags, code)),
    ...barArmorFields(tags, code, readsBarRating),
    typeByArc: typeByArc(tags),
  };
}
