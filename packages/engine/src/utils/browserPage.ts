/**
 * The only view the engine has of a browser. The engine is type-checked
 * without browser types (packages/engine/tsconfig.json), so everything else
 * about the page stays in the web app.
 */
export interface IBrowserPage {
  addEventListener(type: 'pagehide', listener: () => void): void;
  removeEventListener(type: 'pagehide', listener: () => void): void;
}

/** The page this code runs in, or undefined on the server. */
export function getBrowserPage(): IBrowserPage | undefined {
  return Reflect.get(globalThis, 'window');
}

/** Whether this runtime can store records in IndexedDB. */
export function hasIndexedDB(): boolean {
  return Reflect.get(globalThis, 'indexedDB') !== undefined;
}

/**
 * Whether this page was opened through a home door. The door sets this cookie
 * when it admits someone (homeDoorCookies.ts). It grants nothing.
 */
export function isAtHomeDoor(): boolean {
  const cookie: unknown = Reflect.get(globalThis, 'document')?.cookie;
  return (
    typeof cookie === 'string' && /(^|; )mekstation_door=1(;|$)/.test(cookie)
  );
}
