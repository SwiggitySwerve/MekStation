import { useRouter } from 'next/router';
import { useEffect, useState, useCallback } from 'react';

import type { IAward } from '@/types/award';

import { AwardDetailModal, AwardRibbon } from '@/components/award';
import {
  EditIdentityModal,
  PilotCareerTab,
  PilotOverviewTab,
  PilotDetailSkeleton,
} from '@/components/pilots';
import { useToast } from '@/components/shared/Toast';
import { PageLayout, PageError, Button, ConfirmDialog } from '@/components/ui';
import { AppIcon } from '@/components/ui/AppIcon';
import { usePilotSelector, usePilotById } from '@/stores/usePilotStore';
import { PilotType } from '@/types/pilot';

type PilotTab = 'overview' | 'career';

export default function PilotDetailPage(): React.ReactElement {
  const router = useRouter();
  const { id, tab: queryTab, creating } = router.query;
  const pilotId = typeof id === 'string' ? id : null;
  const { showToast } = useToast();

  const loadPilots = usePilotSelector((state) => state.loadPilots);
  const updatePilot = usePilotSelector((state) => state.updatePilot);
  const deletePilot = usePilotSelector((state) => state.deletePilot);
  const isLoading = usePilotSelector((state) => state.isLoading);
  const error = usePilotSelector((state) => state.error);
  const pilot = usePilotById(pilotId);

  const [isInitialized, setIsInitialized] = useState(false);
  const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [selectedAward, setSelectedAward] = useState<IAward | null>(null);

  const [activeTab, setActiveTab] = useState<PilotTab>('overview');

  useEffect(() => {
    if (queryTab === 'career') {
      setActiveTab('career');
    } else {
      setActiveTab('overview');
    }
  }, [queryTab]);

  const handleTabChange = useCallback(
    (tab: PilotTab) => {
      setActiveTab(tab);
      const url =
        tab === 'overview'
          ? `/gameplay/pilots/${pilotId}`
          : `/gameplay/pilots/${pilotId}?tab=${tab}`;
      router.replace(url, undefined, { shallow: true });
    },
    [pilotId, router],
  );

  useEffect(() => {
    const initialize = async () => {
      await loadPilots();
      setIsInitialized(true);
    };
    initialize();
  }, [loadPilots]);

  const handleDelete = useCallback(async () => {
    if (!pilotId) return;

    setIsDeleting(true);
    const success = await deletePilot(pilotId);
    setIsDeleting(false);

    if (success) {
      showToast({ message: 'Pilot deleted successfully', variant: 'success' });
      router.push('/gameplay/pilots');
    } else {
      showToast({ message: 'Failed to delete pilot', variant: 'error' });
    }
    setIsDeleteModalOpen(false);
  }, [pilotId, deletePilot, router, showToast]);

  const handleSaveIdentity = useCallback(
    async (updates: {
      name: string;
      callsign?: string;
      affiliation?: string;
    }) => {
      if (!pilotId) return;

      setIsSaving(true);
      const success = await updatePilot(pilotId, updates);
      setIsSaving(false);

      if (success) {
        showToast({ message: 'Pilot details updated', variant: 'success' });
        setIsEditModalOpen(false);
      } else {
        showToast({ message: 'Failed to update pilot', variant: 'error' });
      }
    },
    [pilotId, updatePilot, showToast],
  );

  if (!isInitialized || isLoading) {
    return <PilotDetailSkeleton />;
  }

  if (!pilot) {
    return (
      <PageError
        title="Pilot Not Found"
        message={
          error || 'The requested pilot could not be found in the roster.'
        }
        backLink="/gameplay/pilots"
        backLabel="Back to Roster"
      />
    );
  }

  const breadcrumbs = [
    { label: 'Home', href: '/' },
    { label: 'Gameplay', href: '/gameplay' },
    { label: 'Pilots', href: '/gameplay/pilots' },
    { label: pilot.name },
  ];

  return (
    <PageLayout
      title={pilot.name}
      subtitle={pilot.callsign ? `"${pilot.callsign}"` : undefined}
      breadcrumbs={breadcrumbs}
      backLink="/gameplay/pilots"
      backLabel="Back to Roster"
      headerContent={
        <div className="flex items-center gap-3">
          {pilot.type === PilotType.Persistent &&
            (pilot.awards?.length ?? 0) > 0 && (
              <AwardRibbon
                pilotId={pilot.id}
                size="md"
                onAwardClick={setSelectedAward}
              />
            )}
          <Button
            variant="secondary"
            size="sm"
            onClick={() => setIsEditModalOpen(true)}
            leftIcon={<AppIcon name="edit" size="inline" />}
          >
            Edit
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setIsDeleteModalOpen(true)}
            className="text-red-400 hover:bg-red-900/20 hover:text-red-300"
            leftIcon={<AppIcon name="trash" size="inline" />}
          >
            Delete
          </Button>
        </div>
      }
    >
      {/* Tab Navigation */}
      <div className="border-border-theme-subtle mb-6 flex items-center gap-1 border-b">
        <button
          onClick={() => handleTabChange('overview')}
          className={`relative px-4 py-2.5 text-sm font-medium transition-colors ${
            activeTab === 'overview'
              ? 'text-accent'
              : 'text-text-theme-secondary hover:text-text-theme-primary'
          }`}
        >
          Overview
          {activeTab === 'overview' && (
            <span className="bg-accent absolute right-0 bottom-0 left-0 h-0.5" />
          )}
        </button>
        <button
          onClick={() => handleTabChange('career')}
          className={`relative px-4 py-2.5 text-sm font-medium transition-colors ${
            activeTab === 'career'
              ? 'text-accent'
              : 'text-text-theme-secondary hover:text-text-theme-primary'
          }`}
        >
          Career History
          {activeTab === 'career' && (
            <span className="bg-accent absolute right-0 bottom-0 left-0 h-0.5" />
          )}
        </button>
      </div>

      {activeTab === 'overview' ? (
        <PilotOverviewTab
          pilot={pilot}
          pilotId={pilotId!}
          onUpdate={() => loadPilots()}
          isCreationFlow={creating === '1'}
        />
      ) : (
        <PilotCareerTab pilotId={pilotId!} pilotName={pilot.name} />
      )}

      <ConfirmDialog
        isOpen={isDeleteModalOpen}
        title="Delete Pilot?"
        confirmLabel="Delete Pilot"
        busy={isDeleting}
        onConfirm={handleDelete}
        onCancel={() => setIsDeleteModalOpen(false)}
      >
        Are you sure you want to permanently delete{' '}
        <span className="text-accent font-semibold">{pilot.name}</span>? This
        action cannot be undone.
      </ConfirmDialog>

      {selectedAward && (
        <AwardDetailModal
          award={selectedAward}
          pilotAward={pilot.awards?.find(
            (earned) => earned.awardId === selectedAward.id,
          )}
          pilotId={pilot.id}
          isOpen
          onClose={() => setSelectedAward(null)}
        />
      )}

      <EditIdentityModal
        pilot={pilot}
        isOpen={isEditModalOpen}
        onSave={handleSaveIdentity}
        onCancel={() => setIsEditModalOpen(false)}
        isSaving={isSaving}
      />
    </PageLayout>
  );
}
