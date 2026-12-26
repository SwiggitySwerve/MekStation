import { mountKey } from '@/lib/battle-session/battleWeaponNames';
/**
 * Shot outcome feedback reads only the events the viewer already has: the
 * shot's own declaration (for cover modifiers), its resolution, and a cover
 * terrain change recorded straight after it. Nothing is rerolled or rebuilt.
 *
 * Shapes follow the cover-shot study (.review/guided-battle-20261216/645-cover-shot):
 * medium laser, open 7+, partial cover or light woods 8+.
 */
import { ShotCoverKind } from '@/lib/battle-session/planning/shotCover';
import {
  GameEventType,
  GamePhase,
  type IGameEvent,
  type IToHitModifier,
} from '@/types/gameplay';
import {
  createAttackDeclaredEvent,
  createAttackResolvedEvent,
  createTerrainChangedEvent,
} from '@/utils/gameplay/gameEvents';

import { ShotOutcomeKind, shotOutcome } from '../shotOutcome';
import { attackSentence } from '../shotSummary';

const base: IToHitModifier[] = [
  { name: 'Gunnery Skill', value: 4, source: 'base' },
  { name: 'Range (medium)', value: 2, source: 'range' },
  { name: 'Attacker Movement', value: 1, source: 'attacker_movement' },
];
const partialCover: IToHitModifier = {
  name: 'Partial Cover',
  value: 1,
  source: 'terrain',
  description: 'Target in partial cover: +1',
};
const lightWoods: IToHitModifier = {
  name: 'Target Terrain',
  value: 1,
  source: 'terrain',
  description: 'Target in light woods: +1',
};
const hullDown: IToHitModifier = {
  name: 'Hull-Down',
  value: 2,
  source: 'terrain',
  description: 'Target in hull-down position: +2',
};

function declared(
  sequence: number,
  toHit: number,
  modifiers: readonly IToHitModifier[],
  attacker = 'atlas',
): IGameEvent {
  return createAttackDeclaredEvent(
    'g',
    sequence,
    2,
    attacker,
    'marauder',
    ['ml'],
    toHit,
    [...modifiers],
    [{ weaponId: 'ml', weaponName: 'Medium Laser', heat: 3, damage: 5 }],
  );
}

function resolved(
  sequence: number,
  roll: number,
  toHit: number,
  hit: boolean,
  attacker = 'atlas',
): IGameEvent {
  return hit
    ? createAttackResolvedEvent(
        'g',
        sequence,
        2,
        attacker,
        'marauder',
        'ml',
        roll,
        toHit,
        true,
        'center_torso',
        5,
      )
    : createAttackResolvedEvent(
        'g',
        sequence,
        2,
        attacker,
        'marauder',
        'ml',
        roll,
        toHit,
        false,
      );
}

const building = (cf: number) =>
  JSON.stringify([{ type: 'building', level: 1, constructionFactor: cf }]);

function coverHit(
  sequence: number,
  before: string,
  after: string,
  source = 'atlas',
): IGameEvent {
  return createTerrainChangedEvent('g', sequence, 2, GamePhase.WeaponAttack, {
    hex: { q: 3, r: 1 },
    previousTerrain: before,
    terrain: after,
    reason: 'damageable_cover_hit',
    sourceUnitId: source,
  });
}

const last = (events: readonly IGameEvent[]) =>
  shotOutcome(
    events,
    events.findLastIndex((e) => e.type === GameEventType.AttackResolved),
  );

describe('shot outcome feedback', () => {
  it('calls a 7 against partial cover 8+ a near miss caused by the +1', () => {
    const outcome = last([
      declared(1, 8, [...base, partialCover]),
      resolved(2, 7, 8, false),
    ]);
    expect(outcome.kind).toBe(ShotOutcomeKind.NearMiss);
    expect(outcome.cover).toEqual([
      { kind: ShotCoverKind.PartialCover, label: 'Partial cover', value: 1 },
    ]);
    expect(outcome.label).toBe('Near miss');
    expect(outcome.detail).toBe('Partial cover +1 raised 7+ to 8+');
  });

  it('names light woods rather than partial cover for the same near miss', () => {
    const outcome = last([
      declared(1, 8, [...base, lightWoods]),
      resolved(2, 7, 8, false),
    ]);
    expect(outcome.kind).toBe(ShotOutcomeKind.NearMiss);
    expect(outcome.cover[0].kind).toBe(ShotCoverKind.LightWoods);
    expect(outcome.detail).toBe('Light woods +1 raised 7+ to 8+');
  });

  it('names hull down with its own +2', () => {
    const outcome = last([
      declared(1, 9, [...base, hullDown]),
      resolved(2, 7, 9, false),
    ]);
    expect(outcome.kind).toBe(ShotOutcomeKind.NearMiss);
    expect(outcome.detail).toBe('Hull down +2 raised 7+ to 9+');
  });

  it('does not blame cover when the declaration does not prove an open roll', () => {
    for (const [target, terms] of [
      [8, [partialCover]],
      [8, [...base, { ...partialCover, source: 'range' }]],
      [
        13,
        [...base, { name: 'Other', value: 5, source: 'range' }, partialCover],
      ],
    ] as const) {
      expect(
        last([
          declared(1, target, terms),
          resolved(2, target - 1, target, false),
        ]).kind,
      ).toBe(ShotOutcomeKind.Miss);
    }
  });

  it('never assigns cover from a declaration made after the shot', () => {
    const outcome = last([
      resolved(1, 7, 8, false),
      declared(2, 8, [...base, partialCover]),
    ]);
    expect(outcome.cover).toEqual([]);
    expect(outcome.kind).toBe(ShotOutcomeKind.Miss);
  });

  it('keeps a roll too low even without cover a regular miss', () => {
    const outcome = last([
      declared(1, 8, [...base, partialCover]),
      resolved(2, 6, 8, false),
    ]);
    expect(outcome.kind).toBe(ShotOutcomeKind.Miss);
    expect(outcome.detail).toBe('Short by 2');
  });

  it('keeps an open-ground miss by one a regular miss', () => {
    const outcome = last([declared(1, 7, base), resolved(2, 6, 7, false)]);
    expect(outcome.kind).toBe(ShotOutcomeKind.Miss);
    expect(outcome.cover).toEqual([]);
    expect(outcome.detail).toBe('Short by 1');
  });

  it('reports a passing roll the building absorbed with its recorded strength', () => {
    const outcome = last([
      declared(1, 8, [...base, partialCover]),
      resolved(2, 8, 8, false),
      coverHit(3, building(40), building(35)),
    ]);
    expect(outcome.kind).toBe(ShotOutcomeKind.CoverAbsorbed);
    expect(outcome.label).toBe('Stopped by cover');
    expect(outcome.coverDamage).toEqual({
      hex: { q: 3, r: 1 },
      label: 'Building',
      before: 40,
      after: 35,
      destroyed: false,
    });
    expect(outcome.detail).toBe('Building 40 → 35');
  });

  it('reports a building destroyed by the absorbed shot', () => {
    const outcome = last([
      declared(1, 8, [...base, partialCover]),
      resolved(2, 9, 8, false),
      coverHit(3, building(4), 'clear'),
    ]);
    expect(outcome.coverDamage?.destroyed).toBe(true);
    expect(outcome.detail).toBe('Building 4 → destroyed');
  });

  it('says cover absorbed the hit without inventing strength when none changed', () => {
    const outcome = last([
      declared(1, 8, [...base, partialCover]),
      resolved(2, 8, 8, false),
    ]);
    expect(outcome.kind).toBe(ShotOutcomeKind.CoverAbsorbed);
    expect(outcome.coverDamage).toBeUndefined();
    expect(outcome.detail).toBe('Partial cover absorbed the hit');
  });

  it('ignores a terrain change from a different attacker', () => {
    const outcome = last([
      declared(1, 8, [...base, partialCover]),
      resolved(2, 8, 8, false),
      coverHit(3, building(40), building(35), 'someone-else'),
    ]);
    expect(outcome.coverDamage).toBeUndefined();
  });

  it('does not claim cover for a passing roll with no cover evidence', () => {
    const outcome = last([declared(1, 7, base), resolved(2, 8, 7, false)]);
    expect(outcome.kind).toBe(ShotOutcomeKind.NoDamage);
    expect(outcome.label).toBe('No damage');
  });

  it('does not claim cover when the shot lost its spotter', () => {
    const spotterLost: IGameEvent = {
      ...resolved(2, 8, 8, false),
      type: GameEventType.IndirectFireSpotterLost,
      payload: {
        attackerId: 'atlas',
        spotterId: 's',
        weaponId: 'ml',
        targetHex: { q: 0, r: 0 },
        reason: 'Spotter destroyed before resolution',
      } as unknown as IGameEvent['payload'],
    };
    const outcome = last([
      declared(1, 8, [...base, partialCover]),
      { ...spotterLost, sequence: 2 },
      resolved(3, 8, 8, false),
    ]);
    expect(outcome.kind).toBe(ShotOutcomeKind.NoDamage);
  });

  it('marks a hit through woods without saying the trees absorbed it', () => {
    const outcome = last([
      declared(1, 8, [...base, lightWoods]),
      resolved(2, 9, 8, true),
    ]);
    expect(outcome.kind).toBe(ShotOutcomeKind.Hit);
    expect(outcome.detail).toBe('Through light woods +1');
  });

  it('keeps a plain hit plain', () => {
    const outcome = last([declared(1, 7, base), resolved(2, 9, 7, true)]);
    expect(outcome.kind).toBe(ShotOutcomeKind.Hit);
    expect(outcome.label).toBe('Hit');
    expect(outcome.detail).toBeUndefined();
  });

  it('drops cover context when two declarations could match', () => {
    const outcome = last([
      declared(1, 8, [...base, partialCover]),
      declared(2, 8, [...base, partialCover]),
      resolved(3, 7, 8, false),
    ]);
    expect(outcome.kind).toBe(ShotOutcomeKind.Miss);
    expect(outcome.cover).toEqual([]);
  });

  it('drops cover context when the declared number disagrees with the roll', () => {
    const outcome = last([
      declared(1, 9, [...base, partialCover]),
      resolved(2, 7, 8, false),
    ]);
    expect(outcome.cover).toEqual([]);
    expect(outcome.kind).toBe(ShotOutcomeKind.Miss);
  });

  it('falls back to the outcome alone for a fog-redacted shot', () => {
    const redacted: IGameEvent = {
      ...resolved(2, 8, 8, false),
      actorId: undefined,
      payload: {
        targetId: 'marauder',
        roll: 8,
        toHitNumber: 8,
        hit: false,
      } as unknown as IGameEvent['payload'],
    };
    const outcome = last([
      declared(1, 8, [...base, partialCover]),
      redacted,
      coverHit(3, building(40), building(35)),
    ]);
    expect(outcome.kind).toBe(ShotOutcomeKind.NoDamage);
    expect(outcome.cover).toEqual([]);
    expect(outcome.coverDamage).toBeUndefined();
  });

  it('gives no margin when the roll was withheld', () => {
    const outcome = last([declared(1, 8, base), resolved(2, 0, 8, false)]);
    expect(outcome.kind).toBe(ShotOutcomeKind.Miss);
    expect(outcome.detail).toBeUndefined();
  });

  it('says the absorbed shot struck cover rather than missed', () => {
    const events = [
      declared(1, 8, [...base, partialCover]),
      resolved(2, 8, 8, false),
    ];
    const text = attackSentence(
      events[1].payload as never,
      { marauder: 'Marauder' },
      { [mountKey('atlas', 'ml')]: 'Medium Laser' },
      last(events),
    );
    expect(text).toBe(
      'Medium Laser struck cover shielding Marauder (rolled 8, needed 8+)',
    );
  });
});
