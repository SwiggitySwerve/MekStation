import { useRouter } from 'next/router';
import { useEffect, useState, useCallback, useMemo } from 'react';

import { ForceBuilder, PilotSelector, UnitSelector } from '@/components/force';
import { useToast } from '@/components/shared/Toast';
import { PageLayout, PageError } from '@/components/ui';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { unitSearchService } from '@/services/units/UnitSearchService';
import { useForceSelector } from '@/stores/useForceStore';
import { usePilotSelector } from '@/stores/usePilotStore';
import { IForce, IForceValidation } from '@/types/force';
import { IUnitIndexEntry } from '@/types/unit/UnitIndex';

import {
  buildAvailableUnits,
  buildPilotMap,
  buildUnitMap,
  deleteForceAndNavigate,
  fetchBattleValues,
  getAssignedPilotIds,
  getAssignedUnitIds,
  handleAssignmentResult,
  refreshForceDetail,
  saveForceDetails,
  withBattleValues,
} from './ForceDetailPage.helpers';
import { EditNameModal } from './ForceDetailPage.modals';
import {
  ForceErrorBanner,
  ForceHeaderActions,
  ForceLoadingState,
} from './ForceDetailPage.sections';

export default function ForceDetailPage(): React.ReactElement {
  const router = useRouter();
  const { id } = router.query;
  const forceId = typeof id === 'string' ? id : null;
  const { showToast } = useToast();

  const loadForces = useForceSelector((state) => state.loadForces);
  const getForce = useForceSelector((state) => state.getForce);
  const updateForce = useForceSelector((state) => state.updateForce);
  const deleteForce = useForceSelector((state) => state.deleteForce);
  const validateForce = useForceSelector((state) => state.validateForce);
  const assignPilot = useForceSelector((state) => state.assignPilot);
  const assignUnit = useForceSelector((state) => state.assignUnit);
  const clearAssignment = useForceSelector((state) => state.clearAssignment);
  const swapAssignments = useForceSelector((state) => state.swapAssignments);
  const cloneForce = useForceSelector((state) => state.cloneForce);
  const promoteToLead = useForceSelector((state) => state.promoteToLead);
  const forceLoading = useForceSelector((state) => state.isLoading);
  const forceError = useForceSelector((state) => state.error);
  const clearForceError = useForceSelector((state) => state.clearError);

  const loadPilots = usePilotSelector((state) => state.loadPilots);
  const pilots = usePilotSelector((state) => state.pilots);

  const [isInitialized, setIsInitialized] = useState(false);
  const [allUnits, setAllUnits] = useState<IUnitIndexEntry[]>([]);
  const [force, setForce] = useState<IForce | null>(null);
  const [validation, setValidation] = useState<IForceValidation | null>(null);
  const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [pilotSelectorOpen, setPilotSelectorOpen] = useState(false);
  const [unitSelectorOpen, setUnitSelectorOpen] = useState(false);
  const [isSwapping, setIsSwapping] = useState(false);
  const [selectedAssignmentId, setSelectedAssignmentId] = useState<
    string | null
  >(null);

  useEffect(() => {
    const initialize = async () => {
      await Promise.all([loadForces(), loadPilots()]);
      try {
        await unitSearchService.initialize();
        setAllUnits([...unitSearchService.getAllUnits('all')]);
      } catch {
        const { getCanonicalUnitService } =
          await import('@/services/units/CanonicalUnitService');
        const index = await getCanonicalUnitService().getIndex({
          family: 'all',
        });
        setAllUnits([...index]);
      } finally {
        setIsInitialized(true);
      }
      // The static index has no Battle Values, and the server takes seconds to
      // work them out after a start, so the page does not wait for them.
      try {
        const values = await fetchBattleValues();
        setAllUnits((units) => withBattleValues(units, values));
      } catch {
        // The rows then say that the Battle Value is unavailable.
      }
    };
    initialize();
  }, [loadForces, loadPilots]);

  useEffect(() => {
    if (isInitialized && forceId) {
      const loadedForce = getForce(forceId);
      setForce(loadedForce ?? null);

      if (loadedForce) {
        validateForce(forceId).then((result) => setValidation(result));
      }
    }
  }, [isInitialized, forceId, getForce, validateForce]);

  const pilotMap = useMemo(() => buildPilotMap(pilots), [pilots]);
  const unitMap = useMemo(() => buildUnitMap(allUnits), [allUnits]);
  const assignedPilotIds = useMemo(() => getAssignedPilotIds(force), [force]);
  const availableUnits = useMemo(
    () => buildAvailableUnits(allUnits),
    [allUnits],
  );
  const assignedUnitIds = useMemo(() => getAssignedUnitIds(force), [force]);

  const handleSelectPilot = useCallback((assignmentId: string) => {
    setSelectedAssignmentId(assignmentId);
    setPilotSelectorOpen(true);
  }, []);

  const handleSelectUnit = useCallback((assignmentId: string) => {
    setSelectedAssignmentId(assignmentId);
    setUnitSelectorOpen(true);
  }, []);

  const handlePilotSelected = useCallback(
    async (pilotId: string) => {
      if (!selectedAssignmentId) {
        return;
      }
      await handleAssignmentResult(
        () => assignPilot(selectedAssignmentId, pilotId),
        () =>
          refreshForceDetail({
            forceId,
            loadForces,
            getForce,
            validateForce,
            setForce,
            setValidation,
          }),
        showToast,
        {
          success: 'Pilot assigned successfully',
          error: 'Failed to assign pilot',
        },
      );
    },
    [
      assignPilot,
      forceId,
      getForce,
      loadForces,
      selectedAssignmentId,
      showToast,
      validateForce,
    ],
  );

  const handleUnitSelected = useCallback(
    async (unitId: string) => {
      if (!selectedAssignmentId) {
        return;
      }
      await handleAssignmentResult(
        () => assignUnit(selectedAssignmentId, unitId),
        () =>
          refreshForceDetail({
            forceId,
            loadForces,
            getForce,
            validateForce,
            setForce,
            setValidation,
          }),
        showToast,
        {
          success: 'Unit assigned successfully',
          error: 'Failed to assign unit',
        },
      );
    },
    [
      assignUnit,
      forceId,
      getForce,
      loadForces,
      selectedAssignmentId,
      showToast,
      validateForce,
    ],
  );

  const handleClearAssignment = useCallback(
    async (assignmentId: string) => {
      const success = await clearAssignment(assignmentId);
      await refreshForceDetail({
        forceId,
        loadForces,
        getForce,
        validateForce,
        setForce,
        setValidation,
      });
      if (success) {
        showToast({ message: 'Assignment cleared', variant: 'info' });
      }
    },
    [clearAssignment, forceId, getForce, loadForces, showToast, validateForce],
  );

  const handleSwapAssignments = useCallback(
    async (firstId: string, secondId: string) => {
      setIsSwapping(false);
      await handleAssignmentResult(
        () => swapAssignments(firstId, secondId),
        () =>
          refreshForceDetail({
            forceId,
            loadForces,
            getForce,
            validateForce,
            setForce,
            setValidation,
          }),
        showToast,
        {
          success: 'Assignments swapped successfully',
          error: 'Failed to swap assignments',
        },
      );
    },
    [swapAssignments, forceId, loadForces, getForce, validateForce, showToast],
  );

  const handleMakeLead = useCallback(
    async (assignmentId: string) => {
      await handleAssignmentResult(
        () => promoteToLead(assignmentId),
        () =>
          refreshForceDetail({
            forceId,
            loadForces,
            getForce,
            validateForce,
            setForce,
            setValidation,
          }),
        showToast,
        { success: 'Lead changed', error: 'Failed to make lead' },
      );
    },
    [promoteToLead, forceId, loadForces, getForce, validateForce, showToast],
  );

  // The store's loading flag swaps the page out, so a second click has no
  // button to land on.
  const handleCopy = useCallback(async () => {
    if (!force) return;
    const copyId = await cloneForce(force.id, `${force.name} Copy`);
    if (copyId) {
      showToast({ message: 'Force copied', variant: 'success' });
      await router.push(`/gameplay/forces/${copyId}`);
    } else {
      showToast({ message: 'Failed to copy force', variant: 'error' });
    }
  }, [cloneForce, force, router, showToast]);

  const handleDelete = useCallback(
    () =>
      deleteForceAndNavigate({
        forceId,
        deleteForce,
        setIsDeleting,
        setIsDeleteModalOpen,
        showToast,
        navigateToForces: () => router.push('/gameplay/forces'),
      }),
    [deleteForce, forceId, router, showToast],
  );

  const handleSaveDetails = useCallback(
    async (updates: {
      name: string;
      description?: string;
      affiliation?: string;
    }) => {
      await saveForceDetails({
        forceId,
        updates,
        updateForce,
        loadForces,
        getForce,
        setForce,
        setIsSaving,
        setIsEditModalOpen,
        showToast,
      });
    },
    [forceId, getForce, loadForces, showToast, updateForce],
  );

  if (!isInitialized || forceLoading) {
    return (
      <ForceLoadingState
        forceLoading={forceLoading}
        isInitialized={isInitialized}
      />
    );
  }

  if (!force) {
    return forceError ? (
      <PageError
        title="Could Not Load Force"
        message={forceError}
        backLink="/gameplay/forces"
        backLabel="Back to Roster"
        onRetry={() =>
          void refreshForceDetail({
            forceId,
            loadForces,
            getForce,
            validateForce,
            setForce,
            setValidation,
          })
        }
      />
    ) : (
      <PageError
        title="Force Not Found"
        message="The requested force could not be found."
        backLink="/gameplay/forces"
        backLabel="Back to Roster"
      />
    );
  }

  const breadcrumbs = [
    { label: 'Home', href: '/' },
    { label: 'Gameplay', href: '/gameplay' },
    { label: 'Forces', href: '/gameplay/forces' },
    { label: force.name },
  ];

  return (
    <PageLayout
      title={force.name}
      breadcrumbs={breadcrumbs}
      backLink="/gameplay/forces"
      backLabel="Back to Roster"
      maxWidth="wide"
      headerContent={
        <ForceHeaderActions
          isSwapping={isSwapping}
          onToggleSwap={() => setIsSwapping((swapping) => !swapping)}
          onEdit={() => setIsEditModalOpen(true)}
          onDelete={() => setIsDeleteModalOpen(true)}
          onCopy={handleCopy}
        />
      }
    >
      {forceError && (
        <ForceErrorBanner forceError={forceError} onDismiss={clearForceError} />
      )}

      <ForceBuilder
        force={force}
        pilots={pilotMap}
        units={unitMap}
        validation={validation ?? undefined}
        onSelectPilot={handleSelectPilot}
        onSelectUnit={handleSelectUnit}
        onClearAssignment={handleClearAssignment}
        isSwapping={isSwapping}
        onSwapAssignments={handleSwapAssignments}
        onMakeLead={handleMakeLead}
      />

      <ConfirmDialog
        isOpen={isDeleteModalOpen}
        title="Delete Force?"
        confirmLabel="Delete Force"
        busy={isDeleting}
        onConfirm={handleDelete}
        onCancel={() => setIsDeleteModalOpen(false)}
      >
        Are you sure you want to permanently delete{' '}
        <span className="text-accent font-semibold">{force.name}</span>? This
        action cannot be undone.
      </ConfirmDialog>

      <EditNameModal
        currentName={force.name}
        currentDescription={force.description}
        currentAffiliation={force.affiliation}
        isOpen={isEditModalOpen}
        isSaving={isSaving}
        onSave={handleSaveDetails}
        onCancel={() => setIsEditModalOpen(false)}
      />

      <PilotSelector
        isOpen={pilotSelectorOpen}
        onClose={() => setPilotSelectorOpen(false)}
        onSelect={handlePilotSelected}
        pilots={pilots}
        assignedPilotIds={assignedPilotIds}
        title="Assign Pilot"
      />

      <UnitSelector
        isOpen={unitSelectorOpen}
        onClose={() => setUnitSelectorOpen(false)}
        onSelect={handleUnitSelected}
        units={availableUnits}
        assignedUnitIds={assignedUnitIds}
        title="Assign Unit"
      />
    </PageLayout>
  );
}
