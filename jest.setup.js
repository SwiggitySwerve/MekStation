// Optional: configure or set up a testing framework before each test.
// If you delete this file, remove `setupFilesAfterEnv` from `jest.config.js`

// Jest DOM matchers. Importing jest-dom costs ~0.11 s per test file, so test
// files whose import closure never names one of its matchers (the generated
// config/jest/no-jest-dom-tests.json) skip it and get throwing stubs instead;
// every other file, including new ones, loads it as before.
import { setUpJestDom } from './config/jest/jest-dom-skip';
setUpJestDom(expect, expect.getState().testPath, () =>
  require('@testing-library/jest-dom'),
);
// Polyfill TextEncoder/TextDecoder for jsdom (used by P2PTransport)
import { TextEncoder, TextDecoder } from 'util';
global.TextEncoder = TextEncoder;
global.TextDecoder = TextDecoder;

// Polyfill fetch for Node.js test environment
if (typeof global.fetch === 'undefined') {
  // Mock fetch for tests - return empty arrays for equipment JSON files
  global.fetch = async (url) => {
    const urlStr = typeof url === 'string' ? url : url.toString();

    // Return empty arrays for equipment JSON files
    if (urlStr.includes('.json')) {
      return {
        ok: true,
        json: async () => [],
      };
    }

    throw new Error(`Unmocked fetch: ${urlStr}`);
  };
}

// Set test timeout for database operations
jest.setTimeout(30000);

// Fail a test whose appendEvent folds onto a game session the event-log owner
// did not produce, unless its file is allow-listed (unownedAppendGuard.ts).
// Jest only; dev and production builds log a warning and refold instead.
import { installUnownedAppendGuard } from './src/__tests__/helpers/unownedAppendGuard';
installUnownedAppendGuard();

// The first empty database of a test file runs every migration; the file's other
// empty databases start as copies of it (migratedDatabases.ts).
import { installMigratedDatabases } from './packages/server/src/services/persistence/__tests__/migratedDatabases';
installMigratedDatabases();

// Deep-freeze every folded game state (gameState/foldRevision.ts): appendEvent
// applies each new event onto the held fold, so an in-place edit would ride
// along instead of being refolded away. Frozen, it throws at the edit site.
// Jest only; dev and production builds never set it.
globalThis.__MEKSTATION_FREEZE_FOLDED_STATE__ = true;

// Test databases skip fsync. SQLite's own locking, WAL and rollback are unchanged;
// `synchronous` only decides whether a commit survives the machine losing power,
// which no test does. A file that is not a readable database still reports its
// error from the caller's first statement, as without this wrapper.
jest.mock('better-sqlite3', () => {
  const Actual = jest.requireActual('better-sqlite3');
  return new Proxy(Actual, {
    construct(target, args, newTarget) {
      const db = Reflect.construct(target, args, newTarget);
      try {
        db.pragma('synchronous = OFF');
      } catch {
        // the caller's own first statement reports it
      }
      return db;
    },
  });
});

// React's development build captures an Error for every element it creates (the
// owner stacks behind captureOwnerStack), about a quarter of a board test's time.
// React stops capturing by itself after 10,000 elements a second; report that
// limit as reached from the start. Component stacks in warnings are unaffected.
jest.mock('react', () => {
  const React = jest.requireActual('react');
  const internals =
    React.__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE;
  if (internals && 'recentlyCreatedOwnerStacks' in internals) {
    Object.defineProperty(internals, 'recentlyCreatedOwnerStacks', {
      get: () => Infinity,
      set: () => {},
    });
  }
  return React;
});

// Mock Next.js modules that might not be available in test environment
jest.mock('next/router', () => ({
  useRouter() {
    return {
      route: '/',
      pathname: '/',
      query: '',
      asPath: '/',
      push: jest.fn(),
      replace: jest.fn(),
      back: jest.fn(),
    };
  },
}));

// Next consumes unoptimized before rendering the native image.
jest.mock('next/image', () => ({
  __esModule: true,
  default: ({ unoptimized: _unoptimized, ...props }) => {
    // eslint-disable-next-line jsx-a11y/alt-text
    return <img {...props} />;
  },
}));

// The browser mocks, for every test file with a DOM. A node-environment file
// has no window to put them on.
if (typeof window !== 'undefined') {
  // Mock matchMedia (not available in jsdom, used by responsive hooks)
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    value: jest.fn().mockImplementation((query) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: jest.fn(),
      removeListener: jest.fn(),
      addEventListener: jest.fn(),
      removeEventListener: jest.fn(),
      dispatchEvent: jest.fn(),
    })),
  });

  // Mock ResizeObserver (not available in jsdom)
  class ResizeObserverMock {
    constructor(callback) {
      this.callback = callback;
    }
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  global.ResizeObserver = ResizeObserverMock;

  // Mock canvas if used in components. A plain function, not jest.fn: a mock
  // records every canvas it is called on, which keeps each rendered tree
  // reachable for the rest of a long test (PARITY-PLAN §187). Tests that need a
  // specific context use jest.spyOn on the prototype.
  HTMLCanvasElement.prototype.getContext = () => ({
    clearRect: jest.fn(),
    fillRect: jest.fn(),
    fillText: jest.fn(),
    measureText: jest.fn(() => ({ width: 0 })),
    drawImage: jest.fn(),
    fillStyle: '',
    beginPath: jest.fn(),
    moveTo: jest.fn(),
    lineTo: jest.fn(),
    stroke: jest.fn(),
    save: jest.fn(),
    restore: jest.fn(),
    translate: jest.fn(),
    rotate: jest.fn(),
    scale: jest.fn(),
  });
}

// Test environment cleanup
beforeEach(() => {
  // Clear all mocks before each test
  jest.clearAllMocks();
});

// jsdom's selector engine keeps the page and the result of the last search for
// every selector, so pages of earlier tests stay in memory: a battle board is
// about 45 MB. Start each test with an empty engine cache.
beforeEach(() => {
  if (!globalThis.document) return;
  const impl = Object.getOwnPropertySymbols(document).find(
    ({ description }) => description === 'impl',
  );
  const { _nwsapi, _nwsapiDontThrow } = document[impl] ?? {}; // or a stand-in
  _nwsapi?.configure({}, true);
  _nwsapiDontThrow?.configure({}, true);
});

// Suppress console warnings during tests (optional)
global.console = {
  ...console,
  // Uncomment to ignore specific warnings
  // warn: jest.fn(),
  // error: jest.fn(),
};

// The match log writes an event in the background as soon as it happens. A test
// that does not wait for the write would end its file with the fake browser
// database still working, which then fails in the torn-down environment. A file
// that has such a database gives it the turns of the event loop to finish.
const { setImmediate: nextTurn } = jest.requireActual('timers');
afterAll(async () => {
  if (typeof globalThis.indexedDB === 'undefined') return;
  for (let turn = 0; turn < 1000; turn += 1) {
    await new Promise((resolve) => {
      nextTurn(resolve);
    });
  }
});
