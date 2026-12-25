/**
 * Replay Library page tests.
 *
 * Phase A coverage:
 *   1. Lists entries from a mocked /api/replay-library fetch
 *   2. Renders source-appropriate metadata per row (swarm + quick)
 *   3. Source filter restricts the visible rows
 *   4. Empty state when fetch returns { entries: [], total: 0 }
 *   5. Loading state while fetch is in-flight
 *   6. Error state when fetch returns non-200
 *   7. Watch button is present on every row (orchestrator wires it next)
 *
 * Tests live under src/__tests__/pages/ rather than src/pages/__tests__/
 * because Next.js's TypeScript route validator inspects every file under
 * src/pages/ during `next build` and treats test files as broken API
 * routes (they lack a default export shaped like a handler).
 */

import { act, render, screen, waitFor } from '@testing-library/react';
import React from 'react';

import type { IReplayManifestEntry } from '@/lib/replay-library/types';

import { ScenarioTemplateType } from '@/types/encounter';
import { GameSide, ReplaySource } from '@/types/gameplay';
import { REPLAY_FIDELITY_READER_MAX_QUERY } from '@/types/gameplay/ReplayFidelityVersion';

// =============================================================================
// Mocks
// =============================================================================

jest.mock('next/link', () => ({
  __esModule: true,
  default: ({
    children,
    href,
    ...rest
  }: {
    children: React.ReactNode;
    href: string;
  }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

// Mock QuickGameReplayPanel — the page wires Watch → mounts the panel,
// but the panel itself owns the hex-map + scrubber lifecycle which is
// covered by its own tests. Stubbing it here keeps this suite focused on
// the click-to-open wiring (props passed in, viewer mode rendered).
jest.mock('@/components/quickgame/QuickGameReplayPanel', () => ({
  __esModule: true,
  QuickGameReplayPanel: ({
    gameId,
    events,
  }: {
    gameId: string;
    events: ReadonlyArray<unknown>;
  }) => (
    <div
      data-testid="quickgame-replay-panel-mock"
      data-gameid={gameId}
      data-events-count={events.length}
    >
      Mock replay panel for {gameId}
    </div>
  ),
}));

// =============================================================================
// Test Data
// =============================================================================

function makeSwarmEntry(
  overrides: Partial<IReplayManifestEntry> = {},
): IReplayManifestEntry {
  return {
    id: 'sim-1',
    replaySource: ReplaySource.Swarm,
    path: 'swarm/sim-1.jsonl',
    createdAt: '2026-05-07T10:00:00.000Z',
    turns: 8,
    winner: GameSide.Player,
    bvTotal: 4500,
    configName: 'duel-3kbv',
    seed: 42,
    batchTimestamp: '2026-05-07T10-00-00-000Z',
    ...overrides,
  } as IReplayManifestEntry;
}

function makeQuickEntry(
  overrides: Partial<IReplayManifestEntry> = {},
): IReplayManifestEntry {
  return {
    id: 'quick-9',
    replaySource: ReplaySource.Quick,
    path: 'quick/quick-9.jsonl',
    createdAt: '2026-05-07T11:00:00.000Z',
    turns: 5,
    winner: GameSide.Opponent,
    bvTotal: 3200,
    playerSide: GameSide.Player,
    aiVariant: 'aggressive-v2',
    ...overrides,
  } as IReplayManifestEntry;
}

// Per `link-encounters-to-replays` PR 3: encounter manifest entries
// expose `encounterName`, `templateType` (or null for free-form
// encounters), and rendered `playerForceSummary` / `opponentSummary`
// strings. Mirrors what `EncounterService.launchEncounter` stamps onto
// the GameCreated event at session creation.
function makeEncounterEntry(
  overrides: Partial<IReplayManifestEntry> = {},
): IReplayManifestEntry {
  return {
    id: 'enc-session-7',
    replaySource: ReplaySource.Encounter,
    path: 'encounter/enc-session-7.jsonl',
    createdAt: '2026-05-08T09:30:00.000Z',
    turns: 7,
    winner: GameSide.Player,
    bvTotal: 5400,
    encounterId: 'enc-1',
    encounterName: 'Defense of New Avalon',
    templateType: ScenarioTemplateType.Duel,
    playerForceSummary: 'Lance Alpha (4500 BV, 4 units)',
    opponentSummary: 'Generated OpFor (~3000 BV)',
    ...overrides,
  } as IReplayManifestEntry;
}

// =============================================================================
// Fetch Mock Setup
// =============================================================================

let fetchMock: jest.Mock;

interface ListResponseShape {
  readonly entries: readonly IReplayManifestEntry[];
  readonly total: number;
}

function setupFetchMock(payload: ListResponseShape, ok = true): void {
  fetchMock = jest.fn().mockResolvedValue({
    ok,
    status: ok ? 200 : 500,
    json: () => Promise.resolve(payload),
  });
  global.fetch = fetchMock as unknown as typeof fetch;
}

function setupFetchPending(): {
  resolve: (payload: ListResponseShape) => void;
} {
  let resolveFn: (value: unknown) => void = () => {};
  const pending = new Promise<unknown>((r) => {
    resolveFn = r;
  });
  fetchMock = jest.fn().mockReturnValue(pending);
  global.fetch = fetchMock as unknown as typeof fetch;
  return {
    resolve: (payload) =>
      resolveFn({
        ok: true,
        status: 200,
        json: () => Promise.resolve(payload),
      }),
  };
}

function setupFetchError(): void {
  fetchMock = jest.fn().mockResolvedValue({
    ok: false,
    status: 500,
    json: () => Promise.resolve({ error: 'boom' }),
  });
  global.fetch = fetchMock as unknown as typeof fetch;
}

// =============================================================================
// Imports (after mocks)
// =============================================================================

import ReplayLibraryPage from '@/components/replay-library/ReplayLibraryPage';

// =============================================================================
// Render helper — flushes the mount-effect before returning.
// =============================================================================

async function renderLibrary(): Promise<ReturnType<typeof render>> {
  let result: ReturnType<typeof render>;
  await act(async () => {
    result = render(<ReplayLibraryPage />);
  });
  return result!;
}

// =============================================================================
// Tests
// =============================================================================

beforeEach(() => {
  jest.clearAllMocks();
});

describe('ReplayLibraryPage', () => {
  // ===========================================================================
  // Per `link-encounters-to-replays` PR 3: Encounter source variant tests.
  // The page has an Encounter source-filter button, the row renders the encounter snapshot
  // (encounterName, templateType, summary strings), the source filter
  // restricts to encounter-only rows, and Watch fetches via the
  // `/api/replay-library/encounter/<gameId>` route.
  // ===========================================================================

  it('renders 6 source-filter buttons (All / Swarm / Quick / Campaign / Encounter / Multiplayer)', async () => {
    setupFetchMock({ entries: [], total: 0 });

    await renderLibrary();

    await waitFor(() => {
      expect(screen.getByTestId('replay-library-empty')).toBeInTheDocument();
    });

    expect(screen.getByTestId('source-filter-all')).toBeInTheDocument();
    expect(screen.getByTestId('source-filter-swarm')).toBeInTheDocument();
    expect(screen.getByTestId('source-filter-quick')).toBeInTheDocument();
    expect(screen.getByTestId('source-filter-pvp')).toHaveTextContent(
      'Multiplayer',
    );
    expect(screen.getByTestId('source-filter-campaign')).toBeInTheDocument();
    expect(screen.getByTestId('source-filter-encounter')).toBeInTheDocument();

    // Strict count assertion — adding a 6th filter without updating
    // SOURCE_FILTERS would fail this.
    const filterStrip = screen.getByTestId('source-filter');
    expect(filterStrip.querySelectorAll('button').length).toBe(6);
  });

  it('lists a campaign battle under Campaign and All, not under Encounter', async () => {
    const entries = [
      makeEncounterEntry({ id: 'enc-plain' }),
      makeEncounterEntry({
        id: 'enc-campaign',
        path: 'encounter/enc-campaign.jsonl',
        campaign: { campaignId: 'campaign-1' },
      } as Partial<IReplayManifestEntry>),
    ];
    setupFetchMock({ entries, total: entries.length });

    await renderLibrary();

    expect(screen.getByTestId('replay-row-enc-plain')).toBeInTheDocument();
    expect(screen.getByTestId('replay-row-enc-campaign')).toBeInTheDocument();

    await act(async () => {
      screen.getByTestId('source-filter-encounter').click();
    });
    expect(screen.getByTestId('replay-row-enc-plain')).toBeInTheDocument();
    expect(
      screen.queryByTestId('replay-row-enc-campaign'),
    ).not.toBeInTheDocument();

    await act(async () => {
      screen.getByTestId('source-filter-campaign').click();
    });
    expect(
      screen.queryByTestId('replay-row-enc-plain'),
    ).not.toBeInTheDocument();
    expect(screen.getByTestId('replay-row-enc-campaign')).toHaveTextContent(
      'Campaign',
    );

    // Watching still reads the encounter partition, where the file is.
    await act(async () => {
      screen.getByTestId('replay-watch-enc-campaign').click();
    });
    expect(fetchMock).toHaveBeenCalledWith(
      `/api/replay-library/encounter/enc-campaign?${REPLAY_FIDELITY_READER_MAX_QUERY}`,
    );
  });

  it('lists entries from a mocked /api/replay-library fetch', async () => {
    const entries = [
      makeSwarmEntry({ id: 'sim-1' }),
      makeSwarmEntry({ id: 'sim-2', path: 'swarm/sim-2.jsonl' }),
      makeSwarmEntry({ id: 'sim-3', path: 'swarm/sim-3.jsonl' }),
      makeQuickEntry({ id: 'quick-9' }),
      makeQuickEntry({ id: 'quick-10', path: 'quick/quick-10.jsonl' }),
    ];
    setupFetchMock({ entries, total: entries.length });

    await renderLibrary();

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith('/api/replay-library');
    });

    expect(screen.getByTestId('replay-row-sim-1')).toBeInTheDocument();
    expect(screen.getByTestId('replay-row-sim-2')).toBeInTheDocument();
    expect(screen.getByTestId('replay-row-sim-3')).toBeInTheDocument();
    expect(screen.getByTestId('replay-row-quick-9')).toBeInTheDocument();
    expect(screen.getByTestId('replay-row-quick-10')).toBeInTheDocument();
  });

  it('renders source-appropriate metadata per row', async () => {
    const entries = [
      makeSwarmEntry({ id: 'sim-1', configName: 'duel-3kbv', seed: 42 }),
      makeQuickEntry({ id: 'quick-9', aiVariant: 'aggressive-v2' }),
    ];
    setupFetchMock({ entries, total: entries.length });

    await renderLibrary();

    await waitFor(() => {
      expect(screen.getByTestId('replay-row-sim-1')).toBeInTheDocument();
    });

    // Swarm row shows configName + seed.
    const swarmRow = screen.getByTestId('replay-row-sim-1');
    expect(swarmRow).toHaveTextContent('duel-3kbv');
    expect(swarmRow).toHaveTextContent('42');
    expect(
      swarmRow.querySelector('[data-testid="replay-meta-swarm"]'),
    ).toBeTruthy();

    // Quick row shows aiVariant.
    const quickRow = screen.getByTestId('replay-row-quick-9');
    expect(quickRow).toHaveTextContent('aggressive-v2');
    expect(
      quickRow.querySelector('[data-testid="replay-meta-quick"]'),
    ).toBeTruthy();
  });

  it('names a battle, dates it in words and shows no id, newest first', async () => {
    const id = '7c9e6679-7425-40de-944b-e07fc1f90ae7';
    const entries = [
      makeQuickEntry({ id, winner: GameSide.Opponent, bvTotal: 3200 }),
      makeEncounterEntry({ id: 'enc-later' }),
    ];
    setupFetchMock({ entries, total: entries.length });

    await renderLibrary();

    const rows = screen.getAllByRole('listitem');
    expect(rows.map((row) => row.querySelector('h2')?.textContent)).toEqual([
      'Defense of New Avalon',
      'Quick Game',
    ]);
    expect(rows[1]).toHaveTextContent(/Defeat/);
    expect(rows[1]).toHaveTextContent(/May 7, 2026/);
    expect(rows[1]).toHaveTextContent('5 turns · BV 3,200');
    expect(rows[1]).not.toHaveTextContent(id);
  });

  it('source filter restricts the visible rows', async () => {
    const entries = [
      makeSwarmEntry({ id: 'sim-1' }),
      makeSwarmEntry({ id: 'sim-2', path: 'swarm/sim-2.jsonl' }),
      makeQuickEntry({ id: 'quick-9' }),
    ];
    setupFetchMock({ entries, total: entries.length });

    await renderLibrary();

    await waitFor(() => {
      expect(screen.getByTestId('replay-row-sim-1')).toBeInTheDocument();
    });

    // All three visible at first.
    expect(screen.getByTestId('replay-row-sim-1')).toBeInTheDocument();
    expect(screen.getByTestId('replay-row-sim-2')).toBeInTheDocument();
    expect(screen.getByTestId('replay-row-quick-9')).toBeInTheDocument();

    // Click Quick filter — only the quick entry remains.
    await act(async () => {
      screen.getByTestId('source-filter-quick').click();
    });

    expect(screen.queryByTestId('replay-row-sim-1')).not.toBeInTheDocument();
    expect(screen.queryByTestId('replay-row-sim-2')).not.toBeInTheDocument();
    expect(screen.getByTestId('replay-row-quick-9')).toBeInTheDocument();

    // Click Swarm filter — only swarm entries.
    await act(async () => {
      screen.getByTestId('source-filter-swarm').click();
    });

    expect(screen.getByTestId('replay-row-sim-1')).toBeInTheDocument();
    expect(screen.getByTestId('replay-row-sim-2')).toBeInTheDocument();
    expect(screen.queryByTestId('replay-row-quick-9')).not.toBeInTheDocument();
  });

  it('shows the empty state when fetch returns no entries', async () => {
    setupFetchMock({ entries: [], total: 0 });

    await renderLibrary();

    await waitFor(() => {
      expect(screen.getByTestId('replay-library-empty')).toBeInTheDocument();
    });
    expect(screen.getByTestId('replay-library-empty')).toHaveTextContent(
      'No Replays Yet',
    );
  });

  it('shows the loading state while fetch is in-flight', async () => {
    const { resolve } = setupFetchPending();

    let renderResult: ReturnType<typeof render> | undefined;
    await act(async () => {
      renderResult = render(<ReplayLibraryPage />);
    });

    expect(renderResult!.container.textContent).toMatch(/Loading/i);

    // Cleanup: resolve so the post-test cleanup doesn't see a dangling promise.
    await act(async () => {
      resolve({ entries: [], total: 0 });
    });
  });

  it('shows the error state when fetch returns non-200', async () => {
    setupFetchError();

    await renderLibrary();

    await waitFor(() => {
      expect(
        screen.getByText(/Replay library unavailable/i),
      ).toBeInTheDocument();
    });
  });

  it('renders a Watch button on every row', async () => {
    const entries = [
      makeSwarmEntry({ id: 'sim-1' }),
      makeQuickEntry({ id: 'quick-9' }),
    ];
    setupFetchMock({ entries, total: entries.length });

    await renderLibrary();

    await waitFor(() => {
      expect(screen.getByTestId('replay-row-sim-1')).toBeInTheDocument();
    });

    expect(screen.getByTestId('replay-watch-sim-1')).toBeInTheDocument();
    expect(screen.getByTestId('replay-watch-sim-1')).toHaveTextContent('Watch');
    expect(screen.getByTestId('replay-watch-quick-9')).toBeInTheDocument();
  });

  it('clicking Watch fetches events and mounts the replay viewer', async () => {
    const entries = [makeQuickEntry({ id: 'quick-9' })];
    const fixtureEvents = [
      { type: 'GameCreated', sequence: 1 },
      { type: 'TurnStarted', sequence: 2 },
      { type: 'GameEnded', sequence: 3 },
    ];

    fetchMock = jest.fn().mockImplementation((url: string) => {
      if (url === '/api/replay-library') {
        return Promise.resolve({
          ok: true,
          status: 200,
          json: () => Promise.resolve({ entries, total: entries.length }),
        });
      }
      if (
        url ===
        `/api/replay-library/quick/quick-9?${REPLAY_FIDELITY_READER_MAX_QUERY}`
      ) {
        return Promise.resolve({
          ok: true,
          status: 200,
          json: () => Promise.resolve({ events: fixtureEvents }),
        });
      }
      return Promise.reject(new Error(`Unexpected URL: ${url}`));
    });
    global.fetch = fetchMock as unknown as typeof fetch;

    await renderLibrary();

    await waitFor(() => {
      expect(screen.getByTestId('replay-row-quick-9')).toBeInTheDocument();
    });

    // Click Watch — this should set viewer state and trigger the events fetch.
    await act(async () => {
      screen.getByTestId('replay-watch-quick-9').click();
    });

    // The mocked panel renders once events arrive.
    await waitFor(() => {
      expect(
        screen.getByTestId('quickgame-replay-panel-mock'),
      ).toBeInTheDocument();
    });

    const panel = screen.getByTestId('quickgame-replay-panel-mock');
    expect(panel.getAttribute('data-gameid')).toBe('quick-9');
    expect(panel.getAttribute('data-events-count')).toBe(
      String(fixtureEvents.length),
    );

    // Both URLs were called — index on mount, events on Watch.
    const calledUrls = fetchMock.mock.calls.map(
      (call: ReadonlyArray<unknown>) => call[0],
    );
    expect(calledUrls).toContain('/api/replay-library');
    expect(calledUrls).toContain(
      `/api/replay-library/quick/quick-9?${REPLAY_FIDELITY_READER_MAX_QUERY}`,
    );

    // Back button returns to the list.
    expect(screen.getByTestId('back-to-library')).toBeInTheDocument();
    await act(async () => {
      screen.getByTestId('back-to-library').click();
    });
    expect(
      screen.queryByTestId('quickgame-replay-panel-mock'),
    ).not.toBeInTheDocument();
    expect(screen.getByTestId('replay-row-quick-9')).toBeInTheDocument();
  });

  it('renders Encounter row metadata strip (name + template + force summaries)', async () => {
    const entries = [
      makeEncounterEntry({
        id: 'enc-session-7',
        encounterName: 'Defense of New Avalon',
        templateType: ScenarioTemplateType.Duel,
        playerForceSummary: 'Lance Alpha (4500 BV, 4 units)',
        opponentSummary: 'Generated OpFor (~3000 BV)',
      }),
    ];
    setupFetchMock({ entries, total: entries.length });

    await renderLibrary();

    await waitFor(() => {
      expect(
        screen.getByTestId('replay-row-enc-session-7'),
      ).toBeInTheDocument();
    });

    const row = screen.getByTestId('replay-row-enc-session-7');
    expect(row).toHaveTextContent('Defense of New Avalon');
    expect(row).toHaveTextContent('Duel');
    expect(row).toHaveTextContent('Lance Alpha (4500 BV, 4 units)');
    expect(row).toHaveTextContent('Generated OpFor (~3000 BV)');

    // The dedicated metadata strip exists with the right testids.
    expect(
      row.querySelector('[data-testid="replay-meta-encounter"]'),
    ).toBeTruthy();
    expect(screen.getByTestId('replay-title')).toHaveTextContent(
      'Defense of New Avalon',
    );
    expect(screen.getByTestId('replay-template-type')).toHaveTextContent(
      'Duel',
    );
    expect(screen.getByTestId('replay-player-force-summary')).toHaveTextContent(
      'Lance Alpha (4500 BV, 4 units)',
    );
    expect(screen.getByTestId('replay-opponent-summary')).toHaveTextContent(
      'Generated OpFor (~3000 BV)',
    );
  });

  it('leaves the forces out when nobody knows them', async () => {
    const entries = [
      makeEncounterEntry({
        id: 'enc-unknown',
        playerForceSummary: '',
        opponentSummary: '',
      }),
    ];
    setupFetchMock({ entries, total: entries.length });

    await renderLibrary();

    const details = await screen.findByTestId('replay-meta-encounter');
    expect(details).not.toHaveTextContent(/vs|unknown/i);
  });

  it('falls back to "Custom" when templateType is null', async () => {
    const entries = [
      makeEncounterEntry({
        id: 'enc-custom-1',
        encounterName: 'Free-form Brawl',
        templateType: null,
      }),
    ];
    setupFetchMock({ entries, total: entries.length });

    await renderLibrary();

    await waitFor(() => {
      expect(screen.getByTestId('replay-row-enc-custom-1')).toBeInTheDocument();
    });

    expect(screen.getByTestId('replay-template-type')).toHaveTextContent(
      'Custom',
    );
  });

  it('source filter "Encounter" restricts to encounter-only rows', async () => {
    const entries = [
      makeSwarmEntry({ id: 'sim-mixed-1' }),
      makeQuickEntry({ id: 'quick-mixed-1' }),
      makeEncounterEntry({ id: 'enc-mixed-1' }),
      makeEncounterEntry({
        id: 'enc-mixed-2',
        path: 'encounter/enc-mixed-2.jsonl',
        encounterName: 'Second Battle',
      }),
    ];
    setupFetchMock({ entries, total: entries.length });

    await renderLibrary();

    await waitFor(() => {
      expect(screen.getByTestId('replay-row-sim-mixed-1')).toBeInTheDocument();
    });

    // All four visible at first.
    expect(screen.getByTestId('replay-row-sim-mixed-1')).toBeInTheDocument();
    expect(screen.getByTestId('replay-row-quick-mixed-1')).toBeInTheDocument();
    expect(screen.getByTestId('replay-row-enc-mixed-1')).toBeInTheDocument();
    expect(screen.getByTestId('replay-row-enc-mixed-2')).toBeInTheDocument();

    // Click Encounter filter — only the encounter rows remain.
    await act(async () => {
      screen.getByTestId('source-filter-encounter').click();
    });

    expect(
      screen.queryByTestId('replay-row-sim-mixed-1'),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByTestId('replay-row-quick-mixed-1'),
    ).not.toBeInTheDocument();
    expect(screen.getByTestId('replay-row-enc-mixed-1')).toBeInTheDocument();
    expect(screen.getByTestId('replay-row-enc-mixed-2')).toBeInTheDocument();
  });

  it('clicking Watch on an encounter row fetches via /api/replay-library/encounter/<id>', async () => {
    const entries = [makeEncounterEntry({ id: 'enc-watch-1' })];
    const fixtureEvents = [
      { type: 'GameCreated', sequence: 1 },
      { type: 'TurnStarted', sequence: 2 },
      { type: 'GameEnded', sequence: 3 },
    ];

    fetchMock = jest.fn().mockImplementation((url: string) => {
      if (url === '/api/replay-library') {
        return Promise.resolve({
          ok: true,
          status: 200,
          json: () => Promise.resolve({ entries, total: entries.length }),
        });
      }
      if (
        url ===
        `/api/replay-library/encounter/enc-watch-1?${REPLAY_FIDELITY_READER_MAX_QUERY}`
      ) {
        return Promise.resolve({
          ok: true,
          status: 200,
          json: () => Promise.resolve({ events: fixtureEvents }),
        });
      }
      return Promise.reject(new Error(`Unexpected URL: ${url}`));
    });
    global.fetch = fetchMock as unknown as typeof fetch;

    await renderLibrary();

    await waitFor(() => {
      expect(screen.getByTestId('replay-row-enc-watch-1')).toBeInTheDocument();
    });

    await act(async () => {
      screen.getByTestId('replay-watch-enc-watch-1').click();
    });

    await waitFor(() => {
      expect(
        screen.getByTestId('quickgame-replay-panel-mock'),
      ).toBeInTheDocument();
    });

    const calledUrls = fetchMock.mock.calls.map(
      (call: ReadonlyArray<unknown>) => call[0],
    );
    expect(calledUrls).toContain('/api/replay-library');
    expect(calledUrls).toContain(
      `/api/replay-library/encounter/enc-watch-1?${REPLAY_FIDELITY_READER_MAX_QUERY}`,
    );
  });

  // Row 2.1.7: the load route answers 409 reload-required for a log
  // stamped above the requester's reader maximum. The page's non-OK
  // branch is unchanged since v2.1.3, so a v2.1.3 tab shows this too.
  it('shows the existing load-failure card on a 409 reload-required answer', async () => {
    const entries = [makeEncounterEntry({ id: 'enc-gated-1' })];
    fetchMock = jest.fn().mockImplementation((url: string) => {
      if (url === '/api/replay-library') {
        return Promise.resolve({
          ok: true,
          status: 200,
          json: () => Promise.resolve({ entries, total: entries.length }),
        });
      }
      return Promise.resolve({
        ok: false,
        status: 409,
        json: () =>
          Promise.resolve({
            error: 'reload-required: Reload this tab to open this match.',
          }),
      });
    });
    global.fetch = fetchMock as unknown as typeof fetch;

    await renderLibrary();
    await waitFor(() => {
      expect(screen.getByTestId('replay-row-enc-gated-1')).toBeInTheDocument();
    });
    await act(async () => {
      screen.getByTestId('replay-watch-enc-gated-1').click();
    });

    expect(await screen.findByTestId('replay-viewer-error')).toHaveTextContent(
      'Failed to load replay events',
    );
    expect(
      screen.queryByTestId('quickgame-replay-panel-mock'),
    ).not.toBeInTheDocument();
  });
});
