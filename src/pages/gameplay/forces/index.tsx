import Link from 'next/link';
import { useRouter } from 'next/router';
/**
 * Force Roster Page
 * Browse, search, and manage all forces in the roster.
 */
import { useEffect, useState, useCallback } from 'react';

import { ForceCard } from '@/components/force';
import {
  PageLayout,
  Button,
  buttonClasses,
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
import { useForceSelector } from '@/stores/useForceStore';
import { IForce } from '@/types/force';

const GRID_COLUMNS = 'md:grid-cols-2 lg:grid-cols-3';

// =============================================================================
// Main Page Component
// =============================================================================

export default function ForceRosterPage(): React.ReactElement {
  const router = useRouter();
  const isLoading = useForceSelector((state) => state.isLoading);
  const error = useForceSelector((state) => state.error);
  const loadForces = useForceSelector((state) => state.loadForces);
  const searchQuery = useForceSelector((state) => state.searchQuery);
  const setSearchQuery = useForceSelector((state) => state.setSearchQuery);
  const getFilteredForces = useForceSelector(
    (state) => state.getFilteredForces,
  );
  const selectForce = useForceSelector((state) => state.selectForce);

  const forces = useForceSelector((state) => state.forces);
  const searchedForces = getFilteredForces();
  const {
    selectedIds,
    setSelected,
    clearSelection,
    folderIds,
    setFolderIds,
    view,
    setView,
  } = useFolderListSelection();
  const [isInitialized, setIsInitialized] = useState(false);

  // Load forces on mount
  useEffect(() => {
    const initialize = async () => {
      await loadForces();
      setIsInitialized(true);
    };
    initialize();
  }, [loadForces]);

  // Navigate to create page
  const handleCreateForce = useCallback(() => {
    router.push('/gameplay/forces/create');
  }, [router]);

  const isReady = isInitialized && !isLoading;

  // The list has a card for each top-level force, so folders file those. The
  // open folder narrows what the search leaves.
  const listable = forces.filter((f) => !f.parentId);
  // Nothing is known about the forces then, so the page must not say "none".
  const loadFailed = !!error && listable.length === 0;
  const inFolder = (force: IForce) => !folderIds || folderIds.has(force.id);
  const rootForces = searchedForces.filter((f) => !f.parentId && inFolder(f));
  const folderEmpty = folderIds !== null && !listable.some(inFolder);
  const emptyFolder = folderEmptyText('force', view);

  return (
    <PageLayout
      title="Force Roster"
      subtitle="Manage your combat units and lances"
      maxWidth="wide"
      headerContent={
        isReady && (
          <div className="flex flex-wrap gap-2">
            <Link
              prefetch={false}
              href="/gameplay/pilots"
              className={buttonClasses()}
            >
              <AppIcon name="pilot" size="inline" />
              Manage Pilots
            </Link>
            <Button
              variant={loadFailed ? 'secondary' : 'primary'}
              onClick={handleCreateForce}
              data-testid="create-force-btn"
              leftIcon={<AppIcon name="add" size="inline" />}
            >
              Create Force
            </Button>
          </div>
        )
      }
    >
      {!isReady ? (
        <LoadingCards count={6} className={GRID_COLUMNS} />
      ) : (
        <>
          <div className="mb-2">
            <SearchField
              label="Search forces"
              placeholder="Search by name or affiliation..."
              value={searchQuery}
              onChange={setSearchQuery}
              data-testid="force-search"
            />
          </div>
          {!loadFailed && (
            <p className="text-text-theme-secondary mb-4 text-sm">
              Showing {rootForces.length} force
              {rootForces.length !== 1 ? 's' : ''}
              {(searchQuery || folderIds) && (
                <span className="text-accent ml-1">(filtered)</span>
              )}
            </p>
          )}

          <Notice
            className="mb-6"
            action={
              loadFailed && (
                <Button variant="primary" onClick={() => void loadForces()}>
                  Try Again
                </Button>
              )
            }
          >
            {error}
          </Notice>

          {listable.length > 0 && (
            <FolderBar
              kind="force"
              itemIds={listable.map((force) => force.id)}
              selectedIds={selectedIds}
              onFilterChange={setFolderIds}
              onViewChange={setView}
              onClearSelection={clearSelection}
            />
          )}

          {loadFailed ? null : rootForces.length === 0 ? (
            <EmptyState
              data-testid="forces-empty-state"
              icon={<AppIcon name="force" size="feature" />}
              title={
                listable.length === 0
                  ? 'No forces yet'
                  : folderEmpty
                    ? emptyFolder.title
                    : 'No forces match your search'
              }
              message={
                listable.length === 0
                  ? 'Create your first force to organize your combat units'
                  : folderEmpty
                    ? emptyFolder.message
                    : 'Try adjusting your search'
              }
            />
          ) : (
            <div className={`grid grid-cols-1 gap-4 pb-20 ${GRID_COLUMNS}`}>
              {rootForces.map((force) => (
                <SelectableCard
                  key={force.id}
                  name={force.name}
                  selected={selectedIds.has(force.id)}
                  onSelectedChange={(ticked) => setSelected(force.id, ticked)}
                >
                  <ForceCard
                    force={force}
                    href={`/gameplay/forces/${force.id}`}
                    onOpen={() => selectForce(force.id)}
                    data-testid={`force-card-${force.id}`}
                  />
                </SelectableCard>
              ))}
            </div>
          )}
        </>
      )}
    </PageLayout>
  );
}
