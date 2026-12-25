/**
 * A test whose pages reach the server through the loopback relay, so the relay
 * can cut them off and see what they send. Since Playwright 1.66 the browser's
 * own events and faults no longer cover a write of a closing document.
 */
import { test as base } from '@playwright/test';

import { startLoopbackRelay } from './loopbackRelay';

export type Link = Awaited<ReturnType<typeof startLoopbackRelay>>;

/** Pages use the relay; `request` talks to the server itself, cut or not. */
export const test = base.extend<{ link: Link }>({
  link: async ({}, provide, info) => {
    const link = await startLoopbackRelay(info.project.use.baseURL ?? '');
    try {
      await provide(link);
    } finally {
      await link.close();
    }
  },
  baseURL: async ({ link }, provide) => provide(link.origin),
  request: async ({ playwright }, provide, info) => {
    const api = await playwright.request.newContext({
      baseURL: info.project.use.baseURL,
    });
    try {
      await provide(api);
    } finally {
      await api.dispose();
    }
  },
});
