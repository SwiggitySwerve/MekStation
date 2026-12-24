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
import { useForceSelector } from '@/stores/useForceStore';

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

  const filteredForces = getFilteredForces();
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
  // Separate root forces from child forces for hierarchy display
  const rootForces = filteredForces.filter((f) => !f.parentId);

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
              variant="primary"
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
          <p className="text-text-theme-secondary mb-4 text-sm">
            Showing {filteredForces.length} force
            {filteredForces.length !== 1 ? 's' : ''}
            {searchQuery && (
              <span className="text-accent ml-1">(filtered)</span>
            )}
          </p>

          <Notice className="mb-6">{error}</Notice>

          {filteredForces.length === 0 ? (
            <EmptyState
              data-testid="forces-empty-state"
              icon={<AppIcon name="force" size="feature" />}
              title={
                searchQuery ? 'No forces match your search' : 'No forces yet'
              }
              message={
                searchQuery
                  ? 'Try adjusting your search'
                  : 'Create your first force to organize your combat units'
              }
            />
          ) : (
            <div className={`grid grid-cols-1 gap-4 pb-20 ${GRID_COLUMNS}`}>
              {rootForces.map((force) => (
                <Link
                  prefetch={false}
                  key={force.id}
                  href={`/gameplay/forces/${force.id}`}
                  onClick={() => selectForce(force.id)}
                >
                  <ForceCard
                    force={force}
                    data-testid={`force-card-${force.id}`}
                  />
                </Link>
              ))}
            </div>
          )}
        </>
      )}
    </PageLayout>
  );
}
