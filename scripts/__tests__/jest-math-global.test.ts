/** jest.config.js hands every `unit` module this test file's own `Math`. */
import { runInThisContext } from 'node:vm';

import { defaultD6Roller } from '@/utils/gameplay/diceTypes';
import { hexDistance } from '@/utils/gameplay/hexMath';

const real = Object.getOwnPropertyDescriptor(globalThis, 'Math')!;
const realRandom = Math.random;

afterEach(() => {
  Object.defineProperty(globalThis, 'Math', real);
  Math.random = realRandom;
});

it('reads Math without a lookup on the global object, which is slow in Jest', () => {
  let lookups = 0;
  Object.defineProperty(globalThis, 'Math', {
    configurable: true,
    get: () => {
      lookups += 1;
      return real.value;
    },
  });
  expect(hexDistance({ q: 0, r: 0 }, { q: 3, r: -1 })).toBe(3);
  expect(Math.abs(-2)).toBe(2);
  expect(lookups).toBe(0);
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
