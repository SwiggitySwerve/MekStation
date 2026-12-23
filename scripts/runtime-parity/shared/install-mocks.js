/**
 * Side-effect module for the runtime-parity Jest captures: it installs the browser globals and the three
 * jest mocks the status-bar observation needs. The capture configs (config/jest/runtime-path-bv.config.js,
 * inherited by runtime-roundtrip.config.js) run it first in setupFilesAfterEnv, before the capture file or
 * anything it imports loads, so a product import sorted above the observer cannot load the real calculator
 * ahead of the probe. The observers also import it; the module registry returns that same instance.
 * capture-order.test.mjs guards the registration, and the status observer fails a finite BV whose
 * calculation the probe never saw as an infrastructure error.
 *
 * `probe` and `toasts` are shared with the observer: the calculator spy writes `probe.bv`, the Toast mock
 * writes `toasts`.
 */
import { TextEncoder, TextDecoder } from 'util';

export const probe = { bv: null, status: null };
export const toasts = [];

global.TextEncoder = TextEncoder;
global.TextDecoder = TextDecoder;
global.IS_REACT_ACT_ENVIRONMENT = true;
window.matchMedia = () => ({
  matches: false,
  addEventListener() {},
  removeEventListener() {},
});

jest.mock('@/utils/logger', () => ({
  logger: Object.fromEntries(
    ['debug', 'info', 'warn', 'error', 'log'].map((k) => [k, jest.fn()]),
  ),
}));
jest.mock('@/components/shared/Toast', () => ({
  useToast: () => ({ showToast: (value) => toasts.push(value) }),
}));
// Observe the real calculator's result or exception without changing either. The status bar shows
// 0 when the calculation fails or the registry is not ready; this probe is how that is told from a BV.
jest.mock('@/utils/construction/mechBV/calculator', () => {
  const actual = jest.requireActual('@/utils/construction/mechBV/calculator');
  return {
    ...actual,
    calculateUnitBV(...args) {
      try {
        const result = actual.calculateUnitBV.apply(this, args);
        probe.bv = { result, error: null };
        return result;
      } catch (error) {
        probe.bv = { result: null, error };
        throw error;
      }
    },
  };
});
