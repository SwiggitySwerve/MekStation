import { act, render, screen } from '@testing-library/react';
import React, { StrictMode, useEffect } from 'react';

import { BattleNotifications } from '@/components/gameplay/compactBattle/BattleWindow';
import { ToastProvider, useToast } from '@/components/shared/Toast';

import { useOfflineIndicator } from '../useOfflineIndicator';

const OFFLINE = 'No internet connection';
const ONLINE = 'Back online';

let onLine = true;

beforeAll(() => {
  jest
    .spyOn(window.navigator, 'onLine', 'get')
    .mockImplementation(() => onLine);
});

afterAll(() => {
  jest.restoreAllMocks();
});

beforeEach(() => {
  jest.useFakeTimers();
  onLine = true;
});

afterEach(() => {
  document.cookie = 'mekstation_door=; Max-Age=0; Path=/';
  jest.useRealTimers();
});

function Indicator({ pathname }: { pathname?: string }): null {
  useOfflineIndicator(pathname);
  return null;
}

function UnrelatedToast(): null {
  const { showToast } = useToast();
  useEffect(() => {
    showToast({ message: 'Unit saved', variant: 'info', duration: 0 });
  }, [showToast]);
  return null;
}

function renderIndicator(
  options: { strict?: boolean; unrelated?: boolean } = {},
): ReturnType<typeof render> {
  const tree = (
    <ToastProvider>
      {options.unrelated && <UnrelatedToast />}
      <Indicator />
    </ToastProvider>
  );
  return render(options.strict ? <StrictMode>{tree}</StrictMode> : tree);
}

function goOffline(): void {
  onLine = false;
  act(() => {
    window.dispatchEvent(new Event('offline'));
  });
}

function goOnline(): void {
  onLine = true;
  act(() => {
    window.dispatchEvent(new Event('online'));
  });
}

/** Let exit animations and auto-dismiss timers settle. */
function settle(ms = 300): void {
  act(() => {
    jest.advanceTimersByTime(ms);
  });
}

function count(message: string): number {
  return screen.queryAllByText(message).length;
}

describe('useOfflineIndicator', () => {
  it('never warns a guest about the internet at the home door', () => {
    document.cookie = 'mekstation_door=1; Path=/';
    onLine = false;
    renderIndicator();
    expect(count(OFFLINE)).toBe(0);
    goOnline();
    goOffline();
    expect(count(ONLINE)).toBe(0);
    expect(count(OFFLINE)).toBe(0);
  });

  it('withdraws the warning in a hosted battle and restores it on leaving', () => {
    const page = (pathname: string) => (
      <ToastProvider>
        <Indicator pathname={pathname} />
      </ToastProvider>
    );
    onLine = false;
    const { rerender } = render(page('/'));
    expect(count(OFFLINE)).toBe(1);
    rerender(page('/multiplayer/lobby/[roomCode]'));
    settle();
    expect(count(OFFLINE)).toBe(0);
    goOnline();
    goOffline();
    expect(count(ONLINE)).toBe(0);
    expect(count(OFFLINE)).toBe(0);
    rerender(page('/'));
    expect(count(OFFLINE)).toBe(1);
  });

  it('keeps viewer messages in one battle list and expires only the recovery row', () => {
    render(
      <StrictMode>
        <ToastProvider>
          <UnrelatedToast />
          <Indicator />
          <BattleNotifications viewer />
        </ToastProvider>
      </StrictMode>,
    );
    goOffline();
    const list = screen.getByRole('list', { name: 'Battle messages' });
    expect(list.closest('[data-battle-window="round"]')).not.toBeNull();
    expect(list.children).toHaveLength(2);
    expect(list.textContent).toContain(OFFLINE);
    expect(screen.queryByTestId('toast-container')).toBeNull();
    goOnline();
    expect(list.textContent).not.toContain(OFFLINE);
    expect(list.textContent).toContain(ONLINE);
    settle(10000);
    expect(list.children).toHaveLength(1);
    expect(list.textContent).toContain('Unit saved');
    expect(list.textContent).not.toContain(ONLINE);
  });

  it('uses the guided header for the same list without a second glass frame', () => {
    render(
      <ToastProvider>
        <UnrelatedToast />
        <Indicator />
        <header>
          <BattleNotifications viewer="header" />
        </header>
      </ToastProvider>,
    );
    goOffline();
    const list = screen.getByRole('list', { name: 'Battle messages' });
    expect(list.closest('header')).toBe(screen.getByRole('banner'));
    expect(list.closest('[data-battle-window]')).toBeNull();
    expect(list.children).toHaveLength(2);
    expect(list.textContent).toContain(OFFLINE);
    expect(screen.queryByTestId('toast-container')).toBeNull();
    goOnline();
    expect(list.textContent).not.toContain(OFFLINE);
    expect(list.textContent).toContain(ONLINE);
    settle(10_000);
    expect(list.textContent).toBe('Unit saved');
  });

  it('stays silent when mounted online', () => {
    renderIndicator();
    settle(10_000);
    expect(count(OFFLINE)).toBe(0);
    expect(count(ONLINE)).toBe(0);
  });

  it('shows the offline warning on an offline cold start', () => {
    onLine = false;
    renderIndicator();
    expect(count(OFFLINE)).toBe(1);
    settle(10_000);
    expect(count(OFFLINE)).toBe(1);
  });

  it('withdraws the offline warning when the connection returns', () => {
    renderIndicator();
    goOffline();
    expect(count(OFFLINE)).toBe(1);

    goOnline();
    settle();
    expect(count(OFFLINE)).toBe(0);
    expect(count(ONLINE)).toBe(1);
  });

  it('keeps one warning and one recovery for duplicate events', () => {
    renderIndicator();
    goOffline();
    goOffline();
    expect(count(OFFLINE)).toBe(1);

    goOnline();
    goOnline();
    settle();
    expect(count(OFFLINE)).toBe(0);
    expect(count(ONLINE)).toBe(1);

    // The recovery toast expires; a further online event is not a recovery.
    settle(10_000);
    goOnline();
    expect(count(ONLINE)).toBe(0);
  });

  it('preserves unrelated toasts across an outage', () => {
    renderIndicator({ unrelated: true });
    goOffline();
    goOnline();
    settle();
    expect(count('Unit saved')).toBe(1);
    expect(count(OFFLINE)).toBe(0);
  });

  it('withdraws its warning when unmounted inside a live provider', () => {
    function Host({ show }: { show: boolean }): React.ReactElement {
      return <ToastProvider>{show && <Indicator />}</ToastProvider>;
    }
    const { rerender } = render(<Host show />);
    goOffline();
    expect(count(OFFLINE)).toBe(1);

    rerender(<Host show={false} />);
    settle();
    expect(count(OFFLINE)).toBe(0);

    // Detached listeners: later events reach nothing.
    goOnline();
    goOffline();
    expect(count(ONLINE)).toBe(0);
    expect(count(OFFLINE)).toBe(0);
  });

  it('behaves the same under React strict mode', () => {
    onLine = false;
    renderIndicator({ strict: true });
    expect(count(OFFLINE)).toBe(1);

    goOffline();
    expect(count(OFFLINE)).toBe(1);

    goOnline();
    settle();
    expect(count(OFFLINE)).toBe(0);
    expect(count(ONLINE)).toBe(1);
  });
});

test.each(['/', '/settings'])(
  'local desktop %s keeps the offline notice out of the navigation',
  (pathname) => {
    Object.defineProperty(window, 'electronAPI', {
      configurable: true,
      value: { miniatures: jest.fn() },
    });
    try {
      render(
        <ToastProvider>
          <Indicator pathname={pathname} />
        </ToastProvider>,
      );
      goOffline();
      expect(screen.queryByText(OFFLINE)).toBeNull();
    } finally {
      delete window.electronAPI;
    }
  },
);
