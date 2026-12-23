/**
 * The battle log says whether a location was lost to the hit itself or to the
 * damage left over from the location before it, in a fall as in a shot.
 */
import type { ILocationDestroyedPayload } from '@/types/gameplay';

import { GameEventType } from '@/types/gameplay';
import { createDamageAppliedEvent } from '@/utils/gameplay/gameEvents';
import { appendUnitFall } from '@/utils/gameplay/unitFall';

import { catalogBattle } from './catalogBattle';
import { recordEvent } from './recordEvent';

const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';

it('tells a leg lost in a fall from the torso lost after it', () => {
  const { session, attacker } = catalogBattle(ATLAS, 3);
  // Every location is one point from destruction, except the center torso.
  for (const location of [
    'left_leg',
    'right_leg',
    'left_arm',
    'right_arm',
    'left_torso',
    'right_torso',
  ]) {
    recordEvent(session, ({ id, currentState: { turn } }, sequence) =>
      createDamageAppliedEvent({
        gameId: id,
        sequence,
        turn,
        unitId: attacker.id,
        location,
        damage: 1,
        armorRemaining: 0,
        structureRemaining: 1,
        locationDestroyed: false,
      }),
    );
  }
  const before = session.getSession();
  // On its front; the first five points land on a leg (5 + 4 = 9).
  const dice = [5, 4];
  const after = appendUnitFall(before, {
    unitId: attacker.id,
    pilotingTarget: 5,
    fallRoll: 1,
    d6Roller: () => dice.shift() ?? 3,
  });
  const lost = after.events
    .slice(before.events.length)
    .filter(({ type }) => type === GameEventType.LocationDestroyed)
    .map(({ payload }) => payload as ILocationDestroyedPayload)
    .map(({ location, viaTransfer }) => [location, viaTransfer]);

  expect(lost.slice(0, 3)).toEqual([
    ['left_leg', false],
    ['left_torso', true],
    ['left_arm', false],
  ]);
});
