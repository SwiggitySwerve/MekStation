import { resolveDesignLineage } from '@/pages-modules/compare/designCompareRoute';
import { useTabManagerStore } from '@/stores/useTabManagerStore';
/**
 * The original a library write records in `sourceDefinition`, through the real
 * load helper, save owner and custom-unit routes. Compare reads only this
 * field, so a save must keep the exact stock id or the exact saved revision a
 * copy came from, and never record the design's own library identity as its
 * original.
 */
import { UNIT_TEMPLATES } from '@/unit-editor/unitTemplates';

import {
  editor,
  libraryId,
  openCanonical,
  recorded,
  reopen,
  saveOrThrow as save,
} from './unitLibraryIdentity.test-support';

const STOCK = 'locust-lct-1l';

const openStock = async () => (await openCanonical(STOCK)).id;

function createDesign(): string {
  return useTabManagerStore
    .getState()
    .createTab(UNIT_TEMPLATES.find((t) => t.tonnage === 50)!);
}

describe('a stock-derived design', () => {
  it('records the exact stock id through save as, an edited resave from the stock tab, and an edited resave after reopen', async () => {
    const stockTab = await openStock();
    await save(stockTab, 'LIN-A');
    const id = await libraryId('LIN-A');
    expect((await recorded(id)).sourceDefinition).toEqual({
      source: 'canonical',
      id: STOCK,
    });

    editor(stockTab).getState().setRole('Striker');
    expect((await save(stockTab, 'LIN-A')).version).toBe(2);
    const second = await recorded(id);
    expect(second.sourceDefinition).toEqual({ source: 'canonical', id: STOCK });

    const reopened = await reopen(id);
    editor(reopened).getState().setRole('Scout');
    expect((await save(reopened, 'LIN-A')).version).toBe(3);
    const third = await recorded(id);
    expect(third.sourceDefinition).toEqual({ source: 'canonical', id: STOCK });
    expect(resolveDesignLineage(id, third)).toEqual({
      status: 'known',
      base: { kind: 'stock', id: STOCK, family: 'battlemechs' },
    });
  });

  it('keeps the stock original on a copy saved from a reopened design', async () => {
    await save(await openStock(), 'LIN-A');
    const source = await libraryId('LIN-A');
    await save(await reopen(source), 'LIN-B');
    const copy = await libraryId('LIN-B');
    expect(copy).not.toBe(source);
    expect((await recorded(copy)).sourceDefinition).toEqual({
      source: 'canonical',
      id: STOCK,
    });
  });
});

describe('a player-created design', () => {
  it('records the saved revision a copy came from after an edit and resave', async () => {
    await save(createDesign(), 'P-1');
    const source = await libraryId('P-1');
    const reopened = await reopen(source);
    expect(editor(reopened).getState().sourceDefinition).toBeUndefined();
    editor(reopened).getState().setRole('Scout');
    expect((await save(reopened, 'P-1')).version).toBe(2);
    // An overwrite from a reopened tab never records the unit as its own original.
    expect((await recorded(source)).sourceDefinition).toBeUndefined();

    await save(await reopen(source), 'P-2');
    const copy = await libraryId('P-2');
    const document = await recorded(copy);
    expect(document.sourceDefinition).toEqual({
      source: 'custom',
      id: source,
      version: 2,
    });
    expect(resolveDesignLineage(copy, document)).toEqual({
      status: 'known',
      base: { kind: 'custom', id: source, version: 2 },
    });
  });

  it('records the revision a tab saved before a save as, and keeps it on the copy resave', async () => {
    const tabId = createDesign();
    await save(tabId, 'P-1');
    const source = await libraryId('P-1');
    expect((await recorded(source)).sourceDefinition).toBeUndefined();

    await save(tabId, 'P-2');
    const copy = await libraryId('P-2');
    const lineage = { source: 'custom', id: source, version: 1 };
    expect((await recorded(copy)).sourceDefinition).toEqual(lineage);
    expect(editor(tabId).getState().librarySave).toMatchObject({
      id: copy,
      version: 1,
    });

    editor(tabId).getState().setRole('Scout');
    expect((await save(tabId, 'P-2')).version).toBe(2);
    expect((await recorded(copy)).sourceDefinition).toEqual(lineage);
    // The original library unit never names itself as its original.
    expect((await recorded(source)).sourceDefinition).toBeUndefined();
  });
});
