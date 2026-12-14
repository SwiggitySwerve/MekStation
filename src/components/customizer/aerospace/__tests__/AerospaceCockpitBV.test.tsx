/**
 * Regression tests for aerospace cockpit BV modifiers across all three
 * customizer read/record-sheet paths:
 * - AerospaceStatusBar (full and compact)
 * - AerospacePreviewTab (PDF export and Print toolbar actions)
 * - AerospaceRecordSheetPreview (on-canvas preview, standalone and nested)
 *
 * Pinned MegaMek (`48fcb2f64a1b3f2d575707ce5653dad64927b587`):
 * - `megamek/src/megamek/common/units/Aero.java:106-109`:
 *   `COCKPIT_STANDARD = 0`, `COCKPIT_SMALL = 1`,
 *   `COCKPIT_COMMAND_CONSOLE = 2`, `COCKPIT_PRIMITIVE = 3`.
 * - `megamek/src/megamek/common/battleValue/AeroBVCalculator.java:162-181`:
 *   `COCKPIT_SMALL` and `COCKPIT_COMMAND_CONSOLE` apply `0.95` to `baseBV`
 *   after `BVCalculator.java:1159-1166` (`defensiveValue + offensiveValue`).
 */

import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import fs from 'node:fs';
import path from 'node:path';
import React from 'react';

import { getRecordSheetService } from '@/services/printing/RecordSheetService';
import { mapAerospaceDefinitionToState } from '@/services/units/unitLoaderService/aerospaceDefinitionMapper';
import { isDefinitionForFamily } from '@/services/units/unitLoaderService/definitionTypes';
import {
  AerospaceStoreContext,
  createAerospaceStore,
} from '@/stores/useAerospaceStore';
import { UnitContract } from '@/types/contracts';
import { AerospaceCockpitType } from '@/types/unit/AerospaceInterfaces';
import { calculateUnitBV } from '@/utils/construction/bvAdapter';

import { AerospacePreviewTab } from '../AerospacePreviewTab';
import { AerospaceRecordSheetPreview } from '../AerospaceRecordSheetPreview';
import { AerospaceStatusBar } from '../AerospaceStatusBar';

jest.mock('@/services/printing/RecordSheetService', () => {
  const service = {
    extractData: jest.fn((unit: unknown) => unit),
    renderPreview: jest.fn().mockResolvedValue(undefined),
    exportPDF: jest.fn().mockResolvedValue(undefined),
    printRecordSheet: jest.fn().mockResolvedValue(undefined),
  };
  return { getRecordSheetService: () => service };
});

function loadRealAerospaceFixture(fileName: string) {
  const raw = JSON.parse(
    fs.readFileSync(
      path.join(process.cwd(), 'public/data/units/aerospace', fileName),
      'utf8',
    ),
  );
  const canonicalBV = calculateUnitBV(raw);
  const parsed = UnitContract.parse(raw);
  if (!isDefinitionForFamily('aerospace', parsed)) {
    throw new Error(`Expected aerospace fixture: ${fileName}`);
  }
  const state = mapAerospaceDefinitionToState(parsed);
  return { raw, state, canonicalBV, store: createAerospaceStore(state) };
}

beforeEach(() => {
  const service = getRecordSheetService();
  jest.mocked(service.extractData).mockClear();
  jest.mocked(service.renderPreview).mockClear();
  jest.mocked(service.exportPDF).mockClear();
  jest.mocked(service.printRecordSheet).mockClear();
});

describe('Aerospace cockpit BV modifier across all 3 UI/record-sheet paths', () => {
  it('applies 0.95x SMALL cockpit modifier on Striga S-STR-O Invictus across StatusBar, PreviewTab (PDF/Print), and standalone RecordSheetPreview', async () => {
    const { store, canonicalBV, raw } = loadRealAerospaceFixture(
      'Striga S-STR-O Invictus.json',
    );
    const standardBV = calculateUnitBV({ ...raw, cockpit: 'STANDARD' });

    expect(store.getState().cockpitType).toBe(AerospaceCockpitType.SMALL);
    expect(canonicalBV).toBe(2586);
    expect(standardBV).toBe(2722);
    expect(canonicalBV).toBeLessThan(standardBV);

    // 1a. AerospaceStatusBar (full) — also preserves live mass readout
    const fullBar = render(
      <AerospaceStoreContext.Provider value={store}>
        <AerospaceStatusBar />
      </AerospaceStoreContext.Provider>,
    );
    expect(fullBar.container.textContent).toContain(
      `Battle Value${canonicalBV}`,
    );
    expect(fullBar.container.textContent).not.toContain(
      `Battle Value${standardBV}`,
    );
    expect(fullBar.container.textContent).toContain('0.0 t');
    expect(fullBar.container.textContent).toContain('85.0 t used');
    fullBar.unmount();

    // 1b. AerospaceStatusBar (compact)
    const compactBar = render(
      <AerospaceStoreContext.Provider value={store}>
        <AerospaceStatusBar compact />
      </AerospaceStoreContext.Provider>,
    );
    expect(compactBar.container.textContent).toContain(`BV ${canonicalBV}`);
    expect(compactBar.container.textContent).not.toContain(`BV ${standardBV}`);
    expect(compactBar.container.textContent).toContain('0.0 t free');
    compactBar.unmount();

    // 2. Standalone AerospaceRecordSheetPreview (canvas path)
    const service = getRecordSheetService();
    const standalone = render(
      <AerospaceStoreContext.Provider value={store}>
        <AerospaceRecordSheetPreview />
      </AerospaceStoreContext.Provider>,
    );
    await waitFor(() =>
      expect(service.extractData).toHaveBeenCalledWith(
        expect.objectContaining({ battleValue: canonicalBV }),
      ),
    );
    standalone.unmount();

    // 3. AerospacePreviewTab (PDF export + Print toolbar + nested canvas)
    jest.mocked(service.extractData).mockClear();
    const previewTab = render(
      <AerospaceStoreContext.Provider value={store}>
        <AerospacePreviewTab />
      </AerospaceStoreContext.Provider>,
    );
    await waitFor(() =>
      expect(service.extractData).toHaveBeenCalledWith(
        expect.objectContaining({ battleValue: canonicalBV }),
      ),
    );

    jest.mocked(service.extractData).mockClear();
    fireEvent.click(screen.getByRole('button', { name: /pdf/i }));
    await waitFor(() => expect(service.exportPDF).toHaveBeenCalled());
    expect(service.extractData).toHaveBeenCalledWith(
      expect.objectContaining({ battleValue: canonicalBV }),
    );

    await waitFor(() =>
      expect(screen.getByRole('button', { name: /print/i })).not.toBeDisabled(),
    );
    jest.mocked(service.extractData).mockClear();
    fireEvent.click(screen.getByRole('button', { name: /print/i }));
    await waitFor(() => expect(service.printRecordSheet).toHaveBeenCalled());
    expect(service.extractData).toHaveBeenCalledWith(
      expect.objectContaining({ battleValue: canonicalBV }),
    );
    previewTab.unmount();
  });

  it('applies 0.95x COMMAND_CONSOLE cockpit modifier on Hellcat II HCT-213BC (Herman) across all 3 paths', async () => {
    const { store, canonicalBV, raw } = loadRealAerospaceFixture(
      'Hellcat II HCT-213BC (Herman).json',
    );
    const standardBV = calculateUnitBV({ ...raw, cockpit: 'STANDARD' });

    expect(store.getState().cockpitType).toBe(
      AerospaceCockpitType.COMMAND_CONSOLE,
    );
    expect(canonicalBV).toBeLessThan(standardBV);

    // 1. AerospaceStatusBar (full & compact)
    const fullBar = render(
      <AerospaceStoreContext.Provider value={store}>
        <AerospaceStatusBar />
      </AerospaceStoreContext.Provider>,
    );
    expect(fullBar.container.textContent).toContain(
      `Battle Value${canonicalBV}`,
    );
    expect(fullBar.container.textContent).not.toContain(
      `Battle Value${standardBV}`,
    );
    fullBar.unmount();

    const compactBar = render(
      <AerospaceStoreContext.Provider value={store}>
        <AerospaceStatusBar compact />
      </AerospaceStoreContext.Provider>,
    );
    expect(compactBar.container.textContent).toContain(`BV ${canonicalBV}`);
    compactBar.unmount();

    // 2. Standalone AerospaceRecordSheetPreview
    const service = getRecordSheetService();
    const standalone = render(
      <AerospaceStoreContext.Provider value={store}>
        <AerospaceRecordSheetPreview />
      </AerospaceStoreContext.Provider>,
    );
    await waitFor(() =>
      expect(service.extractData).toHaveBeenCalledWith(
        expect.objectContaining({ battleValue: canonicalBV }),
      ),
    );
    standalone.unmount();

    // 3. AerospacePreviewTab (PDF + Print)
    jest.mocked(service.extractData).mockClear();
    const previewTab = render(
      <AerospaceStoreContext.Provider value={store}>
        <AerospacePreviewTab />
      </AerospaceStoreContext.Provider>,
    );
    await waitFor(() =>
      expect(service.extractData).toHaveBeenCalledWith(
        expect.objectContaining({ battleValue: canonicalBV }),
      ),
    );

    jest.mocked(service.extractData).mockClear();
    fireEvent.click(screen.getByRole('button', { name: /pdf/i }));
    await waitFor(() => expect(service.exportPDF).toHaveBeenCalled());
    expect(service.extractData).toHaveBeenCalledWith(
      expect.objectContaining({ battleValue: canonicalBV }),
    );
    previewTab.unmount();
  });

  it('reacts immediately to live setCockpitType edits on Ahab AHB-443 across StatusBar, PreviewTab PDF/Print, and RecordSheetPreview', async () => {
    const {
      store,
      raw,
      canonicalBV: standardBV,
    } = loadRealAerospaceFixture('Ahab AHB-443.json');
    const smallBV = calculateUnitBV({ ...raw, cockpit: 'SMALL' });
    const commandConsoleBV = calculateUnitBV({
      ...raw,
      cockpit: 'COMMAND_CONSOLE',
    });
    const primitiveBV = calculateUnitBV({ ...raw, cockpit: 'PRIMITIVE' });

    expect(smallBV).toBe(commandConsoleBV);
    expect(smallBV).toBeLessThan(standardBV);
    expect(primitiveBV).toBe(standardBV);

    const service = getRecordSheetService();
    const view = render(
      <AerospaceStoreContext.Provider value={store}>
        <AerospaceStatusBar />
        <AerospacePreviewTab />
      </AerospaceStoreContext.Provider>,
    );

    // Baseline: STANDARD cockpit
    expect(view.container.textContent).toContain(`Battle Value${standardBV}`);
    await waitFor(() =>
      expect(service.extractData).toHaveBeenCalledWith(
        expect.objectContaining({ battleValue: standardBV }),
      ),
    );

    // Live edit: STANDARD -> SMALL (0.95x BV + live 2t Small Cockpit mass preserved)
    jest.mocked(service.extractData).mockClear();
    act(() => {
      store.getState().setCockpitType(AerospaceCockpitType.SMALL);
    });
    expect(view.container.textContent).toContain(`Battle Value${smallBV}`);
    expect(view.container.textContent).toContain('Weight Free1.0 t');
    expect(view.container.textContent).toContain('89.0 t used');
    await waitFor(() =>
      expect(service.extractData).toHaveBeenCalledWith(
        expect.objectContaining({ battleValue: smallBV }),
      ),
    );
    jest.mocked(service.extractData).mockClear();
    fireEvent.click(screen.getByRole('button', { name: /pdf/i }));
    await waitFor(() =>
      expect(service.extractData).toHaveBeenCalledWith(
        expect.objectContaining({ battleValue: smallBV }),
      ),
    );

    // Live edit: SMALL -> PRIMITIVE (1.0x)
    jest.mocked(service.extractData).mockClear();
    act(() => {
      store.getState().setCockpitType(AerospaceCockpitType.PRIMITIVE);
    });
    expect(view.container.textContent).toContain(`Battle Value${primitiveBV}`);
    await waitFor(() =>
      expect(service.extractData).toHaveBeenCalledWith(
        expect.objectContaining({ battleValue: primitiveBV }),
      ),
    );

    // Live edit: PRIMITIVE -> COMMAND_CONSOLE (0.95x)
    jest.mocked(service.extractData).mockClear();
    act(() => {
      store.getState().setCockpitType(AerospaceCockpitType.COMMAND_CONSOLE);
    });
    expect(view.container.textContent).toContain(
      `Battle Value${commandConsoleBV}`,
    );
    await waitFor(() =>
      expect(service.extractData).toHaveBeenCalledWith(
        expect.objectContaining({ battleValue: commandConsoleBV }),
      ),
    );
    jest.mocked(service.extractData).mockClear();
    fireEvent.click(screen.getByRole('button', { name: /print/i }));
    await waitFor(() =>
      expect(service.extractData).toHaveBeenCalledWith(
        expect.objectContaining({ battleValue: commandConsoleBV }),
      ),
    );

    // Live edit: COMMAND_CONSOLE -> STANDARD (1.0x)
    jest.mocked(service.extractData).mockClear();
    act(() => {
      store.getState().setCockpitType(AerospaceCockpitType.STANDARD);
    });
    expect(view.container.textContent).toContain(`Battle Value${standardBV}`);
    await waitFor(() =>
      expect(service.extractData).toHaveBeenCalledWith(
        expect.objectContaining({ battleValue: standardBV }),
      ),
    );
    view.unmount();
  });
});
