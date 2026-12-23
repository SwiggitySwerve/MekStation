/**
 * ProtoMech weight class on a hydrated draft and the `ProtoMechStructureTab` readout.
 * The owner and its pinned MegaMek bands are tested in the engine's
 * `weightClass.parity.test.tsx`.
 */

import { render, screen } from '@testing-library/react';

import { ProtoMechStructureTab } from '@/components/customizer/protomech/ProtoMechStructureTab';
import {
  clearAllProtoMechStores,
  hydrateOrCreateProtoMech,
} from '@/stores/protoMechStoreRegistry';
import {
  createProtoMechStore,
  ProtoMechStoreContext,
} from '@/stores/useProtoMechStore';
import { ProtoWeightClass } from '@/types/unit/ProtoMechInterfaces';
import { createDefaultProtoMechState } from '@/unit-editor/protoMechState';

afterEach(() => clearAllProtoMechStores(true));

describe('Legacy stale weightClass compatibility & UI readout', () => {
  it('hydrating a stale persisted localStorage draft heals weightClass from tonnage', () => {
    const id = '70000000-0000-4000-8000-000000000099';
    const base = createDefaultProtoMechState({ id, tonnage: 9 });
    const staleDraft = {
      state: { ...base, weightClass: ProtoWeightClass.HEAVY },
      version: 0,
    };
    localStorage.setItem(`megamek-protomech-${id}`, JSON.stringify(staleDraft));
    const hydrated = hydrateOrCreateProtoMech(id, { tonnage: 5 }).getState();
    expect(hydrated.weightClass).toBe('Assault');
  });

  it.each([
    [3, 'Light'],
    [4, 'Medium'],
    [7, 'Heavy'],
    [9, 'Assault'],
    [13, 'Ultraheavy'],
  ] as const)(
    'ProtoMechStructureTab displays %s t as %s',
    (tonnage, expectedLabel) => {
      const store = createProtoMechStore(
        createDefaultProtoMechState({ tonnage }),
      );
      render(
        <ProtoMechStoreContext.Provider value={store}>
          <ProtoMechStructureTab />
        </ProtoMechStoreContext.Provider>,
      );
      expect(
        screen.getByText('Weight Class').nextElementSibling,
      ).toHaveTextContent(expectedLabel);
    },
  );
});
