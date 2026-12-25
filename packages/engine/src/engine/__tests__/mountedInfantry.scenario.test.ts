/**
 * Beast-mounted infantry stays on its beasts: it gets no order to mount or
 * dismount. Battles recorded while it did still replay as written.
 */
import { GameEventType, GamePhase } from '@/types/gameplay';
import { createRuntimeMovementStateChangedEvent } from '@/utils/gameplay/gameEvents';
import { hydrateGameSessionFromEvents } from '@/utils/gameplay/gameSession';

import { catalogBattle } from './catalogBattle';

const RIDERS = 'infantry/beast-infantry-elephant-auto-rifle-mg';
const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';

/** A battle in its Movement phase, with the riders to move. */
function moving() {
  const { session } = catalogBattle(RIDERS, 7, ATLAS);
  do session.advancePhase();
  while (session.getSession().currentState.phase !== GamePhase.Movement);
  return session;
}

describe('beast-mounted infantry', () => {
  it.each([false, true])(
    'takes no order that sets it mounted: %s',
    (infantryMounted) => {
      const session = moving();
      const before = session.getSession();
      expect(
        session.getMovementCapability('attacker')?.unitHeightProfile?.kind,
      ).toBe('infantry_mount');

      session.applyRuntimeMovementState('attacker', {
        source: 'infantry_mount_action',
        infantryMounted,
      });

      expect(session.getSession().events).toEqual(before.events);
      expect(session.getSession().currentState).toEqual(before.currentState);
    },
  );

  it('replays an order recorded in an older battle', () => {
    const { id, events, currentState } = moving().getSession();
    const recorded = hydrateGameSessionFromEvents(id, [
      ...events,
      createRuntimeMovementStateChangedEvent(
        id,
        events.length,
        currentState.turn,
        'attacker',
        { source: 'infantry_mount_action', infantryMounted: false },
      ),
    ]);

    expect(recorded.events.at(-1)?.type).toBe(
      GameEventType.RuntimeMovementStateChanged,
    );
    expect(recorded.currentState).toEqual({
      ...currentState,
      units: {
        ...currentState.units,
        attacker: { ...currentState.units.attacker, infantryMounted: false },
      },
      turnEvents: expect.anything(),
    });
  });
});
