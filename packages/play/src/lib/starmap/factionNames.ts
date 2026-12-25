/**
 * The one place that turns the faction name a contract, a standing or a
 * campaign keeps into MegaMek's codes and back. Ten names are older than the
 * star map and some stand for two realms; every other faction goes by its name
 * in the data. Without the loaded map only the ten and ComStar are known.
 */
import { CLAN_EMPLOYERS } from '@/lib/campaign/contracts/contractMarketConstants';

import { isStarMapLoaded, starMap } from './starMap';

/** MegaMek's code of the realm a company of an older name is at home in. */
export const CONTRACT_FACTION_CODES = {
  davion: 'FS',
  steiner: 'LA',
  liao: 'CC',
  marik: 'FWL',
  kurita: 'DC',
  wolf: 'CW',
  'jade falcon': 'CJF',
  'ghost bear': 'CGB',
} as const;

/**
 * Every code a kept name stands for. The Federated Commonwealth ('FC') is
 * both Davion and Steiner; Kell Hounds and Wolf's Dragoons hold no realm.
 */
const KEPT_NAMES: readonly (readonly [string, readonly string[]])[] = [
  ['Davion', [CONTRACT_FACTION_CODES.davion, 'FC']],
  ['Steiner', [CONTRACT_FACTION_CODES.steiner, 'FC']],
  ['Liao', [CONTRACT_FACTION_CODES.liao]],
  ['Marik', [CONTRACT_FACTION_CODES.marik]],
  ['Kurita', [CONTRACT_FACTION_CODES.kurita]],
  ['Wolf', [CONTRACT_FACTION_CODES.wolf, 'CWE']],
  ['Jade Falcon', [CONTRACT_FACTION_CODES['jade falcon']]],
  ['Ghost Bear', [CONTRACT_FACTION_CODES['ghost bear'], 'RD']],
  ['Kell Hounds', []],
  ["Wolf's Dragoons", []],
  ['ComStar', ['CS']],
];

/**
 * Where a contract's word is not the data's name, and the data's names of the
 * sides that hold no systems, which a follow-up contract needs without the map.
 */
const DATA_NAMES: Readonly<Record<string, string>> = {
  PIR: 'Pirates',
  BAN: 'Bandit Caste',
  REB: 'Rebels',
};

/** The codes behind a faction name; none when the name is unknown. */
export function factionCodesOf(name: string): readonly string[] {
  // A campaign's faction id is lower case, and calls Steiner "lyran" too.
  const wanted = name.toLowerCase().replace(/^lyran$/, 'steiner');
  const kept = KEPT_NAMES.find(([known]) => known.toLowerCase() === wanted);
  if (kept) return kept[1];
  const code =
    Object.keys(DATA_NAMES).find(
      (key) => DATA_NAMES[key]?.toLowerCase() === wanted,
    ) ?? (isStarMapLoaded() ? starMap().factionCode(name) : undefined);
  return code === undefined ? [] : [code];
}

/** The name kept for a faction. 'FC' alone answers Davion. */
export function factionNameOf(code: string): string {
  return (
    KEPT_NAMES.find(([, codes]) => codes.includes(code))?.[0] ??
    DATA_NAMES[code] ??
    (isStarMapLoaded() ? starMap().factionName(code) : undefined) ??
    code
  );
}

export function isClanFaction(name: string): boolean {
  return (
    // Known without the map too: "Clan" is somebody of a Clan campaign that
    // does not say which.
    /^(clan\b|raven alliance$)/i.test(name) ||
    CLAN_EMPLOYERS.includes(name) ||
    (isStarMapLoaded() &&
      factionCodesOf(name).some((code) =>
        starMap().factionHasTag(code, 'CLAN'),
      ))
  );
}
