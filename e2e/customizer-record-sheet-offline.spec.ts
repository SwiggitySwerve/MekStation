/**
 * The installed service worker can recover the cached base sheet after a
 * disconnect. No route interception or seeded cache entries.
 * @spec openspec/specs/record-sheet-export/spec.md
 */
import { expect, test as base, type Locator } from '@playwright/test';
import { once } from 'node:events';
import { connect, createServer, type Socket } from 'node:net';

import { openControlledHome } from './helpers/campaignUnload';
import {
  expectPreviewControlsFit,
  expectQuickSheet,
  openCanonicalSheetUnit,
  openPaperView,
  openPrintOptions,
} from './helpers/recordSheetViews';

// setOffline alone leaves Firefox's service worker connected. Use an
// isolated loopback connection for this page and cut the worker's link too.
const test = base.extend<{
  link: { origin: string; setOffline: (offline: boolean) => void };
}>({
  link: async ({}, provide, info) => {
    const target = new URL(info.project.use.baseURL!);
    expect(target.hostname).toBe('localhost');
    const sockets = new Set<Socket>();
    let disconnected = false;
    const relay = createServer((client) => {
      if (disconnected) {
        client.destroy();
        return;
      }
      const upstream = connect(Number(target.port), '127.0.0.1');
      for (const socket of [client, upstream]) {
        sockets.add(socket);
        socket.on('error', () => socket.destroy());
        socket.on('close', () => {
          sockets.delete(socket);
          client.destroy();
          upstream.destroy();
        });
      }
      client.pipe(upstream).pipe(client);
    });
    const setOffline = (value: boolean) => {
      disconnected = value;
      if (value) for (const socket of sockets) socket.destroy();
    };
    relay.listen(0, '127.0.0.1');
    await once(relay, 'listening');
    try {
      const address = relay.address();
      if (!address || typeof address === 'string')
        throw new Error('Expected a loopback port');
      await provide({ origin: 'http://127.0.0.1:' + address.port, setOffline });
    } finally {
      setOffline(true);
      await new Promise<void>((resolve) => relay.close(() => resolve()));
    }
  },
  baseURL: async ({ link }, provide) => provide(link.origin),
});

test.use({ serviceWorkers: 'allow', viewport: { width: 390, height: 844 } });

// An old drawing can remain visible until the next render commits. Require
// a different non-blank raster after reconnecting and restoring the patterns.
async function sheetInk(canvas: Locator): Promise<number> {
  return canvas.evaluate((el) => {
    const c = el as HTMLCanvasElement;
    if (c.width !== 2448 || c.height !== 3168) return 0;
    const pixels = c
      .getContext('2d')!
      .getImageData(0, 0, c.width, c.height).data;
    let ink = 0;
    for (let i = 0; i < pixels.length; i += 4) {
      if (pixels[i] < 64 && pixels[i + 3] > 0) ink++;
    }
    return ink;
  });
}

test('an open Quick Sheet can draw Paper offline with only the cached base @customizer', async ({
  page,
  context,
  link,
}, info) => {
  test.setTimeout(120_000);
  const base = '/record-sheets/templates_us/mek_biped_default.svg';
  const pattern = '/record-sheets/biped_pips/Armor_CT_47_Humanoid.svg';
  const violations: string[] = [];
  page.on('console', (msg) => {
    if (
      /content.security.policy|connect-src/i.test(msg.text()) &&
      /jsdelivr|githubusercontent/.test(msg.text())
    )
      violations.push(msg.text());
  });
  await openControlledHome(page);
  await openCanonicalSheetUnit(page, 'Atlas', 'AS7-D');
  await page.getByRole('button', { name: /^Section:/ }).click();
  await page.getByRole('tab', { name: 'Preview', exact: true }).click();
  const quick = await expectQuickSheet(page);
  await expect(quick).toContainText('Atlas AS7-D');
  // Warm only the shared artwork over the real network. No pattern has
  // been opened in this context, and the app has not drawn a paper page.
  const warm = await page.evaluate(async (path) => {
    const result = await fetch(path);
    return [
      navigator.serviceWorker.controller?.state,
      result.ok,
      (await result.text()).includes('armorPipsCT'),
    ];
  }, base);
  expect(warm).toEqual(['activated', true, true]);
  await expect
    .poll(() =>
      page.evaluate(async (path) => Boolean(await caches.match(path)), base),
    )
    .toBe(true);
  expect(
    await page.evaluate(
      async (path) => Boolean(await caches.match(path)),
      pattern,
    ),
  ).toBe(false);

  const canvas = page.getByTestId('battlemech-record-sheet-canvas');
  let localInk = 0;
  link.setOffline(true);
  await context.setOffline(true);
  try {
    await expect.poll(() => page.evaluate(() => navigator.onLine)).toBe(false);
    await openPaperView(page);
    const alert = page.locator('.preview-tab [role="alert"]');
    await expect(alert).toHaveCount(1);
    await expect(alert).toContainText('Could not load the armor diagram.');
    const localRequests: string[] = [];
    page.on('request', (req) => {
      if (new URL(req.url()).pathname.startsWith('/record-sheets/biped_pips/'))
        localRequests.push(req.url());
    });
    await alert.getByRole('button', { name: 'Draw dots' }).click();
    await expect(alert).toHaveCount(0);
    await expect(page.locator('.preview-toolbar')).toContainText('Local dots');
    await expect(canvas).toBeVisible();
    await expect
      .poll(async () => (localInk = await sheetInk(canvas)))
      .toBeGreaterThan(0);
    await expectPreviewControlsFit(page);
    await page.screenshot({ path: info.outputPath('offline-local.png') });
    expect(violations).toEqual([]);
    expect(localRequests).toEqual([]);
    expect(
      await page.evaluate(
        async (path) => Boolean(await caches.match(path)),
        pattern,
      ),
    ).toBe(false);
  } finally {
    link.setOffline(false);
    await context.setOffline(false);
  }
  await openPrintOptions(page);
  const network = page.waitForResponse(
    (res) => new URL(res.url()).pathname === pattern && res.ok(),
  );
  await page.getByRole('button', { name: 'Use published dots' }).click();
  await network;
  await expect(page.locator('.preview-toolbar')).not.toContainText(
    'Local dots',
  );
  await expect
    .poll(async () => {
      const ink = await sheetInk(canvas);
      return ink > 0 && ink !== localInk;
    })
    .toBe(true);
  await expect(page.locator('.preview-tab [role="alert"]')).toHaveCount(0);
});
