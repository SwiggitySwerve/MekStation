import '@testing-library/jest-dom';
import { act, render, screen } from '@testing-library/react';
import React, { useEffect, useState } from 'react';

import { useBattleViewport } from '@/components/common/BattleViewport';
import Layout from '@/components/common/Layout';
import { InstallPrompt } from '@/components/pwa/InstallPrompt';
import { useMobileSidebarStore } from '@/stores/useNavigationStore';

jest.mock('next/head', () => ({
  __esModule: true,
  default: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

const RESERVED_PADDING = 'pb-[calc(5rem+env(safe-area-inset-bottom,0px))]';
const RESERVED_SCROLL_PADDING =
  'scroll-pb-[calc(5rem+env(safe-area-inset-bottom,0px))]';

function Battle({
  showNavigation = false,
}: {
  readonly showNavigation?: boolean;
}): React.ReactElement {
  useBattleViewport(!showNavigation);
  return <div data-testid="battle">Battle</div>;
}

let siblingMounts = 0;
let siblingInstances = 0;
function Sibling(): React.ReactElement {
  const [value] = useState(() => `instance-${(siblingInstances += 1)}`);
  useEffect(() => {
    siblingMounts += 1;
  }, []);
  return <div data-testid="sibling">{value}</div>;
}

function Page({ battles }: { readonly battles: number }): React.ReactElement {
  return (
    <Layout
      topBarComponent={
        <>
          <header data-testid="topbar">Top</header>
          <div data-testid="mobile-menu">Menu</div>
        </>
      }
    >
      <Sibling />
      {Array.from({ length: battles }, (_, index) => (
        <Battle key={index} />
      ))}
    </Layout>
  );
}

function rootOf(): HTMLElement {
  return screen.getByRole('main').closest('[class*="h-screen"]') as HTMLElement;
}

function expectNavigation(): void {
  expect(screen.getByTestId('topbar')).toBeInTheDocument();
  expect(screen.getByTestId('mobile-menu')).toBeInTheDocument();
  expect(
    screen.getByRole('navigation', { name: 'Mobile navigation' }),
  ).toBeInTheDocument();
  expect(screen.getByRole('main')).toHaveClass(
    RESERVED_PADDING,
    RESERVED_SCROLL_PADDING,
    'overflow-auto',
  );
  expect(rootOf()).not.toHaveAttribute('data-battle-viewport');
  expect(rootOf()).not.toHaveClass('supports-[height:100dvh]:h-dvh');
}

function expectImmersive(): void {
  expect(screen.queryByTestId('topbar')).not.toBeInTheDocument();
  expect(screen.queryByTestId('mobile-menu')).not.toBeInTheDocument();
  expect(
    screen.queryByRole('navigation', { name: 'Mobile navigation' }),
  ).not.toBeInTheDocument();
  const main = screen.getByRole('main');
  expect(main).not.toHaveClass(RESERVED_PADDING);
  expect(main).not.toHaveClass(RESERVED_SCROLL_PADDING);
  expect(main).toHaveClass('overflow-hidden', 'overscroll-none');
  expect(rootOf()).toHaveAttribute('data-battle-viewport', 'immersive');
  // Dynamic viewport height where supported, h-screen fallback otherwise.
  expect(rootOf()).toHaveClass('h-screen', 'supports-[height:100dvh]:h-dvh');
}

describe('battle viewport boundary', () => {
  beforeEach(() => {
    siblingMounts = 0;
    act(() => useMobileSidebarStore.setState({ isOpen: false }));
  });

  it('keeps application navigation when no battle is mounted', () => {
    render(<Page battles={0} />);
    expectNavigation();
  });

  it('hides navigation and reserved space while a battle is mounted, then restores it', () => {
    const { rerender } = render(<Page battles={0} />);

    rerender(<Page battles={1} />);
    expect(screen.getByTestId('battle')).toBeInTheDocument();
    expectImmersive();

    rerender(<Page battles={0} />);
    expectNavigation();
  });

  it('preserves the identity of page children across the boundary', () => {
    const { rerender } = render(<Page battles={0} />);
    const before = screen.getByTestId('sibling').textContent;

    rerender(<Page battles={1} />);
    rerender(<Page battles={0} />);

    expect(screen.getByTestId('sibling').textContent).toBe(before);
    expect(siblingMounts).toBe(1);
  });

  it('closes the top bar mobile menu so it does not return open', () => {
    act(() => useMobileSidebarStore.setState({ isOpen: true }));
    const { rerender } = render(<Page battles={0} />);

    rerender(<Page battles={1} />);
    expect(useMobileSidebarStore.getState().isOpen).toBe(false);

    rerender(<Page battles={0} />);
    expect(useMobileSidebarStore.getState().isOpen).toBe(false);
    expect(
      screen.getByRole('navigation', { name: 'Mobile navigation' }),
    ).toBeInTheDocument();
  });

  it('stays immersive until every claim is released', () => {
    const { rerender } = render(<Page battles={2} />);
    expectImmersive();

    rerender(<Page battles={1} />);
    expectImmersive();

    rerender(<Page battles={0} />);
    expectNavigation();
  });

  it('pins the main scroll position while immersive and restores it afterwards', () => {
    const { rerender } = render(<Page battles={0} />);
    const main = screen.getByRole('main');
    main.scrollTop = 120;

    rerender(<Page battles={1} />);
    expect(main.scrollTop).toBe(0);

    rerender(<Page battles={0} />);
    expect(main.scrollTop).toBe(120);
  });

  // Hidden, not removed: the browser offers the installation only once.
  it('keeps the install prompt off a battle, with or without navigation', () => {
    jest.useFakeTimers();
    window.matchMedia = jest.fn(() => ({ matches: false }) as MediaQueryList);
    const page = (battle: React.ReactNode) => (
      <Layout installPrompt={<InstallPrompt />}>{battle}</Layout>
    );
    const { rerender } = render(page(<Battle />));
    act(() => {
      window.dispatchEvent(new Event('beforeinstallprompt'));
      jest.advanceTimersByTime(3000);
    });
    jest.useRealTimers();
    const prompt = () => screen.getByText('Install MekStation');
    expect(prompt()).not.toBeVisible();

    rerender(page(<Battle showNavigation />));
    expect(
      screen.getByRole('navigation', { name: 'Mobile navigation' }),
    ).toBeInTheDocument();
    expect(prompt()).not.toBeVisible();

    rerender(page(null));
    expect(prompt()).toBeVisible();
  });

  it('is a safe no-op when rendered without Layout', () => {
    const { unmount } = render(<Battle />);
    expect(screen.getByTestId('battle')).toBeInTheDocument();
    expect(() => unmount()).not.toThrow();
  });

  it('survives Strict Mode effect replays without leaking a claim', () => {
    const { rerender } = render(
      <React.StrictMode>
        <Page battles={1} />
      </React.StrictMode>,
    );
    expectImmersive();

    rerender(
      <React.StrictMode>
        <Page battles={0} />
      </React.StrictMode>,
    );
    expectNavigation();
  });
});
