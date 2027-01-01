import { fireEvent, render, screen } from '@testing-library/react';

import { Tabs } from '../Tabs';

const TABS = [
  { id: 'a', label: 'First' },
  { id: 'b', label: 'Second' },
  { id: 'c', label: 'Third' },
] as const;

const tabsAt = (active: string) => (
  <Tabs
    idBase="test"
    label="Kinds"
    tabs={TABS}
    active={active}
    onChange={() => {}}
  />
);

/** A row 100 wide that shows its content from `scrollLeft`; each tab is 80. */
function layOut() {
  jest
    .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
    .mockImplementation(function (this: HTMLElement) {
      if (this.role === 'tablist' || this.getAttribute('role') === 'tablist')
        return { left: 0, right: 100 } as DOMRect;
      const at = Array.from(this.parentElement!.children).indexOf(this);
      const left = at * 80 - this.parentElement!.scrollLeft;
      return { left, right: left + 80 } as DOMRect;
    });
}

afterEach(() => jest.restoreAllMocks());

it('brings the chosen tab into its row and never moves the page', () => {
  const movePage = jest.fn();
  Element.prototype.scrollIntoView = movePage;
  layOut();

  const { rerender } = render(tabsAt('a'));
  const row = screen.getByRole('tablist');
  expect(row.scrollLeft).toBe(0);
  rerender(tabsAt('c'));
  expect(row.scrollLeft).toBe(140);
  rerender(tabsAt('a'));
  expect(row.scrollLeft).toBe(0);
  expect(movePage).not.toHaveBeenCalled();
});

it('skips a tab that is off with the arrow keys', () => {
  const onChange = jest.fn();
  render(
    <Tabs
      idBase="test"
      label="Kinds"
      tabs={TABS.map((tab) => ({ ...tab, disabled: tab.id === 'b' }))}
      active="a"
      onChange={onChange}
    />,
  );
  fireEvent.keyDown(screen.getByRole('tab', { name: 'First' }), {
    key: 'ArrowRight',
  });
  expect(onChange.mock.calls).toEqual([['c']]);
});
