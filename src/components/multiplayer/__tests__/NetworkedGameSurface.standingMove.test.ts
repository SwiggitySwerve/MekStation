/**
 * A prone hosted mover's preview against the commit the server runs. The
 * preview's first check is the stand-up roll the commit resolves, with the
 * same target; a passed stand moves on, a failed stand stays put with no
 * route checks, and a stand that cannot succeed is refused up front.
 *
 * Pinned MegaMek 48fcb2f64a1b3f2d575707ce5653dad64927b587:
 * - `GetUpStep.java:62-63` (normal stand), `MovePathHandler.java:1070,1234-1236`
 *   (failed GET_UP leaves the unit prone in place)
 * - `Entity.java:9083-9089` (destroyed gyro blocks standing)
 */
import type { IGameSession, IPSRResolvedPayload } from '@/types/gameplay';

import { applyInteractiveSessionMovement } from '@/engine/InteractiveSession.actions.movement';
import {
  networkedMoverContext,
  previewNetworkedMove,
} from '@/lib/multiplayer/__tests__/hostedMovementPlan.test-helpers';
import { buildMirrorSession } from '@/lib/multiplayer/mirrorMatchSession';
import {
  type Facing,
  GameEventType,
  GamePhase,
  GameSide,
  MovementType,
  PSRTrigger,
} from '@/types/gameplay';
import { roll2d6, type DiceRoller } from '@/utils/gameplay/diceTypes';
import {
  createCriticalHitResolvedEvent,
  createUnitFellEvent,
} from '@/utils/gameplay/gameEvents';
import { appendEvent } from '@/utils/gameplay/gameSession';
import { createRecoveredGridFromSession } from '@/utils/gameplay/sessionTerrain';

import {
  CAPABILITIES,
  freeNeighbour,
  hostedMovementSession,
} from './hostedMovement.test-helpers';

const MOVER = 'player-1';

/** Real events only: the mover falls, then takes `gyroHits` gyro criticals. */
function proneSession(gyroHits: number): IGameSession {
  let session = hostedMovementSession();
  const unit = session.currentState.units[MOVER];
  session = appendEvent(
    session,
    createUnitFellEvent(
      session.id,
      session.events.length,
      session.currentState.turn,
      GamePhase.Movement,
      MOVER,
      0,
      unit.facing,
      0,
      undefined,
      'Knocked prone before movement',
    ),
  );
  for (let hit = 0; hit < gyroHits; hit += 1) {
    session = appendEvent(
      session,
      createCriticalHitResolvedEvent(
        session.id,
        session.events.length,
        session.currentState.turn,
        GamePhase.Movement,
        MOVER,
        'center_torso',
        hit,
        'gyro',
        'Gyro',
        'gyro_hit',
        hit === 1,
      ),
    );
  }
  return session;
}

function dice(first: number, second: number): DiceRoller {
  return () => {
    const faces = [first, second];
    return roll2d6(() => faces.shift()!);
  };
}

function plan(authoritative: IGameSession) {
  const mirror = buildMirrorSession(authoritative.events)!;
  const context = networkedMoverContext(
    mirror,
    [],
    GameSide.Player,
    CAPABILITIES,
  )!;
  const draft = {
    to: freeNeighbour(mirror),
    facing: mirror.currentState.units[MOVER].facing,
    movementType: MovementType.Run,
  };
  return { draft, preview: previewNetworkedMove(mirror, context, draft) };
}

function commit(
  authoritative: IGameSession,
  draft: ReturnType<typeof plan>['draft'],
  roller: DiceRoller,
) {
  const after = applyInteractiveSessionMovement({
    session: authoritative,
    grid: createRecoveredGridFromSession(authoritative),
    movementByUnit: CAPABILITIES,
    unitId: MOVER,
    ...draft,
    diceRoller: roller,
  });
  return { after, emitted: after.events.slice(authoritative.events.length) };
}

describe('hosted prone move: preview against the committed stand-up', () => {
  it('warns first with the stand-up roll the commit resolves', () => {
    const authoritative = proneSession(1);
    const { draft, preview } = plan(authoritative);
    if (preview.kind !== 'accepted') throw new Error(preview.details);
    const first = preview.forecast.checks[0];
    expect(first.reasonCode).toBe(PSRTrigger.StandingUp);
    expect(first.hex).toEqual(authoritative.currentState.units[MOVER].position);

    const { emitted } = commit(authoritative, draft, dice(6, 6));
    const resolved = emitted.find(
      (event) => event.type === GameEventType.PSRResolved,
    )!.payload as IPSRResolvedPayload;
    expect(resolved.reasonCode).toBe(PSRTrigger.StandingUp);
    expect(resolved.reason).toBe(first.reason);
    expect('targetNumber' in resolved && resolved.targetNumber).toBe(
      first.targetNumber,
    );
    // One gyro hit raises the target above the pilot's skill.
    expect(first.targetNumber).toBeGreaterThan(5);
  });

  it('continues the previewed route after a passed stand', () => {
    const authoritative = proneSession(1);
    const { draft } = plan(authoritative);
    const { after, emitted } = commit(authoritative, draft, dice(6, 6));
    expect(emitted.map((event) => event.type)).toContain(
      GameEventType.UnitStood,
    );
    const mover = after.currentState.units[MOVER];
    expect(mover.prone).toBe(false);
    expect(mover.position).toEqual(draft.to);
  });

  it('stays prone in place after a failed stand, with no route checks', () => {
    const authoritative = proneSession(1);
    const origin = authoritative.currentState.units[MOVER].position;
    const { draft } = plan(authoritative);
    const { after, emitted } = commit(authoritative, draft, dice(1, 1));
    const psrs = emitted.filter(
      (event) =>
        event.type === GameEventType.PSRTriggered ||
        event.type === GameEventType.PSRResolved,
    );
    expect(
      psrs.map(
        (event) => (event.payload as { reasonCode?: PSRTrigger }).reasonCode,
      ),
    ).toEqual([PSRTrigger.StandingUp, PSRTrigger.StandingUp]);
    expect(emitted.map((event) => event.type)).not.toContain(
      GameEventType.UnitStood,
    );
    const mover = after.currentState.units[MOVER];
    expect(mover.prone).toBe(true);
    expect(mover.position).toEqual(origin);
  });

  it('refuses a stand that cannot succeed before it is sent', () => {
    const { preview } = plan(proneSession(2));
    expect(preview).toMatchObject({ kind: 'refused', blockedBy: 'stand' });
    expect(preview.kind === 'refused' && preview.details).toMatch(/gyro/i);
  });
});

// TurnStep.java:76-99: the preview prices the turn as the order it sends, with
// no hull-down exit to pay for.
it('previews a turn that stays hull down at 1 MP a hexside', () => {
  const mirror = buildMirrorSession(hostedMovementSession().events)!;
  const mover = mirror.currentState.units[MOVER];
  // Heat 10 leaves this walk-3 'Mech 1 Walk MP.
  const session: IGameSession = {
    ...mirror,
    currentState: {
      ...mirror.currentState,
      units: {
        ...mirror.currentState.units,
        [MOVER]: { ...mover, hullDown: true, heat: 10 },
      },
    },
  };
  const context = networkedMoverContext(
    session,
    [],
    GameSide.Player,
    CAPABILITIES,
  )!;

  expect(
    previewNetworkedMove(session, context, {
      to: mover.position,
      facing: ((mover.facing + 1) % 6) as Facing,
      movementType: MovementType.Walk,
    }),
  ).toMatchObject({ kind: 'accepted', mpCost: 1, reservedMp: 0 });
});
