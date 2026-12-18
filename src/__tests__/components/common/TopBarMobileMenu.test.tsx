/**
 * Phone navigation menu keyboard contract: the full-screen overlay is a
 * modal dialog, so it takes focus on open, keeps Tab inside, closes on
 * Escape and hands focus back to the control that opened it.
 *
 * @spec openspec/specs/app-navigation/spec.md
 */
import { act, fireEvent, render, screen, within } from '@testing-library/react';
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
import { useMobileSidebarStore } from '@/stores/useNavigationStore';

function openMenu(): HTMLElement {
  const trigger = screen.getByRole('button', { name: 'Open menu' });
  trigger.focus();
  fireEvent.click(trigger);
  return trigger;
}

describe('TopBar phone menu', () => {
  beforeEach(() => {
    act(() => useMobileSidebarStore.getState().close());
    document.body.style.overflow = '';
  });

  afterEach(() => {
    act(() => useMobileSidebarStore.getState().close());
  });

  it('names the home link once even when its icon and wordmark are both visible', () => {
    render(<TopBar />);
    const home = within(screen.getByTestId('app-top-bar')).getByRole('link', {
      name: 'MekStation',
    });
    expect(home).toHaveAttribute('href', '/');
    expect(within(home).queryByRole('img')).toBeNull();
  });

  it('opens as a labelled modal dialog and moves focus into it', () => {
    render(<TopBar />);
    openMenu();

    const dialog = screen.getByRole('dialog', { name: 'Mobile menu' });
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(dialog).toHaveAttribute('data-testid', 'mobile-menu');
    expect(dialog.contains(document.activeElement)).toBe(true);
    expect(screen.getByRole('button', { name: 'Close menu' })).toHaveFocus();
  });

  it('closes on Escape and restores focus to the opener', () => {
    render(<TopBar />);
    const trigger = openMenu();

    fireEvent.keyDown(document.activeElement ?? document.body, {
      key: 'Escape',
    });

    expect(screen.queryByTestId('mobile-menu')).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
    expect(document.body.style.overflow).toBe('');
  });

  it('restores focus to the opener when closed with the Close button', () => {
    render(<TopBar />);
    const trigger = openMenu();

    const close = screen.getByRole('button', { name: 'Close menu' });
    close.focus();
    fireEvent.click(close);

    expect(screen.queryByTestId('mobile-menu')).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
  });

  it('wraps Tab and Shift+Tab inside the menu', () => {
    render(<TopBar />);
    openMenu();

    const dialog = screen.getByTestId('mobile-menu');
    const close = screen.getByRole('button', { name: 'Close menu' });
    const github = within(dialog).getByRole('link', { name: 'GitHub' });

    github.focus();
    fireEvent.keyDown(github, { key: 'Tab' });
    expect(close).toHaveFocus();

    fireEvent.keyDown(close, { key: 'Tab', shiftKey: true });
    expect(github).toHaveFocus();
    expect(dialog.contains(document.activeElement)).toBe(true);
  });

  it('links GitHub to the project repository shared with the desktop bar', () => {
    render(<TopBar />);
    const desktopHref = screen
      .getByRole('link', { name: 'GitHub' })
      .getAttribute('href');
    openMenu();

    const menuGithub = within(screen.getByTestId('mobile-menu')).getByRole(
      'link',
      { name: 'GitHub' },
    );
    expect(desktopHref).toBe('https://github.com/SwiggitySwerve/MekStation');
    expect(menuGithub).toHaveAttribute('href', desktopHref);
  });
});
