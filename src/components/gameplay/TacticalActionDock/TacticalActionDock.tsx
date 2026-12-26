/**
 * TacticalActionDock — the primary command surface at the
 * bottom of the battle screen.
 *
 * Replaces ActionBar's flat action list with a category-grouped view
 * over the unified command registry. Same `onAction(actionId, payload?)`
 * dispatch contract, same data-testid for the bar, so existing
 * GameplayLayout plumbing and the e2e gate test (`gameplay-layout-
 * slots.spec.ts`) keep working.
 *
 * Per the spec's `Active unit command set follows phase` scenario,
 * the dock renders ONLY commands whose `phaseConstraints` include
 * the current phase. The registry hook already applies that filter;
 * the dock further groups by category for visual presentation.
 *
 * Per the spec's `Disabled command explains invalidity` scenario,
 * a command with `available: false` STAYS in the dock with a visible
 * label, a `disabled` button state, and a tooltip carrying the
 * engine-derived reason.
 */

import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import type {
  CommandAvailability,
  ITacticalCommandContext,
  TacticalActionHandler,
} from '@/types/gameplay';
import type { ShellMode } from '@/types/gameplay/TacticalShellInterfaces';

import { useGameplaySelector } from '@/stores/useGameplayStore';
import { hasEjectionSystem } from '@/utils/gameplay/ejection';
import { equipmentOrders } from '@/utils/gameplay/equipmentSwitch';
import { availableUnitOrders } from '@/utils/gameplay/unitOrders';
import { mayOrderTurretJamCleared } from '@/utils/gameplay/vehicleTurretLifecycle';

import {
  AttackIntentComposer,
  type IAttackComposerContext,
} from '../AttackIntentComposer';
import { BattleOutlet, useBattleSurface } from '../compactBattle/BattleSurface';
import {
  MovementIntentComposer,
  type IMovementComposerContext,
} from '../MovementIntentComposer';
import {
  chargeOrdersFor,
  detonationAmountFor,
  stealthArmorOrderFor,
  weaponJamOrdersFor,
} from '../unitSystemOrders';
import { isSpotTargetRefused } from './commands/utilityCommands';
import { CommandDeck } from './TacticalActionDock.deck';
import {
  GmInterventionConfirmationPanel,
  GmInterventionPlayerLog,
  type IGmPreviewState,
  type IGmTacticalInterventionSurface,
} from './TacticalActionDock.gmIntervention';
import { GmValueEntry } from './TacticalActionDock.gmValueEntry';
import {
  describeDockInstruction,
  planDockCommands,
} from './TacticalActionDock.model';
import { CommandPreviewPanel } from './TacticalActionDock.preview';
import { previewCommandForContext } from './TacticalActionDock.previewSelect';
import { DOCK_SURFACE } from './TacticalActionDock.theme';
import {
  useCommandPreview,
  type ICommandPreviewInputs,
} from './useCommandPreview';
import { useCommandRegistry } from './useCommandRegistry';
import { useTacticalCommandDispatch } from './useTacticalCommandDispatch';

export interface TacticalActionDockProps {
  /** Command context — drives availability + preview. */
  readonly ctx: ITacticalCommandContext;
  /** Shell mode — gates GM commands. */
  readonly shellMode: ShellMode;
  /**
   * Dispatch callback — same action channel the legacy ActionBar uses.
   * The dock calls this with the command's `commit(ctx)` action id and
   * any structured payload needed by the host.
   */
  readonly onAction: TacticalActionHandler;
  /** Optional content rendered in the trailing region (Concede, etc). */
  readonly trailingActions?: React.ReactNode;
  /** Optional command ids hidden because a host slot provides that action. */
  readonly suppressCommandIds?: readonly string[];
  /**
   * The instruction line. When omitted the dock derives one from `ctx`.
   * A refusing `commandGate` replaces it with the gate's reason.
   */
  readonly infoText?: string;
  /**
   * True when the host renders the phase advance (Begin Round, Continue,
   * End Phase, Next Turn) elsewhere, such as the top rail. The dock then
   * leaves out its own copy. Omitted or false keeps the advance in the dock.
   */
  readonly hidePhaseAdvance?: boolean;
  /** Rules-backed projection inputs for the active command preview. */
  readonly previewInputs?: ICommandPreviewInputs;
  /** Optional GM intervention service for command previews and approval. */
  readonly gmIntervention?: IGmTacticalInterventionSurface;
  /**
   * Movement Intent Composer context (tactical-movement-intent-composer). When
   * `active`, the composer renders in the movement zone as the SOLE movement-
   * composition surface (Single Movement Authority) — the dock no longer renders
   * movement-verb buttons; it keeps facing/phase/utility (+ Evade posture).
   */
  readonly intentComposer?: IMovementComposerContext;
  /**
   * Attack Intent Composer context (attack-phase-intent-composer). When
   * `active`, the composer renders in the weapon-attack zone as the SOLE
   * weapon-attack declaration surface (Single Attack Authority, D9).
   */
  readonly attackComposer?: IAttackComposerContext;
  /**
   * The orders of an aircraft in flight. It stands where the movement composer
   * stands, which is inactive for such a unit.
   */
  readonly flightOrders?: React.ReactNode;
  /**
   * A surface-level availability override (umbrella 19.2). When it refuses,
   * EVERY command is refused with its reason instead of being asked whether
   * it is individually available.
   *
   * Typed as `CommandAvailability` - a type this layer already owns -
   * rather than as a networked lifecycle posture. The dock is the shared
   * tactical surface, single-player included, and no component under
   * `src/components/gameplay` imports from `src/lib/multiplayer`; keeping
   * that boundary means the translation from posture to gate happens in
   * `NetworkedGameSurface`, which legitimately knows both. The dock never
   * learns what a lifecycle is.
   *
   * Omitted on surfaces with no gate behind them, which keeps their
   * pre-19.2 behaviour rather than silently refusing commands that were
   * always safe.
   */
  readonly commandGate?: CommandAvailability;
  /** Optional className for styling. */
  readonly className?: string;
}

/**
 * The tactical action dock — primary command surface.
 *
 * Renders at the bottom of GameplayLayout.
 */
export function TacticalActionDock({
  ctx,
  shellMode,
  onAction,
  trailingActions,
  suppressCommandIds,
  infoText,
  hidePhaseAdvance = false,
  previewInputs,
  gmIntervention,
  intentComposer,
  attackComposer,
  flightOrders,
  commandGate,
  className = '',
}: TacticalActionDockProps): React.ReactElement {
  const [gmPreviewState, setGmPreviewState] = useState<IGmPreviewState | null>(
    null,
  );
  // Ownership changes synchronously, including multiple requests in one batch.
  // Retain the originating cancel callback even when the service rerenders.
  const pendingGmPreviewCancel = useRef<(() => void) | null>(null);
  const cancelPendingGmPreview = useCallback(() => {
    const cancel = pendingGmPreviewCancel.current;
    pendingGmPreviewCancel.current = null;
    cancel?.();
  }, []);
  useEffect(() => cancelPendingGmPreview, [cancelPendingGmPreview]);

  const gmPreviewService: IGmTacticalInterventionSurface | undefined =
    gmIntervention && {
      ...gmIntervention,
      preview: (request) => {
        cancelPendingGmPreview();
        setGmPreviewState(null);
        const preview = gmIntervention.preview(request);
        pendingGmPreviewCancel.current = () => gmIntervention.cancel?.(preview);
        return preview;
      },
    };
  // Single Movement Authority: when the composer is active, the command
  // registry must know so movement builders drop the posture/traversal verbs
  // (the composer palette is their only home — re-audit VD-01/UXF-01/IS-02).
  const composerActive = Boolean(intentComposer?.active);
  const takesFlightOrders = Boolean(flightOrders);
  // Single Attack Authority (D9): when the attack composer is active the
  // registry must know so weapon builders drop fire/clear and route the
  // declare command into composer state.
  const surface = useBattleSurface();
  const onBoardShooter = surface?.shooting;
  // On a small screen the game master's tools stand alone.
  const gmOnly = surface?.gmTools === true;
  const attackComposerIsActive = Boolean(attackComposer?.active);
  const canClearTurretJam = useGameplaySelector(
    ({ session }) =>
      session !== null && mayOrderTurretJamCleared(session, ctx.activeUnitId),
  );
  const stealthArmorOrder = useGameplaySelector(({ session }) =>
    stealthArmorOrderFor(session, ctx.activeUnitId),
  );
  const session = useGameplaySelector((state) => state.session);
  const cannotEject =
    ctx.activeUnitId !== null &&
    !hasEjectionSystem(session?.currentState.units[ctx.activeUnitId]);
  const attacksWhileClearing =
    ctx.activeUnitId !== null &&
    session?.currentState.units[ctx.activeUnitId]?.coreJamClearing;
  const weaponJams = useMemo(
    () => weaponJamOrdersFor(session, ctx.activeUnitId),
    [session, ctx.activeUnitId],
  );
  const gear = useMemo(
    () => equipmentOrders(session, ctx.activeUnitId),
    [session, ctx.activeUnitId],
  );
  const unitOrders = useMemo(
    () => (session ? availableUnitOrders(session, ctx.activeUnitId) : []),
    [session, ctx.activeUnitId],
  );
  const charges = useMemo(
    () => chargeOrdersFor(session, ctx.activeUnitId),
    [session, ctx.activeUnitId],
  );
  const detonation = useMemo(
    () => detonationAmountFor(session, ctx.activeUnitId),
    [session, ctx.activeUnitId],
  );
  const effectiveCtx = useMemo<ITacticalCommandContext>(() => {
    const base: ITacticalCommandContext = {
      ...ctx,
      ...(composerActive ? { movementComposerActive: true } : {}),
      // A drafted take-off leaves no ground order either.
      ...(takesFlightOrders ? { activeUnitInFlight: true } : {}),
      ...(attackComposerIsActive ? { attackComposerActive: true } : {}),
      ...(canClearTurretJam ? { activeUnitCanClearTurretJam: true } : {}),
      ...(weaponJams.length > 0 ? { activeUnitWeaponJams: weaponJams } : {}),
      ...(stealthArmorOrder
        ? { activeUnitStealthArmorOrder: stealthArmorOrder }
        : {}),
      ...(gear.length > 0 ? { activeUnitEquipmentOrders: gear } : {}),
      ...(unitOrders.length > 0 ? { activeUnitOrders: unitOrders } : {}),
      ...(charges.length > 0 ? { activeUnitCharges: charges } : {}),
      ...(detonation ? { activeUnitDetonation: detonation } : {}),
      ...(attacksWhileClearing ? { activeUnitAttacksWhileClearing: true } : {}),
      ...(cannotEject ? { activeUnitCannotEject: true } : {}),
    };
    if (
      !previewInputs?.movementInfo &&
      !previewInputs?.combatInfo &&
      !previewInputs?.combatInfoByTargetId &&
      !previewInputs?.physicalAttackOption &&
      !previewInputs?.physicalTargetUnitId
    ) {
      return base;
    }
    return {
      ...base,
      ...(previewInputs.movementInfo
        ? { targetMovementProjection: previewInputs.movementInfo }
        : {}),
      ...(previewInputs.combatInfo
        ? { targetCombatProjection: previewInputs.combatInfo }
        : {}),
      ...(previewInputs.combatInfoByTargetId
        ? { combatProjectionByTargetId: previewInputs.combatInfoByTargetId }
        : {}),
      ...(previewInputs.physicalTargetUnitId
        ? { targetUnitId: previewInputs.physicalTargetUnitId }
        : {}),
      ...(previewInputs.physicalAttackOption
        ? { targetPhysicalAttackOption: previewInputs.physicalAttackOption }
        : {}),
    };
  }, [
    ctx,
    composerActive,
    takesFlightOrders,
    attackComposerIsActive,
    canClearTurretJam,
    weaponJams,
    stealthArmorOrder,
    gear,
    unitOrders,
    charges,
    detonation,
    attacksWhileClearing,
    cannotEject,
    previewInputs?.movementInfo,
    previewInputs?.combatInfo,
    previewInputs?.combatInfoByTargetId,
    previewInputs?.physicalAttackOption,
    previewInputs?.physicalTargetUnitId,
  ]);
  const commands = useCommandRegistry(effectiveCtx, shellMode);
  const visibleCommands = useMemo(() => {
    if (gmOnly) return commands.filter(({ category }) => category === 'gm');
    if (!suppressCommandIds?.length) return commands;
    const suppressed = new Set(suppressCommandIds);
    return commands.filter((command) => !suppressed.has(command.id));
  }, [commands, gmOnly, suppressCommandIds]);
  const plan = planDockCommands(visibleCommands, effectiveCtx, commandGate, {
    hidePhaseAdvance,
  });
  const hasAnyCommand =
    plan.orders.length + plan.locked.length + plan.risky.length > 0;
  const instruction =
    plan.gateRefusal ??
    (composerActive || flightOrders || gmOnly
      ? undefined
      : (infoText ??
        describeDockInstruction({
          phase: effectiveCtx.phase,
          canAct: effectiveCtx.canAct,
          activeUnitId: effectiveCtx.activeUnitId,
          targetUnitId: effectiveCtx.targetUnitId,
          shellMode,
        })));
  const previewCommand = previewCommandForContext({
    commands: visibleCommands,
    ctx: effectiveCtx,
    previewInputs,
  });
  const projectedPreview = useCommandPreview(
    previewCommand,
    effectiveCtx,
    previewInputs ?? {},
  );
  // Per-hex hover and the composer already show movement costs and reasons.
  // A dock copy would appear and vanish with hover, resizing the dock under
  // the pointer, so it is left out while the composer is active.
  const commandPreview =
    composerActive && projectedPreview?.kind === 'movement'
      ? null
      : projectedPreview;

  // The dispatcher is built by a module-level factory rather than
  // inlined here so its refusal has a caller a test can reach: a
  // gated dock renders every control disabled, and React delivers no
  // click to a disabled button, so an inline guard was unfalsifiable
  // (finding #71).
  //
  // `commandGate` belongs in the deps: without it the dispatcher
  // closes over the gate as it was when the dock last rebuilt it, so
  // a refusal that arrived since would be invisible to the dispatch
  // path and the command would commit against a board the client
  // knows is stale - the exact silent retry the gate exists to stop.
  const { dispatchCommand, confirmationDialog } = useTacticalCommandDispatch({
    ctx: effectiveCtx,
    commandGate,
    gmIntervention: gmPreviewService,
    onAction,
    onGmPreview: setGmPreviewState,
  });

  const approveGmPreview = useCallback(() => {
    if (!gmPreviewState || gmPreviewState.preview.status !== 'ready') return;
    const approval = gmIntervention?.approve?.(gmPreviewState.preview);
    if (approval && approval.status !== 'approved') {
      setGmPreviewState({
        ...gmPreviewState,
        approvalIssue: approval.reason ?? 'This correction cannot be approved.',
      });
      return;
    }
    pendingGmPreviewCancel.current = null;
    setGmPreviewState(null);
  }, [gmIntervention, gmPreviewState]);

  const cancelGmPreview = useCallback(() => {
    cancelPendingGmPreview();
    setGmPreviewState(null);
  }, [cancelPendingGmPreview]);

  const anyComposer =
    composerActive || attackComposerIsActive || Boolean(flightOrders);
  return (
    <div
      className={`${DOCK_SURFACE} flex flex-shrink-0 flex-wrap items-center gap-x-3 gap-y-2 px-3 py-1.5 ${
        anyComposer
          ? `${shellMode === 'gm' ? 'max-h-68' : 'max-h-60'} overflow-y-auto lg:max-h-none lg:overflow-visible`
          : ''
      } ${className}`}
      role="toolbar"
      aria-label="Tactical action dock"
      data-testid="tactical-action-dock"
    >
      {confirmationDialog}
      {intentComposer?.active && (
        // Single Movement Authority: the composer is the sole movement-
        // composition surface, hosted in the primary-action zone. The dock
        // keeps facing/phase/utility (and the Evade posture) as orders.
        <MovementIntentComposer context={intentComposer} />
      )}
      {flightOrders}
      {attackComposer?.active && !onBoardShooter && (
        // Single Attack Authority (D9): the composer is the sole weapon-
        // attack declaration surface during the weapon-attack phase.
        <AttackIntentComposer context={attackComposer} />
      )}
      {instruction && (
        // While the movement composer is active its Lock-In hint carries the
        // guidance inline (re-audit VD-03/UXF-03); a gate refusal still shows.
        <p
          role="status"
          aria-live="polite"
          className={`flex min-w-[10rem] flex-1 basis-48 items-center gap-2 text-[13px] leading-5 ${
            plan.gateRefusal ? 'text-tactical-primary' : 'text-tactical-allied'
          }`}
          data-testid="tactical-action-dock-instruction"
          data-instruction-tone={plan.gateRefusal ? 'refusal' : 'info'}
        >
          <span
            aria-hidden="true"
            className={`h-1.5 w-1.5 shrink-0 rounded-full ${
              plan.gateRefusal ? 'bg-tactical-primary' : 'bg-tactical-allied'
            }`}
          />
          <span className="min-w-0">{instruction}</span>
        </p>
      )}
      {!hasAnyCommand && (
        <span className="sr-only" data-testid="tactical-action-dock-empty">
          No commands available in this phase.
        </span>
      )}
      {/* On a small screen the game master's tools stand above the composer,
          which fills the scrolling dock on its own. */}
      <div
        className={`ml-auto flex min-w-0 flex-wrap items-center justify-end gap-x-3 gap-y-2 ${
          shellMode === 'gm' ? 'max-lg:order-first max-lg:w-full' : ''
        }`}
      >
        <BattleOutlet into="actions">
          <CommandDeck
            plan={plan}
            spotTargetRefused={isSpotTargetRefused(effectiveCtx)}
            onDispatch={dispatchCommand}
          />
        </BattleOutlet>
        {commandPreview && <CommandPreviewPanel preview={commandPreview} />}
        {gmPreviewState && (
          <GmInterventionConfirmationPanel
            previewState={gmPreviewState}
            onApprove={gmIntervention?.approve ? approveGmPreview : undefined}
            onCancel={cancelGmPreview}
          >
            {gmPreviewState.request && session && (
              <GmValueEntry
                key={`${gmPreviewState.request.commandId}:${gmPreviewState.request.ctx.selectedUnitId}`}
                request={gmPreviewState.request}
                session={session}
                onChange={(correction) => {
                  const { commandLabel, request } = gmPreviewState;
                  if (!request || !gmPreviewService) return;
                  setGmPreviewState({
                    commandLabel,
                    request,
                    preview: gmPreviewService.preview({
                      ...request,
                      correction,
                    }),
                  });
                }}
              />
            )}
          </GmInterventionConfirmationPanel>
        )}
        {gmIntervention?.playerLog && (
          <GmInterventionPlayerLog records={gmIntervention.playerLog} />
        )}
        {trailingActions && (
          <div
            // Dissolved for the game master on a small screen, so that the way
            // back can stand first in the row above.
            className={`border-tactical-border flex items-center gap-1.5 border-l pl-3 ${
              shellMode === 'gm' ? 'max-lg:contents' : ''
            }`}
            data-testid="tactical-action-dock-trailing"
          >
            {trailingActions}
          </div>
        )}
      </div>
    </div>
  );
}
