/** @spec openspec/specs/mm-data-asset-integration/spec.md */
import { AssetLoadError, getMmDataAssetService } from '../MmDataAssetService';
import { offlineSheetLookup } from '../offlineRecordSheet';

const art = '/record-sheets/templates_us/mek_biped_default.svg';
const local = '<svg id="local"/>';
const cacheName = 'mekstation-runtime-current';

describe('record sheet recovery on a controlled page', () => {
  const originals: Array<() => void> = [];
  function provide(target: object, key: string, value: unknown): void {
    const previous = Object.getOwnPropertyDescriptor(target, key);
    originals.push(() => {
      if (previous) Object.defineProperty(target, key, previous);
      else Reflect.deleteProperty(target, key);
    });
    Object.defineProperty(target, key, { configurable: true, value });
  }
  const send = jest.fn();
  const match = jest.fn();
  const network = jest.fn();
  beforeEach(() => {
    getMmDataAssetService().clearCache();
    provide(
      window,
      'fetch',
      network.mockReset().mockRejectedValue(new TypeError('disconnected')),
    );
    provide(window, '__NEXT_DATA__', { buildId: 'current' });
    provide(window, 'caches', {
      match: match
        .mockReset()
        .mockResolvedValue({ ok: true, text: async () => '<svg id="cache"/>' }),
    });
    provide(navigator, 'onLine', false);
    provide(navigator, 'serviceWorker', {
      controller: {
        postMessage: send
          .mockReset()
          .mockImplementation((_, [reply]) => reply(cacheName)),
      },
    });
    provide(
      window,
      'MessageChannel',
      class {
        port1 = {
          onmessage: (_event: { data: unknown }) => {},
          close: jest.fn(),
        };
        port2 = (data: unknown) => this.port1.onmessage({ data });
      },
    );
  });
  afterEach(() => {
    while (originals.length) originals.pop()?.();
    jest.useRealTimers();
  });

  it('still reads a reachable local server when the computer reports offline', async () => {
    network.mockImplementation(async (path: string) =>
      path === art
        ? { ok: true, text: async () => local }
        : { ok: false, status: 404 },
    );
    await expect(getMmDataAssetService().loadSVG(art)).resolves.toBe(local);
    expect(send).not.toHaveBeenCalled();
  });
  it('recovers a rejected request from the matching build even when connectivity appears normal', async () => {
    provide(navigator, 'onLine', true);
    await expect(getMmDataAssetService().loadSVG(art)).resolves.toContain(
      'id="cache"',
    );
    expect(send).toHaveBeenCalledWith(
      { type: 'RECORD_SHEET_CACHE', build: 'current' },
      [expect.anything()],
    );
    expect(match).toHaveBeenCalledWith(new URL(art, location.href).href, {
      cacheName,
    });
  });
  it('does not mask an HTTP error with stale artwork', async () => {
    network.mockResolvedValue({ ok: false, status: 503 });
    await expect(getMmDataAssetService().loadSVG(art)).rejects.toThrow(
      AssetLoadError,
    );
    expect(match).not.toHaveBeenCalled();
  });
  it('retries the worker handshake after a timeout and shares successful replies', async () => {
    jest.useFakeTimers();
    send.mockImplementationOnce(() => {});
    const pending = offlineSheetLookup(art);
    await jest.advanceTimersByTimeAsync(2000);
    await expect(pending).resolves.toBeUndefined();
    const next = await Promise.all([
      offlineSheetLookup(art),
      offlineSheetLookup(art),
    ]);
    expect(next.every((response) => response?.ok)).toBe(true);
    expect(send).toHaveBeenCalledTimes(2);
  });
  it('never reads another controller’s cache, another origin or a non-sheet URL', async () => {
    for (const path of [
      'https://example.com' + art,
      '/api/units/private.svg',
      '/record-sheets/../private.svg',
    ]) {
      expect(await offlineSheetLookup(path)).toBeUndefined();
    }
    expect(send).not.toHaveBeenCalled();
    send.mockImplementationOnce((_, [reply]) => {
      provide(navigator, 'serviceWorker', {
        controller: { postMessage: send },
      });
      reply(cacheName);
    });
    expect(await offlineSheetLookup(art)).toBeUndefined();
    expect(match).not.toHaveBeenCalled();
  });
});
