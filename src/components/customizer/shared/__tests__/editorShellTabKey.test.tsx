/**
 * Editor shells are per tab: switching between two tabs of the same non-mech
 * family must not carry UI state from the previous unit into the next one.
 *
 * Two tabs of one family resolve to the same `Shell` component, so without a
 * per-tab key React reuses the mounted editor: its sub-tab, error fallback,
 * dialogs and add feedback outlive the unit they were created for.
 */

// PreviewTab transitively imports jspdf (ESM-only). Stub it so the descriptor
// import chain resolves under jest.
jest.mock('jspdf', () => ({
  jsPDF: jest.fn().mockImplementation(() => ({
    addImage: jest.fn(),
    save: jest.fn(),
  })),
}));

// The vehicle customizer throws for one unit only, so the error fallback can
// be checked against a healthy unit of the same family.
jest.mock('@/components/customizer/vehicle/VehicleCustomizer', () => {
  const actual = jest.requireActual(
    '@/components/customizer/vehicle/VehicleCustomizer',
  );
  const { createElement } = jest.requireActual('react');
  const { getVehicleStore } = jest.requireActual(
    '@/stores/vehicleStoreRegistry',
  );
  function VehicleCustomizer(props: { store: unknown }) {
    if (
      props.store === getVehicleStore('00000000-0000-4000-8000-00000000000c')
    ) {
      throw new Error('vehicle-crash editor failed');
    }
    return createElement(actual.VehicleCustomizer, props);
  }
  return { ...actual, VehicleCustomizer };
});

import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from '@testing-library/react';
import fs from 'fs';
import path from 'path';
import React from 'react';

import type { TabInfo } from '@/stores/useTabManagerStore';

import { UnitTypeRouter } from '@/components/customizer/UnitTypeRouter';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import { clearAllAerospaceStores } from '@/stores/aerospaceStoreRegistry';
import { clearAllVehicleStores } from '@/stores/vehicleStoreRegistry';
import { TechBase } from '@/types/enums/TechBase';
import { UnitType } from '@/types/unit/BattleMechInterfaces';

const read = (file: string) =>
  JSON.parse(fs.readFileSync(path.join('public', file), 'utf8'));

beforeAll(async () => {
  global.fetch = jest.fn(async (input: RequestInfo | URL) => {
    const url =
      typeof input === 'string'
        ? input
        : input instanceof URL
          ? input.href
          : input.url;
    const file = decodeURIComponent(
      new URL(url, 'http://localhost').pathname,
    ).slice(1);
    return { ok: true, json: async () => read(file) } as Response;
  });
  await getEquipmentRegistry().initialize();
});

afterEach(() => {
  cleanup();
  clearAllVehicleStores(true);
  clearAllAerospaceStores(true);
  localStorage.clear();
});

// Registry ids must be UUIDs; anything else is replaced with a fresh id.
const IDS = {
  'vehicle-crash': '00000000-0000-4000-8000-00000000000c',
  'vehicle-a': '00000000-0000-4000-8000-00000000000a',
  'vehicle-b': '00000000-0000-4000-8000-00000000000b',
  'aero-a': '00000000-0000-4000-8000-0000000000a1',
  'aero-b': '00000000-0000-4000-8000-0000000000a2',
  'conv-b': '00000000-0000-4000-8000-0000000000c2',
} as const;

function tab(
  name: keyof typeof IDS,
  unitType: UnitType,
  tonnage = 50,
): TabInfo {
  return {
    id: IDS[name],
    name,
    tonnage,
    techBase: TechBase.INNER_SPHERE,
    unitType,
  };
}

function router(activeTab: TabInfo): React.ReactElement {
  return (
    <UnitTypeRouter
      activeTab={activeTab}
      activeTabId="overview"
      onTabChange={jest.fn()}
    />
  );
}

function selectedTabs(): string[] {
  return screen
    .queryAllByRole('tab', { selected: true })
    .map((el) => el.textContent?.trim() ?? '');
}

function openSubTab(label: string): void {
  fireEvent.click(screen.getByRole('tab', { name: new RegExp(label) }));
}

describe('non-mech editor shell is keyed per tab', () => {
  it('aerospace fighter on Bombs -> conventional fighter keeps exactly one tab selected', () => {
    const { rerender } = render(router(tab('aero-a', UnitType.AEROSPACE)));
    openSubTab('Bombs');
    expect(selectedTabs()).toEqual([expect.stringContaining('Bombs')]);

    rerender(router(tab('conv-b', UnitType.CONVENTIONAL_FIGHTER)));

    expect(screen.queryByRole('tab', { name: /Bombs/ })).toBeNull();
    expect(selectedTabs()).toEqual([expect.stringContaining('Structure')]);
  });

  it('closes the vehicle BV breakdown dialog when another vehicle is selected', () => {
    const { rerender } = render(router(tab('vehicle-a', UnitType.VEHICLE)));
    fireEvent.click(screen.getByTestId('vehicle-bv-status-item'));
    expect(
      screen.getByRole('dialog', { name: 'Battle Value Breakdown' }),
    ).toBeInTheDocument();

    rerender(router(tab('vehicle-b', UnitType.VEHICLE)));

    expect(
      screen.queryByRole('dialog', { name: 'Battle Value Breakdown' }),
    ).toBeNull();
  });

  it('drops the error fallback when a healthy vehicle is selected', () => {
    const spy = jest.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const { rerender } = render(
        router(tab('vehicle-crash', UnitType.VEHICLE)),
      );
      expect(screen.getByText('Something went wrong')).toBeInTheDocument();

      rerender(router(tab('vehicle-b', UnitType.VEHICLE)));

      expect(screen.queryByText('Something went wrong')).toBeNull();
      expect(screen.getByTestId('vehicle-customizer')).toBeInTheDocument();
    } finally {
      spy.mockRestore();
    }
  });

  it('opens the next vehicle on its default sub-tab, not the previous one', () => {
    const { rerender } = render(router(tab('vehicle-a', UnitType.VEHICLE)));
    openSubTab('Armor');
    expect(selectedTabs()).toEqual([expect.stringContaining('Armor')]);

    rerender(router(tab('vehicle-b', UnitType.VEHICLE)));

    expect(selectedTabs()).toEqual([expect.stringContaining('Structure')]);
  });

  it('does not show the previous unit\'s "Added" message in the equipment browser', async () => {
    const { rerender } = render(router(tab('aero-a', UnitType.AEROSPACE)));
    openSubTab('Equipment');
    const [addButton] = await screen.findAllByRole('button', {
      name: /^Add (?!options)/,
    });
    const itemName = addButton.getAttribute('aria-label')!.slice(4);
    act(() => {
      fireEvent.click(addButton);
    });
    const addedMessage = (text: string) =>
      text.startsWith(`${itemName}. Added`);
    expect(screen.getByText(addedMessage)).toBeInTheDocument();

    rerender(router(tab('aero-b', UnitType.AEROSPACE)));
    openSubTab('Equipment');

    expect(screen.queryByText(addedMessage)).toBeNull();
  });
});
