/**
 * jest.config.js hands every `unit` module this test file's own `Math`, and
 * config/jest/own-math.js keeps the global one from being replaced.
 */
import { runInThisContext } from 'node:vm';

import { defaultD6Roller } from '@/utils/gameplay/diceTypes';

const { deferredGroups } = require('../../config/jest/deferred-tests.js') as {
  deferredGroups: (changed: string[]) => string[];
};
const { inEveryKey } = require('../jest/cached-tests.js') as {
  inEveryKey: (file: string) => boolean;
};

/** What Jest passed to this module: module, exports, require and so on. */
const moduleArguments = eval('Array.from(arguments)') as unknown[];
const own = Math;
const realRandom = Math.random;
const sandbox = global as { Math?: Math };

afterEach(() => {
  own.random = realRandom;
});

it('is an argument of the module, so no read goes through the slow global', () => {
  expect(moduleArguments).toContain(own);
});

it('is the global Math of this test file, not the one Jest itself runs on', () => {
  expect(Math).toBe(globalThis.Math);
  expect(Math).not.toBe(runInThisContext('Math'));
});

it('shows other modules a write to Math, a spy on it and the restore', () => {
  Math.random = () => 0.25;
  expect(defaultD6Roller()).toBe(2);
  const spy = jest.spyOn(globalThis.Math, 'random').mockReturnValue(0.75);
  expect(defaultD6Roller()).toBe(5);
  spy.mockRestore();
  expect(defaultD6Roller()).toBe(2);
});

const fake = () =>
  Object.assign(Object.create(own) as Math, { random: () => 0 });

it.each<[string, () => unknown]>([
  ['an assignment', () => (sandbox.Math = fake())],
  ['Object.assign', () => Object.assign(global, { Math: fake() })],
  ['a new value', () => Object.defineProperty(global, 'Math', { value: 1 })],
  ['a getter', () => Object.defineProperty(global, 'Math', { get: fake })],
  ['delete', () => delete sandbox.Math],
  ['replaceProperty', () => jest.replaceProperty(global, 'Math', fake())],
])('refuses to replace the Math object by %s', (_name, replace) => {
  expect(replace).toThrow(/Math/);
  expect(globalThis.Math).toBe(own);
});

it('reruns every test when the setup file changes', () => {
  expect(inEveryKey('config/jest/own-math.js')).toBe(true);
  expect(deferredGroups(['config/jest/own-math.js'])).toEqual([]);
});
