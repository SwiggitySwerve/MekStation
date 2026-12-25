/**
 * With hidden information an event comes without what the player is not told.
 * The battle screen reads every one of them, whatever is missing.
 */
import type { IGameEvent, IGameState } from '@/types/gameplay';

import { replayLog } from '@/components/gameplay/battleLog/replayLogRows';
import { formatEvent } from '@/components/gameplay/EventLogDisplay.formatters';
import {
  framesFor,
  hostedFogBattle,
} from '@/lib/battle-session/fogView/__tests__/fogBattle.test-helpers';
import { GameEventType, GameSide } from '@/types/gameplay';
import { FOG_DETAILS, type FogDetail } from '@/types/gameplay/FogView';
import { attackingUnitIdsForState } from '@/utils/gameplay/attackResolutionLifecycle';

function shownTo(side: GameSide, fogDetail: FogDetail): readonly IGameEvent[] {
  const events = hostedFogBattle('shown').map((event) =>
    event.type === GameEventType.GameCreated
      ? ({
          ...event,
          payload: {
            ...event.payload,
            config: {
              ...(event.payload as { config: object }).config,
              fogDetail,
            },
          },
        } as unknown as IGameEvent)
      : event,
  );
  return framesFor(side, events).flatMap((frame) => frame?.events ?? []);
}

describe.each(FOG_DETAILS)('an enemy known as "%s"', (detail) => {
  const shown = shownTo(GameSide.Player, detail);
  const enemyShots = shown.filter(
    ({ type, payload }) =>
      type === GameEventType.AttackDeclared &&
      (payload as { attackerId: string }).attackerId.startsWith('red'),
  );

  it('has a line in the log for each event, with no gap in it', () => {
    expect(enemyShots.length).toBeGreaterThan(0);
    const gaps = shown.flatMap((event) => {
      const { text } = formatEvent(event);
      return /undefined|NaN|null/.test(text) ? [`${event.type}: ${text}`] : [];
    });
    expect(gaps).toEqual([]);
    expect(
      JSON.stringify(replayLog(shown, {}, {})).match(
        /"[^"]*(undefined|NaN)[^"]*"/g,
      ),
    ).toBeNull();
  });

  it('leaves the shots of a turn countable', () => {
    for (const { turn } of enemyShots)
      expect(() =>
        attackingUnitIdsForState(
          { turn, units: {} } as unknown as IGameState,
          shown,
        ),
      ).not.toThrow();
  });
});

/** Kinds of attack the recorded battle has none of, cut as for "contact". */
it.each([
  [
    GameEventType.PhysicalAttackDeclared,
    { attackType: 'kick' },
    'Physical attack declared: kick',
  ],
  [
    GameEventType.PhysicalAttackResolved,
    { attackType: 'kick', roll: 5, hit: false },
    'Physical kick MISSED (rolled 5)',
  ],
  [
    GameEventType.IndirectFireSpotterSelected,
    {},
    'Indirect fire: spotted by an unseen spotter',
  ],
  [
    GameEventType.IndirectFireNarcOverride,
    {},
    'Indirect fire: beacon override on target',
  ],
  [
    GameEventType.IndirectFireSpotterLost,
    {},
    'Indirect fire: an unseen spotter lost — attack misses',
  ],
])('says of %s only what is known', (type, payload, text) => {
  const event = {
    type,
    payload: { attackerId: 'red-1', ...payload },
  } as unknown as IGameEvent;
  expect(formatEvent(event).text).toBe(text);
});
