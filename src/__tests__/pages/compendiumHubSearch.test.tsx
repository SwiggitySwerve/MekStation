/**
 * The Compendium hub's text box filters only the construction rule section
 * links, so its visible and accessible text says so.
 */
import '@testing-library/jest-dom';
import { fireEvent, render, screen, within } from '@testing-library/react';

import CompendiumPage from '@/pages/compendium';

jest.mock('@/components/compendium', () => ({
  CompendiumLayout: ({
    children,
    headerActions,
  }: {
    children: React.ReactNode;
    headerActions?: React.ReactNode;
  }) => (
    <main>
      {headerActions}
      {children}
    </main>
  ),
}));

it('labels the hub filter as a rule section filter and filters those links', () => {
  render(<CompendiumPage />);
  const input = screen.getByRole('searchbox', {
    name: 'Filter rule sections',
  });
  expect(input).toHaveAttribute('placeholder', 'Filter rule sections…');
  expect(input).toHaveAttribute('data-testid', 'compendium-search');

  const nav = screen.getByRole('navigation', {
    name: 'Construction rules sections',
  });
  fireEvent.change(input, { target: { value: 'heat' } });
  expect(
    within(nav).getByRole('link', { name: /Heat Sinks/ }),
  ).toBeInTheDocument();
  expect(
    within(nav).queryByRole('link', { name: /Engine/ }),
  ).not.toBeInTheDocument();
  // Hub navigation outside the rule sections stays visible.
  expect(
    screen.getByRole('link', { name: /Unit Database/ }),
  ).toBeInTheDocument();
});
