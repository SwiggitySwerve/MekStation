/**
 * @spec openspec/specs/pwa-offline-system/spec.md
 * @spec openspec/specs/toast-notifications/spec.md
 */
import { act, render, screen } from '@testing-library/react';
import React, { StrictMode, useEffect } from 'react';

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
  jest.useRealTimers();
});

function Indicator(): null {
  useOfflineIndicator();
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

  it('withdraws a cold-start offline warning on reconnect', () => {
    onLine = false;
    renderIndicator();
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

  it('does not announce recovery for an online event without an outage', () => {
    renderIndicator();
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

  it('removes listeners and its warning on unmount', () => {
    const remove = jest.spyOn(window, 'removeEventListener');
    const { unmount } = renderIndicator();
    goOffline();
    unmount();
    expect(remove).toHaveBeenCalledWith('online', expect.any(Function));
    expect(remove).toHaveBeenCalledWith('offline', expect.any(Function));
    remove.mockRestore();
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

  it('stays silent under strict mode when mounted online', () => {
    renderIndicator({ strict: true });
    settle(10_000);
    expect(count(OFFLINE)).toBe(0);
    expect(count(ONLINE)).toBe(0);
  });
});
