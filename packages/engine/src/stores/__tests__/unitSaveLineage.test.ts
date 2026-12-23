/**
 * The one lineage rule every editable family uses on open and on library save.
 *
 * @spec openspec/changes/complete-designer-journey/specs/unit-comparison/spec.md
 */
import type { ILibrarySaveReceipt } from '../unitSaveState';

import {
  getLibrarySaveLineage,
  getLoadedLineage,
  savedSourceDefinition,
} from '../unitSaveLineage';

const STOCK = { source: 'canonical', id: 'locust-lct-1l' } as const;
const receipt = (id: string, version: number): ILibrarySaveReceipt => ({
  id,
  version,
  fingerprint: '{}',
});

describe('getLoadedLineage', () => {
  it('records a stock open by its exact id, without the reference family', () => {
    expect(
      getLoadedLineage(undefined, {
        source: 'canonical',
        id: 'manticore-heavy-tank',
        family: 'vehicles',
      }),
    ).toEqual({ source: 'canonical', id: 'manticore-heavy-tank' });
  });

  it('keeps the original a saved design recorded', () => {
    const recorded = { source: 'custom', id: 'design-a', version: 2 } as const;
    expect(
      getLoadedLineage(recorded, { source: 'custom', id: 'copy', version: 1 }),
    ).toEqual(recorded);
  });

  it('records nothing for a saved design without a record or recording itself', () => {
    const opened = { source: 'custom', id: 'design-a', version: 3 } as const;
    expect(getLoadedLineage(undefined, opened)).toBeUndefined();
    expect(
      getLoadedLineage(
        { source: 'custom', id: 'design-a', version: 2 },
        opened,
      ),
    ).toBeUndefined();
  });
});

describe('getLibrarySaveLineage', () => {
  it('keeps a recorded stock original on a new unit and an overwrite', () => {
    const state = { sourceDefinition: STOCK, librarySave: receipt('a', 2) };
    expect(getLibrarySaveLineage(state, undefined)).toBe(STOCK);
    expect(getLibrarySaveLineage(state, 'a')).toBe(STOCK);
  });

  it('records the exact revision a copy came from', () => {
    expect(
      getLibrarySaveLineage({ librarySave: receipt('a', 2) }, undefined),
    ).toEqual({ source: 'custom', id: 'a', version: 2 });
  });

  it('never records the unit being overwritten as its own original', () => {
    // A browser draft persisted before reopen dropped the self-reference.
    const stale = {
      sourceDefinition: { source: 'custom', id: 'a', version: 1 } as const,
      librarySave: receipt('a', 1),
    };
    expect(getLibrarySaveLineage(stale, 'a')).toBeUndefined();
    expect(
      getLibrarySaveLineage(
        { sourceDefinition: { source: 'custom', id: 'b' } },
        'b',
      ),
    ).toBeUndefined();
  });

  it('records nothing for a first save without an original', () => {
    expect(getLibrarySaveLineage({}, undefined)).toBeUndefined();
  });
});

describe('savedSourceDefinition', () => {
  it('writes only the strict contract fields', () => {
    expect(
      savedSourceDefinition({
        source: 'canonical',
        id: 'centaur',
        family: 'protomechs',
      }),
    ).toEqual({ sourceDefinition: { source: 'canonical', id: 'centaur' } });
    expect(savedSourceDefinition(undefined)).toEqual({});
  });
});
