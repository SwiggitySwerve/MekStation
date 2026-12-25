import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import React from 'react';

import { CustomizerConfirmationProvider } from '@/components/customizer/dialogs/CustomizerConfirmationProvider';
import { createNewInfantryStore } from '@/stores/useInfantryStore';

import { InfantryCustomizer } from '../InfantryCustomizer';

jest.mock('@/components/customizer/tabs/OverviewTabForType', () => ({
  OverviewTabForType: () => null,
}));
jest.mock('@/components/customizer/tabs/PreviewTabForType', () => ({
  PreviewTabForType: () => null,
}));
jest.mock('@/components/customizer/shared/tabRegistry', () => {
  const actual = jest.requireActual<
    typeof import('@/components/customizer/shared/tabRegistry')
  >('@/components/customizer/shared/tabRegistry');
  return {
    ...actual,
    INFANTRY_TABS: actual.INFANTRY_TABS.map((spec) => ({
      ...spec,
      component: () => <span>Panel {spec.id}</span>,
    })),
  };
});

describe('Infantry accepted tab navigation', () => {
  afterEach(cleanup);

  function mount(route = jest.fn()) {
    const store = createNewInfantryStore({ name: 'Navigation platoon' });
    const view = render(
      <CustomizerConfirmationProvider
        scope={{ unitId: store.getState().id, unitType: 'Infantry' }}
      >
        <InfantryCustomizer
          store={store}
          initialTab="platoon"
          onTabChange={route}
        />
      </CustomizerConfirmationProvider>,
    );
    return { store, view, route };
  }
  it('routes a clean visible change once', () => {
    const { route } = mount();
    fireEvent.click(screen.getByRole('tab', { name: 'Field Guns' }));
    expect(screen.getByRole('tabpanel')).toHaveTextContent('Panel fieldGuns');
    expect(route.mock.calls).toEqual([['fieldGuns']]);
  });
  it('does not route a same-tab click', () => {
    const { route } = mount();
    fireEvent.click(screen.getByRole('tab', { name: 'Platoon' }));
    expect(route).not.toHaveBeenCalled();
  });
});
