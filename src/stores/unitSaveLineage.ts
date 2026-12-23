/**
 * The one lineage rule: the original (`sourceDefinition`) every editable
 * family's editor records when it opens a definition and writes when it saves
 * to the library. Compare reads only this record, so it is an exact stock id
 * or an exact saved revision, never inferred from names, and a saved design is
 * never its own original. Lineage is metadata only: no draft or library
 * fingerprint includes it.
 *
 * @spec openspec/changes/complete-designer-journey/specs/unit-comparison/spec.md
 */
import type { IUnitDefinitionReference } from '@/types/unit/UnitDefinition';

import type { IUnitSaveMetadata } from './unitSaveState';

/** Whether `recorded` names the saved design `unitId` itself. */
function recordsUnit(
  recorded: IUnitDefinitionReference | undefined,
  unitId: string | undefined,
): boolean {
  return (
    recorded?.source === 'custom' &&
    unitId !== undefined &&
    recorded.id === unitId
  );
}

/**
 * The original an editor records on open: the definition's own validated
 * record, else the stock definition it opened. A saved design without a
 * record (or one recording itself) records nothing: its library receipt is
 * its identity. The family travels as the saved document's own `family`.
 */
export function getLoadedLineage(
  recorded: IUnitDefinitionReference | undefined,
  opened: IUnitDefinitionReference,
): IUnitDefinitionReference | undefined {
  if (
    recorded !== undefined &&
    !(opened.source === 'custom' && recordsUnit(recorded, opened.id))
  ) {
    return { ...recorded };
  }
  return opened.source === 'canonical'
    ? { source: 'canonical', id: opened.id }
    : undefined;
}

/**
 * The original a library write to `targetId` records (`undefined` targets a
 * new library unit). A recorded stock definition or another library unit is
 * kept exactly. A write back to the tab's own library unit (its receipt) keeps
 * what was recorded; a write to any other unit records the exact revision this
 * tab last loaded or saved when nothing else was recorded. Neither the tab's
 * own unit nor the target is ever recorded as its own original.
 */
export function getLibrarySaveLineage(
  state: Pick<IUnitSaveMetadata, 'sourceDefinition' | 'librarySave'>,
  targetId: string | undefined,
): IUnitDefinitionReference | undefined {
  const { sourceDefinition: recorded, librarySave: receipt } = state;
  const kept =
    recordsUnit(recorded, receipt?.id) || recordsUnit(recorded, targetId)
      ? undefined
      : recorded;
  if (receipt === undefined || targetId === receipt.id) return kept;
  return kept ?? { source: 'custom', id: receipt.id, version: receipt.version };
}

/**
 * The recorded original in the saved contract's shape (`source`, `id`,
 * optional saved `version`). The family travels as the document's own
 * `family`, so a stray reference family never reaches the strict contract
 * field.
 */
export function savedSourceDefinition(
  recorded: IUnitDefinitionReference | undefined,
): { sourceDefinition?: IUnitDefinitionReference } {
  if (recorded === undefined) return {};
  return {
    sourceDefinition: {
      source: recorded.source,
      id: recorded.id,
      ...(recorded.version === undefined ? {} : { version: recorded.version }),
    },
  };
}
