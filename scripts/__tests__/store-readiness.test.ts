import type { Page } from '@playwright/test';

// Declares window.__ZUSTAND_STORES__ for this file and the helper under test.
import type {} from '../../e2e/types/window';

import { getStoreState } from '../../e2e/helpers/store';

function browserDocument() {
  const state = { ready: false };
  const store = {
    getState: jest.fn(() => state),
  };
  const evaluate = jest.fn(
    async (callback: (arg: unknown) => unknown, arg?: unknown) => callback(arg),
  );
  const pending = new Set<{
    predicate: () => boolean;
    publish: () => void;
  }>();
  const waitForFunction = jest.fn(
    (
      predicate: () => boolean,
      _arg: undefined,
      options: { timeout: number },
    ) => {
      if (predicate()) return Promise.resolve();
      return new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => {
          pending.delete(wait);
          reject(new Error('Store exposure timed out'));
        }, options.timeout);
        const wait = {
          predicate,
          publish: () => {
            clearTimeout(timer);
            pending.delete(wait);
            resolve();
          },
        };
        pending.add(wait);
      });
    },
  );
  const publish = (stores: Record<string, unknown> = { campaign: store }) => {
    Object.defineProperty(window, '__ZUSTAND_STORES__', {
      configurable: true,
      writable: true,
      value: stores,
    });
    for (const wait of pending) {
      if (wait.predicate()) wait.publish();
    }
  };
  return {
    // This double implements only the public Page methods used by the helper.
    page: { evaluate, waitForFunction } as unknown as Page,
    evaluate,
    waitForFunction,
    state,
    store,
    publish,
  };
}

beforeEach(() => {
  delete window.__ZUSTAND_STORES__;
});

function track<T>(promise: Promise<T>) {
  let settled = false;
  const result = promise.then(
    (value) => {
      settled = true;
      return { value };
    },
    (error: unknown) => {
      settled = true;
      return { error };
    },
  );
  return { result, isSettled: () => settled };
}

describe('store publication readiness', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('waits for publication before reading (matrix row 1)', async () => {
    const fixture = browserDocument();
    const read = track(getStoreState(fixture.page, 'campaign'));
    await jest.advanceTimersByTimeAsync(0);

    expect(read.isSettled()).toBe(false);
    expect(fixture.store.getState).not.toHaveBeenCalled();
    fixture.publish();

    expect(await read.result).toEqual({ value: fixture.state });
    expect(fixture.store.getState).toHaveBeenCalledTimes(1);
  });

  it('waits again after navigation replaces a previously published document', async () => {
    const fixture = browserDocument();
    fixture.publish();
    await getStoreState(fixture.page, 'campaign');

    delete window.__ZUSTAND_STORES__;
    const read = track(getStoreState(fixture.page, 'campaign'));
    await jest.advanceTimersByTimeAsync(0);
    expect(read.isSettled()).toBe(false);
    expect(fixture.store.getState).toHaveBeenCalledTimes(1);

    const nextState = { ready: true, document: 'next' };
    const nextStore = { getState: jest.fn(() => nextState) };
    fixture.publish({ campaign: nextStore });
    expect(await read.result).toEqual({ value: nextState });
    expect(nextStore.getState).toHaveBeenCalledTimes(1);
    expect(fixture.waitForFunction).toHaveBeenCalledTimes(2);
  });

  it('fails a read when nothing is published within 10 seconds', async () => {
    const fixture = browserDocument();
    const result = track(getStoreState(fixture.page, 'campaign'));
    await jest.advanceTimersByTimeAsync(9999);
    expect(result.isSettled()).toBe(false);
    await jest.advanceTimersByTimeAsync(1);

    expect(await result.result).toEqual({
      error: new Error('Store exposure timed out'),
    });
    expect(fixture.waitForFunction).toHaveBeenCalledWith(
      expect.any(Function),
      undefined,
      { timeout: 10000 },
    );
    expect(fixture.store.getState).not.toHaveBeenCalled();
  });
});

afterEach(() => {
  delete window.__ZUSTAND_STORES__;
  jest.restoreAllMocks();
});

describe('store snapshot contract', () => {
  it('rejects a missing named store after the map is published', async () => {
    const fixture = browserDocument();
    fixture.publish({});

    const message = 'Store "missing" not found in window.__ZUSTAND_STORES__';
    await expect(getStoreState(fixture.page, 'missing')).rejects.toThrow(
      message,
    );
    expect(fixture.store.getState).not.toHaveBeenCalled();
  });
});
