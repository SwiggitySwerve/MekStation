/**
 * Node 26 gives the server a `localStorage` that is undefined and a
 * `sessionStorage` that every request shares. A store changed while a page is
 * rendered on the server must use neither.
 */
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import test from 'node:test';
import { promisify } from 'node:util';

const SETUP = `
  const written = [];
  const define = (name, value) =>
    Object.defineProperty(globalThis, name, { configurable: true, value });
  define('localStorage', undefined);
  define('sessionStorage', {
    getItem: () => null,
    setItem: (key) => written.push(key),
  });
`;

const STORES = {
  useSyncRoomStore: './src/lib/p2p/useSyncRoomStore.ts',
  useAccessibilityStore: './src/stores/useAccessibilityStore.ts',
  useAppearanceStore: './src/stores/useAppearanceStore.ts',
  useCustomizerSettingsStore: './src/stores/useCustomizerSettingsStore.ts',
  useQuickGameStore: './src/stores/useQuickGameStore.ts',
  useTacticalSettingsStore: './src/stores/useTacticalSettingsStore.ts',
  useUIBehaviorStore: './src/stores/useUIBehaviorStore.ts',
};

for (const [name, file] of Object.entries(STORES)) {
  test(`${name} changes on the server without browser storage`, async () => {
    const script = `${SETUP}
      const { ${name} } = require('${file}');
      ${name}.setState({});
      console.log('written: ' + JSON.stringify(written));`;
    const { stdout } = await promisify(execFile)(process.execPath, [
      '--import',
      'tsx',
      '--eval',
      script,
    ]);
    assert.match(stdout, /^written: \[\]$/m);
  });
}
