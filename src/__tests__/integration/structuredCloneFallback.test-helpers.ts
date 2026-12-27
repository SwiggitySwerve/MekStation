import { deserialize, serialize } from 'node:v8';

/** Gives the calling suite a V8 structuredClone where the environment has none. */
export function installStructuredCloneFallback(): void {
  const originalClone = Object.getOwnPropertyDescriptor(
    globalThis,
    'structuredClone',
  );

  beforeAll(() => {
    if (!originalClone)
      Object.defineProperty(globalThis, 'structuredClone', {
        configurable: true,
        writable: true,
        value: <T>(value: T): T => deserialize(serialize(value)) as T,
      });
  });
  afterAll(() => {
    if (!originalClone) Reflect.deleteProperty(globalThis, 'structuredClone');
  });
}
