import { act, render, screen } from '@testing-library/react';

import type { PageMenuCommand } from '@/components/settings/useElectron';

import { usePageMenuCommands } from '@/components/desktop/pageMenuCommands';
import {
  clearAllStores,
  createAndRegisterUnit,
} from '@/stores/unitStoreRegistry';
import { useTabManagerStore } from '@/stores/useTabManagerStore';
import { TechBase } from '@/types/enums/TechBase';
import { UnitType } from '@/types/unit/BattleMechInterfaces';

import { MultiUnitTabs } from '../MultiUnitTabs';

const router = { push: jest.fn(), query: {} };
jest.mock('next/router', () => ({ useRouter: () => router }));
jest.mock('next/dynamic', () => ({
  __esModule: true,
  default: () => () => null,
}));
jest.mock('@/components/shared/Toast', () => ({
  useToast: () => ({ showToast: jest.fn() }),
}));
jest.mock('@/hooks/useUnitValidation', () => ({
  useUnitValidation: () => ({ isValid: true }),
}));
jest.mock('@/components/customizer/dialogs/SaveUnitDialog', () => ({
  SaveUnitDialog: ({ isOpen }: { isOpen: boolean }) =>
    isOpen ? <p>Save dialog</p> : null,
}));
jest.mock('@/components/customizer/dialogs/UnitLoadDialog', () => ({
  UnitLoadDialog: ({ isOpen }: { isOpen: boolean }) =>
    isOpen ? <p>Load dialog</p> : null,
}));
jest.mock('../NewTabModal', () => ({ NewTabModal: () => null }));
jest.mock('../SavedHistoryDialog', () => ({ SavedHistoryDialog: () => null }));

const offered = () =>
  Object.entries(usePageMenuCommands.getState())
    .filter(([, run]) => run)
    .map(([command]) => command)
    .sort();
const choose = (command: PageMenuCommand) =>
  act(() => usePageMenuCommands.getState()[command]?.());

beforeEach(() => {
  localStorage.clear();
  clearAllStores();
  useTabManagerStore.setState({
    tabs: [],
    activeTabId: null,
    isLoading: false,
    isNewTabModalOpen: false,
  });
});

it('offers only New and Open while no unit is open', () => {
  render(<MultiUnitTabs>Editor</MultiUnitTabs>);
  expect(offered()).toEqual(['file:new', 'file:open']);
  choose('file:new');
  expect(useTabManagerStore.getState().isNewTabModalOpen).toBe(true);
});

it('saves, opens and duplicates the active unit', () => {
  const unit = {
    id: '00000000-0000-4000-8000-000000000001',
    name: 'Atlas',
    tonnage: 100,
    techBase: TechBase.INNER_SPHERE,
  };
  createAndRegisterUnit(unit);
  useTabManagerStore.setState({
    tabs: [{ ...unit, unitType: UnitType.BATTLEMECH }],
    activeTabId: unit.id,
  });
  const { unmount } = render(<MultiUnitTabs>Editor</MultiUnitTabs>);
  expect(offered()).toEqual([
    'edit:duplicate-unit',
    'file:export',
    'file:new',
    'file:open',
    'file:save',
  ]);
  choose('file:save');
  expect(screen.getByText('Save dialog')).toBeInTheDocument();
  choose('file:open');
  expect(screen.getByText('Load dialog')).toBeInTheDocument();
  choose('edit:duplicate-unit');
  expect(useTabManagerStore.getState().tabs).toHaveLength(2);
  unmount();
  expect(offered()).toEqual([]);
});
