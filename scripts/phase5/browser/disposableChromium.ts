/**
 * @spec openspec/specs/campaign-persistence/spec.md
 * A disposable headless Chromium profile in a fresh temp directory, serving
 * one synthetic origin from `route.fulfill`. No server runs and no request
 * leaves the process: every other request is aborted and counted, the host
 * resolver maps every name to NOTFOUND, and service workers are blocked.
 * The user's normal browser profiles are never opened.
 */
import type { BrowserContext, Page } from 'playwright';

import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/** `.invalid` never resolves (RFC 2606); the route answers it in-process. */
export const SYNTHETIC_ORIGIN_URL = 'https://mekstation-phase5-copy.invalid/';

const DOCUMENT =
  '<!doctype html><html><head><meta charset="utf-8">' +
  '<title>Phase 5 browser copy</title></head><body></body></html>';

export interface IDisposableProfile {
  readonly directory: string;
  /** Requests other than the synthetic document, aborted and counted. */
  readonly unexpectedRequests: () => number;
  /** Launches Chromium on the profile and opens the synthetic origin. */
  readonly open: () => Promise<Page>;
  /** Closes the running browser, flushing the profile to disk. */
  readonly close: () => Promise<void>;
  /** Closes the browser if open and deletes the profile directory. */
  readonly dispose: () => Promise<void>;
}

export async function createDisposableProfile(): Promise<IDisposableProfile> {
  const directory = await mkdtemp(join(tmpdir(), 'mekstation-phase5-copy-'));
  let context: BrowserContext | null = null;
  let unexpected = 0;

  const close = async (): Promise<void> => {
    const open = context;
    context = null;
    if (open) await open.close();
  };

  const open = async (): Promise<Page> => {
    if (context) throw new Error('Profile is already open');
    const { chromium } = await import('playwright');
    const launched = await chromium.launchPersistentContext(directory, {
      headless: true,
      serviceWorkers: 'block',
      acceptDownloads: false,
      args: ['--host-resolver-rules=MAP * ~NOTFOUND'],
    });
    context = launched;
    launched.on('request', (request) => {
      if (request.url() !== SYNTHETIC_ORIGIN_URL) unexpected += 1;
    });
    await launched.route('**/*', async (route) => {
      const request = route.request();
      if (
        request.url() === SYNTHETIC_ORIGIN_URL &&
        request.method() === 'GET' &&
        request.resourceType() === 'document'
      ) {
        await route.fulfill({
          status: 200,
          contentType: 'text/html; charset=utf-8',
          headers: {
            'cache-control': 'no-store',
            'content-security-policy': "default-src 'none'",
          },
          body: DOCUMENT,
        });
        return;
      }
      await route.abort('blockedbyclient');
    });
    const page = launched.pages()[0] ?? (await launched.newPage());
    await page.goto(SYNTHETIC_ORIGIN_URL, { waitUntil: 'load' });
    return page;
  };

  const dispose = async (): Promise<void> => {
    try {
      await close();
    } finally {
      await rm(directory, {
        recursive: true,
        force: true,
        maxRetries: 5,
        retryDelay: 200,
      });
    }
  };

  return {
    directory,
    unexpectedRequests: () => unexpected,
    open,
    close,
    dispose,
  };
}
