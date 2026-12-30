/**
 * Replay Library page component.
 *
 * On mount, fetches `/api/replay-library` and renders one row per
 * recorded battle, newest first. `?replay=<id>` opens that replay.
 */

import dynamic from 'next/dynamic';
import { useRouter } from 'next/router';
import React, { useCallback, useEffect, useMemo, useState } from 'react';

import type { IReplayManifestEntry } from '@/lib/replay-library/types';

import { formatAuditTimestamp } from '@/components/audit/auditEventFormatters';
import { BattleViewer } from '@/components/gameplay/battleSidesContext';
import {
  ReplayBlockedHistoryPanel,
  type IReplayBlockedHistoryInfo,
} from '@/components/replay-library/ReplayBlockedHistoryPanel';
import {
  IReplayLibraryListResponse,
  libraryTab,
  ReplayRow,
  replayTitle,
  SourceFilter,
  sourceTabs,
} from '@/components/replay-library/ReplayLibraryList';
import { useDeleteReplay } from '@/components/replay-library/useDeleteReplay';
import {
  Button,
  EmptyState,
  LoadingState,
  Notice,
  PageError,
  PageLayout,
  TabPanel,
  Tabs,
} from '@/components/ui';
import { IGameEvent } from '@/types/gameplay';
import { REPLAY_FIDELITY_READER_MAX_QUERY } from '@/types/gameplay/ReplayFidelityVersion';
import { assertReadableBattleHistory } from '@/utils/gameplay/battleOpening';
import { ALL_GAME_SIDES } from '@/utils/gameplay/battleSides';
import { logger } from '@/utils/logger';

const loadReplayPanel = () =>
  import('@/components/quickgame/QuickGameReplayPanel').then(
    (panel) => panel.QuickGameReplayPanel,
  );

/** The replay board and engine: 4 MB of script the list does not need. */
const QuickGameReplayPanel = dynamic(loadReplayPanel, {
  ssr: false,
  loading: () => <LoadingState fullPage message="Loading replay events..." />,
});

interface IViewerState {
  readonly entry: IReplayManifestEntry;
  readonly events: readonly IGameEvent[] | null;
  readonly error: string | null;
  /** Typed blocked-history payload (422 REPLAY_HISTORY_BLOCKED). */
  readonly blocked: IReplayBlockedHistoryInfo | null;
}

interface ReplayManifestState {
  readonly entries: readonly IReplayManifestEntry[];
  readonly loading: boolean;
  readonly error: string | null;
}

interface ReplayViewerController {
  readonly viewer: IViewerState | null;
  readonly handleBackToList: () => void;
  readonly handleWatch: (entry: IReplayManifestEntry) => void;
}

/** The list as the server holds it, and a way to drop a deleted entry. */
function useReplayManifestEntries(): ReplayManifestState & {
  readonly drop: (entry: IReplayManifestEntry) => void;
} {
  const [entries, setEntries] = useState<readonly IReplayManifestEntry[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function load(): Promise<void> {
      try {
        const res = await fetch('/api/replay-library');
        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`);
        }
        const data = (await res.json()) as IReplayLibraryListResponse;
        if (!cancelled) {
          setEntries(
            [...data.entries].sort((a, b) =>
              b.createdAt.localeCompare(a.createdAt),
            ),
          );
          setLoading(false);
        }
      } catch (err) {
        logger.error('[replay-library] failed to fetch index', err);
        if (!cancelled) {
          setError('Failed to load replay library');
          setLoading(false);
        }
      }
    }

    void load();
    return () => {
      cancelled = true;
    };
  }, []);

  const drop = useCallback((gone: IReplayManifestEntry) => {
    setEntries((kept) => kept.filter((entry) => entry !== gone));
  }, []);

  return { entries, loading, error, drop };
}

function useReplayViewer(): ReplayViewerController {
  const [viewer, setViewer] = useState<IViewerState | null>(null);

  useEffect(() => {
    if (
      viewer === null ||
      viewer.events !== null ||
      viewer.error !== null ||
      viewer.blocked !== null
    ) {
      return undefined;
    }

    let cancelled = false;
    async function loadEvents(entry: IReplayManifestEntry): Promise<void> {
      try {
        const res = await fetch(
          `/api/replay-library/${entry.replaySource}/${entry.id}?${REPLAY_FIDELITY_READER_MAX_QUERY}`,
        );
        if (res.status === 422) {
          const body = (await res.json()) as {
            readonly code?: string;
            readonly blocked?: IReplayBlockedHistoryInfo;
          };
          if (
            body.code === 'REPLAY_HISTORY_BLOCKED' &&
            body.blocked !== undefined &&
            !cancelled
          ) {
            setViewer({
              entry,
              events: null,
              error: null,
              blocked: body.blocked,
            });
            return;
          }
        }
        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`);
        }
        // Fetch the viewer beside the events; `dynamic` reports a failed load.
        loadReplayPanel().catch(() => undefined);
        const data = (await res.json()) as {
          readonly events: readonly IGameEvent[];
        };
        if (!cancelled) {
          assertReadableBattleHistory(data.events);
          setViewer({ entry, events: data.events, error: null, blocked: null });
        }
      } catch (err) {
        logger.error('[replay-library] failed to fetch events', err);
        if (!cancelled) {
          setViewer({
            entry,
            events: null,
            error: 'Failed to load replay events',
            blocked: null,
          });
        }
      }
    }

    void loadEvents(viewer.entry);
    return () => {
      cancelled = true;
    };
  }, [viewer]);

  const handleWatch = useCallback((entry: IReplayManifestEntry) => {
    setViewer((prev) =>
      prev !== null && prev.entry.id === entry.id
        ? prev
        : { entry, events: null, error: null, blocked: null },
    );
  }, []);

  const handleBackToList = useCallback(() => {
    setViewer(null);
  }, []);

  return { viewer, handleBackToList, handleWatch };
}

function ReplayLibraryPage(): React.ReactElement {
  const router = useRouter();
  const [filter, setFilter] = useState<SourceFilter>('all');
  const { entries, loading, error, drop } = useReplayManifestEntries();
  const { viewer, handleBackToList, handleWatch } = useReplayViewer();
  const deletion = useDeleteReplay(drop);
  const wanted =
    typeof router.query.replay === 'string' ? router.query.replay : null;
  const named = entries.find((entry) => entry.id === wanted);
  // Open the replay the address names, once it is in the loaded list.
  useEffect(() => {
    if (named) handleWatch(named);
  }, [named, handleWatch]);
  const backToList = (): void => {
    handleBackToList();
    if (wanted)
      void router.replace('/replay-library', undefined, { shallow: true });
  };
  const filteredEntries = useMemo(() => {
    if (filter === 'all') return entries;
    return entries.filter((entry) => libraryTab(entry) === filter);
  }, [entries, filter]);

  if (loading) {
    return <LoadingState fullPage message="Loading replay library..." />;
  }

  if (error) {
    return (
      <PageError
        title="Replay Library Unavailable"
        message={error}
        backLink="/"
        backLabel="Home"
      />
    );
  }

  if (viewer !== null) {
    const viewpoint =
      named?.id === viewer.entry.id
        ? ALL_GAME_SIDES.find((side) => side === router.query.viewpoint)
        : undefined;
    return (
      <BattleViewer.Provider value={viewpoint ?? null}>
        <ReplayViewerLayout viewer={viewer} onBackToList={backToList} />
      </BattleViewer.Provider>
    );
  }

  return (
    <>
      <ReplayLibraryListView
        entries={entries}
        filteredEntries={filteredEntries}
        filter={filter}
        missing={wanted !== null && named === undefined}
        onFilterChange={setFilter}
        onStartEncounter={() => router.push('/gameplay/encounters')}
        onStartQuickGame={() => router.push('/gameplay/quick')}
        onWatch={handleWatch}
        onDelete={deletion.ask}
      />
      {deletion.dialog}
    </>
  );
}

function ReplayViewerLayout({
  viewer,
  onBackToList,
}: {
  readonly viewer: IViewerState;
  readonly onBackToList: () => void;
}): React.ReactElement {
  if (viewer.events && !viewer.blocked && !viewer.error) {
    return (
      <QuickGameReplayPanel
        gameId={viewer.entry.id}
        events={viewer.events}
        title={replayTitle(viewer.entry)}
        returnTo="library"
        onClose={onBackToList}
      />
    );
  }

  return (
    <PageLayout
      title={replayTitle(viewer.entry)}
      subtitle={`Battle of ${formatAuditTimestamp(viewer.entry.createdAt)}`}
      onBack={onBackToList}
      backLabel="Back to Library"
      backTestId="back-to-library"
    >
      <ReplayViewerBody viewer={viewer} onBackToList={onBackToList} />
    </PageLayout>
  );
}

function ReplayViewerBody({
  viewer,
  onBackToList,
}: {
  readonly viewer: IViewerState;
  readonly onBackToList: () => void;
}): React.ReactElement {
  if (viewer.blocked !== null) {
    return (
      <ReplayBlockedHistoryPanel
        blocked={viewer.blocked}
        onBack={onBackToList}
      />
    );
  }

  if (viewer.error !== null) {
    return (
      <Notice title="Replay Not Available" data-testid="replay-viewer-error">
        {viewer.error}
      </Notice>
    );
  }

  return <LoadingState fullPage message="Loading replay events..." />;
}

function ReplayLibraryListView({
  entries,
  filteredEntries,
  filter,
  missing,
  onFilterChange,
  onStartEncounter,
  onStartQuickGame,
  onWatch,
  onDelete,
}: {
  readonly entries: readonly IReplayManifestEntry[];
  readonly filteredEntries: readonly IReplayManifestEntry[];
  readonly filter: SourceFilter;
  /** The address names a replay the library does not have. */
  readonly missing: boolean;
  readonly onDelete: (entry: IReplayManifestEntry) => void;
  readonly onFilterChange: (filter: SourceFilter) => void;
  readonly onStartEncounter: () => void;
  readonly onStartQuickGame: () => void;
  readonly onWatch: (entry: IReplayManifestEntry) => void;
}): React.ReactElement {
  return (
    <PageLayout title="Replay Library" subtitle="Watch a finished battle again">
      {missing && (
        <Notice tone="warning" data-testid="replay-missing">
          This replay is not in the library. It may have been deleted.
        </Notice>
      )}
      <div data-testid="source-filter">
        <Tabs
          idBase="replay-library"
          label="Kind of Battle"
          tabs={sourceTabs(entries)}
          active={filter}
          onChange={onFilterChange}
        />
      </div>
      <TabPanel idBase="replay-library" active={filter} className="py-4">
        {filteredEntries.length === 0 ? (
          <ReplayLibraryEmptyState
            hasEntries={entries.length > 0}
            onStartEncounter={onStartEncounter}
            onStartQuickGame={onStartQuickGame}
          />
        ) : (
          <ul>
            {filteredEntries.map((entry, index) => (
              <ReplayRow
                key={`${entry.id}-${index}`}
                entry={entry}
                onWatch={onWatch}
                onDelete={onDelete}
              />
            ))}
          </ul>
        )}
      </TabPanel>
    </PageLayout>
  );
}

function ReplayLibraryEmptyState({
  hasEntries,
  onStartEncounter,
  onStartQuickGame,
}: {
  readonly hasEntries: boolean;
  readonly onStartEncounter: () => void;
  readonly onStartQuickGame: () => void;
}): React.ReactElement {
  return (
    <EmptyState
      data-testid="replay-library-empty"
      title={hasEntries ? 'No Battles of This Kind' : 'No Replays Yet'}
      message={
        hasEntries
          ? 'The other tabs have some.'
          : 'Finish a quick game or an encounter, and you can watch it here.'
      }
      action={
        hasEntries ? undefined : (
          <div className="flex flex-wrap justify-center gap-2">
            <Button
              variant="primary"
              onClick={onStartQuickGame}
              data-testid="empty-state-quick-game"
            >
              Start Quick Game
            </Button>
            <Button
              variant="secondary"
              onClick={onStartEncounter}
              data-testid="empty-state-encounters"
            >
              Browse Encounters
            </Button>
          </div>
        )
      }
    />
  );
}

export default ReplayLibraryPage;
