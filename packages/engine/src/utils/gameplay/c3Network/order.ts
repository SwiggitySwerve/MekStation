/**
 * The C3 choice given in the battle. MegaMek 48fcb2f64a1b fixes links in the
 * lobby (LobbyActions.java:1129); here a side may change them on turn 1 until
 * one of its units has moved, and those of a reinforcement on the turn it
 * arrives. One that links by itself does so from the opening
 * (`automaticFormation`). The order is recorded as an event, so every
 * reader of the state sees the same networks.
 */
import {
  GameEventType,
  GamePhase,
  GameStatus,
  type IC3NetworkChosenPayload,
  type IGameSession,
  type IGameState,
  type IUnitArrivedPayload,
} from '@/types/gameplay';

import { createEventBase } from '../gameEvents/base';
import { appendEvent } from '../gameSessionEvents';
import { assignC3Network } from './assignment';
import { c3CompanyHead, getUnitNetwork } from './state';

/**
 * Whom the unit may still link with: anyone on turn 1 and on the turn it
 * arrives as a reinforcement, otherwise only a unit that has just arrived.
 * Undefined when it may choose nothing, as once its side has moved.
 */
function openPeers(
  { currentState, events }: IGameSession,
  unitId: string,
): ((peerId: string | null) => boolean) | undefined {
  const { status, turn, phase, units } = currentState;
  const side = units[unitId]?.side;
  if (
    side === undefined ||
    status !== GameStatus.Active ||
    (phase !== GamePhase.Initiative && phase !== GamePhase.Movement)
  )
    return undefined;
  const arrived = new Set<string>();
  for (const event of events) {
    if (event.turn !== turn || units[event.actorId ?? '']?.side !== side)
      continue;
    if (
      event.type === GameEventType.MovementDeclared ||
      event.type === GameEventType.MovementLocked
    )
      return undefined;
    if (event.type === GameEventType.UnitArrived)
      arrived.add((event.payload as IUnitArrivedPayload).unitId);
  }
  if (turn === 1 || arrived.has(unitId)) return () => true;
  return arrived.size > 0
    ? (peerId) => peerId !== null && arrived.has(peerId)
    : undefined;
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
  const mayLink = openPeers(session, unitId);
  if (!mayLink) return [];
  const { units, c3Network } = session.currentState;
  const offered = new Map<
    string,
    { peerId: string | null; members: readonly string[]; headId?: string }
  >();
  for (const peerId of [...Object.keys(units).sort(), null]) {
    if (!mayLink(peerId)) continue;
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
    !openPeers(session, unitId)?.(peerId) ||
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
