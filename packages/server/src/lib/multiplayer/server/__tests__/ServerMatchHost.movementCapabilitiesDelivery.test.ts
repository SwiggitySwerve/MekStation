/**
 * The hosted (version-4) planner's movement capability comes from the
 * session the server actually delivers, at launch and again after a
 * dropped seat rejoins.
 *
 * A real `ServerMatchHost` is bootstrapped from match metadata with the
 * default 1v1 catalog roster. Its frames reach a real client wired through
 * `connectMultiplayerSession` (the lobby page's helpers), and the mirror is
 * `buildMirrorSessionGated` over that client's mirror log. Capabilities are
 * then derived exactly as `useLobbyMovementCapabilities` derives them
 * (`localSideFromSeats` + `deriveHostedMovementCapabilities` with the default
 * ports and no assignments), and the planner context and legal ground range
 * are built from them. Nothing here hands the planner a capability map.
 *
 * Neighbouring suites: `hostedMovementCapabilities.test.tsx` covers the
 * derivation rules on synthetic sessions, `NetworkedGameSurface.movementPlan`
 * covers the planner on supplied maps, and `ServerMatchHost.sequencedRejoin`
 * covers rejoin authority with hand-built units.
 *
 * Expected budgets. Local data: walk at
 * public/data/units/battlemechs/2-star-league/standard/Atlas AS7-D.json:50,
 * jump 0 at :51. Pinned sources (goalPins in
 * config/reference-policy/derivation.json):
 * - mm-data 50f7efef data/mekfiles/meks/3039u/Atlas AS7-D.mtf: mass:100
 *   (:38), engine:300 Fusion Engine (:39), walk mp:3 (:44), jump mp:0 (:45).
 * - MegaMek 48fcb2f64 megamek/src/megamek/common/Mek.java:1711 sets walk to
 *   calculateWalk(), rating / tonnage (:1733): 300 / 100 = 3. Without MASC
 *   or a supercharger Mek.java:1758 defers to Entity.java:4016,
 *   ceil(1.5 x walk) = 5; standard armor adds no reduction (Mek.java:1761).
 * The opponent's Marauder (walk 4, run 6) is never the viewer's mover.
 *
 * @spec openspec/changes/show-movement-consequences/specs/tactical-movement-intent/spec.md
 * @spec openspec/changes/version-battle-turn-sequence/specs/multiplayer-game-surface/spec.md
 */

import type { InteractiveSession } from '@/engine/InteractiveSession';
import type { IMatchMeta } from '@/lib/multiplayer/server/IMatchStore';
import type { Facing, IGameSession, IUnitToken } from '@/types/gameplay';
import type { IServerMessage } from '@/types/multiplayer/Protocol';

import {
  networkedGroundRange,
  networkedMoverContext,
  previewNetworkedMove,
} from '@/components/multiplayer/NetworkedGameSurface.movementPlan';
import { localSideFromSeats } from '@/lib/multiplayer/turnOwnership';
import {
  deriveHostedMovementCapabilities,
  NO_ASSIGNED_CATALOG_UNITS,
} from '@/pages-modules/multiplayer/hostedMovementCapabilities';
import { resetCanonicalUnitService } from '@/services/units/CanonicalUnitService';
import {
  GameEventType,
  GamePhase,
  GameSide,
  MovementType,
} from '@/types/gameplay';
import { defaultSeats } from '@/types/multiplayer/Lobby';
import { nowIso, type IIntent } from '@/types/multiplayer/Protocol';
import { pendingInitiativeWinner } from '@/utils/gameplay/turnSequence';

import { InMemoryMatchStore } from '../InMemoryMatchStore';
import {
  buildDefaultMatchUnitBootstrap,
  buildMatchHostBootstrapFromMeta,
} from '../matchUnitBootstrap';
import { ServerMatchHost, type IMatchSocket } from '../ServerMatchHost';
import {
  joinViewer,
  wireViewer,
  type IWiredViewer,
} from './lobbyWiredViewer.test-helpers';
import { publicCatalogFetch } from './publicCatalogFetch.test-helpers';

const MATCH_ID = 'v4-movement-capabilities-delivery';
const HOST_PLAYER = 'pid_host';
const GUEST_PLAYER = 'pid_guest';
const SEAT_OF: Readonly<Record<GameSide, string>> = {
  [GameSide.Player]: HOST_PLAYER,
  [GameSide.Opponent]: GUEST_PLAYER,
};
const ATLAS = 'player-1-atlas-as7-d';
const MARAUDER = 'opponent-1-marauder-mad-3r';
/** The viewer's tokens are not needed: the mover is always an occupant. */
const NO_TOKENS: readonly IUnitToken[] = [];

function matchMeta(): IMatchMeta {
  const now = '2026-12-17T00:00:00.000Z';
  return {
    matchId: MATCH_ID,
    hostPlayerId: HOST_PLAYER,
    playerIds: [HOST_PLAYER, GUEST_PLAYER],
    sideAssignments: [
      { playerId: HOST_PLAYER, side: 'player' },
      { playerId: GUEST_PLAYER, side: 'opponent' },
    ],
    status: 'active',
    createdAt: now,
    updatedAt: now,
    config: { mapRadius: 4, turnLimit: 8 },
    layout: '1v1',
    seats: defaultSeats('1v1').map((seat) => {
      if (seat.slotId === 'alpha-1')
        return {
          ...seat,
          occupant: { playerId: HOST_PLAYER, displayName: 'Host' },
          ready: true,
        };
      if (seat.slotId === 'bravo-1')
        return {
          ...seat,
          occupant: { playerId: GUEST_PLAYER, displayName: 'Guest' },
          ready: true,
        };
      return seat;
    }),
    unitBootstrap: buildDefaultMatchUnitBootstrap('1v1', 4),
  };
}

/**
 * A fresh tab's cold join (no cursor, no last sequence). The socket's
 * readyState follows close, so a dropped seat stops receiving frames.
 */
async function joinedViewer(
  host: ServerMatchHost,
  playerId: string,
): Promise<IWiredViewer> {
  const viewer = wireViewer(host, playerId, { readyStateFollowsClose: true });
  await joinViewer(host, viewer, playerId, { requestedMatchId: MATCH_ID });
  return viewer;
}

/** A guest socket that only records, so the match has both seats live. */
function quietSocket(): IMatchSocket {
  const sent: IServerMessage[] = [];
  return {
    send(data: string) {
      sent.push(JSON.parse(data) as IServerMessage);
    },
    close() {},
    readyState: 1,
  } as unknown as IMatchSocket;
}

let serial = 0;
async function submit(
  host: ServerMatchHost,
  playerId: string,
  intent: IIntent['intent'],
): Promise<string[]> {
  serial += 1;
  const messages = await host.handleIntent(
    {
      kind: 'Intent',
      matchId: MATCH_ID,
      ts: nowIso(),
      playerId,
      intentId: `capability-${serial}`,
      intent,
    } as IIntent,
    `conn-${playerId}`,
    playerId,
  );
  return messages.flatMap((message) =>
    message.kind === 'Error' ? [message.code] : [],
  );
}

/** Advance to Movement with the Player side (the Atlas) moving first. */
async function driveToPlayerMovement(host: ServerMatchHost): Promise<void> {
  for (let step = 0; step < 8; step += 1) {
    const session = host.getSessionForTests();
    if (session.currentState.phase === GamePhase.Movement) return;
    const winner = pendingInitiativeWinner(session);
    const errors =
      winner === null
        ? await submit(host, HOST_PLAYER, { kind: 'AdvancePhase' })
        : await submit(host, SEAT_OF[winner], {
            kind: 'AdvancePhase',
            firstMover: GameSide.Player,
          });
    expect(errors).toEqual([]);
  }
  throw new Error('match did not reach Movement');
}

/** Many ticks: a drop runs host migration before the grace pause. */
async function flushDrop(): Promise<void> {
  for (let tick = 0; tick < 32; tick += 1) await Promise.resolve();
}

/** What the lobby page's planner gets from one delivered mirror. */
async function plannerFrom(mirror: IGameSession | null) {
  expect(mirror).not.toBeNull();
  const session = mirror!;
  const viewer = localSideFromSeats(matchMeta().seats!, HOST_PLAYER);
  const capabilities = await deriveHostedMovementCapabilities(
    session,
    viewer,
    NO_ASSIGNED_CATALOG_UNITS,
  );
  const context = networkedMoverContext(
    session,
    NO_TOKENS,
    viewer,
    capabilities,
  );
  return { session, viewer, capabilities, context };
}

describe('hosted planner movement capability from the delivered session', () => {
  const realFetch = global.fetch;

  beforeEach(() => {
    serial = 0;
    resetCanonicalUnitService();
    global.fetch = publicCatalogFetch();
  });

  afterEach(() => {
    global.fetch = realFetch;
    resetCanonicalUnitService();
  });

  it('derives the mover’s real walk, run and jump on launch and again after a rejoin', async () => {
    const meta = matchMeta();
    const store = new InMemoryMatchStore({ quiet: true });
    await store.createMatch(meta);
    const host = ServerMatchHost.create(
      MATCH_ID,
      store,
      await buildMatchHostBootstrapFromMeta(meta, { diceSeed: 7 }),
    );
    await Promise.resolve();
    await Promise.resolve();
    const serverCapability = (
      host as unknown as { readonly session: InteractiveSession }
    ).session.getMovementCapability(ATLAS);
    expect(serverCapability).toMatchObject({ walkMP: 3, runMP: 5, jumpMP: 0 });

    // Launch: the viewer's cold join delivers the opening roster.
    const viewer = await joinedViewer(host, HOST_PLAYER);
    host.attachSocket(quietSocket(), GUEST_PLAYER);
    const opening = await plannerFrom(viewer.session());
    expect(opening.session.currentState.sequencedTurns).toBe(true);
    expect(opening.viewer).toBe(GameSide.Player);
    // Only the viewer's own unit, with the server's own capability.
    expect([...opening.capabilities.keys()]).toEqual([ATLAS]);
    expect(opening.capabilities.has(MARAUDER)).toBe(false);
    expect(opening.capabilities.get(ATLAS)).toEqual(serverCapability);

    // Live frames carry the match into the Atlas's movement activation.
    await driveToPlayerMovement(host);
    const live = await plannerFrom(viewer.session());
    expect(live.session.currentState.phase).toBe(GamePhase.Movement);
    expect(live.context).not.toBeNull();
    expect(live.context!.unitId).toBe(ATLAS);
    expect(live.context!.capability).toMatchObject({
      walkMP: 3,
      runMP: 5,
      jumpMP: 0,
    });
    const liveRange = networkedGroundRange(live.session, live.context!);
    expect(liveRange.length).toBeGreaterThan(0);
    // Walk destinations stay within walk MP; running reaches past it but
    // never beyond the Atlas's run MP (a Marauder or invented budget would).
    for (const hex of liveRange) {
      expect(hex.mpCost).toBeLessThanOrEqual(5);
      if (hex.movementType === MovementType.Walk)
        expect(hex.mpCost).toBeLessThanOrEqual(3);
    }
    expect(
      liveRange.some(
        (hex) => hex.movementType === MovementType.Run && hex.mpCost > 3,
      ),
    ).toBe(true);

    // Rejoin: drop the seat, then a fresh tab joins cold.
    viewer.close();
    await flushDrop();
    expect(host.isPausedForReconnect()).toBe(true);
    const rejoined = await joinedViewer(host, HOST_PLAYER);
    await flushDrop();
    expect(host.isPausedForReconnect()).toBe(false);

    const recovered = await plannerFrom(rejoined.session());
    expect(recovered.session.currentState.phase).toBe(GamePhase.Movement);
    expect([...recovered.capabilities.keys()]).toEqual([ATLAS]);
    expect(recovered.capabilities.get(ATLAS)).toEqual(serverCapability);
    expect(recovered.context).not.toBeNull();
    expect(recovered.context!.unitId).toBe(ATLAS);
    expect(recovered.context!.capability).toEqual(live.context!.capability);
    expect(networkedGroundRange(recovered.session, recovered.context!)).toEqual(
      liveRange,
    );

    // Planner against authority after the cold rejoin. The Atlas is on the
    // Player side, and the host holds that seat, so the server judges the
    // host's orders only on their movement rules.
    const atlasBefore = recovered.session.currentState.units[ATLAS];
    expect(atlasBefore.side).toBe(GameSide.Player);
    expect(meta.sideAssignments).toContainEqual({
      playerId: HOST_PLAYER,
      side: 'player',
    });
    // Legal edge: the costliest hex that only running reaches.
    const runOnly = liveRange.filter(
      (hex) => hex.movementType === MovementType.Run && hex.mpCost > 3,
    );
    const edgeCost = Math.max(...runOnly.map((hex) => hex.mpCost));
    const edge = runOnly.find((hex) => hex.mpCost === edgeCost)!;
    const edgeFacing = ([0, 1, 2, 3, 4, 5] as Facing[]).find(
      (facing) =>
        previewNetworkedMove(recovered.session, recovered.context!, {
          to: edge.hex,
          facing,
          movementType: MovementType.Run,
        }).kind === 'accepted',
    );
    expect(edgeFacing).toBeDefined();
    const runPreview = previewNetworkedMove(
      recovered.session,
      recovered.context!,
      { to: edge.hex, facing: edgeFacing!, movementType: MovementType.Run },
    );
    expect(runPreview).toMatchObject({ kind: 'accepted', budgetMp: 5 });
    if (runPreview.kind !== 'accepted') throw new Error('run edge refused');
    expect(runPreview.mpCost).toBeGreaterThan(3);
    expect(runPreview.mpCost).toBeLessThanOrEqual(5);
    // Over budget: the same hex and facing at a walk costs more than walk MP 3.
    expect(
      previewNetworkedMove(recovered.session, recovered.context!, {
        to: edge.hex,
        facing: edgeFacing!,
        movementType: MovementType.Walk,
      }),
    ).toMatchObject({ kind: 'refused', blockedBy: 'budget' });

    // A legal command with an unaffordable destination records a rules
    // refusal. The protocol accepts the command and publishes no movement.
    const beforeWalk = host.getSessionForTests().events.length;
    expect(
      await submit(host, HOST_PLAYER, {
        kind: 'Move',
        unitId: ATLAS,
        to: edge.hex,
        facing: edgeFacing!,
        movementType: 'walk',
      }),
    ).toEqual([]);
    expect(host.getSessionForTests().events.slice(beforeWalk)).toMatchObject([
      {
        type: GameEventType.MovementInvalid,
        payload: { unitId: ATLAS, reason: 'InsufficientMP' },
      },
    ]);
    expect(
      host.getSessionForTests().currentState.units[ATLAS].position,
    ).toEqual(atlasBefore.position);

    // The server accepts the planner's legal run to the edge.
    const beforeRun = host.getSessionForTests().events.length;
    expect(
      await submit(host, HOST_PLAYER, {
        kind: 'Move',
        unitId: ATLAS,
        to: edge.hex,
        facing: edgeFacing!,
        movementType: 'run',
      }),
    ).toEqual([]);
    const afterRun = host.getSessionForTests();
    expect(
      afterRun.events
        .slice(beforeRun)
        .filter((event) => event.type === GameEventType.MovementDeclared),
    ).toMatchObject([
      { payload: { unitId: ATLAS, to: edge.hex, mpUsed: runPreview.mpCost } },
    ]);
    const atlasAfter = afterRun.currentState.units[ATLAS];
    expect(atlasAfter.position).toEqual(edge.hex);
    expect(atlasAfter.facing).toBe(edgeFacing);
    expect(rejoined.session()!.currentState.units[ATLAS].position).toEqual(
      edge.hex,
    );
    rejoined.close();
  });
});
