/** What a player reads when the server replaces the stream they had. */

import { GamePhase } from '@/types/gameplay';

import {
  createStreamReplacedHandler,
  IntentNoticeKind,
  PENDING_ORDERS_CLEARED_NOTICE,
} from '../multiplayerNotices';

const wentBackTo = {
  turn: 2,
  phase: GamePhase.Movement,
  at: '2026-12-25T10:00:00.000Z',
};

function noticeFor(payload: object): unknown {
  const mirrorReplacement = { pending: false };
  const setIntentError = jest.fn();
  createStreamReplacedHandler({ mirrorReplacement, setIntentError })({
    matchId: 'm1',
    ...payload,
  });
  expect(mirrorReplacement.pending).toBe(true);
  return setIntentError.mock.calls[0]?.[0];
}

it('tells everybody where the game master went back to', () => {
  expect(noticeFor({ clearedPendingIntentCount: 0, wentBackTo })).toEqual({
    kind: IntentNoticeKind.WentBack,
    reason: 'The game master went back to Round 2, Movement.',
  });
});

it('waits for the receipts before judging unanswered orders', () => {
  expect(PENDING_ORDERS_CLEARED_NOTICE).not.toMatch(/dropped|give them again/i);
  expect(noticeFor({ clearedPendingIntentCount: 2, wentBackTo })).toEqual({
    kind: IntentNoticeKind.WentBack,
    reason: `The game master went back to Round 2, Movement. ${PENDING_ORDERS_CLEARED_NOTICE}`,
  });
});

it('flags unanswered orders alone when nobody went back', () => {
  expect(noticeFor({ clearedPendingIntentCount: 1 })).toEqual({
    kind: IntentNoticeKind.PendingOrdersCleared,
    reason: PENDING_ORDERS_CLEARED_NOTICE,
  });
});

it('says nothing when only the stream was replaced', () => {
  expect(noticeFor({ clearedPendingIntentCount: 0 })).toBeUndefined();
});
