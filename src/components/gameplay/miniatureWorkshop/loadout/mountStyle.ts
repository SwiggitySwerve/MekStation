/**
 * Presentation family for one mount. Ammunition draws inside by its category;
 * otherwise the identity, the name, then the category decide. Callers with only
 * an identity and a name skip the category.
 * Appearance only: this never feeds equipment rules.
 */
import { EquipmentCategory } from '@/types/equipment/EquipmentCategory';

import type { IMiniatureMount, IMountStyle, MiniatureFamily } from './types';

/** Where a style came from: the identity, the name, the category or nothing. */
export type MountStyleBasis = 'id' | 'name' | 'category' | 'fallback';

export interface IMountStyleMatch {
  readonly style: IMountStyle;
  readonly basis: MountStyleBasis;
}

type Size = IMountStyle['size'];

/** The fields of a mount that choose its style. */
type IStyleInput = Pick<IMiniatureMount, 'equipmentId' | 'name' | 'category'>;

/** Lower-case words, with letter/digit boundaries split ("lrm20" -> "lrm 20"). */
interface IText {
  readonly words: readonly string[];
  /** All letters and digits run together ("isermediumlaser"). */
  readonly squashed: string;
  /** `squashed` without a tech-base or suit prefix and a registry suffix. */
  readonly core: string;
}

function readText(value: string): IText {
  const lower = value.toLowerCase();
  const squashed = lower.replace(/[^a-z0-9]/g, '');
  return {
    words: lower
      .replace(/([a-z])(\d)/g, '$1 $2')
      .replace(/(\d)([a-z])/g, '$1 $2')
      .split(/[^a-z0-9]+/)
      .filter(Boolean),
    squashed,
    core: squashed
      .replace(/^(?:clan|cl|is)?(?:ba)?/, '')
      .replace(/registry$/, ''),
  };
}

const has = (text: IText, ...parts: string[]) =>
  parts.some((part) => text.squashed.includes(part));
const word = (text: IText, ...words: string[]) =>
  words.some((w) => text.words.includes(w));

/** The first number after one of the given (squashed) prefixes. */
function ratingAfter(text: IText, pattern: RegExp): number | undefined {
  const match = pattern.exec(text.squashed);
  return match ? Number(match[1]) : undefined;
}

function sizeWord(text: IText, fallback: Size): Size {
  if (has(text, 'micro', 'small')) return 1;
  if (has(text, 'large')) return 3;
  if (has(text, 'medium')) return 2;
  return fallback;
}

/** Light, medium and heavy jump jets draw at sizes 1, 2 and 3. */
const jumpSize = (text: IText): Size =>
  has(text, 'heavy') ? 3 : sizeWord(text, 1);

const byBand = (rating: number | undefined, low: number, mid: number): Size =>
  rating === undefined ? 1 : rating <= low ? 1 : rating <= mid ? 2 : 3;

function style(
  family: MiniatureFamily,
  size: Size,
  extra: { rating?: number; variant?: string; internal?: boolean } = {},
): IMountStyle {
  return {
    family,
    size,
    ...(extra.rating !== undefined ? { rating: extra.rating } : {}),
    ...(extra.variant !== undefined ? { variant: extra.variant } : {}),
    internal: extra.internal ?? false,
  };
}

const inside = (family: MiniatureFamily, variant?: string) =>
  style(family, 1, { internal: true, variant });

/** Extended-range marker, spelled out or as an "er" prefix (MegaMek "ISERPPC"). */
const isExtendedRange = (text: IText) =>
  word(text, 'er') ||
  has(text, 'extendedrange') ||
  /^er(?:micro|small|medium|large|ppc|flamer|pulse)/.test(text.core);

function firstVariant(
  text: IText,
  rows: readonly (readonly [variant: string, test: (t: IText) => boolean])[],
): string | undefined {
  return rows.find(([, test]) => test(text))?.[0];
}

const MISSILE_TYPES = [
  ['extended', (t: IText) => has(t, 'extendedlrm', 'elrm')],
  ['torpedo', (t: IText) => /(?:lrt|srt)\d|torpedo/.test(t.squashed)],
  ['mml', (t: IText) => has(t, 'mml')],
  ['atm', (t: IText) => has(t, 'atm')],
  ['mrm', (t: IText) => has(t, 'mrm')],
  ['lrm', (t: IText) => has(t, 'lrm')],
  ['srm', (t: IText) => has(t, 'srm')],
  ['narc', (t: IText) => has(t, 'narc')],
  ['thunderbolt', (t: IText) => has(t, 'thunderbolt')],
] as const;

// MegaMek spells some torpedo ids out ("lrtorpedo15", "srtorpedo4").
const TUBES =
  /(?:lrm|srm|mrm|atm|mml|lrt|srt|lrtorpedo|srtorpedo|thunderbolt)(\d+)/;

const isAntiMissile = (text: IText) =>
  has(text, 'antimissile', 'pointdefense') ||
  word(text, 'ams') ||
  /^(?:laser)?ams/.test(text.core) ||
  has(text, 'apds');

function missileFamily(text: IText): IMountStyle | undefined {
  if (isAntiMissile(text)) return undefined;
  const variant = firstVariant(text, MISSILE_TYPES);
  const rocket = has(text, 'rocketlauncher') || /^rl\d/.test(text.core);
  if (!variant && !rocket && !has(text, 'missile', 'aaweapon', 'grenade'))
    return undefined;
  if (!variant && has(text, 'grenade'))
    return style('rocket', 1, { variant: 'grenade' });
  if (rocket) {
    const rating = ratingAfter(text, /(?:rocketlauncher|rl)(\d+)/);
    return style('rocket', byBand(rating, 6, 15), { rating });
  }
  const rating = ratingAfter(text, TUBES);
  const size = byBand(rating, 6, 15);
  const family = has(text, 'streak') ? 'streak' : 'missile';
  return style(family, size, { rating, variant });
}

const SMALL_ARMS = ['rifle', 'pistol', 'smg', 'shotgun', 'carbine'];
const SMALL_ARMS_PARTS =
  /taser|stunstick|stunner|tranq|needler|rivet|crowdbuster|elephantgun|recoilless/;

function ballisticFamily(text: IText): IMountStyle | undefined {
  if (has(text, 'naval', 'capital', 'massdriver'))
    return style('artillery', 3, { variant: 'capital' });
  if (has(text, 'mortar')) {
    const rating = ratingAfter(text, /mortar(\d+)/);
    return style('artillery', byBand(rating, 2, 4), {
      rating,
      variant: 'mortar',
    });
  }
  if (has(text, 'laser', 'plasma', 'ppc')) return undefined;
  if (has(text, 'riflecannon')) {
    const size = has(text, 'heavy') ? 3 : has(text, 'light') ? 1 : 2;
    return style('autocannon', size);
  }
  if (
    (word(text, ...SMALL_ARMS) && !has(text, 'gauss')) ||
    SMALL_ARMS_PARTS.test(text.squashed) ||
    text.core.startsWith('infantry')
  )
    return style('machine-gun', 1, { variant: 'small-arms' });
  // Ammunition returns earlier, so an Arrow IV match here is the launcher.
  if (has(text, 'arrowiv'))
    return style('artillery', 3, { variant: 'arrow-iv' });
  if (has(text, 'longtom', 'sniper', 'artillery')) return style('artillery', 3);
  if (has(text, 'thumper')) return style('artillery', 2);

  const hyper = /^hag\d|hyperassault/.test(text.core);
  if (
    has(text, 'gauss', 'magshot', 'railgun') ||
    hyper ||
    text.core === 'sbgr'
  ) {
    if (hyper) {
      const rating = ratingAfter(text, /hag(\d+)/);
      return style('gauss', byBand(rating, 0, 20), {
        rating,
        variant: 'hyper',
      });
    }
    if (has(text, 'improvedheavy'))
      return style('gauss', 3, { variant: 'improved-heavy' });
    if (has(text, 'heavy')) return style('gauss', 3, { variant: 'heavy' });
    if (has(text, 'light')) return style('gauss', 1, { variant: 'light' });
    if (word(text, 'ap') || has(text, 'apgauss'))
      return style('gauss', 1, { variant: 'ap' });
    if (has(text, 'magshot')) return style('gauss', 1, { variant: 'magshot' });
    if (has(text, 'silverbullet') || text.core === 'sbgr')
      return style('gauss', 2, { variant: 'silver-bullet' });
    return style('gauss', 2);
  }

  if (has(text, 'rotary') || /^rac\d/.test(text.core)) {
    const rating = ratingAfter(text, /(?:ac|autocannon)(\d+)/);
    return style('rotary', byBand(rating, 5, 10), { rating });
  }

  if (has(text, 'autocannon') || /ac\d|lb\d*xac/.test(text.squashed)) {
    const rating =
      ratingAfter(text, /lb(\d+)x/) ??
      ratingAfter(text, /(?:ac|autocannon)(\d+)/);
    const variant = firstVariant(text, [
      ['ultra', (t) => has(t, 'ultra') || /^uac\d/.test(t.core)],
      ['lb-x', (t) => /lb\d*x/.test(t.squashed)],
      ['hyper-velocity', (t) => has(t, 'hypervelocity', 'hvac')],
      ['light', (t) => has(t, 'lightac') || /^(?:ammo)?lac\d/.test(t.core)],
      ['proto', (t) => has(t, 'protomech')],
    ]);
    return style('autocannon', byBand(rating, 5, 10), { rating, variant });
  }

  if (isAntiMissile(text)) return style('machine-gun', 1, { variant: 'ams' });

  const mg = /^(heavy|light|h|l)?mg(a)?$/.exec(text.core);
  if (has(text, 'machinegun') || mg) {
    if (has(text, 'array') || mg?.[2])
      return style('machine-gun', 2, { variant: 'array' });
    if (has(text, 'heavy') || mg?.[1] === 'h')
      return style('machine-gun', 1, { variant: 'heavy' });
    if (has(text, 'light') || mg?.[1] === 'l')
      return style('machine-gun', 1, { variant: 'light' });
    return style('machine-gun', 1);
  }
  return undefined;
}

function energyFamily(text: IText): IMountStyle | undefined {
  if (has(text, 'plasma'))
    return style('ppc', has(text, 'cannon') ? 3 : 2, { variant: 'plasma' });
  if (has(text, 'tsemp')) return style('ppc', 3, { variant: 'emp' });
  if (has(text, 'ppc', 'particleprojector', 'particlecannon')) {
    // "Enhanced ER PPC" is the Enhanced PPC (MegaMek "CLWERPPC"), not an ER PPC.
    const variant = firstVariant(text, [
      ['enhanced', (t) => has(t, 'enhanced') || /^werppc/.test(t.core)],
      ['er', isExtendedRange],
      ['heavy', (t) => has(t, 'heavy')],
      ['light', (t) => has(t, 'light')],
      ['snub', (t) => has(t, 'snub')],
    ]);
    const size = variant === 'heavy' ? 3 : variant === 'light' ? 1 : 2;
    return style('ppc', size, { variant });
  }
  if (has(text, 'flamer') || has(text, 'fluidgun')) {
    const variant = firstVariant(text, [
      ['heavy', (t) => has(t, 'heavy')],
      ['er', isExtendedRange],
      ['fluid', (t) => has(t, 'fluidgun')],
    ]);
    return style('flamer', variant === 'heavy' ? 2 : 1, { variant });
  }
  if (!has(text, 'laser', 'blazer')) return undefined;
  if (isAntiMissile(text)) return style('laser', 1, { variant: 'ams' });
  // The combat profile spells out the catalog ID's VSP designation.
  if (has(text, 'vsp', 'variablespeedpulse'))
    return style('laser', sizeWord(text, 2), { variant: 'vsp' });
  if (has(text, 'pulse')) {
    const variant = firstVariant(text, [
      ['x-pulse', (t) => has(t, 'xpulse')],
      ['er', isExtendedRange],
    ]);
    return style('pulse', sizeWord(text, 2), { variant });
  }
  const variant = firstVariant(text, [
    ['er', isExtendedRange],
    ['improved-heavy', (t) => has(t, 'improvedheavy')],
    ['heavy', (t) => has(t, 'heavy')],
    ['re-engineered', (t) => has(t, 'reengineered')],
    ['chemical', (t) => has(t, 'chemical')],
    ['bombast', (t) => has(t, 'bombast')],
    ['blazer', (t) => has(t, 'blazer')],
  ]);
  return style('laser', sizeWord(text, variant === 'blazer' ? 3 : 2), {
    variant,
  });
}

/** Melee parts, first match wins; a subtype marks a clear match, other tools keep none. */
const MELEE: readonly (readonly [
  part: string,
  size: Size,
  variant?: string,
])[] = [
  ['claw', 1, 'claw'],
  ['manipulator', 1],
  ['cuttingtorch', 1],
  ['spotwelder', 1],
  ['melee', 2],
  ['club', 2],
  ['salvagearm', 2],
  ['bulldozer', 3],
  ['talon', 1],
  ['spike', 1],
  ['blade', 1, 'blade'],
  ['hatchet', 2, 'hatchet'],
  ['sword', 2, 'blade'],
  ['mace', 2, 'mace'],
  ['flail', 2],
  ['lance', 2],
  ['chainwhip', 2],
  ['saw', 2, 'saw'],
  ['ramplate', 2],
  ['piledriver', 2],
  ['drill', 2, 'drill'],
  ['rockcutter', 2],
  ['wreckingball', 3],
  ['backhoe', 3],
];

/** Systems kept inside the body (no exterior part of their own). */
const SYSTEMS = [
  'masc',
  'tsm',
  'myomer',
  'supercharger',
  'gyro',
  'cockpit',
  'actuator',
  'lifesupport',
  'fueltank',
  'environmentalsealing',
  'poweramplifier',
];
const STRUCTURE = [
  'endosteel',
  'endocomposite',
  'ferro',
  'armor',
  'structure',
  'reinforced',
  'composite',
  'ablative',
  'reactive',
  'reflective',
  'hardened',
];
const ELECTRONICS = [
  'ecm',
  'computer',
  'targeting',
  'communications',
  'commandconsole',
  'dronecontrol',
  'cews',
  'watchdog',
  'guardian',
  'angel',
  'nullsignature',
  'voidsignature',
  'chameleon',
  'stealth',
  'artemis',
  'apollo',
  'blueshield',
  'electronicwarfare',
  'firecontrol',
];
const SENSORS =
  /probe|beagle|bloodhound|sensor|searchlight|imager|camera|radar/;
/** Add-ons that work through a weapon; they never draw a barrel of their own. */
const WEAPON_ADDONS = ['capacitor', 'laserinsulator', 'pulsemodule'];
/** Fire-control systems named after the launcher they guide ("Apollo MRM FCS"). */
const isFireControl = (text: IText) => word(text, 'fcs');

/** TAG designators: a "tag" word or a squashed identity ending in it. */
const isDesignator = (text: IText) =>
  word(text, 'tag') || /tag$/.test(text.core);

/** TAG designators, searchlights and light probes differ from the probe default. */
const SENSOR_TYPES = [
  ['light-tag', (t: IText) => isDesignator(t) && has(t, 'light')],
  ['tag', isDesignator],
  ['searchlight', (t: IText) => has(t, 'searchlight')],
  ['light', (t: IText) => has(t, 'light')],
] as const;

/** Identity or name words to a style, or undefined when nothing is recognised. */
function fromText(text: IText): IMountStyle | undefined {
  if (has(text, 'ammo', 'ammunition')) return inside('ammo');
  if (has(text, 'heatsink', 'radiator')) {
    const variant = firstVariant(text, [
      ['double', (t) => has(t, 'double')],
      ['compact', (t) => has(t, 'compact')],
      ['laser', (t) => has(t, 'laser')],
    ]);
    return inside('heat-sink', variant);
  }
  if (has(text, 'jumpjet', 'jumpbooster', 'partialwing') || word(text, 'umu')) {
    const variant = firstVariant(text, [
      ['improved', (t) => has(t, 'improved')],
      ['wing', (t) => has(t, 'partialwing')],
    ]);
    return style('jump', jumpSize(text), { variant });
  }
  if (word(text, 'case') || /^case/.test(text.core)) return inside('structure');
  if (has(text, ...STRUCTURE)) return inside('structure');
  // Engine IDs can be joined to a prefix. "Re-engineered" describes a laser.
  if (has(text, ...SYSTEMS) || /engine(?!ered)/.test(text.squashed))
    return inside('utility');
  if (has(text, 'shield') && !has(text, 'blueshield', 'chameleon'))
    return style('shield', sizeWord(text, 2));
  // The C3 remote sensor launcher is a catalog missile weapon.
  if (text.core === 'c3remotesensorlauncher')
    return CATEGORY_FAMILY[EquipmentCategory.MISSILE_WEAPON];
  if (
    /^[bn]?c3/.test(text.core) ||
    /(?:^| )c 3(?: |$)/.test(text.words.join(' '))
  )
    return inside('electronics');
  if (isDesignator(text) || SENSORS.test(text.squashed))
    return style('sensor', 1, { variant: firstVariant(text, SENSOR_TYPES) });
  if (/^[abm]pods?$|antibattlearmorpod|antipersonnelpod/.test(text.core))
    return style('rocket', 1, { variant: 'pod' });
  if (has(text, ...WEAPON_ADDONS)) return inside('utility');
  if (isFireControl(text)) return inside('electronics');
  const missile = missileFamily(text);
  if (missile) return missile;
  const ballistic = ballisticFamily(text);
  if (ballistic) return ballistic;
  const energy = energyFamily(text);
  if (energy) return energy;
  const melee = MELEE.find(([part]) => has(text, part));
  // A named size (small, medium, large) wins over the family default.
  if (melee)
    return style('melee', sizeWord(text, melee[1]), { variant: melee[2] });
  if (has(text, ...ELECTRONICS)) return inside('electronics');
  return undefined;
}

const CATEGORY_FAMILY: Readonly<Record<EquipmentCategory, IMountStyle>> = {
  [EquipmentCategory.ENERGY_WEAPON]: style('laser', 1),
  [EquipmentCategory.BALLISTIC_WEAPON]: style('autocannon', 1),
  [EquipmentCategory.MISSILE_WEAPON]: style('missile', 1),
  [EquipmentCategory.ARTILLERY]: style('artillery', 3),
  [EquipmentCategory.CAPITAL_WEAPON]: style('artillery', 3, {
    variant: 'capital',
  }),
  [EquipmentCategory.AMMUNITION]: inside('ammo'),
  [EquipmentCategory.ELECTRONICS]: inside('electronics'),
  [EquipmentCategory.PHYSICAL_WEAPON]: style('melee', 2),
  [EquipmentCategory.MOVEMENT]: inside('utility'),
  [EquipmentCategory.STRUCTURAL]: inside('structure'),
  [EquipmentCategory.MISC_EQUIPMENT]: inside('utility'),
};

/** The style and which input decided it. */
export function describeMountStyle(item: IStyleInput): IMountStyleMatch {
  // Only live mounts carry a category; ammunition must never draw as a weapon.
  if (item.category === EquipmentCategory.AMMUNITION)
    return { style: inside('ammo'), basis: 'category' };
  const byId = fromText(readText(item.equipmentId));
  if (byId) return { style: byId, basis: 'id' };
  const byName = fromText(readText(item.name));
  if (byName) return { style: byName, basis: 'name' };
  if (item.category && item.category in CATEGORY_FAMILY)
    return { style: CATEGORY_FAMILY[item.category], basis: 'category' };
  return { style: inside('utility'), basis: 'fallback' };
}

export function mountStyle(item: IStyleInput): IMountStyle {
  return describeMountStyle(item).style;
}
