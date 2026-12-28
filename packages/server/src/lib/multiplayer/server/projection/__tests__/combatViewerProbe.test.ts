import type { IProjectableBranchEvent } from '@/lib/events/journal/EventHistoryCandidateVerification';
import type { IMatchAudienceInput } from '@/lib/multiplayer/server/projection/audienceDigest';
import type {
  IGameEvent,
  IGameState,
} from '@/types/gameplay/GameSessionInterfaces';

import {
  GameEventType,
  GamePhase,
} from '@/types/gameplay/GameSessionInterfaces';
import { MovementType } from '@/types/gameplay/HexGridInterfaces';

import { combatViewerProbe } from '../combatViewerProbe';

const GM = 'pid_gm';
const P1 = 'pid_one';
const P2 = 'pid_two';

const AUDIENCE: IMatchAudienceInput = {
  gmPlayerId: GM,
  playerIds: [P1, P2],
  // Fog is OFF. `filterEventForPlayer` short-circuits, so per-player
  // separation collapses to viewer CLASSES - stated, never hidden.
  config: { fogOfWar: false },
  sideAssignments: [
    { playerId: P1, side: 'player' },
    { playerId: P2, side: 'opponent' },
  ],
};

const STATE = { units: {}, phase: GamePhase.Movement } as unknown as IGameState;

function gameEvent(overrides: Partial<IGameEvent> = {}): IGameEvent {
  return {
    id: 'event-1',
    gameId: 'match-1',
    sequence: 0,
    timestamp: '2026-09-02T00:00:00.000Z',
    type: GameEventType.PhaseChanged,
    turn: 1,
    phase: GamePhase.Movement,
    payload: {},
    ...overrides,
  } as IGameEvent;
}

/** The journal-shaped wrapper the derivation hands the probe. */
function projectable(event: IGameEvent): IProjectableBranchEvent {
  return {
    eventId: event.id,
    branchId: 'root',
    streamRevision: event.sequence + 1,
    eventVersion: 1,
    previousStreamEventDigest: null,
    eventDigest: 'a'.repeat(64),
    entityRefs: [],
    eventType: String(event.type),
    payload: event,
  };
}

describe('combatViewerProbe', () => {
  function probe() {
    return combatViewerProbe({ state: STATE, audience: AUDIENCE });
  }

  it('digests the GM and a player view differently', () => {
    // The non-vacuity control. An authority-only field is present, so
    // the two classes MUST diverge - if they did not, the probe would be
    // reporting agreement it never established.
    const events = [projectable(gameEvent({ visibility: 'public' }))];

    expect(probe().digest('gm', events)).not.toBe(
      probe().digest(`player:${P1}`, events),
    );
  });

  it('never lets an authority-only field reach a player digest', () => {
    // `sequence` is in AUTHORITY_ONLY_EVENT_FIELDS. Changing it must move
    // the GM digest and leave every player digest exactly where it was:
    // that is the projector doing its job, and a probe that bypassed it
    // would move both.
    const before = [projectable(gameEvent({ sequence: 0 }))];
    const after = [projectable(gameEvent({ sequence: 7 }))];

    expect(probe().digest(`player:${P1}`, after)).toBe(
      probe().digest(`player:${P1}`, before),
    );
    expect(probe().digest('gm', after)).not.toBe(probe().digest('gm', before));
  });

  it('answers the same twice for the same events', () => {
    const events = [
      projectable(gameEvent({ id: 'event-1', sequence: 0 })),
      projectable(gameEvent({ id: 'event-2', sequence: 1 })),
    ];
    const subject = probe();

    expect(subject.digest('gm', events)).toBe(subject.digest('gm', events));
  });

  it('hides an unseen movement from a player digest when fog is on', () => {
    const moved = [
      projectable(
        gameEvent({
          type: GameEventType.MovementDeclared,
          actorId: 'mine',
          payload: {
            unitId: 'mine',
            from: { q: 0, r: 0 },
            to: { q: 1, r: 0 },
            movementType: MovementType.Walk,
            mpUsed: 1,
            steps: [],
          },
        } as Partial<IGameEvent>),
      ),
    ];
    const state = {
      phase: GamePhase.Movement,
      sideAssignments: AUDIENCE.sideAssignments,
      units: {
        mine: { id: 'mine', side: 'player', position: { q: 1, r: 0 } },
      },
    } as unknown as IGameState;
    const foggy = combatViewerProbe({
      state,
      audience: { ...AUDIENCE, config: { fogOfWar: true } },
    });

    // The rival has no unit that could see it, so the view equals an empty one.
    expect(foggy.digest(`player:${P2}`, moved)).toBe(
      foggy.digest(`player:${P2}`, []),
    );
    expect(foggy.digest(`player:${P1}`, moved)).not.toBe(
      foggy.digest(`player:${P1}`, []),
    );
  });

  it('refuses a viewer it cannot classify rather than guessing', () => {
    // Defaulting an unknown viewer to `player` would hand the most
    // permissive projection to whoever we failed to recognise, and
    // defaulting to `gm` would leak. Neither is a safe guess.
    expect(() => probe().digest('player:stranger', [])).toThrow(
      /unknown viewer/i,
    );
    expect(() => probe().digest('spectator', [])).toThrow(/unknown viewer/i);
  });
});
