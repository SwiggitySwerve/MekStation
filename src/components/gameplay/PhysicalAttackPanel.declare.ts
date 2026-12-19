/**
 * Staging, previewing and declaring a physical attack in the local battle.
 *
 * Staging and previewing only edit the draft plan. Declaring is the one path
 * that reaches the engine, and only a Declare press calls it. The same draft
 * is sent at most once per session snapshot, so a repeated press cannot
 * declare an order twice.
 *
 * @spec openspec/changes/immersive-mobile-battle/specs/tactical-map-interface/spec.md
 * @spec openspec/specs/physical-attack-system/spec.md
 */
import { useCallback, useMemo, useRef } from 'react';

import type { ISelectedUnitProjection } from '@/stores/useGameplayStore';
import type {
  IGameSession,
  IHexGrid,
  IINarcPodState,
  IUnitGameState,
} from '@/types/gameplay';
import type { IPhysicalAttackOption } from '@/utils/gameplay/physicalAttacks/types';

import {
  type ICommitPhysicalAttackArgs,
  type IPhysicalAttackPlan,
  usePhysicalAttackPlanStore,
} from '@/stores/useGameplayStore.combatFlows';

import type { MeleeTarget } from './PhysicalAttackPanel.renderers';

import {
  commitPhysicalAttackSelection,
  type PhysicalAttackCommitResult,
  physicalDeclarationKey,
} from './PhysicalAttackPanel.commit';
import {
  selectCurrentMeleeTarget,
  showZweihanderToggleFor,
  stagePhysicalAttackOption,
} from './PhysicalAttackPanel.model';
import { physicalAttackPreviewToggleId } from './PhysicalAttackPanel.renderers';

/**
 * The row the staged plan points at, or null when nothing is staged or the
 * staged attack has no row (a command staged without a limb, for example).
 */
export function findPlannedPhysicalAttackOption(
  options: readonly IPhysicalAttackOption[],
  physicalAttackPlan: IPhysicalAttackPlan,
): IPhysicalAttackOption | null {
  if (!physicalAttackPlan.attackType) return null;
  return (
    options.find(
      (option) =>
        option.attackType === physicalAttackPlan.attackType &&
        (option.limb ?? null) === physicalAttackPlan.limb,
    ) ?? null
  );
}

interface IPhysicalAttackDeclarationArgs {
  readonly options: readonly IPhysicalAttackOption[];
  readonly physicalAttackPlan: IPhysicalAttackPlan;
  readonly targetINarcPods: readonly IINarcPodState[];
  readonly selected: ISelectedUnitProjection | null;
  readonly session: IGameSession | null;
  readonly targetState: IUnitGameState | null;
  readonly physicalGrid: IHexGrid | null;
  readonly interactiveSession:
    | ICommitPhysicalAttackArgs['interactiveSession']
    | null;
  readonly attackerTonnage: number;
  readonly targetTonnage: number;
  readonly attackerWeapons?: ICommitPhysicalAttackArgs['attackerWeapons'];
  readonly meleeTargets: readonly MeleeTarget[];
  /** Receives what the engine did with a sent draft. */
  readonly onResult: (
    result: PhysicalAttackCommitResult,
    plan: IPhysicalAttackPlan,
  ) => void;
}

export interface IPhysicalAttackDeclaration {
  /** The row whose preview is open. */
  readonly previewedOption: IPhysicalAttackOption | null;
  /** Opens a row's preview, or closes it when it is already open. */
  readonly togglePreview: (option: IPhysicalAttackOption) => void;
  /** Closes the preview, keeps the target, and returns focus to the row. */
  readonly closePreview: () => void;
  /** A row's Declare. */
  readonly declareOption: (option: IPhysicalAttackOption) => void;
  /** The preview's Declare: sends the staged attack as it stands. */
  readonly declareStaged: () => void;
}

export function usePhysicalAttackDeclaration({
  options,
  physicalAttackPlan,
  targetINarcPods,
  selected,
  session,
  targetState,
  physicalGrid,
  interactiveSession,
  attackerTonnage,
  targetTonnage,
  attackerWeapons,
  meleeTargets,
  onResult,
}: IPhysicalAttackDeclarationArgs): IPhysicalAttackDeclaration {
  const setPhysicalAttackType = usePhysicalAttackPlanStore(
    (s) => s.setPhysicalAttackType,
  );
  const setPhysicalAttackTwoHandedZweihander = usePhysicalAttackPlanStore(
    (s) => s.setPhysicalAttackTwoHandedZweihander,
  );
  const setPhysicalAttackINarcPod = usePhysicalAttackPlanStore(
    (s) => s.setPhysicalAttackINarcPod,
  );
  const commitPhysicalAttack = usePhysicalAttackPlanStore(
    (s) => s.commitPhysicalAttack,
  );
  /** The last draft sent and the session it was sent against. */
  const lastDeclaration = useRef<{
    readonly session: IGameSession | null;
    readonly key: string;
  } | null>(null);

  const previewedOption = useMemo(
    () => findPlannedPhysicalAttackOption(options, physicalAttackPlan),
    [options, physicalAttackPlan],
  );

  const stageOption = useCallback(
    (option: IPhysicalAttackOption) => {
      stagePhysicalAttackOption({
        option,
        selectedINarcPod: physicalAttackPlan.selectedINarcPod,
        targetINarcPods,
        setPhysicalAttackType,
        setPhysicalAttackTwoHandedZweihander,
        setPhysicalAttackINarcPod,
      });
    },
    [
      physicalAttackPlan.selectedINarcPod,
      setPhysicalAttackType,
      setPhysicalAttackTwoHandedZweihander,
      setPhysicalAttackINarcPod,
      targetINarcPods,
    ],
  );

  const closePreview = useCallback(() => {
    // Dismissing a refused order ends that attempt. A later new selection,
    // even of the same attack, must be able to reach the engine.
    lastDeclaration.current = null;
    if (previewedOption) {
      document
        .getElementById(physicalAttackPreviewToggleId(previewedOption))
        ?.focus();
    }
    setPhysicalAttackType(null);
  }, [previewedOption, setPhysicalAttackType]);

  const togglePreview = useCallback(
    (option: IPhysicalAttackOption) => {
      if (option === previewedOption) {
        closePreview();
        return;
      }
      stageOption(option);
    },
    [closePreview, previewedOption, stageOption],
  );

  const declarePlan = useCallback(
    (plan: IPhysicalAttackPlan) => {
      const key = physicalDeclarationKey(plan);
      const last = lastDeclaration.current;
      if (last && last.session === session && last.key === key) return;
      lastDeclaration.current = { session, key };

      onResult(
        commitPhysicalAttackSelection({
          selected,
          session,
          targetState,
          physicalGrid,
          physicalAttackPlan: plan,
          interactiveSession,
          attackerTonnage,
          targetTonnage,
          attackerWeapons,
          commitPhysicalAttack,
          meleeTargets,
          selectedMeleeTarget: selectCurrentMeleeTarget(meleeTargets, plan),
        }),
        plan,
      );
    },
    [
      interactiveSession,
      selected,
      session,
      targetState,
      physicalGrid,
      commitPhysicalAttack,
      attackerTonnage,
      targetTonnage,
      attackerWeapons,
      meleeTargets,
      onResult,
    ],
  );

  const declareStaged = useCallback(() => {
    declarePlan(physicalAttackPlan);
  }, [declarePlan, physicalAttackPlan]);

  /**
   * A row's Declare sends that row's attack directly. A row that still needs
   * a choice (the Zweihander grip) or whose forecast is blocked opens its
   * preview instead, where the choice and the reason are.
   */
  const declareOption = useCallback(
    (option: IPhysicalAttackOption) => {
      if (option.restrictionsFailed.length > 0) return;
      if (option !== previewedOption) {
        stageOption(option);
        const needsPreview =
          !option.toHit.allowed ||
          showZweihanderToggleFor(option.attackType, selected?.state.abilities);
        if (needsPreview) return;
      }
      if (!option.toHit.allowed) return;
      declarePlan(usePhysicalAttackPlanStore.getState().physicalAttackPlan);
    },
    [declarePlan, previewedOption, selected?.state.abilities, stageOption],
  );

  return {
    previewedOption,
    togglePreview,
    closePreview,
    declareOption,
    declareStaged,
  };
}
