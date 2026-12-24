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

/** `left_leg` or `LL` as "Left Leg". */
function locationWords(location: string): string {
  const key = location.toLowerCase();
  return (SHORT[key] ?? key)
    .split(/[_ -]+/)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
}

/**
 * "AC/20 Ammo, Left Torso" for the bin `left_torso-0-ac-20-ammo`; a second bin
 * of one slot ends in `-2`. Any other id is "Ammo Rounds (id)" as it came.
 */
function ammoBinName(binId: string): string {
  if (binId === 'Any') return 'Ammo Rounds';
  const [, location, ammoId] = /^([a-z_]+)-\d+-(.+)$/i.exec(binId) ?? [];
  if (!location || !ammoId) return `Ammo Rounds (${binId})`;
  const ammo =
    getEquipmentEntry(ammoId) ?? getEquipmentEntry(ammoId.replace(/-\d$/, ''));
  return ammo
    ? `${ammo.name}, ${locationWords(location)}`
    : `Ammo Rounds (${binId})`;
}

const structureName = (location: string): string =>
  location === 'Any'
    ? 'Internal Structure'
    : `Internal Structure, ${locationWords(location)}`;

/**
 * `text` (a part name, a bare part id, or a sentence naming parts) with every
 * ammunition bin and structure location written in words.
 */
export function displayPartNames(text: string): string {
  return text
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
