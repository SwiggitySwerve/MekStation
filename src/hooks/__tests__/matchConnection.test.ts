import type { IMatchPausedInfo } from '@/hooks/useMultiplayerSession';

import {
  ACCEPTED,
  matchConnectionView,
  nextMatchConnection,
  NOT_CONNECTED,
  type MatchConnection,
  type MatchConnectionEvent,
} from '@/hooks/matchConnection';

const pause: IMatchPausedInfo = {
  reason: 'gm-absent',
  pendingSlots: [],
  graceRemainingMs: 0,
  pendingExpiresAtMs: null,
};
const closed = { code: 'UNKNOWN_MATCH', reason: 'gone' };
const error = { code: 'CLIENT_ERROR', reason: 'socket is gone' };

const STATES: readonly MatchConnection[] = [
  NOT_CONNECTED,
  { status: 'connecting', offersReconnect: true },
  { status: 'ready', offersReconnect: false },
  { status: 'paused', offersReconnect: false, pause },
  { status: 'closed', offersReconnect: false, closed },
  {
    status: 'error',
    offersReconnect: false,
    error,
    pause: null,
    closed: null,
  },
  {
    status: 'reload-required',
    offersReconnect: false,
    error,
    pause: null,
    closed: null,
  },
];
/** Each event and the status it leads to from any state that accepts it. */
const EVENTS: readonly (readonly [
  MatchConnectionEvent,
  MatchConnection['status'],
])[] = [
  [{ type: 'connect' }, 'connecting'],
  [{ type: 'ready', aborted: false }, 'ready'],
  [{ type: 'resumed' }, 'ready'],
  [{ type: 'paused', pause }, 'paused'],
  [{ type: 'closed', closed }, 'closed'],
  [{ type: 'reconnecting', offersReconnect: false }, 'connecting'],
  [{ type: 'failed', status: 'error', error }, 'error'],
];

describe('nextMatchConnection', () => {
  it.each(STATES.map((state) => [state.status, state] as const))(
    'takes from %s only the events of its row',
    (status, state) => {
      for (const [event, target] of EVENTS) {
        const next = nextMatchConnection(state, event);
        if (ACCEPTED[status].includes(event.type))
          expect([event.type, next.status]).toEqual([event.type, target]);
        else expect(next).toBe(state);
      }
    },
  );

  it.each([
    ['closed', ['ready', 'resumed', 'paused']],
    ['reload-required', ['ready', 'resumed', 'paused', 'closed']],
  ] as const)('does not bring a match back from %s by itself', (from, late) => {
    const state = STATES.find(({ status }) => status === from)!;
    for (const [event] of EVENTS.filter(([{ type }]) =>
      (late as readonly string[]).includes(type),
    ))
      expect(nextMatchConnection(state, event)).toBe(state);
  });

  it('returns the same state for a repeated ready or resume', () => {
    const ready = STATES[2];
    expect(nextMatchConnection(ready, { type: 'ready', aborted: false })).toBe(
      ready,
    );
    expect(nextMatchConnection(ready, { type: 'resumed' })).toBe(ready);
  });

  it('gives each status only the fields that belong to it', () => {
    const shown = STATES.map((state) => {
      const view = matchConnectionView(state);
      return [
        view.status,
        view.error?.code ?? null,
        view.pausedInfo?.reason ?? null,
        view.closedInfo?.code ?? null,
      ];
    });
    expect(shown).toEqual([
      ['idle', null, null, null],
      ['connecting', null, null, null],
      ['ready', null, null, null],
      ['paused', 'MATCH_PAUSED', 'gm-absent', null],
      ['closed', null, null, 'UNKNOWN_MATCH'],
      ['error', 'CLIENT_ERROR', null, null],
      ['reload-required', 'CLIENT_ERROR', null, null],
    ]);
  });
});
