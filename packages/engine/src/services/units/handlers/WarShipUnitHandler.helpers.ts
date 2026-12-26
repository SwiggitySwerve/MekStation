/**
 * WarShip Unit Handler - Helper Functions
 */

import type { IBlkDocument } from '@/types/formats/BlkFormat';

import {
  BayType,
  type ICrewQuarters,
  type IGravityDeck,
  KFDriveType,
  QuartersType,
} from '@/types/unit/CapitalShipInterfaces';

import { legacyGravDecks } from '../capitalSourceRules';
import {
  DEFAULT_CAPITAL_TRANSPORT_BAY_RULES,
  type ITransportBayTypeRule,
} from './transportBayParsing';
import { getRawTagString } from './unitHandlerShared';

export const WARSHIP_TRANSPORT_BAY_RULES: readonly ITransportBayTypeRule[] = [
  { tokens: ['dropship'], type: BayType.DROPSHIP },
  ...DEFAULT_CAPITAL_TRANSPORT_BAY_RULES,
];

export function parseKFDriveType(
  rawTags: Record<string, string | string[]>,
): KFDriveType {
  const driveType = getRawTagString(rawTags, 'kfdrivetype')?.toLowerCase();
  if (driveType === 'compact') return KFDriveType.COMPACT;
  return KFDriveType.STANDARD;
}

/** Jumpship.java:85,450,472: a deck of this diameter or more is not Standard. */
const SMALLEST_LARGE_DECK = 100;

/** The decks of a file, from the diameters of `grav_decks` and the older counts. */
export function parseGravityDecks(
  rawTags: Record<string, string | string[]>,
): readonly IGravityDeck[] {
  const stated = rawTags['grav_decks'] ?? [];
  const diameters = [
    ...legacyGravDecks({
      has: (name) => rawTags[name] !== undefined,
      required: (name) => getNumericFromRaw(rawTags, name),
    }),
    ...(Array.isArray(stated) ? stated : stated.split('\n'))
      .map((line) => parseInt(line, 10))
      .filter((diameter) => diameter > 0),
  ];
  return diameters.map((diameter) =>
    diameter >= SMALLEST_LARGE_DECK
      ? { size: 'Large', capacity: 200 }
      : { size: 'Standard', capacity: 100 },
  );
}

export function parseQuarters(
  document: IBlkDocument,
): readonly ICrewQuarters[] {
  const quarters: ICrewQuarters[] = [];
  const crew = document.crew || 0;
  const passengers = document.passengers || 0;
  const officers = document.officers || 0;

  if (officers > 0) {
    quarters.push({ type: QuartersType.FIRST_CLASS, capacity: officers });
  }
  if (crew > 0) {
    quarters.push({ type: QuartersType.CREW, capacity: crew });
  }
  if (passengers > 0) {
    quarters.push({ type: QuartersType.SECOND_CLASS, capacity: passengers });
  }

  return quarters;
}

export function getNumericFromRaw(
  rawTags: Record<string, string | string[]>,
  key: string,
): number {
  const value = getRawTagString(rawTags, key);
  return value ? parseInt(value, 10) : 0;
}
