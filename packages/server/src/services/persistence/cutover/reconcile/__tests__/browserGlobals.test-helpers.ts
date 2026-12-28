/**
 * Import for the side effect: the globals the browser stores need and the test
 * environment may lack. Kept out of the global Jest setup so that other suites
 * still run without `structuredClone`.
 */
import { IDBKeyRange } from 'fake-indexeddb';
import { deserialize, serialize } from 'node:v8';

if (typeof globalThis.structuredClone === 'undefined') {
  Object.defineProperty(globalThis, 'structuredClone', {
    value: <T>(value: T): T => deserialize(serialize(value)) as T,
    configurable: true,
    writable: true,
  });
}
Object.defineProperty(globalThis, 'IDBKeyRange', {
  value: IDBKeyRange,
  configurable: true,
  writable: true,
});
