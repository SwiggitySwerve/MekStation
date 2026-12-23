/**
 * A guest mirror adopts a session with the roller that throws, so it never
 * rolls a PSR the host did not see.
 */

import {
  endPhaseSnapshot,
  count,
  observeAmbientRandom,
} from '@/engine/__tests__/InteractiveSession.mirrorDice.test-helpers';
import { InteractiveSession } from '@/engine/InteractiveSession';
import {
  createMirrorDiceRoller,
  MirrorSessionRolledDiceError,
} from '@/lib/p2p/mirrorDiceRoller';
import { GameEventType, GamePhase } from '@/types/gameplay';

describe('InteractiveSession.fromSession dice', () => {
  it('a mirror-adopted session refuses to resolve the queued PSR locally', () => {
    const snapshot = endPhaseSnapshot();
    expect(snapshot.currentState.phase).toBe(GamePhase.End);
    expect(count(snapshot, GameEventType.PSRTriggered)).toBe(1);
    const guest = InteractiveSession.fromSession(
      snapshot,
      createMirrorDiceRoller(),
    );

    const { thrown, ambientReads } = observeAmbientRandom(() =>
      guest.advancePhase(),
    );

    expect(thrown).toBeInstanceOf(MirrorSessionRolledDiceError);
    expect(ambientReads).toBe(0);
    // Nothing was written: the guest is still at End with the PSR queued.
    expect(guest.getSession().currentState.phase).toBe(GamePhase.End);
    expect(count(guest.getSession(), GameEventType.PSRResolved)).toBe(0);
  });
});
