/**
 * Paid armor mass and fighter over-allocation through the live aerospace status
 * bar and structure tab. The pinned upstream references are on the engine's
 * `editorMass.paidArmor.test.tsx`.
 */

import { act, cleanup, render, screen } from '@testing-library/react';

import { AerospaceStatusBar } from '@/components/customizer/aerospace/AerospaceStatusBar';
import { AerospaceStructureTab } from '@/components/customizer/aerospace/AerospaceStructureTab';
import { CustomizerConfirmationProvider } from '@/components/customizer/dialogs/CustomizerConfirmationProvider';
import {
  AerospaceStoreContext,
  createAerospaceStore,
} from '@/stores/useAerospaceStore';
import { AerospaceLocation } from '@/types/construction/UnitLocation';
import { loadCatalogAerospaceState } from '@/utils/construction/aerospace/__tests__/editorMass.paidArmor.test-helpers';

afterEach(() => {
  cleanup();
  localStorage.clear();
});

/** The strip's Weight cell as "used / design". */
function weightText() {
  const root = screen.getByText('Weight', { selector: 'span' })
    .parentElement as HTMLElement;
  return `${root.children[1].textContent} ${root.children[2].textContent}`;
}

describe('Live customizer UI integration (AerospaceStatusBar + AerospaceStructureTab)', () => {
  it('shows paid mass in AerospaceStatusBar and fighter over-allocation in AerospaceStructureTab without false positives on patchwork', () => {
    const ahab = loadCatalogAerospaceState('Ahab AHB-443.json');
    const store = createAerospaceStore(ahab);

    const view = render(
      <CustomizerConfirmationProvider
        scope={{ unitId: ahab.id, unitType: ahab.unitType }}
      >
        <AerospaceStoreContext.Provider value={store}>
          <AerospaceStatusBar />
          <AerospaceStructureTab />
        </AerospaceStoreContext.Provider>
      </CustomizerConfirmationProvider>,
    );

    expect(weightText()).toBe('90.0 / 90.0 t');
    expect(screen.queryByText(/exceeds available armor/i)).toBeNull();

    // Clearing all armor points keeps paid 15.5 t -> still 90.0 t used, no over-allocation error
    act(() => {
      store.getState().clearAllArmor();
    });
    expect(weightText()).toBe('90.0 / 90.0 t');
    expect(screen.queryByText(/exceeds available armor/i)).toBeNull();

    // Restoring points and over-allocating Nose 84 -> 100 (total 264 > 248 available at 15.5 t)
    act(() => {
      store.getState().setArcArmor(AerospaceLocation.NOSE, 100);
      store.getState().setArcArmor(AerospaceLocation.LEFT_WING, 60);
      store.getState().setArcArmor(AerospaceLocation.RIGHT_WING, 60);
      store.getState().setArcArmor(AerospaceLocation.AFT, 44);
    });
    expect(weightText()).toBe('90.0 / 90.0 t');
    expect(
      screen.getByText('Total armor 264 exceeds available armor 248.'),
    ).toBeInTheDocument();

    // Raising paid armor tonnage to 16.5 t charges 91.0 t used and clears over-allocation
    act(() => {
      store.getState().setArmorTonnage(16.5);
    });
    expect(weightText()).toBe('91.0 / 90.0 t');
    expect(screen.queryByText(/exceeds available armor/i)).toBeNull();

    view.unmount();

    // Patchwork fighter (Nanook) must NOT trigger uniform over-allocation validation
    const nanook = loadCatalogAerospaceState(
      "Sangihe Shrike-Thrush 'Nanook'.json",
    );
    const nanookStore = createAerospaceStore({
      ...nanook,
      armorTonnage: 0,
    });
    render(
      <CustomizerConfirmationProvider
        scope={{ unitId: nanook.id, unitType: nanook.unitType }}
      >
        <AerospaceStoreContext.Provider value={nanookStore}>
          <AerospaceStructureTab />
        </AerospaceStoreContext.Provider>
      </CustomizerConfirmationProvider>,
    );
    expect(screen.queryByText(/exceeds available armor/i)).toBeNull();
  });
});
