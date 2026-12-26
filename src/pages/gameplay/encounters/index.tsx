import Link from 'next/link';
import { useRouter } from 'next/router';
/**
 * Encounters List Page
 * Browse, search, and manage encounter configurations.
 */
import { useEffect, useState, useCallback } from 'react';

import { EncounterCard } from '@/components/gameplay/encounters/EncounterCard';
import {
  PageLayout,
  LoadingCards,
  Button,
  buttonClasses,
  EmptyState,
  Notice,
  SearchField,
} from '@/components/ui';
import { AppIcon } from '@/components/ui/AppIcon';
import { pressedTint } from '@/components/units/pressedTint';
import { buildEncounterDetailHref } from '@/lib/encounters/encounterRouteIdentity';
import { draftFreeForAll } from '@/lib/multiplayer/client/matchDraft';
import { useRunningBattles } from '@/pages-modules/gameplay/games/useUnfinishedBattles';
import { useEncounterSelector } from '@/stores/useEncounterStore';
import { EncounterStatus } from '@/types/encounter';
import { getStatusLabel } from '@/utils/encounterStatus';

const GRID_COLUMNS = 'md:grid-cols-2 lg:grid-cols-3';

// =============================================================================
// Main Page Component
// =============================================================================

export default function EncountersListPage(): React.ReactElement {
  const router = useRouter();
  const isLoading = useEncounterSelector((state) => state.isLoading);
  const encounterCount = useEncounterSelector(
    (state) => state.encounters.length,
  );
  const error = useEncounterSelector((state) => state.error);
  const loadEncounters = useEncounterSelector((state) => state.loadEncounters);
  const seedSampleEncounters = useEncounterSelector(
    (state) => state.seedSampleEncounters,
  );
  const searchQuery = useEncounterSelector((state) => state.searchQuery);
  const setSearchQuery = useEncounterSelector((state) => state.setSearchQuery);
  const statusFilter = useEncounterSelector((state) => state.statusFilter);
  const setStatusFilter = useEncounterSelector(
    (state) => state.setStatusFilter,
  );
  const getFilteredEncounters = useEncounterSelector(
    (state) => state.getFilteredEncounters,
  );
  const getEncounterRawForceIds = useEncounterSelector(
    (state) => state.getEncounterRawForceIds,
  );
  const selectEncounter = useEncounterSelector(
    (state) => state.selectEncounter,
  );

  const filteredEncounters = getFilteredEncounters();
  const battles = useRunningBattles(filteredEncounters);
  const [isInitialized, setIsInitialized] = useState(false);
  // Local "seeding in progress" so we can disable the button while the
  // POST round-trip resolves. Tracked here rather than the store because
  // the loadEncounters() refresh inside the action already toggles
  // `isLoading` and we don't want both spinners stacking.
  const [isSeeding, setIsSeeding] = useState(false);

  // Load encounters on mount
  useEffect(() => {
    const initialize = async () => {
      await loadEncounters();
      setIsInitialized(true);
    };
    initialize();
  }, [loadEncounters]);

  // Navigate to create page
  const handleCreateEncounter = useCallback(() => {
    router.push('/gameplay/encounters/create');
  }, [router]);

  // Seed 4 sample encounters via the new POST /api/encounters/seed-samples
  // route. The store action takes care of the refresh, so the click handler
  // only manages the local "in flight" flag for the button disabled state.
  const handleSeedSamples = useCallback(async () => {
    setIsSeeding(true);
    try {
      await seedSampleEncounters();
    } finally {
      setIsSeeding(false);
    }
  }, [seedSampleEncounters]);

  const isReady = isInitialized && !isLoading;
  // Nothing is known about the encounters then, so do not say "none yet".
  const loadFailed = isReady && !!error && encounterCount === 0;
  // Truly-empty (no filter, no search) is the only state where seeding
  // makes sense. A filtered empty state still has encounters in the DB
  // and the user is just narrowing — adding 4 starter encounters there
  // would be confusing.
  const isFiltered = Boolean(searchQuery) || statusFilter !== 'all';

  return (
    <PageLayout
      title="Encounters"
      subtitle="Configure and launch battle scenarios"
      maxWidth="wide"
      headerContent={
        <div className="flex flex-wrap gap-2">
          {/* An encounter has two sides; more of them are a match. */}
          <Link
            href="/multiplayer"
            prefetch={false}
            onClick={draftFreeForAll}
            className={buttonClasses()}
          >
            New Free-for-All
          </Link>
          <Button
            variant={loadFailed ? 'secondary' : 'primary'}
            onClick={handleCreateEncounter}
            data-testid="create-encounter-btn"
            leftIcon={<AppIcon name="add" size="inline" />}
          >
            New Encounter
          </Button>
        </div>
      }
    >
      <div className="mb-2 flex flex-col gap-2 md:flex-row">
        <SearchField
          label="Search encounters"
          placeholder="Search encounters..."
          value={searchQuery}
          onChange={setSearchQuery}
          data-testid="encounter-search"
        />
        <div
          role="group"
          aria-label="Status"
          className="flex shrink-0 flex-wrap items-center gap-2"
          data-testid="status-filter"
        >
          {(
            [
              'all',
              EncounterStatus.Draft,
              EncounterStatus.Ready,
              EncounterStatus.Launched,
            ] as const
          ).map((status) => (
            <Button
              key={status}
              aria-pressed={statusFilter === status}
              className={`${pressedTint} pointer-coarse:min-w-11`}
              onClick={() => setStatusFilter(status)}
              data-testid={`status-option-${status}`}
            >
              {status === 'all' ? 'All' : getStatusLabel(status)}
            </Button>
          ))}
        </div>
      </div>

      <Notice
        className="mb-4"
        action={
          loadFailed && (
            <Button variant="primary" onClick={() => void loadEncounters()}>
              Try Again
            </Button>
          )
        }
      >
        {error}
      </Notice>

      {!isReady ? (
        <LoadingCards count={6} className={GRID_COLUMNS} />
      ) : (
        <>
          {!loadFailed && (
            <p className="text-text-theme-secondary mb-4 text-sm">
              Showing {filteredEncounters.length} encounter
              {filteredEncounters.length !== 1 ? 's' : ''}
              {isFiltered && (
                <span className="text-accent ml-1">(filtered)</span>
              )}
            </p>
          )}

          {loadFailed ? null : filteredEncounters.length === 0 ? (
            <EmptyState
              data-testid="encounters-empty-state"
              icon={<AppIcon name="encounter" size="feature" />}
              title={
                isFiltered
                  ? 'No encounters match your filters'
                  : 'No encounters yet'
              }
              message={
                isFiltered
                  ? 'Try adjusting your search or filters'
                  : 'Create an encounter to set up a battle scenario'
              }
              action={
                isFiltered ? null : (
                  <div className="flex flex-wrap items-center justify-center gap-3">
                    <Button onClick={handleCreateEncounter}>
                      Create First Encounter
                    </Button>
                    <Button
                      onClick={handleSeedSamples}
                      isLoading={isSeeding}
                      data-testid="seed-samples-btn"
                    >
                      Add Sample Encounters
                    </Button>
                  </div>
                )
              }
            />
          ) : (
            <div className={`grid grid-cols-1 gap-4 pb-20 ${GRID_COLUMNS}`}>
              {filteredEncounters.map((encounter) => (
                <EncounterCard
                  key={encounter.id}
                  encounter={encounter}
                  href={buildEncounterDetailHref(encounter.id, {})}
                  onOpen={() => selectEncounter(encounter.id)}
                  battleHref={battles.get(encounter.id)?.href}
                  rawForceIds={getEncounterRawForceIds(encounter.id)}
                />
              ))}
            </div>
          )}
        </>
      )}
    </PageLayout>
  );
}
