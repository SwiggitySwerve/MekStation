/**
 * What the battle log prints for events the fog filter redacted: the plain
 * words built from a payload that lost the hidden shooter's fields.
 */

import { formatEvent } from '@/components/gameplay/EventLogDisplay.formatters';
import {
  PLAYER_B,
  OBSERVER,
  sees,
  filter,
  ATTACK_RESOLVED,
  AMS_INTERCEPTION,
} from '@/lib/multiplayer/server/__tests__/fogOfWar.creditRedaction.test-helpers';

describe('AttackResolved: a viewer who only knows the target', () => {
  const event = ATTACK_RESOLVED;

  it('formats the shot in plain words without the number it needed', () => {
    const delivered = filter(event, PLAYER_B, sees('target'));
    if (!delivered) throw new Error('Known target lost its attack result');
    expect(formatEvent(delivered).text).toBe(
      'Attack HIT (rolled 8): 7 damage to Nose',
    );
  });
});

describe('AMSInterception: the defender never learns a hidden shooter', () => {
  const event = AMS_INTERCEPTION;

  it('keeps only what the defending unit did', () => {
    const delivered = filter(event, PLAYER_B, sees('target'));
    expect(delivered?.payload).toEqual({
      defenderId: 'target',
      targetId: 'target',
      amsWeaponId: 'ams-1',
      projectilesIntercepted: 4,
      ammoConsumed: 1,
      roll: [3, 5],
      ammoBinId: 'ams-bin',
      ammoRemaining: 11,
    });
    expect(delivered?.actorId).toBe('target');
    if (!delivered) throw new Error('Defender lost its interception');
    expect(formatEvent(delivered).text).toBe('Shot down 4 missiles');
  });

  it('is unchanged once the shooter is seen, and withheld from a stranger', () => {
    expect(filter(event, PLAYER_B, sees('target', 'shooter'))).toBe(event);
    expect(filter(event, OBSERVER, sees())).toBeNull();
    expect(formatEvent(event).text).toBe('Shot down 4 of 12 missiles');
  });
});
