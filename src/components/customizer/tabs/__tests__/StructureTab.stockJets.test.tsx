/**
 * The Structure tab's jump controls on a stock 'Mech with improved jets, whose
 * file names no jet type.
 */
import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';

import { StructureTab } from '@/components/customizer/tabs/StructureTab';
import { UnitStoreContext } from '@/stores/unit/useUnitStore';
import { JumpJetType } from '@/utils/construction/movementCalculations';

import { editor, openCanonical } from './unitLibraryIdentity.test-support';

jest.mock('@/hooks/useEquipmentRegistry', () => ({
  useEquipmentRegistry: () => ({ isReady: false }),
}));

it('offers the improved jet limit and lowers the jump MP by one', async () => {
  const store = editor((await openCanonical('zeus-x-zeu-x3')).id);
  render(
    <UnitStoreContext.Provider value={store}>
      <StructureTab />
    </UnitStoreContext.Provider>,
  );
  expect(screen.getByRole('combobox', { name: 'Jump Type' })).toHaveValue(
    JumpJetType.IMPROVED,
  );

  fireEvent.click(screen.getByRole('button', { name: /decrease jump mp/i }));

  expect(store.getState().jumpMP).toBe(7);
  expect(store.getState().jumpJetType).toBe(JumpJetType.IMPROVED);
});
