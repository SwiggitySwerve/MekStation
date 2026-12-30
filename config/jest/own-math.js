'use strict';

/**
 * Runs first in every test file of the `unit` project (jest.config.js), whose
 * modules get this Math as an argument. A replaced Math object would not reach
 * them, and a test that relied on it could pass without testing anything. So
 * assigning, redefining or deleting the global Math throws. Its members can
 * still be written and spied on.
 */
const ownMath = Math;
Object.defineProperty(globalThis, 'Math', {
  configurable: true,
  get: () => ownMath,
  set() {
    throw new TypeError(
      'Unit test modules keep the Math they started with. Spy on a member instead: jest.spyOn(Math, "random")',
    );
  },
});
// Locked in a second step: Jest's node environment refuses both in one.
Object.defineProperty(globalThis, 'Math', { configurable: false });
