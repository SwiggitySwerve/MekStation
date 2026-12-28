/**
 * The player's orders in Match Details: eject the acting unit, claim a custom
 * result and concede. They become `IGameIntent`s for the server and are never
 * resolved here. The orders of the turn itself are on the battle screen.
 */

import React from 'react';

import type {
  IGameIntent,
  IGameSession,
} from '@/types/gameplay/GameSessionInterfaces';
import type { CommandAvailability } from '@/types/gameplay/TacticalCommandInterfaces';

import { concedeIntent } from '@/lib/multiplayer/gameIntentMap';
import {
  activeLocalOrderId,
  type ITurnOwnership,
} from '@/lib/multiplayer/turnOwnership';
import { GameSide } from '@/types/gameplay/GameSessionInterfaces';
import { getActivePhaseUnitId } from '@/utils/gameplay/gameSessionActivation';

import type { ICrewCommand } from './NetworkedGameSurface.unitControl';

import { EjectOrder } from './NetworkedEjectOrder';
import { buildActionControlContext } from './NetworkedGameSurface.actionContext';
import { ConcedeControl } from './NetworkedGameSurface.concede';

// =============================================================================
// Types
// =============================================================================

export interface INetworkedActionBarProps {
  /** The player's own pick, in a match where the turn names no unit. */
  readonly pickedUnitId?: string | null;
  /** The read-only mirror session driving the surface. */
  readonly session: IGameSession;
  /** The turn-ownership gate result — controls are enabled by `canAct`. */
  readonly ownership: ITurnOwnership;
  /** Whether the match is paused (disables every control while true). */
  readonly paused: boolean;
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
    'waitingFor' | 'concession' | 'hidesConcede' | 'offline'
  >;
  /** The custom objective's claim control, shown with Concede. */
  readonly resultClaim?: React.ReactNode;
  /** The side this bar orders, by name, for a player who holds several. */
  readonly sideName?: string | undefined;
  /** Forward an intent to the server. The bar never resolves locally. */
  readonly onSendIntent: (intent: IGameIntent) => void;
}

// =============================================================================
// Component
// =============================================================================

export function NetworkedActionBar({
  pickedUnitId,
  session,
  ownership,
  paused,
  commandGate,
  crew,
  resultClaim,
  sideName,
  onSendIntent,
}: INetworkedActionBarProps): React.ReactElement {
  const localSide = ownership.localSide ?? GameSide.Player;
  // `authorPeerId` for the intent is the local side owner — the server
  // matches it against the seat assignment. When the session carries an
  // explicit `sideOwners` map we use the precise peer id; otherwise the
  // side string is a stable stand-in the server still authorizes.
  const authorPeerId = session.sideOwners?.[localSide] ?? localSide;

  // Live only when the turn-ownership gate is open and nothing is paused.
  const enabled = ownership.canAct && !paused;
  // One construction point for both halves of the gate: what a control
  // renders as, and what it is allowed to send. Splitting them is how a
  // surface ends up with a disabled button and a live dispatch path.
  const controlContext = buildActionControlContext({
    session,
    enabled,
    paused,
    authorPeerId,
    unitId: pickedUnitId ?? getActivePhaseUnitId(session),
    onSendIntent,
    commandGate,
  });

  const concession = crew?.concession.kind;
  const offline = crew?.offline ?? controlContext.refused;
  const canConcede = !paused && !offline;
  const showLoss = session.currentState.customVictory && canConcede;
  // A teammate's active unit is theirs to eject, not this player's.
  const ownActorId = crew?.waitingFor
    ? null
    : pickedUnitId !== undefined
      ? pickedUnitId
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

  // The shared board keeps the description mounted after this panel closes.
  return (
    <div className="flex flex-wrap items-center gap-2">
      {ownActorId && <EjectOrder context={controlContext} id={ownActorId} />}
      {concede}
    </div>
  );
}
