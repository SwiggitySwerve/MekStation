/**
 * A hosted Move intent carries only a destination; the server routes the
 * path. In a real version-4 (alternating) host, a Mek may pass through a
 * friendly unit's hex but may not finish its move there.
 *
 * Pinned MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587`
 * (`Compute.java:567-761`, `stackingViolation` / `isEnemyIn`), as cited by
 * `packages/engine/src/utils/gameplay/movement/stacking.ts`.
 *
 * @spec openspec/specs/movement-system/spec.md
 * @spec openspec/specs/multiplayer-server/spec.md
 */
import type { IHexCoordinate } from '@/types/gameplay';
import type { IIntent, IServerMessage } from '@/types/multiplayer/Protocol';

import { createMinimalGrid } from '@/engine/GameEngine.helpers';
import { SeededRandom } from '@/simulation/core/SeededRandom';
import {
  Facing,
  GameEventType,
  GamePhase,
  GameSide,
  type IGameEvent,
  type IMovementDeclaredPayload,
} from '@/types/gameplay';
import { nowIso } from '@/types/multiplayer/Protocol';
import { getActivePhaseUnitId } from '@/utils/gameplay/gameSessionActivation';
import {
  hexDistance,
  hexNeighbor,
  hexNeighbors,
} from '@/utils/gameplay/hexMath';
import { pendingInitiativeWinner } from '@/utils/gameplay/turnSequence';

import { InMemoryMatchStore } from '../InMemoryMatchStore';
import { ServerMatchHost } from '../ServerMatchHost';
import {
  isolationAdaptedUnit,
  isolationGameUnit,
  isolationMatchMeta,
} from './matchIsolationFixtures';

const MATCH_ID = 'friendly-transit';
const MOVER = 'unit-mover';
const FRIEND = 'unit-friend';
const FOE = 'unit-foe';

const sameHex = (a: IHexCoordinate, b: IHexCoordinate) =>
  a.q === b.q && a.r === b.r;

async function makeHost(): Promise<ServerMatchHost> {
  const store = new InMemoryMatchStore({ quiet: true });
  await store.createMatch(isolationMatchMeta(MATCH_ID));
  const host = ServerMatchHost.create(MATCH_ID, store, {
    mapRadius: 6,
    turnLimit: 5,
    random: new SeededRandom(9),
    grid: createMinimalGrid(6),
    playerUnits: [
      isolationAdaptedUnit(MOVER, GameSide.Player, { q: 0, r: 0 }),
      isolationAdaptedUnit(FRIEND, GameSide.Player, { q: 0, r: 0 }),
    ],
    opponentUnits: [
      isolationAdaptedUnit(FOE, GameSide.Opponent, { q: 0, r: 0 }),
    ],
    gameUnits: [
      isolationGameUnit(MOVER, GameSide.Player),
      isolationGameUnit(FRIEND, GameSide.Player),
      isolationGameUnit(FOE, GameSide.Opponent),
    ],
    diceSeed: 9,
    sequencedTurns: true,
  });
  await Promise.resolve();
  await Promise.resolve();
  return host;
}

async function intent(
  host: ServerMatchHost,
  playerId: string,
  intentId: string,
  action: IIntent['intent'],
): Promise<readonly IServerMessage[]> {
  return host.handleIntent(
    {
      kind: 'Intent',
      matchId: MATCH_ID,
      ts: nowIso(),
      playerId,
      intentId,
      intent: action,
    },
    `connection-${playerId}`,
    playerId,
  );
}

const errors = (messages: readonly IServerMessage[]) =>
  messages.filter((message) => message.kind === 'Error');

/**
 * Roll initiative, give the player side first move, stop at the mover,
 * and return the deployed line: mover, friend, and the hex beyond it.
 */
async function driveToMoverActivation(host: ServerMatchHost): Promise<{
  readonly origin: IHexCoordinate;
  readonly friendAt: IHexCoordinate;
  readonly beyond: IHexCoordinate;
  readonly heading: Facing;
}> {
  for (let step = 0; step < 6; step += 1) {
    const live = host.getSessionForTests();
    if (live.currentState.phase === GamePhase.Movement) break;
    const winner = pendingInitiativeWinner(live);
    const messages = await intent(
      host,
      winner === GameSide.Opponent ? 'pB' : 'pA',
      `open-${step}`,
      winner === null
        ? { kind: 'AdvancePhase' }
        : { kind: 'AdvancePhase', firstMover: GameSide.Player },
    );
    expect(errors(messages)).toEqual([]);
  }
  const live = host.getSessionForTests();
  expect(live.currentState.sequencedTurns).toBe(true);
  expect(live.currentState.phase).toBe(GamePhase.Movement);
  expect(getActivePhaseUnitId(live)).toBe(MOVER);

  const origin = live.currentState.units[MOVER]!.position;
  const friendAt = live.currentState.units[FRIEND]!.position;
  const heading = hexNeighbors(origin).findIndex((hex) =>
    sameHex(hex, friendAt),
  ) as Facing;
  // Deployment places the friend adjacent to the mover.
  expect(heading).toBeGreaterThanOrEqual(0);
  const beyond = hexNeighbor(friendAt, heading);
  expect(hexDistance(origin, beyond)).toBe(2);
  // The friend's hex is the only hex on any shortest route to `beyond`,
  // and the mover's walk MP cannot afford a detour.
  const shared = hexNeighbors(origin).filter((hex) =>
    hexNeighbors(beyond).some((other) => sameHex(hex, other)),
  );
  expect(shared).toEqual([friendAt]);
  return { origin, friendAt, beyond, heading };
}

function moverEvents(
  events: readonly IGameEvent[],
  type: GameEventType,
): IGameEvent[] {
  return events.filter(
    (event) =>
      event.type === type &&
      (event.payload as { readonly unitId?: string }).unitId === MOVER,
  );
}

describe('version-4 hosted move past a friendly unit', () => {
  it('routes a destination-only move through the friendly hex', async () => {
    const host = await makeHost();
    const { origin, friendAt, beyond, heading } =
      await driveToMoverActivation(host);
    const eventCount = host.getSessionForTests().events.length;

    const reply = await intent(host, 'pA', 'move-through-friend', {
      kind: 'Move',
      unitId: MOVER,
      to: beyond,
      facing: heading,
      movementType: 'walk',
    });

    expect(errors(reply)).toEqual([]);
    const after = host.getSessionForTests();
    const appended = after.events.slice(eventCount);
    const declared = moverEvents(appended, GameEventType.MovementDeclared);
    expect(declared).toHaveLength(1);
    const payload = declared[0]!.payload as IMovementDeclaredPayload;
    expect(payload.path).toEqual([origin, friendAt, beyond]);
    expect(payload.to).toEqual(beyond);
    // Turning to the heading plus two hexes spends all four walk MP, so
    // no longer route around the friend was affordable.
    expect(payload.mpUsed).toBe(4);
    expect(moverEvents(appended, GameEventType.MovementLocked)).toHaveLength(1);
    expect(after.currentState.units[MOVER]!.position).toEqual(beyond);
    expect(after.currentState.units[FRIEND]!.position).toEqual(friendAt);
  });

  it('refuses a move that finishes on the friendly hex', async () => {
    const host = await makeHost();
    const { origin, friendAt, heading } = await driveToMoverActivation(host);
    const eventCount = host.getSessionForTests().events.length;

    const reply = await intent(host, 'pA', 'move-onto-friend', {
      kind: 'Move',
      unitId: MOVER,
      to: friendAt,
      facing: heading,
      movementType: 'walk',
    });

    const after = host.getSessionForTests();
    const appended = after.events.slice(eventCount);
    expect(moverEvents(appended, GameEventType.MovementDeclared)).toEqual([]);
    expect(moverEvents(appended, GameEventType.MovementLocked)).toEqual([]);
    expect(
      errors(reply).length +
        moverEvents(appended, GameEventType.MovementInvalid).length,
    ).toBeGreaterThan(0);
    expect(after.currentState.units[MOVER]!.position).toEqual(origin);
    expect(after.currentState.units[FRIEND]!.position).toEqual(friendAt);
    // The refusal leaves the mover's activation open.
    expect(getActivePhaseUnitId(after)).toBe(MOVER);
  });
});
