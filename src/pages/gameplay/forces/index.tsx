import Link from 'next/link';
import { useRouter } from 'next/router';
/**
 * Force Roster Page
 * Browse, search, and manage all forces in the roster.
 */
import { useEffect, useState, useCallback } from 'react';

import {
  SkeletonText,
  SkeletonInput,
} from '@/components/common/SkeletonLoader';
import { ForceCard } from '@/components/force';
import {
  PageLayout,
  Card,
  Input,
  Button,
  EmptyState,
  Notice,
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

  // Handle search input
  const handleSearchChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      setSearchQuery(e.target.value);
    },
    [setSearchQuery],
  );

  // Navigate to create page
  const handleCreateForce = useCallback(() => {
    router.push('/gameplay/forces/create');
  }, [router]);

  // Navigate to force detail
  const handleForceClick = useCallback(
    (force: IForce) => {
      selectForce(force.id);
      router.push(`/gameplay/forces/${force.id}`);
    },
    [router, selectForce],
  );

  if (!isInitialized || isLoading) {
    return (
      <PageLayout
        title="Force Roster"
        subtitle="Manage your combat units and lances"
        maxWidth="wide"
      >
        <Card className="mb-6">
          <div className="flex flex-col gap-4 sm:flex-row">
            <div className="flex-1">
              <SkeletonInput width="w-full" />
            </div>
          </div>
          <div className="mt-4">
            <SkeletonText width="w-24" />
          </div>
        </Card>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {[1, 2, 3, 4, 5, 6].map((i) => (
            <div
              key={i}
              className="border-border-theme-subtle bg-surface-raised/30 rounded-xl border-2 p-5"
            >
              <div className="mb-4 flex items-start justify-between gap-3">
                <div className="flex-1 space-y-2">
                  <SkeletonText width="w-32" />
                  <SkeletonText width="w-24" />
                </div>
                <SkeletonText width="w-16" />
              </div>
              <div className="space-y-2">
                <SkeletonText width="w-20" />
                <SkeletonText width="w-28" />
              </div>
            </div>
          ))}
        </div>
      </PageLayout>
    );
  }

  // The list has a card for each top-level force, so folders file those. The
  // open folder narrows what the search leaves.
  const listable = forces.filter((f) => !f.parentId);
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
        <Button
          variant="primary"
          onClick={handleCreateForce}
          data-testid="create-force-btn"
          leftIcon={<AppIcon name="add" size="inline" />}
        >
          Create Force
        </Button>
      }
    >
      {/* Filters */}
      <Card className="mb-6">
        <div className="flex flex-col gap-4 sm:flex-row">
          {/* Search */}
          <div className="flex-1">
            <Input
              type="text"
              placeholder="Search by name or affiliation..."
              value={searchQuery}
              onChange={handleSearchChange}
              aria-label="Search forces"
              data-testid="force-search"
            />
          </div>
        </div>

        {/* Results count */}
        <div className="text-text-theme-secondary mt-4 text-sm">
          Showing {rootForces.length} force
          {rootForces.length !== 1 ? 's' : ''}
          {(searchQuery || folderIds) && (
            <span className="text-accent ml-1">(filtered)</span>
          )}
        </div>
      </Card>

      <Notice className="mb-6">{error}</Notice>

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

      {/* Force Grid */}
      {rootForces.length === 0 ? (
        <EmptyState
          data-testid="forces-empty-state"
          icon={
            <div className="bg-surface-raised/50 mx-auto flex h-16 w-16 items-center justify-center rounded-full">
              <AppIcon
                name="force"
                size="feature"
                className="text-text-theme-muted"
              />
            </div>
          }
          title={
            forces.length === 0
              ? 'No forces yet'
              : folderEmpty
                ? emptyFolder.title
                : 'No forces match your search'
          }
          message={
            forces.length === 0
              ? 'Create your first force to organize your combat units'
              : folderEmpty
                ? emptyFolder.message
                : 'Try adjusting your search'
          }
          action={
            forces.length === 0 && (
              <Button variant="primary" onClick={handleCreateForce}>
                Create First Force
              </Button>
            )
          }
        />
      ) : (
        <div className="grid grid-cols-1 gap-4 pb-20 md:grid-cols-2 lg:grid-cols-3">
          {rootForces.map((force) => (
            <SelectableCard
              key={force.id}
              name={force.name}
              selected={selectedIds.has(force.id)}
              onSelectedChange={(ticked) => setSelected(force.id, ticked)}
            >
              <ForceCard
                force={force}
                onClick={() => handleForceClick(force)}
                data-testid={`force-card-${force.id}`}
              />
            </SelectableCard>
          ))}
        </div>
      )}

      {/* Link to pilots */}
      <div className="border-border-theme-subtle mt-8 border-t pt-6">
        <Link
          href="/gameplay/pilots"
          className="text-accent hover:text-accent/80 inline-flex items-center gap-2 transition-colors"
        >
          <AppIcon name="pilot" size="inline" />
          Manage Pilots
        </Link>
      </div>
    </PageLayout>
  );
}
