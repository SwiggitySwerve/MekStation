import React from 'react';

import type { InteractivePhase } from '@/stores/useGameplayStore';
import type {
  GameSide,
  ITacticalCommandContext,
  IUnitGameState,
  TacticalActionHandler,
} from '@/types/gameplay';
import type {
  IGameplaySessionIntents,
  IGameplaySessionPort,
} from '@/types/gameplay/GameplaySessionPort';
import type { CommandAvailability } from '@/types/gameplay/TacticalCommandInterfaces';
import type { ShellMode } from '@/types/gameplay/TacticalShellInterfaces';

import { useGameplaySelector } from '@/stores/useGameplayStore';

import { ActionBar } from './ActionBar';
import {
  AttackIntentComposer,
  type IAttackComposerContext,
} from './AttackIntentComposer';
import { BattleOutlet, useBattleSurface } from './compactBattle/BattleSurface';
import { GmToolsLink } from './compactBattle/GmToolsLink';
import { FlightOrders } from './FlightOrders/FlightOrders';
import { unitToFly, unitToMove } from './FlightOrders/flightOrders.model';
import { TakeOffOrder } from './FlightOrders/TakeOffOrder';
import { WithdrawalTrailingActions } from './GameplayLayout.sections';
import {
  MovementIntentComposer,
  type IMovementComposerContext,
} from './MovementIntentComposer';
import { ServerSystemOrders } from './serverBattle/ServerSystemOrders';
import {
  TacticalActionDock,
  type ICommandPreviewInputs,
  type IGmTacticalInterventionSurface,
} from './TacticalActionDock';
import { describeDockInstruction } from './TacticalActionDock/TacticalActionDock.model';

// Interactive sessions host Concede and Withdraw as trailing controls wired
// to the session (WithdrawalTrailingActions). The registry copies would
// duplicate them, and the store has no handler for the registry Withdraw.
const INTERACTIVE_SESSION_SUPPRESSED_COMMANDS = [
  'utility.concede',
  'utility.withdraw',
] as const;

export function GameplayActionDockSlot({
  serverBattle,
  actionContext,
  shellMode,
  gmIntervention,
  onAction,
  commandPreviewInputs,
  composerDockContext,
  attackComposerContext,
  interactivePhase,
  isPlayerTurn,
  interactiveSession,
  sessionId,
  playerSide,
  selectedUnit,
  commandGate,
  hasPhaseAdvanceControl = false,
  phaseAdvanceLabel,
  pendingUnitCount,
}: {
  readonly serverBattle?: import('./GameplayLayout.types').IServerBattleControls;
  readonly actionContext: ITacticalCommandContext;
  readonly shellMode: ShellMode;
  readonly gmIntervention: IGmTacticalInterventionSurface | undefined;
  readonly onAction: TacticalActionHandler;
  readonly commandPreviewInputs: ICommandPreviewInputs;
  readonly composerDockContext: IMovementComposerContext | undefined;
  readonly attackComposerContext: IAttackComposerContext | undefined;
  readonly interactivePhase: InteractivePhase | undefined;
  readonly isPlayerTurn: boolean;
  readonly interactiveSession:
    | (IGameplaySessionPort & IGameplaySessionIntents)
    | undefined;
  readonly sessionId: string;
  readonly playerSide: GameSide;
  readonly selectedUnit: IUnitGameState | null | undefined;
  readonly commandGate?: CommandAvailability;
  /**
   * True when the top rail renders the phase advance control. The dock then
   * leaves out its own Begin Round / Continue / End Phase / Next Turn copy.
   */
  readonly hasPhaseAdvanceControl?: boolean;
  readonly phaseAdvanceLabel?: string;
  /**
   * Units the phase queue still waits on (`unresolvedUnits.length`). Omitted
   * when the queue describes another phase than the board.
   */
  readonly pendingUnitCount?: number;
}): React.ReactElement {
  const surface = useBattleSurface();
  // An aircraft in flight takes flight orders where the composer stands.
  const board = serverBattle?.source ?? interactiveSession;
  const flier =
    board && isPlayerTurn && !(surface && shellMode === 'gm')
      ? unitToFly(board.getSession(), selectedUnit?.id, playerSide)
      : null;
  const commitFlight = useGameplaySelector((state) => state.commitFlight);
  const mover =
    board && isPlayerTurn && !flier && !(surface && shellMode === 'gm')
      ? unitToMove(board.getSession(), selectedUnit?.id, playerSide)
      : null;
  const takeOffOrder = board && mover && (
    <TakeOffOrder
      key={mover.id}
      session={board.getSession()}
      grid={board.getGrid()}
      unitId={mover.id}
      disabled={commandGate?.available === false}
      onCommit={(orders) => commitFlight(mover.id, orders)}
    />
  );
  const flightOrders =
    board && flier ? (
      <FlightOrders
        key={flier.id}
        session={board.getSession()}
        grid={board.getGrid()}
        unitId={flier.id}
        disabled={commandGate?.available === false}
      />
    ) : null;
  // The server modes submit through the same composers. Local engine
  // shortcuts and session-mutating utility commands stay out of this dock.
  if (serverBattle)
    return (
      <div
        data-testid="tactical-action-dock"
        role="toolbar"
        aria-label="Tactical action dock"
      >
        {composerDockContext?.active && (
          <MovementIntentComposer context={composerDockContext} />
        )}
        {flightOrders}
        {takeOffOrder}
        {attackComposerContext?.active && !surface?.shooting && (
          <AttackIntentComposer context={attackComposerContext} />
        )}
        <ServerSystemOrders
          session={serverBattle.source.getSession()}
          unitId={selectedUnit?.side === playerSide ? selectedUnit.id : null}
          ctx={actionContext}
          commandGate={commandGate}
          onAction={onAction}
        />
      </div>
    );
  const trailing = interactiveSession ? (
    <WithdrawalTrailingActions
      interactiveSession={interactiveSession}
      sessionId={sessionId}
      playerSide={playerSide}
      selectedUnit={selectedUnit}
      isPlayerTurn={isPlayerTurn}
    />
  ) : undefined;
  // Orders go to the unit whose turn it is; a correction to any selected one.
  const ctx =
    shellMode === 'gm' && selectedUnit
      ? { ...actionContext, selectedUnitId: selectedUnit.id }
      : actionContext;
  return (
    <>
      {takeOffOrder}
      <TacticalActionDock
        ctx={ctx}
        shellMode={shellMode}
        gmIntervention={gmIntervention}
        onAction={onAction}
        commandGate={commandGate}
        previewInputs={commandPreviewInputs}
        intentComposer={composerDockContext}
        attackComposer={attackComposerContext}
        flightOrders={flightOrders}
        suppressCommandIds={
          interactiveSession
            ? INTERACTIVE_SESSION_SUPPRESSED_COMMANDS
            : undefined
        }
        hidePhaseAdvance={hasPhaseAdvanceControl}
        infoText={describeDockInstruction({
          phase: actionContext.phase,
          interactivePhase,
          canAct: actionContext.canAct,
          activeUnitId: actionContext.activeUnitId,
          targetUnitId: actionContext.targetUnitId,
          shellMode,
          pendingUnitCount,
          phaseAdvanceLabel,
        })}
        trailingActions={
          surface ? undefined : shellMode === 'gm' ? (
            <>
              <div className="shrink-0 whitespace-nowrap max-lg:order-first max-lg:w-full">
                <GmToolsLink />
              </div>
              {trailing}
            </>
          ) : (
            trailing
          )
        }
      />
      {surface && shellMode === 'gm' && <GmToolsLink />}
      {surface && <BattleOutlet into="menu">{trailing}</BattleOutlet>}
      <div className="hidden" data-testid="legacy-action-bar-mount">
        <ActionBar
          phase={actionContext.phase}
          canUndo={false}
          canAct={isPlayerTurn && commandGate?.available !== false}
          enterOwnedByRail={hasPhaseAdvanceControl}
          onAction={onAction}
        />
      </div>
    </>
  );
}
