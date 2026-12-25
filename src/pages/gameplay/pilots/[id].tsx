import dynamic from 'next/dynamic';
import { useRouter } from 'next/router';
import { useEffect, useState, useCallback } from 'react';

import type { IAward } from '@/types/award';

import { AwardDetailModal, AwardRibbon } from '@/components/award';
import {
  EditIdentityModal,
  PilotOverviewTab,
  PilotDetailSkeleton,
  PilotStatusBadge,
} from '@/components/pilots';
import { useToast } from '@/components/shared/Toast';
import {
  Badge,
  Button,
  ConfirmDialog,
  PageError,
  PageLayout,
  TabPanel,
  Tabs,
} from '@/components/ui';
import { AppIcon } from '@/components/ui/AppIcon';
import { LoadingState } from '@/components/ui/LoadingState';
import { usePilotSelector, usePilotById } from '@/stores/usePilotStore';
import { PilotType } from '@/types/pilot';

const PilotCareerTab = dynamic(
  () =>
    import('@/components/pilots/PilotCareerTab').then(
      (tab) => tab.PilotCareerTab,
    ),
  { loading: () => <LoadingState message="Loading career history" /> },
);

type PilotTab = 'overview' | 'career';

const PILOT_TABS = [
  { id: 'overview', label: 'Overview' },
  { id: 'career', label: 'Career History' },
] as const;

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
      // `creating` stays: it is what keeps creation-only edits offered.
      const query = [
        tab !== 'overview' && `tab=${tab}`,
        creating === '1' && 'creating=1',
      ]
        .filter(Boolean)
        .join('&');
      const url = `/gameplay/pilots/${pilotId}${query && `?${query}`}`;
      router.replace(url, undefined, { shallow: true });
    },
    [creating, pilotId, router],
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
    return error ? (
      <PageError
        title="Could Not Load Pilot"
        message={error}
        backLink="/gameplay/pilots"
        backLabel="Back to Roster"
        onRetry={() => void loadPilots()}
      />
    ) : (
      <PageError
        title="Pilot Not Found"
        message="The requested pilot could not be found in the roster."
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
        <div className="flex gap-2">
          <Button
            onClick={() => setIsEditModalOpen(true)}
            leftIcon={<AppIcon name="edit" size="inline" />}
          >
            Edit
          </Button>
          <Button
            variant="danger"
            onClick={() => setIsDeleteModalOpen(true)}
            leftIcon={<AppIcon name="trash" size="inline" />}
          >
            Delete
          </Button>
        </div>
      }
    >
      <div className="-mt-3 mb-4 flex flex-wrap items-center gap-2">
        <PilotStatusBadge status={pilot.status} />
        <Badge
          variant={pilot.type === PilotType.Persistent ? 'emerald' : 'amber'}
        >
          {pilot.type === PilotType.Persistent ? 'Persistent' : 'Statblock'}
        </Badge>
        {pilot.affiliation && (
          <span className="text-text-theme-secondary text-sm">
            {pilot.affiliation}
          </span>
        )}
        {pilot.type === PilotType.Persistent &&
          (pilot.awards?.length ?? 0) > 0 && (
            <AwardRibbon
              pilotId={pilot.id}
              size="md"
              onAwardClick={setSelectedAward}
            />
          )}
      </div>

      <Tabs
        idBase="pilot"
        label="Pilot"
        tabs={PILOT_TABS}
        active={activeTab}
        onChange={handleTabChange}
        className="mb-6"
      />

      <TabPanel idBase="pilot" active={activeTab}>
        {activeTab === 'overview' ? (
          <PilotOverviewTab
            pilot={pilot}
            pilotId={pilotId!}
            onUpdate={() => loadPilots()}
            isCreationFlow={creating === '1'}
          />
        ) : (
          <PilotCareerTab pilotId={pilotId!} />
        )}
      </TabPanel>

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
