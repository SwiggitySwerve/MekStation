describe('initializeE2EStores', () => {
  const originalE2EMode = process.env.NEXT_PUBLIC_E2E_MODE;
  const loadExposure = jest.fn();
  const exposeStoresForE2E = jest.fn();

  beforeEach(() => {
    jest.resetModules();
    loadExposure.mockReset();
    exposeStoresForE2E.mockReset();
    jest.doMock('../e2e/storeExposure', () => {
      loadExposure();
      return { exposeStoresForE2E };
    });
  });

  afterAll(() => {
    if (originalE2EMode === undefined) {
      delete process.env.NEXT_PUBLIC_E2E_MODE;
    } else {
      process.env.NEXT_PUBLIC_E2E_MODE = originalE2EMode;
    }
  });

  it.each([undefined, 'false'])(
    'does not load E2E stores when mode is %s',
    async (mode) => {
      if (mode === undefined) {
        delete process.env.NEXT_PUBLIC_E2E_MODE;
      } else {
        process.env.NEXT_PUBLIC_E2E_MODE = mode;
      }
      const { initializeE2EStores } = await import('../initializeE2EStores');

      await initializeE2EStores();

      expect(loadExposure).not.toHaveBeenCalled();
      expect(exposeStoresForE2E).not.toHaveBeenCalled();
    },
  );

  it('loads and exposes stores when E2E mode is enabled', async () => {
    process.env.NEXT_PUBLIC_E2E_MODE = 'true';
    const { initializeE2EStores } = await import('../initializeE2EStores');

    await initializeE2EStores();

    expect(loadExposure).toHaveBeenCalledTimes(1);
    expect(exposeStoresForE2E).toHaveBeenCalledTimes(1);
  });

  // _app calls this from its mount effect, the same flush as the page's own
  // mount effects. Exposure deferred past that flush (a dynamic import
  // waiting on a chunk) let a test read a rendered page before the stores
  // existed: the contract market showed an offer card while
  // `__ZUSTAND_STORES__` was still undefined.
  it('exposes stores before returning, without waiting on a later task', () => {
    process.env.NEXT_PUBLIC_E2E_MODE = 'true';
    // oxlint-disable-next-line @typescript-eslint/no-require-imports
    const { initializeE2EStores } = require('../initializeE2EStores') as {
      initializeE2EStores: () => Promise<void>;
    };

    void initializeE2EStores();

    expect(exposeStoresForE2E).toHaveBeenCalledTimes(1);
  });

  it('rejects when store initialization fails', async () => {
    process.env.NEXT_PUBLIC_E2E_MODE = 'true';
    const failure = new Error('store initialization failed');
    exposeStoresForE2E.mockImplementation(() => {
      throw failure;
    });
    const { initializeE2EStores } = await import('../initializeE2EStores');

    await expect(initializeE2EStores()).rejects.toBe(failure);
  });
});
