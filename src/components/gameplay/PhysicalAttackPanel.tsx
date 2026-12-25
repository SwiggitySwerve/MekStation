/**
 * PhysicalAttackPanel
 *
 * Per `add-physical-attack-phase-ui` tasks 4.x + 5.x + 7.x + 9.x:
 * the sub-panel that mounts under the action bar during
 * `GamePhase.PhysicalAttack`. Owns the target list, the per-row
 * eligibility table (populated by `getEligiblePhysicalAttacks`), and
 * hover-driven intent-arrow emission for the map overlay.
 *
 * Flow:
 *  1. Player picks an adjacent enemy target from the target list.
 *  2. Panel projects `getEligiblePhysicalAttacks(attacker, target, ...)`
 *     into one row per attack type (punch L/R, kick L/R, charge, DFA,
 *     push, + any equipped melee weapons).
 *  3. Each row shows attack type + limb + to-hit TN + damage preview.
 *     Ineligible rows render disabled with a tooltip listing the
 *     blocking restriction codes (task 4.4 + 9.4).
 *  4. Hover on an eligible row emits a variant hint (`charge` | `dfa`
 *     | `push`) via `onIntentChange` so the parent can render the
 *     matching `PhysicalAttackIntentArrow` overlay (task 4.3 + 7.5).
 *  5. There is no popup. A row's label opens that attack's forecast inline
 *     under the row, and a dock command or hotkey stages an attack the same
 *     way. Staging and previewing send nothing.
 *  6. Declare, on a row or in the preview, is the only thing that sends. It
 *     commits via `usePhysicalAttackPlanStore.commitPhysicalAttack`, which
 *     calls `InteractiveSession.applyPhysicalAttack` (task 5.3). The same
 *     draft is sent at most once per session snapshot. A row whose pilot has
 *     a Zweihander choice to make, or whose forecast is blocked, opens the
 *     preview first.
 *  7. After a successful commit the panel shows a summary line (task 5.4)
 *     until the player advances past the PhysicalAttack phase.
 */

import React, { useCallback, useMemo, useState } from 'react';

import type { IPhysicalAttackOption } from '@/utils/gameplay/physicalAttacks/types';

import { type IPhysicalAttackPlan } from '@/lib/battle-session/planning/plannedOrders';
import {
  useGameplaySelector,
  useSelectedUnit,
} from '@/stores/useGameplayStore';
import { usePhysicalAttackPlanStore } from '@/stores/useGameplayStore.combatFlows';
import { GamePhase, GameSide, type IHexCoordinate } from '@/types/gameplay';
import { uniqueINarcPodTargets } from '@/utils/gameplay/specialWeaponMechanics';

import type { PhysicalAttackIntentVariant } from './overlays/PhysicalAttackIntentArrow';

import {
  applyPhysicalAttackCommitResult,
  type IAttackerNotice,
  type PhysicalAttackCommitResult,
} from './PhysicalAttackPanel.commit';
import { usePhysicalAttackDeclaration } from './PhysicalAttackPanel.declare';
import {
  buildMeleeTargets,
  buildPhysicalAttackForecastInput,
  buildPhysicalAttackIntent,
  buildPhysicalAttackOptions,
  EMPTY_DAMAGE,
  findPhysicalAttackTargetState,
  forecastTargetName,
  resolvePhysicalAttackTonnages,
  selectedINarcPodKeyFor,
  selectCurrentMeleeTarget,
  selectPhysicalAttackINarcPod,
  selectPhysicalAttackTarget,
  showZweihanderToggleFor,
} from './PhysicalAttackPanel.model';
import {
  PHYSICAL_ATTACK_PREVIEW_ID,
  PhysicalAttackPreview,
} from './PhysicalAttackPanel.preview';
import {
  CommittedPhysicalAttackSummary,
  type MeleeTarget,
  PhysicalAttackCommitNotices,
  PhysicalAttackINarcPodSelect,
  PhysicalAttackSkipButton,
} from './PhysicalAttackPanel.renderers';
import { physicalTargetHiddenPredicate } from './PhysicalAttackPanel.visibility';
import { PhysicalAttackPlanView } from './PhysicalAttackPlanView';

/**
 * Per task 7.5 + `tactical-map-interface` delta "Physical Attack Intent
 * Arrows": the on-hover hint the parent mounts into `HexMapDisplay` as
 * a `<PhysicalAttackIntentArrow>`. `null` clears the overlay.
 */
export interface PhysicalAttackIntent {
  readonly variant: PhysicalAttackIntentVariant;
  readonly from: IHexCoordinate;
  readonly to: IHexCoordinate;
  /** Push only: the hex the target is shoved into, and whether it can be. */
  readonly pushDestination?: IHexCoordinate;
  readonly pushDestinationValid?: boolean;
}

export interface PhysicalAttackPanelProps {
  /**
   * Optional override for the attacker's weight. Omitted, both weights come
   * from the engine tonnage map (`resolvePhysicalAttackTonnages`).
   */
  attackerTonnage?: number;
  /**
   * Emitted when the player hovers an eligible row whose attack type
   * supports an intent arrow (charge / dfa / push). Parent (typically
   * the gameplay page) threads this to `HexMapDisplay` which mounts the
   * `PhysicalAttackIntentArrow` overlay. `null` clears the arrow.
   */
  onIntentChange?: (intent: PhysicalAttackIntent | null) => void;
  /**
   * The side whose fog view authorizes targets (the map's viewer). Defaults
   * to the interactive player, as in the store's token-click flow.
   */
  viewerSide?: GameSide;
  /** Optional className passthrough. */
  className?: string;
}

export function PhysicalAttackPanel({
  attackerTonnage: attackerTonnageOverride,
  onIntentChange,
  viewerSide = GameSide.Player,
  className = '',
}: PhysicalAttackPanelProps): React.ReactElement | null {
  const session = useGameplaySelector((s) => s.session);
  const interactiveSession = useGameplaySelector((s) => s.interactiveSession);
  const setSession = useGameplaySelector((s) => s.setSession);
  const unitWeapons = useGameplaySelector((s) => s.unitWeapons);
  const selected = useSelectedUnit();

  const physicalAttackPlan = usePhysicalAttackPlanStore(
    (s) => s.physicalAttackPlan,
  );
  const setPhysicalAttackTarget = usePhysicalAttackPlanStore(
    (s) => s.setPhysicalAttackTarget,
  );
  const setPhysicalAttackType = usePhysicalAttackPlanStore(
    (s) => s.setPhysicalAttackType,
  );
  const setPhysicalAttackTwoHandedZweihander = usePhysicalAttackPlanStore(
    (s) => s.setPhysicalAttackTwoHandedZweihander,
  );
  const setPhysicalAttackINarcPod = usePhysicalAttackPlanStore(
    (s) => s.setPhysicalAttackINarcPod,
  );
  const clearPhysicalAttackPlan = usePhysicalAttackPlanStore(
    (s) => s.clearPhysicalAttackPlan,
  );

  /**
   * Per task 5.4: sticky summary line after a successful commit so the
   * player sees the locked-in declaration for the rest of the phase.
   * Cleared when the phase changes (effectful `return null` guard).
   */
  const [committedSummary, setCommittedSummary] = useState<string | null>(null);
  /**
   * A refused commit keeps the draft. The message stays while that exact
   * draft object is current, so any edit to the plan dismisses it.
   */
  const [refusal, setRefusal] = useState<{
    readonly message: string;
    readonly plan: IPhysicalAttackPlan;
  } | null>(null);
  /**
   * Set when a commit only locked the attacker: nothing was declared. Kept
   * with the attacker it was raised for, so it never shows for another unit.
   */
  const [notice, setNotice] = useState<IAttackerNotice | null>(null);

  const phase = session?.currentState.phase;
  const physicalGrid = interactiveSession?.getGrid() ?? null;
  const isHidden = useMemo(
    () => physicalTargetHiddenPredicate(session, physicalGrid, viewerSide),
    [physicalGrid, session, viewerSide],
  );
  const attackerWeapons = useMemo(
    () =>
      selected
        ? (unitWeapons[selected.id] ??
          interactiveSession?.getUnitWeapons?.(selected.id))
        : undefined,
    [interactiveSession, selected, unitWeapons],
  );

  /**
   * Compute the list of adjacent enemy targets for the current
   * attacker. "Adjacent" = `hexDistance(...) === 1`. Destroyed units
   * are excluded — you can't melee a wreck.
   */
  const meleeTargets = useMemo<MeleeTarget[]>(
    () => buildMeleeTargets({ selected, session, isHidden }),
    [isHidden, selected, session],
  );

  const selectedMeleeTarget = useMemo(
    () => selectCurrentMeleeTarget(meleeTargets, physicalAttackPlan),
    [meleeTargets, physicalAttackPlan],
  );

  const selectedTargetIsINarcPod =
    selectedMeleeTarget?.selectedINarcPod !== undefined;

  /**
   * Current target `IUnitGameState` picked from the store plan. Memoized
   * so the eligibility projection below doesn't recompute on unrelated
   * renders.
   */
  const targetState = useMemo(
    () =>
      findPhysicalAttackTargetState(
        session,
        physicalAttackPlan.targetUnitId,
        isHidden,
      ),
    [isHidden, physicalAttackPlan.targetUnitId, session],
  );
  const targetINarcPods = useMemo(
    () => uniqueINarcPodTargets(targetState?.iNarcPods),
    [targetState?.iNarcPods],
  );
  const selectedINarcPodKey = selectedINarcPodKeyFor(
    physicalAttackPlan,
    targetINarcPods,
  );

  /** Row, forecast and commit read the same engine weights. */
  const { attackerTonnage, targetTonnage } = useMemo(
    () =>
      resolvePhysicalAttackTonnages({
        interactiveSession,
        attackerId: selected?.id,
        targetId: physicalAttackPlan.targetUnitId,
        attackerTonnageOverride,
      }),
    [
      attackerTonnageOverride,
      interactiveSession,
      physicalAttackPlan.targetUnitId,
      selected?.id,
    ],
  );

  const attackerJumpMP = selected
    ? interactiveSession?.getMovementCapability?.(selected.id)?.jumpMP
    : undefined;

  /**
   * Per task 3.1-3.3: project the engine's `getEligiblePhysicalAttacks`
   * into one row per attack type. Rows include both eligible and
   * ineligible options — ineligible rows render disabled + with a
   * tooltip (task 4.4).
   */
  const options = useMemo<readonly IPhysicalAttackOption[]>(
    () =>
      buildPhysicalAttackOptions({
        selected,
        targetState,
        session,
        physicalAttackPlan,
        selectedTargetIsINarcPod,
        attackerTonnage,
        targetTonnage,
        physicalGrid,
        attackerWeapons,
        attackerJumpMP,
      }),
    [
      selected,
      targetState,
      session,
      physicalAttackPlan,
      selectedTargetIsINarcPod,
      attackerTonnage,
      targetTonnage,
      physicalGrid,
      attackerWeapons,
      attackerJumpMP,
    ],
  );

  /**
   * The attack input for the inline preview of the staged attack. It mirrors
   * the staged attack type + limb, so the preview's TN + damage numbers match
   * the row.
   */
  const forecastInput = useMemo(
    () =>
      buildPhysicalAttackForecastInput({
        selected,
        targetState,
        session,
        physicalAttackPlan,
        selectedTargetIsINarcPod,
        attackerTonnage,
        targetTonnage,
        physicalGrid,
        attackerWeapons,
        attackerJumpMP,
        emptyDamage: EMPTY_DAMAGE,
      }),
    [
      selected,
      targetState,
      session,
      physicalAttackPlan,
      selectedTargetIsINarcPod,
      attackerTonnage,
      targetTonnage,
      physicalGrid,
      attackerWeapons,
      attackerJumpMP,
    ],
  );

  const showZweihanderToggle = showZweihanderToggleFor(
    physicalAttackPlan.attackType,
    selected?.state.abilities,
    physicalAttackPlan.limb,
  );

  // ---------------------------------------------------------------------------
  // Callbacks
  // ---------------------------------------------------------------------------

  const handleSelectTarget = useCallback(
    (target: MeleeTarget) => {
      selectPhysicalAttackTarget({
        target,
        setPhysicalAttackTarget,
        setPhysicalAttackType,
        setPhysicalAttackINarcPod,
        clearIntent: () => onIntentChange?.(null),
      });
      // Clear any previously-selected attack type when the target
      // changes — the restriction set may differ.
    },
    [
      setPhysicalAttackTarget,
      setPhysicalAttackType,
      setPhysicalAttackINarcPod,
      onIntentChange,
    ],
  );

  const handleSelectINarcPod = useCallback(
    (podKey: string) => {
      selectPhysicalAttackINarcPod({
        podKey,
        targetINarcPods,
        setPhysicalAttackINarcPod,
      });
    },
    [setPhysicalAttackINarcPod, targetINarcPods],
  );

  /**
   * Per task 4.3 + 7.5: hover emits the intent variant so the parent
   * can render the overlay. Ignored for rows whose attack type has no
   * arrow variant (punch / kick / melee weapon).
   */
  const handleRowHover = useCallback(
    (option: IPhysicalAttackOption) => {
      onIntentChange?.(
        buildPhysicalAttackIntent(option, selected, targetState, physicalGrid),
      );
    },
    [selected, targetState, physicalGrid, onIntentChange],
  );

  const handleRowLeave = useCallback(() => {
    onIntentChange?.(null);
  }, [onIntentChange]);

  const handleCommitResult = useCallback(
    (result: PhysicalAttackCommitResult, plan: IPhysicalAttackPlan) => {
      applyPhysicalAttackCommitResult(
        result,
        setSession,
        setCommittedSummary,
        (message) => setRefusal(message ? { message, plan } : null),
        (message) =>
          setNotice(
            message && selected ? { message, attackerId: selected.id } : null,
          ),
      );
      if (!result.refusal) onIntentChange?.(null);
    },
    [onIntentChange, selected, setSession],
  );

  /** Staging and previewing edit the draft; only Declare sends. */
  const declaration = usePhysicalAttackDeclaration({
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
    onResult: handleCommitResult,
  });
  const { previewedOption } = declaration;

  /**
   * Per task 5.5 + spec "Skip affordance": Skip clears the draft plan
   * so the player can advance past PhysicalAttack without committing.
   * Keeps the committed summary (if any) so the phase banner reflects
   * the real decision.
   */
  const handleSkip = (): void => {
    if (interactiveSession && selected) {
      interactiveSession.completePhysicalAttack(selected.unit.id);
      setSession(interactiveSession.getSession());
    }
    clearPhysicalAttackPlan();
    onIntentChange?.(null);
  };

  // ---------------------------------------------------------------------------
  // Render
  // ---------------------------------------------------------------------------

  if (!session || !selected) return null;
  if (phase !== GamePhase.PhysicalAttack) return null;

  const hasTarget = physicalAttackPlan.targetUnitId !== null;
  // A staged attack against a target the viewer can see gets a preview.
  const preview = forecastInput && targetState && (
    <PhysicalAttackPreview
      attackInput={forecastInput}
      limb={physicalAttackPlan.limb}
      targetName={forecastTargetName(
        meleeTargets,
        physicalAttackPlan.targetUnitId,
      )}
      onDeclare={declaration.declareStaged}
      onClose={declaration.closePreview}
      showZweihanderToggle={showZweihanderToggle}
      zweihanderTwoHanded={physicalAttackPlan.twoHandedZweihander}
      onZweihanderTwoHandedChange={setPhysicalAttackTwoHandedZweihander}
    />
  );

  return (
    <PhysicalAttackPlanView
      className={className}
      isSquad={selected?.state.combatState?.kind === 'squad'}
      attackerPosition={selected.state.position}
      meleeTargets={meleeTargets}
      selectedTargetId={selectedMeleeTarget?.id}
      onSelectTarget={handleSelectTarget}
      hasTarget={hasTarget}
      options={options}
      onRowHover={handleRowHover}
      onRowLeave={handleRowLeave}
      onDeclare={declaration.declareOption}
      onPreview={declaration.togglePreview}
      previewedOption={previewedOption}
      preview={preview}
      previewId={PHYSICAL_ATTACK_PREVIEW_ID}
      notices={
        <>
          <CommittedPhysicalAttackSummary summary={committedSummary} />
          <PhysicalAttackCommitNotices
            notice={notice?.attackerId === selected.id ? notice.message : null}
            refusal={
              refusal?.plan === physicalAttackPlan ? refusal.message : null
            }
          />
        </>
      }
      targetOptions={
        hasTarget && (
          <PhysicalAttackINarcPodSelect
            selectedINarcPodKey={selectedINarcPodKey}
            targetINarcPods={targetINarcPods}
            onSelectINarcPod={handleSelectINarcPod}
          />
        )
      }
    >
      {/* A staged attack with no row of its own still gets its preview. */}
      {!previewedOption && preview && <div aria-live="polite">{preview}</div>}
      <PhysicalAttackSkipButton onSkip={handleSkip} />
    </PhysicalAttackPlanView>
  );
}
