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

import React, { useId } from 'react';

import type { IUnitToken } from '@/types/gameplay';
import type { IGameSession } from '@/types/gameplay/GameSessionInterfaces';
import type { CommandAvailability } from '@/types/gameplay/TacticalCommandInterfaces';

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
import { WaitingForOpponentIndicator } from './NetworkedGameSurface.overlays';
import { MenuOutlet } from './NetworkedMenuOutlet';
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
    'waitingFor' | 'concedeRefusal' | 'hidesConcede'
  >;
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
    recoveryAction,
  });

  const concedeRefusal = crew?.concedeRefusal;
  const concedeReasonId = useId();
  // A teammate's active unit is theirs to eject, not this player's.
  const ownActorId = crew?.waitingFor
    ? null
    : activeLocalOrderId(session, ownership.localSide);
  const concede = crew?.hidesConcede ? null : (
    <>
      <ConcedeControl
        enabled={!paused && !controlContext.refused && !concedeRefusal}
        describedBy={
          concedeRefusal ? concedeReasonId : controlContext.describedBy
        }
        authorityKey={session.id + ':' + localSide}
        onConcede={() =>
          controlContext.onSendIntent(
            concedeIntent(authorPeerId, { side: localSide }),
          )
        }
      />
      {concedeRefusal && (
        <p
          id={concedeReasonId}
          className="text-text-theme-secondary basis-full text-sm"
        >
          {concedeRefusal}
        </p>
      )}
    </>
  );

  if (detailsOnly) {
    // The shared board keeps the description mounted after this panel closes.
    return (
      <div className="flex flex-wrap items-center gap-2">
        {ownActorId && <EjectOrder context={controlContext} id={ownActorId} />}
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
        Stand up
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

// =============================================================================
// Concede control
// =============================================================================

interface IConcedeControlProps {
  readonly enabled: boolean;
  readonly describedBy?: string | undefined;
  /** Session and seat the forfeit is sent for; a change closes the dialog. */
  readonly authorityKey: string;
  readonly onConcede: () => void;
}

/**
 * The concede control is mounted in every phase regardless of turn
 * ownership, except for a mission player who is not the host. It is gated
 * by `paused` (D6) so a concede cannot race a reconnect, and by the
 * lifecycle gate (19.2): a forfeit is an engine-mutating command like
 * any other, and the server refuses it while history is rebuilding.
 * Leaving it live would offer the player the one irreversible action on
 * a board the client already knows is not the server's. The tap only
 * opens a confirmation; the forfeit is sent once, from its confirm button.
 */
function ConcedeControl({
  enabled,
  describedBy,
  authorityKey,
  onConcede,
}: IConcedeControlProps): React.ReactElement {
  return (
    <ConfirmedOrder
      testId="concede-button"
      label="Concede"
      enabled={enabled}
      describedBy={describedBy}
      authorityKey={authorityKey}
      title="Concede match?"
      body="Your forces withdraw and the battle ends as a loss for every unit on your side. This cannot be undone."
      confirmLabel="Concede match"
      triggerClassName={
        enabled
          ? 'min-h-11 rounded border border-rose-700 px-3 py-1.5 text-sm font-medium text-rose-300 hover:bg-rose-900/30'
          : 'border-border-theme text-text-theme-muted min-h-11 cursor-not-allowed rounded border px-3 py-1.5 text-sm font-medium'
      }
      onConfirm={onConcede}
    />
  );
}
