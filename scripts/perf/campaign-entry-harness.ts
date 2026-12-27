import type { NextRouter } from 'next/router';

/**
 * Local campaign list probe. Run from the repository root with
 * node --import tsx scripts/perf/campaign-entry-harness.ts --repeats=5
 *
 * Each sample uses a fresh Node process, an in-memory DOM and one saved
 * campaign. First open adds page import to initial mount. Repeat uses the
 * same modules. Join opens the dialog. Open loads the record and requests
 * navigation. Times include tsx and development React. Transfer, browser
 * paint and the destination page are outside this probe.
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { relative, sep } from 'node:path';
import { parseArgs } from 'node:util';
import { createElement } from 'react';

import type { ICampaign } from '@/types/campaign/Campaign';

import { nowMs, percentile } from './engine-harness.measure';

function sourceCount(): number {
  return Object.keys(require.cache).filter((file) => {
    const name = relative(process.cwd(), file);
    return name.startsWith('src' + sep) || name.startsWith('packages' + sep);
  }).length;
}

async function sample() {
  const { JSDOM } = require('jsdom') as typeof import('jsdom');
  const errors: string[] = [];
  console.error = (...args) => errors.push(args.join(' '));
  const { window } = new JSDOM('', {
    url: 'http://localhost/gameplay/campaigns',
  });
  Object.assign(globalThis, {
    window,
    self: window,
    document: window.document,
    HTMLElement: window.HTMLElement,
    getComputedStyle: window.getComputedStyle,
    localStorage: window.localStorage,
    sessionStorage: window.sessionStorage,
  });
  const { act, cleanup, fireEvent, render, screen } =
    require('@testing-library/react/pure') as typeof import('@testing-library/react/pure');
  const { RouterContext } =
    require('next/dist/shared/lib/router-context.shared-runtime') as typeof import('next/dist/shared/lib/router-context.shared-runtime');
  // Require the page before fixtures so they cannot warm its imports.
  const before = sourceCount();
  const start = nowMs();
  const { default: Page } =
    require('@/pages/gameplay/campaigns/index') as typeof import('@/pages/gameplay/campaigns/index');
  const importMs = nowMs() - start;
  const entryModules = sourceCount() - before;
  const serializer =
    require.resolve('@/utils/serialization/CustomUnitSerializer');
  const serializerAtEntry = Boolean(require.cache[serializer]);

  const { buildPopulatedCampaign } =
    require('@/lib/campaign/persistence/__tests__/campaignFixture') as typeof import('@/lib/campaign/persistence/__tests__/campaignFixture');
  const { buildSerializedCampaign, toCampaignSummary } =
    require('@/lib/campaign/persistence/campaignEnvelope') as typeof import('@/lib/campaign/persistence/campaignEnvelope');
  const { getCampaignStoreForRoster } =
    require('@/stores/campaign/campaignStoreAccessor') as typeof import('@/stores/campaign/campaignStoreAccessor');
  require('@/stores/__tests__/identity.test-helpers').openIdentity();
  const id = 'entry-trial';
  // Fix the generated identifiers, seed and timestamps outside the timed work.
  const base = buildPopulatedCampaign();
  const root = { ...base.forces.get(base.rootForceId)!, id: 'root' };
  const savedAt = '2026-01-01T00:00:00.000Z';
  const campaign: ICampaign = {
    ...base,
    id,
    rootForceId: root.id,
    forces: new Map([[root.id, root]]),
    rngSeed: 42,
    createdAt: savedAt,
    updatedAt: savedAt,
  };
  const record = { ...buildSerializedCampaign(campaign, 'trial', 1), savedAt };
  const summaries = [toCampaignSummary(record)];
  const requests: string[] = [];
  globalThis.fetch = async (url) => {
    requests.push(String(url));
    if (url === '/api/campaigns') return Response.json(summaries);
    if (url === `/api/campaigns/${id}`) return Response.json(record);
    throw new Error(`Unexpected request: ${url}`);
  };
  let destination = '';
  const router = {
    push: async (url: string) => {
      destination = url;
      return true;
    },
  } as NextRouter;
  const mount = async (): Promise<number> => {
    const t = nowMs();
    await act(async () => {
      render(
        createElement(
          RouterContext.Provider,
          { value: router },
          createElement(Page),
        ),
      );
    });
    screen.getByTestId(`campaign-card-${id}`);
    screen.getByTestId('join-coop-campaign-btn');
    return nowMs() - t;
  };
  const firstMountMs = await mount();
  const join = screen.getByTestId('join-coop-campaign-btn');
  const joining = nowMs();
  fireEvent.click(join);
  screen.getByTestId('join-coop-room-code-input');
  const joinMs = nowMs() - joining;
  cleanup();
  const repeatMountMs = await mount();
  const card = screen.getByTestId(`campaign-card-${id}`);
  const clicked = nowMs();
  await act(async () => {
    fireEvent.click(card);
  });
  const openMs = nowMs() - clicked;
  assert.equal(destination, `/gameplay/campaigns/${id}`);
  assert.equal(getCampaignStoreForRoster()?.getState().campaign?.id, id);
  assert.deepEqual(requests, [
    '/api/campaigns',
    '/api/campaigns',
    `/api/campaigns/${id}`,
  ]);
  cleanup();
  window.close();
  assert.deepEqual(errors, []);
  return {
    importMs,
    firstMountMs,
    firstOpenMs: importMs + firstMountMs,
    repeatMountMs,
    joinMs,
    openMs,
    entryModules,
    serializerAtEntry,
    serializerAfterOpen: Boolean(require.cache[serializer]),
    requests: requests.length,
  };
}

function run(): void {
  const { values } = parseArgs({
    options: { repeats: { type: 'string', default: '5' } },
  });
  const repeats = Number(values.repeats);
  assert(
    Number.isSafeInteger(repeats) && repeats > 0,
    'Expected a positive --repeats count',
  );
  const samples: Awaited<ReturnType<typeof sample>>[] = [];
  const errors: string[] = [];
  for (let i = 0; i < repeats; i++) {
    try {
      const output = execFileSync(
        process.execPath,
        ['--import', 'tsx', process.argv[1], '--sample'],
        { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
      );
      samples.push(JSON.parse(output));
    } catch (error) {
      errors.push(`Sample ${i + 1}: ${String(error)}`);
    }
  }
  const metrics = [
    'importMs',
    'firstMountMs',
    'firstOpenMs',
    'repeatMountMs',
    'joinMs',
    'openMs',
  ] as const;
  const median = Object.fromEntries(
    metrics.map((key) => [
      key,
      percentile(
        samples.map((row) => row[key]),
        50,
      ),
    ]),
  );
  console.log(
    JSON.stringify(
      {
        node: process.version,
        samples,
        median,
        errorCount: errors.length,
        errors,
      },
      null,
      2,
    ),
  );
  if (errors.length) process.exitCode = 1;
}

if (process.argv[2] === '--sample')
  void sample().then((result) => console.log(JSON.stringify(result)));
else run();
