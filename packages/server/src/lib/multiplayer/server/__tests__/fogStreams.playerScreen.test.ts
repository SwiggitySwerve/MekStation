/**
 * The battle a hosted player's screen holds with hidden information answers
 * what the screen asks of it while orders are given.
 */
import type {
  IAttackDeclaredPayload,
  IGameEvent,
  IPhaseChangedPayload,
} from '@/types/gameplay';
import type { IFogFramePayload } from '@/types/gameplay/FogView';

import {
  framesFor,
  hostedFogBattle,
} from '@/lib/battle-session/fogView/__tests__/fogBattle.test-helpers';
import { fogMirrorSession } from '@/lib/multiplayer/fogMirrorSession';
import { GameEventType, GamePhase, GameSide } from '@/types/gameplay';
import { FOG_FRAME_TYPE, type FogDetail } from '@/types/gameplay/FogView';
import { attackingUnitIdsForState } from '@/utils/gameplay/attackResolutionLifecycle';
import { hydrateGameSessionFromEvents } from '@/utils/gameplay/gameSession';
import { isEarlyPhysical } from '@/utils/gameplay/physicalTiming';

const MATCH = 'match';

/** The recording with that much to learn, and the first side's screens of it. */
function screensOf(detail: FogDetail) {
  const record = hostedFogBattle(MATCH).map((event) => {
    if (event.type !== GameEventType.GameCreated) return event;
    const payload = event.payload as unknown as { config: object };
    return {
      ...event,
      payload: {
        ...payload,
        config: { ...payload.config, fogDetail: detail },
      } as unknown as IGameEvent['payload'],
    };
  });
  const frames = framesFor(GameSide.Player, record).map((frame, sequence) =>
    frame
      ? ({
          type: FOG_FRAME_TYPE,
          gameId: MATCH,
          sequence,
          payload: frame as unknown as IFogFramePayload,
        } as unknown as IGameEvent)
      : undefined,
  );
  return {
    record,
    /** What the screen holds after that recorded event. */
    after: (index: number) =>
      fogMirrorSession({
        kind: 'view',
        frames: frames
          .slice(0, index + 1)
          .filter((frame) => frame !== undefined),
      })!,
  };
}

it.each(['contact', 'exact'] as const)(
  'knows the early melee round from the later one, enemies known as "%s"',
  (detail) => {
    const { record, after } = screensOf(detail);
    const rounds = new Set<boolean>();
    record.forEach((event, index) => {
      if (
        event.type !== GameEventType.PhaseChanged ||
        (event.payload as IPhaseChangedPayload).toPhase !==
          GamePhase.PhysicalAttack
      )
        return;
      const { currentState } = hydrateGameSessionFromEvents(
        MATCH,
        record.slice(0, index + 1),
      );
      const early = isEarlyPhysical(currentState);
      rounds.add(early);
      expect(isEarlyPhysical(after(index).currentState)).toBe(early);
    });
    expect(rounds).toEqual(new Set([true, false]));
  },
);

it.each(['contact', 'exact'] as const)(
  'reads every shot it was told of, enemies known as "%s"',
  (detail) => {
    const { record, after } = screensOf(detail);
    const told = new Set<string>();
    record.forEach((event, index) => {
      // A declared shot is told once the shots are resolved.
      if (event.type !== GameEventType.AttackResolved) return;
      const { currentState, events } = after(index);
      const shooters = attackingUnitIdsForState(currentState, events);
      for (const { type, turn, payload } of events) {
        if (type !== GameEventType.AttackDeclared) continue;
        if (turn !== currentState.turn) continue;
        const { attackerId, weapons } = payload as IAttackDeclaredPayload;
        if (!attackerId?.startsWith('red')) continue;
        told.add(weapons ? 'with its weapons' : 'without its weapons');
        if (weapons) expect(shooters).toContain(attackerId);
      }
    });
    expect(told).toContain(
      detail === 'exact' ? 'with its weapons' : 'without its weapons',
    );
  },
);
