/** Fixed-wing support BLK fixtures shared by the source rule tests. */

import type { IBlkDocument } from '@/types/formats/BlkFormat';

import { FixedWingSupportUnitHandler } from '@/services/units/handlers/FixedWingSupportUnitHandler';

import { parseBlkOrThrow } from './editorMass.liveFidelity.test-helpers';

type BlkTags = Readonly<Record<string, string | undefined>>;

/** Writes the tags as BLK text; a tag set to undefined is left out. */
export function blkText(tags: BlkTags): string {
  return Object.entries(tags)
    .filter((entry): entry is [string, string] => entry[1] !== undefined)
    .map(([tag, value]) => `<${tag}>\n${value}\n</${tag}>`)
    .join('\n\n');
}

export function parseBlkTags(tags: BlkTags): IBlkDocument {
  return parseBlkOrThrow(blkText(tags));
}

const fwsHandler = new FixedWingSupportUnitHandler();

export function importAndValidate(doc: IBlkDocument, validationYear?: number) {
  const parsed = fwsHandler.parse(doc);
  if (!parsed.success) {
    throw new Error(
      `FWS handler parse failed: ${JSON.stringify(parsed.error)}`,
    );
  }
  return {
    unit: parsed.data.unit,
    validation: fwsHandler.validate(
      parsed.data.unit,
      validationYear !== undefined ? { validationYear } : undefined,
    ),
  };
}
