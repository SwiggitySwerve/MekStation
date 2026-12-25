/**
 * The top bar's dropdown menus. Both navigations, with labels and with icons
 * only, are mounted at once, so a press reaches all eight menus.
 */
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';

const mockRouterEvents = { on: jest.fn(), off: jest.fn() };

jest.mock('next/router', () => ({
  useRouter: () => ({
    pathname: '/',
    route: '/',
    query: {},
    asPath: '/',
    push: jest.fn(),
    replace: jest.fn(),
    events: mockRouterEvents,
  }),
}));

import TopBar from '@/components/common/TopBar';

/** The Tools button of the labelled navigation, then of the icon-only one. */
const tools = () => screen.getAllByRole('button', { name: 'Tools' });

describe.each([
  ['labelled', 0],
  ['icon-only', 1],
])('the %s navigation’s Tools menu', (_, nav) => {
  const button = () => tools()[nav];
  const expectOpen = (open: boolean) =>
    expect(button()).toHaveAttribute('aria-expanded', String(open));

  it('stays open on the click that follows hovering, and closes on the next', async () => {
    const user = userEvent.setup();
    render(<TopBar />);

    await user.hover(button());
    expectOpen(true);
    await user.click(button());
    expectOpen(true);
    await user.click(button());
    expectOpen(false);
    await user.click(button());
    expectOpen(true);
  });

  it('opens on a tap and closes on the next', async () => {
    const user = userEvent.setup();
    render(<TopBar />);
    const tap = () => user.pointer({ keys: '[TouchA]', target: button() });

    await tap();
    expectOpen(true);
    await tap();
    expectOpen(false);
  });

  it('opens and closes from the keyboard', async () => {
    const user = userEvent.setup();
    render(<TopBar />);
    button().focus();

    await user.keyboard('{Enter}');
    expectOpen(true);
    await user.keyboard('{Enter}');
    expectOpen(false);
  });

  it('closes on a press elsewhere', async () => {
    const user = userEvent.setup();
    render(<TopBar />);

    await user.click(button());
    await user.click(document.body);
    expectOpen(false);
  });
});
