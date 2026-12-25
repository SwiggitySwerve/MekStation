import Link from 'next/link';
import { useRouter } from 'next/router';
/**
 * Pilot Roster Page
 * Browse, search, and manage all pilots in the roster.
 */
import { useEffect, useState } from 'react';

import { AwardRibbon } from '@/components/award';
import { PilotStatusBadge } from '@/components/pilots/PilotStatusBadge';
import {
  PageLayout,
  Card,
  Button,
  Checkbox,
  EmptyState,
  LoadingCards,
  Notice,
  SearchField,
} from '@/components/ui';
import { AppIcon } from '@/components/ui/AppIcon';
import {
  folderEmptyText,
  SelectableCard,
  useFolderListSelection,
} from '@/components/units/folders/FolderListSelection';
import { FolderBar } from '@/components/units/folders/UnitFolderBar';
import { derivePilotStats } from '@/lib/campaign/awards/derivePilotStats';
import { usePilotSelector, useFilteredPilots } from '@/stores/usePilotStore';
import { IPilot, PilotStatus, PilotType, getPilotRating } from '@/types/pilot';
import { plural } from '@/utils/formatting/plural';

// =============================================================================
// Pilot Card Component
// =============================================================================

function PilotCard({ pilot }: { pilot: IPilot }): React.ReactElement {
  const isInactive =
    pilot.status === PilotStatus.KIA || pilot.status === PilotStatus.Retired;
  const { career, combat } = derivePilotStats(pilot.battleRecords);
  const hasAwards =
    pilot.type === PilotType.Persistent && (pilot.awards?.length ?? 0) > 0;

  return (
    <Link prefetch={false} href={`/gameplay/pilots/${pilot.id}`}>
      <Card
        variant="interactive"
        className={`h-full space-y-3 ${isInactive ? 'opacity-60' : ''}`}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <h3 className="text-text-theme-primary truncate font-semibold">
              {pilot.name}
            </h3>
            {pilot.callsign && (
              <p className="text-accent/80 truncate text-sm">
                &quot;{pilot.callsign}&quot;
              </p>
            )}
          </div>
          <div className="flex-shrink-0 text-right">
            <div className="text-accent text-2xl font-bold tabular-nums">
              {getPilotRating(pilot.skills)}
            </div>
            <div className="text-text-theme-secondary text-xs">G / P</div>
          </div>
        </div>

        <div className="flex items-center justify-between gap-2">
          <PilotStatusBadge status={pilot.status} size="sm" />
          {pilot.affiliation && (
            <span className="text-text-theme-secondary truncate text-xs">
              {pilot.affiliation}
            </span>
          )}
        </div>

        {pilot.wounds > 0 && pilot.status !== PilotStatus.KIA && (
          <div className="flex items-center gap-1.5 text-xs text-red-400">
            <AppIcon name="wound" size="inline" />
            {pilot.wounds} wound{pilot.wounds !== 1 ? 's' : ''}
          </div>
        )}

        {/* Career stats preview, from the vault battle records */}
        {career.missionsCompleted > 0 && (
          <div className="text-text-theme-secondary flex gap-4 text-xs">
            <span>{plural(career.missionsCompleted, 'mission')}</span>
            <span>{plural(combat.totalKills, 'kill')}</span>
          </div>
        )}

        {/* Earned awards; the whole card links to the pilot page */}
        {hasAwards && (
          <AwardRibbon pilotId={pilot.id} size="sm" maxDisplay={5} />
        )}
      </Card>
    </Link>
  );
}

// =============================================================================
// Main Page Component
// =============================================================================

const GRID_COLUMNS = 'sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4';

export default function PilotRosterPage(): React.ReactElement {
  const router = useRouter();
  const isLoading = usePilotSelector((state) => state.isLoading);
  const error = usePilotSelector((state) => state.error);
  const loadPilots = usePilotSelector((state) => state.loadPilots);
  const showActiveOnly = usePilotSelector((state) => state.showActiveOnly);
  const setShowActiveOnly = usePilotSelector(
    (state) => state.setShowActiveOnly,
  );
  const searchQuery = usePilotSelector((state) => state.searchQuery);
  const setSearchQuery = usePilotSelector((state) => state.setSearchQuery);

  const pilots = usePilotSelector((state) => state.pilots);
  const searchedPilots = useFilteredPilots();
  const {
    selectedIds,
    setSelected,
    clearSelection,
    folderIds,
    setFolderIds,
    view,
    setView,
  } = useFolderListSelection();
  // The open folder narrows what search and Active Only leave.
  const inFolder = (pilot: IPilot) => !folderIds || folderIds.has(pilot.id);
  const filteredPilots = searchedPilots.filter(inFolder);
  const folderEmpty = folderIds !== null && !pilots.some(inFolder);
  const emptyFolder = folderEmptyText('pilot', view);
  const [isInitialized, setIsInitialized] = useState(false);
  const isFiltered = !!searchQuery || showActiveOnly || folderIds !== null;

  // Load pilots on mount
  useEffect(() => {
    const initialize = async () => {
      await loadPilots();
      setIsInitialized(true);
    };
    initialize();
  }, [loadPilots]);

  const isReady = isInitialized && !isLoading;
  // Nothing is known about the roster then, so the page must not call it empty.
  const loadFailed = !!error && pilots.length === 0;

  return (
    <PageLayout
      title="Pilot Roster"
      subtitle="Manage your MechWarrior personnel"
      maxWidth="wide"
      headerContent={
        isReady && (
          <Button
            variant={loadFailed ? 'secondary' : 'primary'}
            onClick={() => router.push('/gameplay/pilots/create')}
            leftIcon={<AppIcon name="add" size="inline" />}
          >
            Create Pilot
          </Button>
        )
      }
    >
      {!isReady ? (
        <LoadingCards count={8} className={GRID_COLUMNS} />
      ) : (
        <>
          <div className="mb-2 flex flex-col gap-3 sm:flex-row sm:items-center">
            <SearchField
              label="Search pilots"
              placeholder="Search by name, callsign, or affiliation..."
              value={searchQuery}
              onChange={setSearchQuery}
            />
            <Checkbox
              label="Active Only"
              checked={showActiveOnly}
              onChange={setShowActiveOnly}
              className="shrink-0 whitespace-nowrap"
            />
          </div>
          {!loadFailed && (
            <p className="text-text-theme-secondary mb-4 text-sm">
              Showing {filteredPilots.length} pilot
              {filteredPilots.length !== 1 ? 's' : ''}
              {isFiltered && (
                <span className="text-accent ml-1">(filtered)</span>
              )}
            </p>
          )}

          <Notice
            className="mb-6"
            action={
              loadFailed && (
                <Button variant="primary" onClick={() => void loadPilots()}>
                  Try Again
                </Button>
              )
            }
          >
            {error}
          </Notice>

          {pilots.length > 0 && (
            <FolderBar
              kind="pilot"
              itemIds={pilots.map((pilot) => pilot.id)}
              selectedIds={selectedIds}
              onFilterChange={setFolderIds}
              onViewChange={setView}
              onClearSelection={clearSelection}
            />
          )}

          {loadFailed ? null : filteredPilots.length === 0 ? (
            <EmptyState
              icon={<AppIcon name="pilot" size="feature" />}
              title={
                pilots.length === 0
                  ? 'No pilots yet'
                  : folderEmpty
                    ? emptyFolder.title
                    : 'No pilots match your filters'
              }
              message={
                pilots.length === 0
                  ? 'Create your first pilot to get started'
                  : folderEmpty
                    ? emptyFolder.message
                    : 'Try adjusting your search or filters'
              }
            />
          ) : (
            <div className={`grid grid-cols-1 gap-4 pb-20 ${GRID_COLUMNS}`}>
              {filteredPilots.map((pilot) => (
                <SelectableCard
                  key={pilot.id}
                  name={pilot.name}
                  selected={selectedIds.has(pilot.id)}
                  onSelectedChange={(ticked) => setSelected(pilot.id, ticked)}
                >
                  <PilotCard pilot={pilot} />
                </SelectableCard>
              ))}
            </div>
          )}
        </>
      )}
    </PageLayout>
  );
}
