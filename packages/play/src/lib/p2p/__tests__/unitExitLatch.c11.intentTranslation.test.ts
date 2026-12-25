/**
 * C11 exit latches through P2P translation, which does not guard them: the
 * reducer is the backstop. The reducer-only cases are in the engine's
 * unitExitLatch.c11.test.ts.
 */
import type { IGameSession } from '@/types/gameplay';

import { translateIntentToEvents } from '@/lib/p2p/intentTranslation';
import {
  buildEjectIntent,
  buildWithdrawIntent,
} from '@/lib/p2p/intentTranslationBuilders';
import { diceRollerFromD6 } from '@/utils/gameplay/diceTypes';
import { createPhysicalAttackResolvedEvent } from '@/utils/gameplay/gameEvents/statusPhysical';
import { appendEvent } from '@/utils/gameplay/gameSessionCore';
import {
  destroyed,
  exitFlags,
  GUEST_PEER,
  newSession,
  play,
  retreatTriggered,
  UNIT,
} from '@/utils/gameplay/gameState/__tests__/unitExitLatch.c11.test-helpers';
import { deriveState } from '@/utils/gameplay/gameState/gameStateReducer';

const HOST_DICE = { diceRoller: diceRollerFromD6(() => 6) };

describe('C11: unguarded entry paths fall back on the reducer', () => {
  function applyIntent(
    session: IGameSession,
    intent: Parameters<typeof translateIntentToEvents>[0],
  ): IGameSession {
    const result = translateIntentToEvents(intent, session, HOST_DICE);
    if (!result.ok) throw new Error(`intent rejected: ${result.reason}`);
    return result.events.reduce(appendEvent, session);
  }

  it('a P2P eject on a destroyed unit leaves it destroyed, not ejected', () => {
    const session = applyIntent(
      play(destroyed),
      buildEjectIntent(GUEST_PEER, { unitId: UNIT }),
    );
    expect(exitFlags(session.currentState.units[UNIT])).toEqual({
      destroyed: true,
      hasEjected: false,
      hasRetreated: false,
    });
  });

  it('a P2P withdrawal on a retreating unit keeps the retreat edge', () => {
    const session = applyIntent(
      play(retreatTriggered('north')),
      buildWithdrawIntent(GUEST_PEER, { unitId: UNIT, edge: 'south' }),
    );
    expect(session.currentState.units[UNIT].retreatTargetEdge).toBe('north');
  });
});

it('C9: P2P ejection releases both grapple participants through the canonical fold', () => {
  let session = newSession();
  session = appendEvent(
    session,
    createPhysicalAttackResolvedEvent(
      session.id,
      session.events.length,
      session.currentState.turn,
      UNIT,
      'host-0',
      'grapple',
      12,
      2,
      true,
      0,
    ),
  );
  const translated = translateIntentToEvents(
    buildEjectIntent(GUEST_PEER, { unitId: UNIT }),
    session,
    HOST_DICE,
  );
  if (!translated.ok) throw new Error('expected owned eject');
  session = translated.events.reduce(appendEvent, session);
  expect(session.currentState.units['host-0'].grappledUnitId).toBeUndefined();
  expect(deriveState(session.id, session.events).units).toEqual(
    session.currentState.units,
  );
});
