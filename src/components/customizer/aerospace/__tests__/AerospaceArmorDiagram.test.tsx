/**
 * Unit tests for AerospaceArmorDiagram.
 *
 * Validates:
 *  - All 4 arc labels rendered (Nose / Left Wing / Right Wing / Aft)
 *  - SI bar rendered with data-testid
 *  - Auto-Allocate and its confirmation, which live on the armor tab
 */

import type { StoreApi } from 'zustand';

import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import React from 'react';

import type { AerospaceState } from '@/unit-editor/aerospaceState';

import { stubDialogElement } from '@/components/customizer/__tests__/dialogElement.test-helpers';
import { CustomizerConfirmationProvider } from '@/components/customizer/dialogs/CustomizerConfirmationProvider';
import {
  useAerospaceStore,
  useAerospaceStoreApi,
  AerospaceStore,
} from '@/stores/useAerospaceStore';
import { ArmorTypeEnum } from '@/types/construction/ArmorType';
import { AerospaceLocation } from '@/types/construction/UnitLocation';
import { TechBase } from '@/types/enums/TechBase';
import { AerospaceSubType } from '@/types/unit/AerospaceInterfaces';
import { AerospaceMotionType } from '@/types/unit/BaseUnitInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';

import { AerospaceArmorDiagram } from '../AerospaceArmorDiagram';
import { AerospaceArmorTab } from '../AerospaceArmorTab';
import {
  confirmAutoAllocate,
  requestAutoAllocate,
} from './aerospaceArmorDialog.test-helpers';

jest.mock('@/stores/useAerospaceStore');
const mockUseAerospaceStore = useAerospaceStore as jest.MockedFunction<
  typeof useAerospaceStore
>;

function makeState(overrides: Record<string, unknown> = {}) {
  return {
    tonnage: 50,
    structuralIntegrity: 7,
    armorType: ArmorTypeEnum.STANDARD,
    armorTonnage: 5,
    motionType: AerospaceMotionType.AERODYNE,
    techBase: TechBase.INNER_SPHERE,
    armorAllocation: {
      [AerospaceLocation.NOSE]: 8,
      [AerospaceLocation.LEFT_WING]: 6,
      [AerospaceLocation.RIGHT_WING]: 6,
      [AerospaceLocation.AFT]: 4,
    } as Record<string, number>,
    setArcArmor: jest.fn(),
    ...overrides,
  };
}

beforeEach(() => {
  mockUseAerospaceStore.mockImplementation((selector) =>
    selector(makeState() as unknown as AerospaceStore),
  );
});

describe('AerospaceArmorDiagram', () => {
  it('renders all 4 arc labels matching aerospace-unit-system names', () => {
    render(<AerospaceArmorDiagram />);
    expect(screen.getByText('Nose')).toBeInTheDocument();
    expect(screen.getByText('Left Wing')).toBeInTheDocument();
    expect(screen.getByText('Right Wing')).toBeInTheDocument();
    expect(screen.getByText('Aft')).toBeInTheDocument();
  });

  it('shows the store SI, not a tonnage placeholder', () => {
    // 50 t gives the old placeholder ceil(50 / 10) = 5; the store says 7.
    render(<AerospaceArmorDiagram />);
    const bar = screen.getByTestId('aerospace-si-bar');
    expect(bar).toHaveAttribute('aria-label', 'Structural Integrity: 7 of 7');
    expect(bar).toHaveTextContent('7/7');
    expect(bar).not.toHaveTextContent(/placeholder/i);
  });

  it('renders SI bar above arc sections', () => {
    const { container } = render(<AerospaceArmorDiagram />);
    const diagram = container.querySelector(
      '[data-testid="aerospace-armor-diagram"]',
    ) as HTMLElement;
    const siBar = diagram.querySelector(
      '[data-testid="aerospace-si-bar"]',
    ) as HTMLElement;
    // SI bar must appear before the arc figures in the DOM
    const allChildren = Array.from(diagram.children);
    const siIndex = allChildren.indexOf(siBar);
    expect(siIndex).toBeGreaterThanOrEqual(0);
    // At least one arc figure follows it
    expect(
      siBar.compareDocumentPosition(
        within(diagram).getByLabelText('Nose armor: 8'),
      ),
    ).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  });

  it('renders SI label containing Structural Integrity text', () => {
    render(<AerospaceArmorDiagram />);
    expect(screen.getByText('Structural Integrity')).toBeInTheDocument();
  });
});

describe('AerospaceArmorDiagram — subType propagation', () => {
  // No fighter or small craft arc has its own cap; only the arc labels differ.
  it.each([
    AerospaceSubType.AEROSPACE_FIGHTER,
    AerospaceSubType.CONVENTIONAL_FIGHTER,
  ])(
    'shows %s Wing armor without an independent location cap (MML UnitUtil.getMaxArmor:900-916)',
    (aerospaceSubType) => {
      mockUseAerospaceStore.mockImplementation((selector) =>
        selector(makeState({ aerospaceSubType }) as unknown as AerospaceStore),
      );
      render(<AerospaceArmorDiagram />);
      expect(screen.getByText('Left Wing')).toBeInTheDocument();
      // A capped location reads "... armor: 6 of <max>".
      expect(screen.getByLabelText('Left Wing armor: 6')).toHaveTextContent(
        /^Left Wing6$/,
      );
    },
  );

  it('shows small-craft Side armor without an independent location cap', () => {
    mockUseAerospaceStore.mockImplementation((selector) =>
      selector(
        makeState({
          aerospaceSubType: AerospaceSubType.SMALL_CRAFT,
        }) as unknown as AerospaceStore,
      ),
    );
    render(<AerospaceArmorDiagram />);
    expect(screen.getByLabelText('Left Side armor: 6')).toHaveTextContent(
      /^Left Side6$/,
    );
  });
});

describe('AerospaceArmorTab Auto-Allocate confirmation with the real store', () => {
  const actualStore = jest.requireActual<
    typeof import('@/stores/useAerospaceStore')
  >('@/stores/useAerospaceStore');
  const { createDefaultAerospaceState, createEmptyAerospaceArmorAllocation } =
    jest.requireActual<typeof import('@/unit-editor/aerospaceState')>(
      '@/unit-editor/aerospaceState',
    );
  const allocation = {
    ...createEmptyAerospaceArmorAllocation(),
    Nose: 8,
    'Left Wing': 6,
    'Right Wing': 6,
    Aft: 4,
  };

  function createStore(overrides: Partial<AerospaceState> = {}) {
    return actualStore.createAerospaceStore({
      ...createDefaultAerospaceState({
        id: 'armor-confirmation-aerospace',
        name: 'Confirmation Fighter',
        tonnage: 50,
        techBase: TechBase.INNER_SPHERE,
      }),
      armorTonnage: 5,
      armorAllocation: { ...allocation },
      ...overrides,
    });
  }

  function tree(store: StoreApi<AerospaceStore>, mounted = true) {
    const state = store.getState();
    return (
      <CustomizerConfirmationProvider
        scope={{ unitId: state.id, unitType: state.unitType }}
      >
        <actualStore.AerospaceStoreContext.Provider value={store}>
          {mounted && <AerospaceArmorTab />}
        </actualStore.AerospaceStoreContext.Provider>
      </CustomizerConfirmationProvider>
    );
  }

  stubDialogElement();
  beforeEach(() => {
    localStorage.removeItem('megamek-aerospace-armor-confirmation-aerospace');
    mockUseAerospaceStore.mockImplementation(actualStore.useAerospaceStore);
    jest
      .mocked(useAerospaceStoreApi)
      .mockImplementation(actualStore.useAerospaceStoreApi);
    jest.spyOn(window, 'confirm').mockReturnValue(false);
  });
  afterEach(() => {
    cleanup();
    jest.restoreAllMocks();
    localStorage.removeItem('megamek-aerospace-armor-confirmation-aerospace');
  });

  it('asks in the named app dialog before overwriting a nonzero allocation', () => {
    const store = createStore();
    render(tree(store));
    expect(requestAutoAllocate().tagName).toBe('DIALOG');
    expect(store.getState().armorAllocation).toEqual(allocation);
    expect(window.confirm).not.toHaveBeenCalled();
  });

  it('keeps allocation and modification state unchanged when Cancel is chosen', () => {
    const store = createStore();
    const before = store.getState();
    const allocate = jest.spyOn(before, 'autoAllocateArmor');
    render(tree(store));
    requestAutoAllocate();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(store.getState()).toBe(before);
    expect(allocate).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('runs the original allocator once when the displayed request is confirmed twice', () => {
    const store = createStore();
    const allocate = jest.spyOn(store.getState(), 'autoAllocateArmor');
    render(tree(store));
    requestAutoAllocate();
    const button = within(screen.getByRole('dialog')).getByRole('button', {
      name: 'Auto-Allocate',
    });
    act(() => {
      button.click();
      button.click();
    });
    expect(allocate).toHaveBeenCalledTimes(1);
    expect(store.getState().armorAllocation).toEqual({
      Nose: 28,
      'Left Wing': 20,
      'Right Wing': 20,
      Aft: 12,
    });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(window.confirm).not.toHaveBeenCalled();
  });

  it('refuses a same-total redistribution made after opening the request', () => {
    const store = createStore();
    const allocate = jest.spyOn(store.getState(), 'autoAllocateArmor');
    render(tree(store));
    requestAutoAllocate();
    act(() => {
      store.getState().setArcArmor(AerospaceLocation.NOSE, 9);
      store.getState().setArcArmor(AerospaceLocation.LEFT_WING, 5);
    });
    const changed = store.getState();
    confirmAutoAllocate();
    expect(
      changed.armorAllocation.Nose + changed.armorAllocation['Left Wing'],
    ).toBe(14);
    expect(store.getState()).toBe(changed);
    expect(allocate).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it.each([AerospaceLocation.FUSELAGE, 'Imported arc'])(
    'refuses changes to the undisplayed allocation key %s',
    (location) => {
      const store = createStore();
      const allocate = jest.spyOn(store.getState(), 'autoAllocateArmor');
      render(tree(store));
      requestAutoAllocate();
      act(() =>
        store.setState({
          armorAllocation: {
            ...store.getState().armorAllocation,
            [location]: 3,
          },
        }),
      );
      const changed = store.getState();
      confirmAutoAllocate();
      expect(store.getState()).toBe(changed);
      expect(allocate).not.toHaveBeenCalled();
    },
  );

  it('refuses a removed dynamic allocation key even when total armor is unchanged', () => {
    const store = createStore({
      armorAllocation: { ...allocation, 'Imported arc': 0 },
    });
    const allocate = jest.spyOn(store.getState(), 'autoAllocateArmor');
    render(tree(store));
    requestAutoAllocate();
    act(() => store.setState({ armorAllocation: { ...allocation } }));
    const changed = store.getState();
    confirmAutoAllocate();
    expect(store.getState()).toBe(changed);
    expect(allocate).not.toHaveBeenCalled();
  });

  it.each([
    ['tonnage', { tonnage: 60 }],
    ['subtype', { aerospaceSubType: AerospaceSubType.SMALL_CRAFT }],
    ['armorType', { armorType: ArmorTypeEnum.FERRO_FIBROUS_IS }],
    ['armorTonnage', { armorTonnage: 6 }],
    ['unit ID', { id: 'replaced-aerospace' }],
    ['unit type', { unitType: UnitType.CONVENTIONAL_FIGHTER }],
  ] satisfies ReadonlyArray<readonly [string, Partial<AerospaceState>]>)(
    'refuses changed %s at approval',
    (_field, patch) => {
      const store = createStore();
      const allocate = jest.spyOn(store.getState(), 'autoAllocateArmor');
      render(tree(store));
      requestAutoAllocate();
      act(() => store.setState(patch));
      const changed = store.getState();
      confirmAutoAllocate();
      expect(store.getState()).toBe(changed);
      expect(allocate).not.toHaveBeenCalled();
    },
  );

  it('refuses an equal-valued replacement StoreApi with the same unit ID', () => {
    const first = createStore();
    const second = createStore();
    const firstAllocate = jest.spyOn(first.getState(), 'autoAllocateArmor');
    const secondAllocate = jest.spyOn(second.getState(), 'autoAllocateArmor');
    const view = render(tree(first));
    requestAutoAllocate();
    view.rerender(tree(second));
    confirmAutoAllocate();
    expect(first.getState().armorAllocation).toEqual(allocation);
    expect(second.getState().armorAllocation).toEqual(allocation);
    expect(firstAllocate).not.toHaveBeenCalled();
    expect(secondAllocate).not.toHaveBeenCalled();
  });

  it('allows equal allocation values plus unrelated metadata and a current action replacement', () => {
    const store = createStore();
    const currentAllocate = jest.fn(store.getState().autoAllocateArmor);
    const view = render(tree(store));
    requestAutoAllocate();
    act(() =>
      store.setState({
        armorAllocation: { ...store.getState().armorAllocation },
        name: 'Renamed Fighter',
        lastModifiedAt: 99,
        autoAllocateArmor: currentAllocate,
      }),
    );
    view.rerender(tree(store));
    confirmAutoAllocate();
    expect(currentAllocate).toHaveBeenCalledTimes(1);
    expect(store.getState().armorAllocation).toEqual({
      Nose: 28,
      'Left Wing': 20,
      'Right Wing': 20,
      Aft: 12,
    });
  });

  it('uses live getState admission before a store update has rendered', () => {
    const store = createStore();
    const allocate = jest.spyOn(store.getState(), 'autoAllocateArmor');
    render(tree(store));
    requestAutoAllocate();
    act(() => {
      store.setState({ armorTonnage: 6 });
      confirmAutoAllocate();
    });
    expect(store.getState().armorTonnage).toBe(6);
    expect(store.getState().armorAllocation).toEqual(allocation);
    expect(allocate).not.toHaveBeenCalled();
  });

  it('allocates immediately without a dialog when all arcs are zero', () => {
    const store = createStore({
      armorAllocation: createEmptyAerospaceArmorAllocation(),
    });
    const allocate = jest.spyOn(store.getState(), 'autoAllocateArmor');
    render(tree(store));
    fireEvent.click(screen.getByTestId('aerospace-armor-auto-allocate'));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(allocate).toHaveBeenCalledTimes(1);
    expect(store.getState().armorAllocation.Nose).toBe(28);
    expect(window.confirm).not.toHaveBeenCalled();
  });

  it.each([0, 0.01])(
    'disables allocation when %s armor tons provides zero whole points',
    (armorTonnage) => {
      const store = createStore({ armorTonnage });
      const allocate = jest.spyOn(store.getState(), 'autoAllocateArmor');
      render(tree(store));
      const button = screen.getByTestId('aerospace-armor-auto-allocate');
      fireEvent.click(button);
      expect(button).toBeDisabled();
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(allocate).not.toHaveBeenCalled();
    },
  );

  it('cancels when the requester disappears without changing unit scope', () => {
    const store = createStore();
    const allocate = jest.spyOn(store.getState(), 'autoAllocateArmor');
    const view = render(tree(store));
    requestAutoAllocate();
    view.rerender(tree(store, false));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(store.getState().armorAllocation).toEqual(allocation);
    expect(allocate).not.toHaveBeenCalled();
  });
});
