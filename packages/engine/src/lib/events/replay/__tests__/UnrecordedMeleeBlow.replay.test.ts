/**
 * Battles saved before 2026-12-23 hold melee hits on vehicles without armor
 * and structure values. Those files load; the same gap elsewhere is refused.
 */
import type { IGameUnit } from '@/types/gameplay';

import { prepareEventForSerialization } from '@/utils/gameplay/gameEvents/serialization';

import { isUnrecordedMeleeBlow } from '../CombatDamageBaselineSchemaPack';
import {
  acceptAttributedReplayEvent,
  acceptReplayStoredImage,
} from '../ReplayEventAcceptance';
import { bindLegacyJsonImage } from '../ReplayLegacySourceAdapters';

const units = [
  { id: 'tank', vehicleInit: {} },
  { id: 'mech' },
] as unknown as IGameUnit[];
const blow = {
  unitId: 'tank',
  location: 'left_leg',
  damage: 8,
  locationDestroyed: false,
};
const event = {
  id: 'e',
  gameId: 'g',
  sequence: 3,
  timestamp: '2026-12-01T00:00:00.000Z',
  type: 'damage_applied',
  turn: 1,
  phase: 'physical_attack',
  payload: blow,
};
const opening = { ...event, type: 'game_created', payload: { units } };
const read = (stored: object, battle?: object) =>
  acceptAttributedReplayEvent(
    bindLegacyJsonImage('match-log-idb', 2, stored),
    'match-log-idb',
    undefined,
    battle as Parameters<typeof acceptAttributedReplayEvent>[3],
  );

it.each([
  ['a vehicle', blow, true],
  ["a 'Mech", { ...blow, unitId: 'mech' }, false],
  ['a unit the battle does not have', { ...blow, unitId: 'other' }, false],
  ['a location the vehicle has', { ...blow, location: 'Front' }, false],
  ['a destroyed location', { ...blow, locationDestroyed: true }, false],
  ['a null structure', { ...blow, structureRemaining: null }, false],
  ['an unknown field', { ...blow, extra: 1 }, false],
])('recognises the old form: %s', (_label, payload, expected) => {
  expect(isUnrecordedMeleeBlow(payload, units)).toBe(expected);
});

it('reads the event unchanged, with or without the writer’s mark', () => {
  expect(read(event, opening).current.payload).toEqual(blow);
  const marked = {
    ...event,
    replayIntegrity: {
      status: 'unverifiable',
      reason: 'unreadable-stored-event',
      formatId: 'match-log-idb',
    },
  };
  expect(read(marked, opening).current.payload).toEqual(blow);
});

it('refuses it without the opening, and never lets a writer store it', () => {
  expect(() => read(event)).toThrow('does not match');
  const image = event as unknown as Parameters<
    typeof prepareEventForSerialization
  >[0];
  expect(() => acceptReplayStoredImage(image, 'match-log-idb')).toThrow();
  expect(() => prepareEventForSerialization(image)).toThrow('unreadable');
});
