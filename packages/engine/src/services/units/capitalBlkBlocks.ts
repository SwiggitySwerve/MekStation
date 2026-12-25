/**
 * Reads the blocks of a capital ship's parsed BLK document for
 * `capitalSourceRules`. The BLK importer and the unit handlers both use it.
 */
import type { IBlkDocument } from '@/types/formats/BlkFormat';
import type { UnitType } from '@/types/unit/BattleMechInterfaces';

import {
  capitalJumpFields,
  type ICapitalBlocks,
  type ICapitalJumpFields,
} from './capitalSourceRules';
import {
  BlkProjectionError,
  findRawTag,
  parseStrictInt,
} from './importBLKDefinition.helpers';

/** A block's text, or undefined when the file lacks it or leaves it empty. */
export function blockText(
  document: IBlkDocument,
  name: string,
): string | undefined {
  const raw = findRawTag(document.rawTags, name);
  return (Array.isArray(raw) ? raw.join('\n') : raw)?.trim() || undefined;
}

/** A block's non-empty lines. */
export function blockLines(document: IBlkDocument, name: string): string[] {
  return (blockText(document, name) ?? '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
}

/** A block's number cut towards zero, or undefined when it has none. */
export function blockNumber(
  document: IBlkDocument,
  name: string,
): number | undefined {
  const value = Number(blockText(document, name) ?? Number.NaN);
  return Number.isFinite(value) ? Math.trunc(value) : undefined;
}

export function capitalBlocks(document: IBlkDocument): ICapitalBlocks {
  return {
    has: (name) => findRawTag(document.rawTags, name) !== undefined,
    required: (name) => {
      const value = blockNumber(document, name);
      if (value === undefined)
        throw new BlkProjectionError(`Missing required BLK block <${name}>`);
      return value;
    },
    optional: (name) => blockNumber(document, name) ?? 0,
  };
}

/** The diameters of the `grav_decks` block (BLKWarshipFile.java:206-209). */
export function statedGravDecks(document: IBlkDocument): number[] {
  return blockLines(document, 'grav_decks').map((line) =>
    parseStrictInt(line, 'grav_decks', 0, 100000),
  );
}

/** The K-F, deck and collar fields of a JumpShip, WarShip or Space Station. */
export function capitalDocumentJumpFields(
  document: IBlkDocument,
  unitType: UnitType,
): ICapitalJumpFields {
  return capitalJumpFields(
    capitalBlocks(document),
    unitType,
    () => statedGravDecks(document),
    document.transporters ?? [],
  );
}
