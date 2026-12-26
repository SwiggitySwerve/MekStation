/**
 * NetworkedGameSurface action bar — the intent-producing controls.
 *
 * Per `complete-multiplayer-game-surface` D3 / D4: a player's tactical
 * action is collected here as an `IGameIntent` and handed to the parent
 * surface's `sendGameIntent` forwarder — the controls NEVER resolve an
 * action locally. The whole bar is disabled (and replaced by the
 * passive "waiting for opponent" indicator) when the turn-ownership
 * gate is closed (D4).
 *
 * The bar is deliberately a controlled component: the parent owns the
 * map selection (`selectedUnitId` / `selectedHex` / `targetUnitId`) and
 * passes it down, so the single-source-of-truth for selection stays in
 * the surface and the bar stays a thin, testable presentational unit.
 */

import React from 'react';

import type { IUnitToken } from '@/types/gameplay';
import type { IGameSession } from '@/types/gameplay/GameSessionInterfaces';
import type { CommandAvailability } from '@/types/gameplay/TacticalCommandInterfaces';

import { buttonClasses } from '@/components/ui/Button';
import {
  ALL_AVAILABLE_WEAPONS,
  concedeIntent,
  declareAttackIntent,
  declareMovementIntent,
  declarePhysicalIntent,
  ejectIntent,
  endPhaseIntent,
  standIntent,
  type IDeclareMovementPayload,
} from '@/lib/multiplayer/gameIntentMap';
import {
  activeLocalOrderId,
  type ITurnOwnership,
} from '@/lib/multiplayer/turnOwnership';
import { GamePhase, GameSide } from '@/types/gameplay/GameSessionInterfaces';
import { MovementType } from '@/types/gameplay/HexGridInterfaces';
import { isInFlight } from '@/utils/gameplay/aerospace/flightStatus';
import { hasEjectionSystem } from '@/utils/gameplay/ejection';
import { getActivePhaseUnitId } from '@/utils/gameplay/gameSessionActivation';

import type { ICrewCommand } from './NetworkedGameSurface.unitControl';

import { ConfirmedOrder } from './NetworkedConfirmedOrder';
import {
  buildActionControlContext,
  NETWORKED_ACTION_REFUSAL_ID,
  type IActionControlContext,
} from './NetworkedGameSurface.actionContext';
import { BranchRecoveryInstruction } from './NetworkedGameSurface.branchRecovery';
import { ConcedeControl } from './NetworkedGameSurface.concede';
import { WaitingForOpponentIndicator } from './NetworkedGameSurface.overlays';
import { MenuOutlet } from './NetworkedMenuOutlet';
import { MoveOrder } from './NetworkedMoveOrder';
import {
  EjectOrder,
  NetworkedTurnOrders,
  type IMoveDraftControl,
} from './NetworkedTurnOrders';
import { UnitSystemOrders } from './NetworkedUnitSystemOrders';

// =============================================================================
// Types
// =============================================================================

export interface INetworkedActionBarProps {
  readonly detailsOnly?: boolean;
  /** The read-only mirror session driving the surface. */
  readonly session: IGameSession;
  /** The turn-ownership gate result — controls are enabled by `canAct`. */
  readonly ownership: ITurnOwnership;
  /** Unit the player has selected on the map (one of their own units). */
  readonly selectedUnitId: string | null;
  /** Hex the player has selected as a movement destination. */
  readonly selectedHex: { readonly q: number; readonly r: number } | null;
  /** Enemy unit the player has selected as an attack target. */
  readonly targetUnitId: string | null;
  /** Whether the match is paused (disables every control while true). */
  readonly paused: boolean;
  readonly tokens?: readonly IUnitToken[];
  readonly onTargetChange?: (unitId: string | null) => void;
  /** Controlled movement mode and facing, so the surface can forecast them. */
  readonly moveDraft?: IMoveDraftControl;
  /**
   * The tactical lifecycle's answer to "may this client command at all"
   * (umbrella 19.2). Refused in the postures where the client knows its
   * board is not the server's - rebuild, rewound branch, blocked
   * stream, and the three convergence states. Absent means ungated.
   */
  readonly commandGate?: CommandAvailability;
  /** What a teammate's units mean for this player's orders. */
  readonly crew?: Pick<
    ICrewCommand,
    'commandedBy' | 'waitingFor' | 'concession' | 'hidesConcede' | 'offline'
  >;
  /** The custom objective's claim control, shown with Concede. */
  readonly resultClaim?: React.ReactNode;
  /** The side this bar orders, by name, for a player who holds several. */
  readonly sideName?: string | undefined;
  /**
   * Server recoveryAction from a branch refusal, rendered verbatim.
   * Absent or empty means the bar names no recovery of its own.
   */
  readonly recoveryAction?: string | null;
  /**
   * The edge-to-edge match's menu element. Absent keeps every order in
   * the bar. Present (null while it mounts) makes the bar immersive:
   * Concede and the sequenced Eject render once, in this menu, and the
   * acting controls stay in the bar.
   */
  readonly menuHost?: HTMLElement | null;
  /** Forward an intent to the server. The bar never resolves locally. */
  readonly onSendIntent: (
    intent: ReturnType<typeof declareMovementIntent>,
  ) => void;
}

// =============================================================================
// Helpers
// =============================================================================

/** Stable button styling for an enabled / disabled intent control. */
function controlClass(enabled: boolean): string {
  return enabled
    ? 'min-h-11 rounded bg-emerald-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-emerald-500'
    : 'min-h-11 rounded bg-surface-raised px-3 py-1.5 text-sm font-medium text-text-theme-secondary cursor-not-allowed';
}

// =============================================================================
// Component
// =============================================================================

/**
 * Renders the per-phase intent controls. The visible control set is
 * driven by the mirror's current phase; every control is gated by
 * `ownership.canAct` (D4) and by `paused` (D6).
 */
export function NetworkedActionBar({
  detailsOnly,
  session,
  ownership,
  selectedUnitId,
  selectedHex,
  targetUnitId,
  paused,
  tokens = [],
  onTargetChange,
  moveDraft,
  commandGate,
  crew,
  resultClaim,
  sideName,
  recoveryAction = null,
  menuHost,
  onSendIntent,
}: INetworkedActionBarProps): React.ReactElement {
  const immersive = menuHost !== undefined;
  const phase = session.currentState.phase;
  const localSide = ownership.localSide ?? GameSide.Player;
  // `authorPeerId` for the intent is the local side owner — the server
  // matches it against the seat assignment. When the session carries an
  // explicit `sideOwners` map we use the precise peer id; otherwise the
  // side string is a stable stand-in the server still authorizes.
  const authorPeerId = session.sideOwners?.[localSide] ?? localSide;

  // Controls are live only when the turn-ownership gate is open and the
  // match is not paused. Server-owned phases (Initiative / Heat / End)
  // have no active side, but a seated participant must still be able to
  // advance them or a launched match can stall before the first turn.
  const enabled = ownership.canAct && !paused;
  const canAdvanceServerPhase =
    ownership.localSide !== null && ownership.activeSide === null;
  const canAdvancePhase =
    !paused && (ownership.canAct || canAdvanceServerPhase);
  // One construction point for both halves of the gate: what a control
  // renders as, and what it is allowed to send. Splitting them is how a
  // surface ends up with a disabled button and a live dispatch path.
  const controlContext = buildActionControlContext({
    session,
    enabled,
    canAdvancePhase,
    paused,
    authorPeerId,
    selectedUnitId: session.currentState.sequencedTurns
      ? getActivePhaseUnitId(session)
      : selectedUnitId,
    selectedHex,
    targetUnitId,
    onSendIntent,
    commandGate,
    commandedBy: crew?.commandedBy,
    recoveryAction,
  });

  const concession = crew?.concession.kind;
  const offline = crew?.offline ?? controlContext.refused;
  const canConcede = !paused && !offline;
  const showLoss =
    detailsOnly && session.currentState.customVictory && canConcede;
  // A teammate's active unit is theirs to eject, not this player's.
  const ownActorId = crew?.waitingFor
    ? null
    : activeLocalOrderId(session, ownership.localSide);
  const concede = crew?.hidesConcede ? null : (
    <>
      {resultClaim}
      {/* An open proposal is answered in its notice over the board. */}
      {concession !== 'open' && (
        <ConcedeControl
          enabled={canConcede}
          explanation={
            showLoss
              ? concession === 'propose'
                ? 'Only your side sees this proposal. All teammates here and fighting must agree.'
                : `${sideName ?? 'Your side'} loses if you confirm.`
              : undefined
          }
          describedBy={
            paused || offline ? controlContext.describedBy : undefined
          }
          authorityKey={session.id + ':' + localSide}
          sideName={sideName}
          step={concession === 'propose' ? 'propose' : undefined}
          onConcede={() =>
            onSendIntent(
              concedeIntent(authorPeerId, {
                side: localSide,
                ...(concession === 'propose' && { proposalOnly: true }),
              }),
            )
          }
        />
      )}
    </>
  );

  if (detailsOnly) {
    // The shared board keeps the description mounted after this panel closes.
    return (
      <div className="flex flex-wrap items-center gap-2">
        {ownActorId && (
          <EjectOrder
            context={controlContext}
            id={ownActorId}
            triggerClassName={buttonClasses('danger')}
          />
        )}
        {concede}
        <BranchRecoveryInstruction
          recoveryAction={controlContext.recoveryAction}
        />
      </div>
    );
  }

  // When the gate is closed and the match is live, show the passive
  // indicator instead of dead controls (D4).
  if (
    !ownership.canAct &&
    ownership.waitingForOpponent &&
    ownership.activeSide !== null
  ) {
    return (
      <div
        data-testid="networked-action-bar"
        className="flex items-center gap-3"
      >
        <WaitingForOpponentIndicator />
        <MenuOutlet host={menuHost}>{concede}</MenuOutlet>
        <GateRefusalDescription context={controlContext} />
        <BranchRecoveryInstruction
          recoveryAction={controlContext.recoveryAction}
        />
      </div>
    );
  }

  // Immersive: the bar keeps the acting controls and the menu owns the
  // irreversible orders, each rendered exactly once.
  const ejectId = immersive ? ownActorId : null;

  return (
    <div
      data-testid="networked-action-bar"
      className="flex flex-wrap items-center gap-2"
    >
      {session.currentState.sequencedTurns ? (
        <NetworkedTurnOrders
          context={controlContext}
          viewer={ownership.localSide}
          tokens={tokens}
          onTargetChange={onTargetChange}
          moveDraft={moveDraft}
          immersive={immersive}
        />
      ) : (
        <>
          {phase === GamePhase.Movement && (
            <MovementPhaseControls context={controlContext} />
          )}

          {phase === GamePhase.WeaponAttack && (
            <WeaponAttackPhaseControls context={controlContext} />
          )}

          {phase === GamePhase.PhysicalAttack && (
            <PhysicalAttackPhaseControls context={controlContext} />
          )}

          {controlContext.selectedUnitId && (
            <UnitSystemOrders
              context={controlContext}
              id={controlContext.selectedUnitId}
            />
          )}

          <CommonPhaseControls context={controlContext} />
        </>
      )}

      <MenuOutlet host={menuHost}>
        {ejectId && <EjectOrder context={controlContext} id={ejectId} />}
        {concede}
      </MenuOutlet>

      <GateRefusalDescription context={controlContext} />
      <BranchRecoveryInstruction
        recoveryAction={controlContext.recoveryAction}
      />
    </div>
  );
}

/**
 * The refusal reason, in the DOM exactly when a control points at it.
 *
 * One element for the whole bar rather than one per control: every
 * gated control is refused for the SAME reason by construction (the
 * gate answers per surface, not per command), and a single node is what
 * makes `aria-describedby` resolvable instead of dangling - the mistake
 * finding #42 caught on the single-player dock.
 */
function GateRefusalDescription({
  context,
}: {
  readonly context: IActionControlContext;
}): React.ReactElement | null {
  if (context.refusalReason === null) return null;
  return (
    <span
      id={NETWORKED_ACTION_REFUSAL_ID}
      className="text-text-theme-secondary text-sm"
    >
      {context.refusalReason}
    </span>
  );
}

function MovementPhaseControls({
  context,
}: {
  readonly context: IActionControlContext;
}): React.ReactElement {
  const { enabled, selectedUnitId, selectedHex } = context;
  const unit = context.session.currentState.units[selectedUnitId ?? ''];
  if (isInFlight(unit)) return <MoveOrder id={unit!.id} context={context} />;
  return (
    <>
      <button
        type="button"
        data-testid="declare-movement-button"
        aria-describedby={context.describedBy}
        className={controlClass(
          enabled && selectedUnitId !== null && selectedHex !== null,
        )}
        disabled={!enabled || !selectedUnitId || !selectedHex}
        onClick={() => sendMovementIntent(context)}
      >
        Declare movement
      </button>
      <button
        type="button"
        data-testid="stand-button"
        aria-describedby={context.describedBy}
        className={controlClass(enabled && selectedUnitId !== null)}
        disabled={!enabled || !selectedUnitId}
        onClick={() => sendStandIntent(context)}
      >
        Stand Up
      </button>
    </>
  );
}

function WeaponAttackPhaseControls({
  context,
}: {
  readonly context: IActionControlContext;
}): React.ReactElement {
  const canDeclare =
    context.enabled &&
    context.selectedUnitId !== null &&
    context.targetUnitId !== null;
  return (
    <button
      type="button"
      data-testid="declare-attack-button"
      aria-describedby={context.describedBy}
      className={controlClass(canDeclare)}
      disabled={!canDeclare}
      onClick={() => sendWeaponAttackIntent(context)}
    >
      Declare attack
    </button>
  );
}

function PhysicalAttackPhaseControls({
  context,
}: {
  readonly context: IActionControlContext;
}): React.ReactElement {
  const canDeclare =
    context.enabled &&
    context.selectedUnitId !== null &&
    context.targetUnitId !== null;
  return (
    <button
      type="button"
      data-testid="declare-physical-button"
      aria-describedby={context.describedBy}
      className={controlClass(canDeclare)}
      disabled={!canDeclare}
      onClick={() => sendPhysicalAttackIntent(context)}
    >
      Declare physical
    </button>
  );
}

function CommonPhaseControls({
  context,
}: {
  readonly context: IActionControlContext;
}): React.ReactElement {
  const canEject =
    context.selectedUnitId === null ||
    hasEjectionSystem(
      context.session.currentState.units[context.selectedUnitId],
    );
  return (
    <>
      <button
        type="button"
        data-testid="advance-phase-button"
        aria-describedby={context.describedBy}
        className={controlClass(context.canAdvancePhase)}
        disabled={!context.canAdvancePhase}
        onClick={() =>
          context.onSendIntent(endPhaseIntent(context.authorPeerId))
        }
      >
        End phase
      </button>

      {canEject && (
        <ConfirmedOrder
          testId="eject-button"
          label="Eject"
          enabled={context.enabled && context.selectedUnitId !== null}
          describedBy={context.describedBy}
          authorityKey={context.session.id + ':' + context.selectedUnitId}
          title="Eject the selected unit?"
          body="The pilot abandons this unit for the rest of the battle. This cannot be undone."
          confirmLabel="Eject pilot"
          triggerClassName={controlClass(
            context.enabled && context.selectedUnitId !== null,
          )}
          onConfirm={() => sendEjectIntent(context)}
        />
      )}
    </>
  );
}

function sendMovementIntent(context: IActionControlContext): void {
  if (!context.selectedUnitId || !context.selectedHex) return;
  const payload: IDeclareMovementPayload = {
    unitId: context.selectedUnitId,
    to: context.selectedHex,
    facing:
      context.session.currentState.units[context.selectedUnitId]?.facing ?? 0,
    movementType: MovementType.Walk,
  };
  context.onSendIntent(declareMovementIntent(context.authorPeerId, payload));
}

function sendStandIntent(context: IActionControlContext): void {
  if (!context.selectedUnitId) return;
  context.onSendIntent(
    standIntent(context.authorPeerId, { unitId: context.selectedUnitId }),
  );
}

function sendWeaponAttackIntent(context: IActionControlContext): void {
  if (!context.selectedUnitId || !context.targetUnitId) return;
  context.onSendIntent(
    declareAttackIntent(context.authorPeerId, {
      attackerId: context.selectedUnitId,
      targetId: context.targetUnitId,
      // Wave-3 M1: fire every weapon the engine recognizes for
      // the unit; the server resolves per-weapon hit/miss.
      weaponIds: [ALL_AVAILABLE_WEAPONS],
    }),
  );
}

function sendPhysicalAttackIntent(context: IActionControlContext): void {
  if (!context.selectedUnitId || !context.targetUnitId) return;
  context.onSendIntent(
    declarePhysicalIntent(context.authorPeerId, {
      attackerId: context.selectedUnitId,
      targetId: context.targetUnitId,
      attackType: 'punch',
    }),
  );
}

function sendEjectIntent(context: IActionControlContext): void {
  if (!context.selectedUnitId) return;
  context.onSendIntent(
    ejectIntent(context.authorPeerId, { unitId: context.selectedUnitId }),
  );
}
