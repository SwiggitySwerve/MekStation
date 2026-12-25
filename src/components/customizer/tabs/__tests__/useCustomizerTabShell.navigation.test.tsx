import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from '@testing-library/react';
import React from 'react';

import type { TabSpec } from '@/components/customizer/shared/TabSpec';

import { CustomizerTabs } from '../CustomizerTabs';
import { useCustomizerTabShell } from '../useCustomizerTabShell';

const specs: TabSpec<{ armorVisible: boolean }>[] = [
  { id: 'overview', label: 'Overview', component: () => null },
  {
    id: 'armor',
    label: 'Armor',
    component: () => null,
    visibleWhen: (state) => state.armorVisible,
  },
];

const suspendedRender = new Promise<void>(() => {});
function Shell({
  onTabChange,
  armorVisible = true,
  suspend = false,
}: {
  onTabChange: (id: string) => void;
  armorVisible?: boolean;
  suspend?: boolean;
}) {
  const shell = useCustomizerTabShell({
    specs,
    state: { armorVisible },
    initialTab: 'overview',
    onTabChange,
  });
  if (suspend) throw suspendedRender;
  return (
    <>
      <CustomizerTabs {...shell.tabBarProps} />
      <output>{shell.activeTab}</output>
      <button onClick={() => shell.tabBarProps.onTabChange('missing')}>
        Missing target
      </button>
    </>
  );
}
function mount(onTabChange: (id: string) => void, armorVisible = true) {
  return render(
    <Shell onTabChange={onTabChange} armorVisible={armorVisible} />,
  );
}
describe('Customizer tab shell accepted navigation', () => {
  afterEach(cleanup);

  it('routes a clean visible change once', () => {
    const route = jest.fn();
    mount(route);
    fireEvent.click(screen.getByRole('tab', { name: 'Armor' }));
    expect(screen.getByRole('status')).toHaveTextContent('armor');
    expect(route.mock.calls).toEqual([['armor']]);
  });
  it('does not route same or hidden targets', () => {
    const route = jest.fn();
    mount(route);
    fireEvent.click(screen.getByRole('tab', { name: 'Overview' }));
    fireEvent.click(screen.getByRole('button', { name: 'Missing target' }));
    expect(route).not.toHaveBeenCalled();
    expect(screen.getByRole('status')).toHaveTextContent('overview');
  });
  it('ignores future visibility and callback props from an uncommitted suspended render', () => {
    const committedRoute = jest.fn();
    const futureRoute = jest.fn();
    const frame = (future = false) => (
      <React.Suspense fallback={<span>Loading editor</span>}>
        <Shell
          onTabChange={future ? futureRoute : committedRoute}
          armorVisible={!future}
          suspend={future}
        />
      </React.Suspense>
    );
    const view = render(frame());
    act(() => React.startTransition(() => view.rerender(frame(true))));
    expect(screen.queryByText('Loading editor')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: 'Armor' }));
    expect(committedRoute.mock.calls).toEqual([['armor']]);
    expect(futureRoute).not.toHaveBeenCalled();
  });
});
