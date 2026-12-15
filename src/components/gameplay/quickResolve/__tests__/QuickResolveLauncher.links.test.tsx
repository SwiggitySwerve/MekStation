/**
 * The launcher's "Open full Quick Sim page" link: a supplied href wins,
 * otherwise the link is built from the encounter id.
 * @spec openspec/specs/encounter-system/spec.md
 */

import '@testing-library/jest-dom';
import { render, screen } from '@testing-library/react';
import React from 'react';

import type { IQuickResolveBattleConfig } from '@/simulation/QuickResolveService';

import { QuickResolveLauncher } from '../QuickResolveLauncher';

jest.mock('@/hooks/useQuickResolve', () => ({
  useQuickResolve: () => ({
    mutate: jest.fn(),
    cancel: jest.fn(),
    reset: jest.fn(),
    isRunning: false,
    runsCompleted: 100,
    totalRuns: 100,
    result: { totalRuns: 100 },
    error: null,
  }),
}));

jest.mock('@/components/gameplay/QuickSimResultPanel', () => ({
  QuickSimResultPanel: () => <div data-testid="quick-sim-result-panel" />,
}));

const battle = { gameUnits: [] } as unknown as IQuickResolveBattleConfig;

function renderLauncher(
  encounterId: string,
  fullPageHref?: string,
): HTMLElement {
  render(
    <QuickResolveLauncher
      battle={battle}
      encounterId={encounterId}
      fullPageHref={fullPageHref}
      runCount={100}
      onRunCountChange={jest.fn()}
      onClose={jest.fn()}
      onComplete={jest.fn()}
    />,
  );
  return screen.getByTestId('quick-resolve-view-full-link');
}

describe('QuickResolveLauncher full-page link', () => {
  it('links to the encounter Quick Sim page by default', () => {
    expect(renderLauncher('enc-1').getAttribute('href')).toBe(
      '/gameplay/encounters/enc-1/sim',
    );
  });

  it('keeps a supplied full-page href', () => {
    expect(
      renderLauncher(
        'enc-1',
        '/gameplay/encounters/enc-1/sim?campaignId=c-1&missionId=m-1',
      ).getAttribute('href'),
    ).toBe('/gameplay/encounters/enc-1/sim?campaignId=c-1&missionId=m-1');
  });

  it('escapes an encounter id with path and query characters', () => {
    expect(renderLauncher('enc/1 #a?b').getAttribute('href')).toBe(
      '/gameplay/encounters/enc%2F1%20%23a%3Fb/sim',
    );
  });
});
