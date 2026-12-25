/**
 * The readable form of a part name that carries an internal id: an ammunition
 * bin, a structure location or a trooper's replacement. Saved ids and names are not changed.
 */
import { getEquipmentEntry } from '@/utils/construction/equipmentBV/resolution';

/** The short location codes some unit files use. */
const SHORT: Readonly<Record<string, string>> = {
  hd: 'head',
  ct: 'center_torso',
  lt: 'left_torso',
  rt: 'right_torso',
  la: 'left_arm',
  ra: 'right_arm',
  ll: 'left_leg',
  rl: 'right_leg',
  cl: 'center_leg',
};

const locationKey = (location: string): string =>
  SHORT[location.toLowerCase()] ?? location.toLowerCase();

/** `left_leg` or `LL` as "Left Leg". */
function locationWords(location: string): string {
  return locationKey(location)
    .split(/[_ -]+/)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
}

/** The location an ammunition bin sits in, `left_torso`; none for one shot. */
export function ammoBinPlace(binId: string): string | undefined {
  const [, location] = /^([a-z_]+)-\d+-/i.exec(binId) ?? [];
  return location && locationKey(location);
}

/**
 * "AC/20 Ammo, Left Torso" for the bin `left_torso-0-ac-20-ammo`; a second bin
 * of one slot ends in `-2`. "SRM 4 Ammo" for the round of a one-shot weapon,
 * `one-shot-srm-4-1`, which sits in no location. Undefined for an id that names
 * no catalog ammunition or weapon.
 */
export function ammoBinTitle(binId: string): string | undefined {
  const oneShot = /^one-shot-(.+)-\d+$/.exec(binId)?.[1];
  if (oneShot) {
    const weapon = getEquipmentEntry(oneShot);
    return weapon && `${weapon.name} Ammo`;
  }
  const [, location, ammoId] = /^([a-z_]+)-\d+-(.+)$/i.exec(binId) ?? [];
  if (!location || !ammoId) return undefined;
  const ammo =
    getEquipmentEntry(ammoId) ?? getEquipmentEntry(ammoId.replace(/-\d$/, ''));
  return ammo && `${ammo.name}, ${locationWords(location)}`;
}

/**
 * The name of a bin of a battle. A bin whose id names no catalog ammunition
 * goes by the weapon it feeds; a one-shot round sits in no location.
 */
export function ammoBinLabel({
  binId,
  weaponType,
  location,
}: {
  readonly binId: string;
  readonly weaponType: string;
  readonly location: string;
}): string {
  const fed = getEquipmentEntry(weaponType)?.name ?? weaponType;
  return (
    ammoBinTitle(binId) ??
    (location === 'none'
      ? `${fed} Ammo`
      : `${fed} Ammo, ${locationWords(location)}`)
  );
}

/** "Ammo Rounds (id)" as it came for an id with no name. */
function ammoBinName(binId: string): string {
  if (binId === 'Any') return 'Ammo Rounds';
  return ammoBinTitle(binId) ?? `Ammo Rounds (${binId})`;
}

const structureName = (location: string): string =>
  location === 'Any'
    ? 'Internal Structure'
    : `Internal Structure, ${locationWords(location)}`;

/** `text` with every unit called by its name instead of its id. */
export function withUnitNames(
  text: string,
  units: readonly { readonly unitId: string; readonly unitName: string }[],
): string {
  return units.reduce(
    (said, { unitId, unitName }) =>
      said.includes(unitId)
        ? said
            .split(/([\w-]+(?:[:.]+[\w-]+)*)/)
            .map((word) => (word === unitId ? unitName : word))
            .join('')
        : said,
    text,
  );
}

/**
 * `text` (a part name, a bare part id, or a sentence naming parts) with every
 * ammunition bin and structure location written in words. Older entries also
 * count "1 units".
 */
export function displayPartNames(text: string): string {
  return text
    .replace(/(?<=^Daily maintenance for )1 units$/, '1 unit')
    .replace(/^replacement-trooper$/, 'Replacement Troopers')
    .replace(/^battle-armor(?:-pt)?$/, 'Battle Armor Points')
    .replace(/Ammo Rounds \(([^()]*)\)/g, (_, bin: string) => ammoBinName(bin))
    .replace(/Internal Structure \(([^()]*)\)/g, (_, at: string) =>
      structureName(at),
    )
    .replace(/^internal-structure-([a-z_]+)$/, (_, at: string) =>
      structureName(at),
    )
    .replace(/^ammo-([a-z_]+-\d+-.+)$/, (_, bin: string) => ammoBinName(bin));
}
