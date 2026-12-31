import { useEffect, useRef, useState } from 'react';

import type { IEncounter } from '@/types/encounter';
import type { IGeneratedScenario } from '@/types/scenario';

import { useToast } from '@/components/shared/Toast';
import { useLeaveSignal } from '@/hooks/useLeaveSignal';
import {
  changedScenarioInputs,
  generatedOpponentTarget,
  OPPONENT_CHANGED,
} from '@/services/encounter/generatedOpponentTarget';
import { useEncounterSelector } from '@/stores/useEncounterStore';
import { logger } from '@/utils/logger';

import { applyGeneratedScenario } from './applyGeneratedScenario';

interface IScenarioPreview {
  readonly isOpen: boolean;
  readonly isSaving: boolean;
  readonly stalePreview?: ReturnType<typeof changedScenarioInputs>;
  readonly open: () => void;
  readonly close: () => void;
  readonly accept: (scenario: IGeneratedScenario) => Promise<void>;
}

/** The server checks what we replace. The preview also depends on our force. */
function sameTarget(
  before: IEncounter,
  current: IEncounter | undefined,
): boolean {
  if (before === current) return true;
  return (
    !!before.playerForce &&
    !!current?.playerForce &&
    current.playerForce.forceId === before.playerForce.forceId &&
    current.playerForce.totalBV === before.playerForce.totalBV &&
    current.playerForce.unitCount === before.playerForce.unitCount &&
    generatedOpponentTarget(current) === generatedOpponentTarget(before)
  );
}

/** The detail body is keyed by encounter, including its open preview and save. */
export function useScenarioPreview(
  encounter: IEncounter,
  canGenerate: boolean,
  refresh: () => Promise<unknown>,
): IScenarioPreview {
  const encounterId = encounter.id;
  const { showToast, dismissToast } = useToast();
  const untilLeft = useLeaveSignal(encounterId);
  const getEncounter = useEncounterSelector((state) => state.getEncounter);
  const clearError = useEncounterSelector((state) => state.clearError);
  const validateEncounter = useEncounterSelector(
    (state) => state.validateEncounter,
  );
  const [target, setTarget] = useState<IEncounter | null>(null);
  const [stalePreview, setStalePreview] =
    useState<ReturnType<typeof changedScenarioInputs>>();
  const [isSaving, setIsSaving] = useState(false);
  // A second click can arrive before React disables the button.
  const saving = useRef(false);

  const isOpen = !!target && canGenerate && sameTarget(target, encounter);
  useEffect(() => {
    if (!target || isOpen) return;
    setTarget(null);
    setStalePreview(changedScenarioInputs(target, encounter));
  }, [target, isOpen, encounter]);

  const accept = async (scenario: IGeneratedScenario): Promise<void> => {
    if (!target || saving.current) return;
    // A store update can beat the render that checks the new battle status.
    const current = getEncounter(encounterId);
    if (
      !isOpen ||
      current?.status !== encounter.status ||
      !sameTarget(target, current)
    ) {
      setStalePreview(changedScenarioInputs(target, current));
      return;
    }
    saving.current = true;
    setIsSaving(true);
    clearError();
    const left = untilLeft();
    let waiting: string | null = null;
    // Stays until the server answers or the player leaves.
    const onSilent = (message: string | null) => {
      if (waiting) dismissToast(waiting);
      waiting =
        message && showToast({ message, variant: 'warning', duration: 0 });
    };
    try {
      await applyGeneratedScenario(target, scenario, { onSilent, left });
      if (left.aborted) return;
      await refresh();
      if (left.aborted) return;
      showToast({
        message: 'The generated opponent and map are on this encounter.',
        variant: 'success',
      });
    } catch (cause) {
      logger.error('Could not apply the generated scenario:', cause);
      if (left.aborted) return;
      const changed =
        cause instanceof Error && cause.message === OPPONENT_CHANGED;
      if (changed) {
        await refresh();
        if (left.aborted) return;
        setStalePreview(
          changedScenarioInputs(target, getEncounter(encounterId)),
        );
      } else {
        showToast({
          message: 'Could not apply the scenario. The encounter is unchanged.',
          variant: 'error',
        });
      }
    } finally {
      saving.current = false;
      if (!left.aborted) setIsSaving(false);
    }
    void validateEncounter(encounterId);
  };

  return {
    isOpen,
    isSaving,
    open: () => {
      if (!canGenerate || saving.current) return;
      setStalePreview(undefined);
      setTarget(encounter);
    },
    close: () => setTarget(null),
    accept,
    stalePreview,
  };
}
