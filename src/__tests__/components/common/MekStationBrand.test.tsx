/**
 * MekStation brand lockup: the unframed base icon at twice its former 20 px
 * size beside a hand-drawn vector wordmark, in the desktop top bar, the phone
 * menu and the customizer's app-menu trigger. Accessible names stay exactly
 * "MekStation" / "MekStation menu" at every breakpoint.
 *
 * @spec openspec/changes/compact-battle-header/specs/app-navigation/spec.md
 */
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import React from 'react';

const mockRouter = {
  pathname: '/',
  route: '/',
  query: {},
  asPath: '/',
  push: jest.fn(),
  replace: jest.fn(),
  events: { on: jest.fn(), off: jest.fn() },
};

jest.mock('next/router', () => ({ useRouter: () => mockRouter }));

import { CustomizerAppMenu } from '@/components/common/CustomizerAppMenu';
import TopBar from '@/components/common/TopBar';
import { useMobileSidebarStore } from '@/stores/useNavigationStore';

const BASE_ICON_SRC = '/icons/icon-128x128.png';

function expectUnframedLargeIcon(scope: HTMLElement): void {
  const icon = scope.querySelector('img');
  expect(icon).not.toBeNull();
  expect(icon).toHaveAttribute('src', BASE_ICON_SRC);
  expect(icon).toHaveAttribute('width', '40');
  expect(icon).toHaveAttribute('height', '40');
  // Decorative inside a named control: the lockup supplies the name once.
  expect(icon).toHaveAttribute('alt', '');
  // No framing box: nothing between the icon and the lockup paints a
  // background, border or shadow.
  let node = icon!.parentElement;
  while (node && node !== scope) {
    expect(node.className).not.toMatch(/\b(bg-|border|shadow|rounded)/);
    node = node.parentElement;
  }
}

describe('TopBar brand', () => {
  beforeEach(() => {
    mockRouter.pathname = '/';
    act(() => useMobileSidebarStore.getState().close());
  });

  it('links home with one accessible name, a 40 px unframed icon and the wordmark', () => {
    render(<TopBar />);
    const home = screen.getByRole('link', { name: 'MekStation' });
    expect(home).toHaveAttribute('href', '/');
    expectUnframedLargeIcon(home);
    const wordmark = within(home).getByTestId('mekstation-wordmark');
    expect(wordmark).toHaveAttribute('aria-hidden', 'true');
    expect(wordmark.querySelectorAll('path')).toHaveLength(2);
    expect(wordmark.querySelector('path:last-child')).toHaveAttribute(
      'fill-rule',
      'evenodd',
    );
  });

  it('keeps the header 56 px tall', () => {
    render(<TopBar />);
    expect(screen.getByTestId('app-top-bar')).toHaveClass('h-14');
  });

  it('repeats the lockup in the phone menu header', () => {
    render(<TopBar />);
    const trigger = screen.getByRole('button', { name: 'Open menu' });
    trigger.focus();
    fireEvent.click(trigger);
    const dialog = screen.getByRole('dialog', { name: 'Mobile menu' });
    const brand = within(dialog).getByTestId('mobile-menu-brand');
    expectUnframedLargeIcon(brand);
    expect(within(brand).getByTestId('mekstation-wordmark')).toBeTruthy();
    expect(within(dialog).getByText('MekStation')).toBeInTheDocument();
    expect(
      within(dialog).getByRole('button', { name: 'Close menu' }),
    ).toHaveFocus();
  });
});

describe('Customizer app menu brand', () => {
  it('keeps the exact trigger name with menu glyph, icon and wordmark', () => {
    render(<CustomizerAppMenu groups={[]} />);
    const trigger = screen.getByRole('button', { name: 'MekStation menu' });
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    expect(trigger).toHaveClass('min-h-11', 'min-w-11');
    expectUnframedLargeIcon(trigger);
    const wordmark = within(trigger).getByTestId('mekstation-wordmark');
    expect(wordmark).toHaveAttribute('aria-hidden', 'true');
    fireEvent.click(trigger);
    expect(trigger).toHaveAttribute('aria-expanded', 'true');
  });

  it('renders inside the customizer command header', () => {
    mockRouter.pathname = '/customizer';
    render(<TopBar />);
    const header = screen.getByTestId('customizer-command-header');
    expect(
      within(header).getByRole('button', { name: 'MekStation menu' }),
    ).toBeInTheDocument();
    mockRouter.pathname = '/';
  });
});
