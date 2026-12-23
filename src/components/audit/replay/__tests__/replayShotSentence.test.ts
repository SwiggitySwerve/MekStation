/** @spec openspec/changes/version-battle-turn-sequence/specs/replay-library/spec.md */
import { GameEventType, GamePhase, type IGameEvent } from '@/types/gameplay';
import {
  createAttackDeclaredEvent,
  createAttackResolvedEvent,
  createTerrainChangedEvent,
} from '@/utils/gameplay/gameEvents';

import { replayShotSentence } from '../replayShotSentence';

const attacker = { unitId: 'one' };
const target = { unitId: 'two' };
const names = { one: 'Archer', two: 'Raven' };
const sentence = (
  ...args: Parameters<typeof replayShotSentence>
): string | undefined => replayShotSentence(...args)?.text;
const attack = {
  gameId: 'g',
  turn: 2,
  attackerId: attacker.unitId,
  targetId: target.unitId,
  toHitNumber: 7,
};
const weaponId = 'mount-id';
const declare = createAttackDeclaredEvent({
  ...attack,
  sequence: 20,
  weapons: [weaponId],
  modifiers: [],
  weaponAttacks: [{ weaponId, weaponName: 'Medium Laser', damage: 5, heat: 3 }],
});
const resolved = createAttackResolvedEvent({
  ...attack,
  sequence: 26,
  weaponId,
  hit: false,
  roll: 8,
});
const shot = (payload: unknown): IGameEvent => ({
  ...resolved,
  payload: payload as IGameEvent['payload'],
});

it('uses only cover evidence already present at this event', () => {
  const later = createTerrainChangedEvent('g', 27, 2, GamePhase.WeaponAttack, {
    hex: { q: 1, r: 2 },
    reason: 'damageable_cover_hit',
    sourceUnitId: attacker.unitId,
    previousTerrain: 'wall',
    terrain: 'clear',
  });
  const text = sentence([declare, resolved, later], 1, names);
  expect(text).toContain('Medium Laser missed Raven');
  expect(text).not.toContain('cover');
  const shielded = {
    ...declare,
    payload: {
      ...declare.payload,
      modifiers: [{ name: 'Partial Cover', source: 'terrain', value: 1 }],
    },
  } as IGameEvent;
  expect(sentence([shielded, resolved], 1, names)).toContain(
    'Medium Laser struck cover shielding Raven',
  );
});

it('does not identify a withheld attacker from the event envelope or another mount', () => {
  const hidden = shot({ targetId: target.unitId, hit: true, weaponId });
  const text = sentence([declare, hidden], 1, names);
  expect(text).toBe('Unidentified shot hit Raven');
  expect(text).not.toMatch(/damage|rolled|undefined|Archer|Laser|mount-id/);
});

it('drops unnamed contacts and unknown mounts without printing their ids', () => {
  const text = sentence([declare, resolved], 1, {});
  expect(text).toBe('Unidentified shot missed (rolled 8, needed 7+)');
  expect(sentence([resolved], 0, names)).not.toContain(weaponId);
});

it('leaves non-shots and records with no reliable result to the battle log wording', () => {
  expect(sentence([declare], 0, names)).toBeUndefined();
  expect(sentence([], -1, names)).toBeUndefined();
  for (const payload of [
    null,
    {},
    { hit: 'false' },
    { hit: true, location: 42 },
  ]) {
    expect(sentence([shot(payload)], 0, names)).toBeUndefined();
  }
});

it('keeps a readable outcome when an imported declaration is incomplete', () => {
  for (const fragment of [
    { weaponAttacks: {} },
    { weaponAttacks: [null] },
    { modifiers: [null] },
    { modifiers: [{ source: 'terrain', value: 1 }] },
  ]) {
    const broken = {
      ...declare,
      type: GameEventType.AttackDeclared,
      payload: { ...declare.payload, ...fragment },
    } as IGameEvent;
    const text = sentence([broken, resolved], 1, names);
    expect(text).toContain('missed Raven (rolled 8, needed 7+)');
    expect(text).not.toMatch(/undefined|mount-id/);
  }
});
