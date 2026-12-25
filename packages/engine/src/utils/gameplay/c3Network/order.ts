/**
 * The C3 choice given in the battle. MegaMek 48fcb2f64a1b fixes links in the
 * lobby (LobbyActions.java:1129); here a side may change them on turn 1 until
 * one of its units has moved. The order is recorded as an event, so every
 * reader of the state sees the same networks.
 */
import {
  GameEventType,
  GamePhase,
  GameStatus,
  type IC3NetworkChosenPayload,
  type IGameSession,
  type IGameState,
} from '@/types/gameplay';

import { createEventBase } from '../gameEvents/base';
import { appendEvent } from '../gameSessionEvents';
import { assignC3Network } from './assignment';
import { c3CompanyHead, getUnitNetwork } from './state';

/** Whether the unit's side may still choose its links. */
export function mayChooseC3Network(
  session: IGameSession,
  unitId: string,
): boolean {
  const { status, turn, phase, units } = session.currentState;
  const side = units[unitId]?.side;
  return (
    side !== undefined &&
    status === GameStatus.Active &&
    turn === 1 &&
    (phase === GamePhase.Initiative || phase === GamePhase.Movement) &&
    !session.events.some(
      (event) =>
        (event.type === GameEventType.MovementDeclared ||
          event.type === GameEventType.MovementLocked) &&
        units[event.actorId ?? '']?.side === side,
    )
  );
}

/**
 * The links the unit may choose now, one for each network it could end up in.
 * `peerId` null leaves the current network; `members` are the other units, and
 * `headId` the unit heading it if it is a company.
 */
export function c3NetworkChoices(
  session: IGameSession,
  unitId: string,
): readonly {
  readonly peerId: string | null;
  readonly members: readonly string[];
  readonly headId?: string;
}[] {
  if (!mayChooseC3Network(session, unitId)) return [];
  const { units, c3Network } = session.currentState;
  const offered = new Map<
    string,
    { peerId: string | null; members: readonly string[]; headId?: string }
  >();
  for (const peerId of [...Object.keys(units).sort(), null]) {
    const result = assignC3Network(units, c3Network, unitId, peerId);
    if ('refusal' in result) continue;
    const network = getUnitNetwork(result.state, unitId);
    const members = (network?.members ?? []).flatMap((member) =>
      member.entityId === unitId ? [] : [member.entityId],
    );
    // Who links under whom tells apart two places in one company.
    const links = network?.members.map((m) => `${m.entityId}<${m.masterId}`);
    offered.set(String(links?.sort()), {
      peerId,
      members,
      headId: network ? c3CompanyHead(network) : undefined,
    });
  }
  return Array.from(offered.values());
}

/** The session with the choice recorded, or unchanged if it is refused. */
export function chooseC3Network(
  session: IGameSession,
  unitId: string,
  peerId: string | null,
): IGameSession {
  const { units, c3Network, turn, phase } = session.currentState;
  if (
    !mayChooseC3Network(session, unitId) ||
    'refusal' in assignC3Network(units, c3Network, unitId, peerId)
  )
    return session;
  return appendEvent(session, {
    ...createEventBase(
      session.id,
      session.events.length,
      GameEventType.C3NetworkChosen,
      turn,
      phase,
      unitId,
    ),
    payload: { unitId, peerId },
  });
}

/** The state after a recorded choice. */
export function applyC3NetworkChosen(
  state: IGameState,
  { unitId, peerId }: IC3NetworkChosenPayload,
): IGameState {
  const result = assignC3Network(state.units, state.c3Network, unitId, peerId);
  return 'refusal' in result ? state : { ...state, c3Network: result.state };
}
