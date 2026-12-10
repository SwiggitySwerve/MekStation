/**
 * Exposes the stores synchronously: _app calls this from its mount effect,
 * the same flush as the page's own mount effects, so the stores are on
 * `window` before any render those effects cause can be observed. A dynamic
 * import here resolved a chunk fetch later, and a test could read a rendered
 * page before the stores existed. Normal production builds alias the module
 * to a no-op stub (`productionHarnessAliases` in next.config.ts).
 */
export async function initializeE2EStores(): Promise<void> {
  if (process.env.NEXT_PUBLIC_E2E_MODE !== 'true') return;

  // oxlint-disable-next-line @typescript-eslint/no-require-imports
  const { exposeStoresForE2E } = require('@/lib/e2e/storeExposure') as {
    exposeStoresForE2E: () => void;
  };
  exposeStoresForE2E();
}
