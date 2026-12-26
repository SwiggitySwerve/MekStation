/**
 * What the struck unit adds to a critical roll counts whatever caused the roll:
 * +2 for Prototype, +1 for Poor Workmanship and -2 while the location has
 * Anti-Penetrative Ablation armor (MegaMek 48fcb2f64
 * TWGameManager.java:23254-23264).
 */
import type { IGameEvent, IGameSession } from '@/types/gameplay';

import { applyPhysicalCriticalHits } from '@/simulation/runner/phases/physicalAttackDamage';

import { buildDefaultComponentDamageState } from '../componentDamage';
import { resolveCriticalHits } from '../criticalHitResolution';
import { criticalRollModifier } from '../criticalHitResolution/criticalRollModifier';
import { appendPhysicalCriticalChecks } from '../gameSessionPhysicalCriticals';
import { unitFallEvents } from '../unitFall';
import {
  criticalEvents,
  prototypeManifest,
  prototypeSession,
  runnerPrototypeHit,
  sessionPrototypeHit,
} from './quirkModifiers.prototypeRanged.fixtures';

/** The given dice, then ones. */
function dice(...faces: readonly number[]): () => number {
  const queue = [...faces];
  return () => queue.shift() ?? 1;
}

const faces = (total: number) => [Math.floor(total / 2), Math.ceil(total / 2)];

/** Each roll on the center torso, whether or not it has armor. */
const PHYSICAL: Readonly<
  Record<string, (start: IGameSession, roll: number) => readonly IGameEvent[]>
> = {
  'a physical attack in the battle': (start, roll) =>
    appendPhysicalCriticalChecks(start, {
      unitId: 'target',
      sourceUnitId: 'attacker',
      locations: ['center_torso'],
      d6Roller: dice(...faces(roll)),
    }).events,
  'a physical attack in the simulator': (start, roll) => {
    const events: IGameEvent[] = [];
    applyPhysicalCriticalHits({
      state: start.currentState,
      events,
      gameId: start.id,
      unitId: 'target',
      locations: ['center_torso'],
      d6Roller: dice(...faces(roll)),
      manifestsByUnit: new Map([['target', prototypeManifest()]]),
    });
    return events;
  },
};

/** 50 tons fall forward, all 5 damage on the bare center torso. */
const fall = (start: IGameSession, roll: number) =>
  unitFallEvents(start, {
    unitId: 'target',
    pilotingTarget: 5,
    tonnage: 50,
    d6Roller: dice(1, 3, 4, ...faces(roll)),
    reason: 'test',
  });

describe.each(Object.entries({ ...PHYSICAL, 'a fall': fall }))(
  'the quirks on a critical roll from %s',
  (_cause, play) => {
    it.each([
      [[], 0],
      [['poor_work'], 1],
      [['prototype'], 2],
      [['prototype', 'poor_work'], 3],
    ])('%j add %i', (quirks, bonus) => {
      const count = (roll: number) =>
        criticalEvents(play(prototypeSession(quirks), roll)).length;
      expect(count(7 - bonus)).toBe(0);
      expect(count(8 - bonus)).toBe(1);
    });
  },
);

/** The center torso keeps 15 of its 20 points: the hit is a through-armor one. */
const THROUGH_ARMOR = {
  'a weapon in the battle': (start: IGameSession, roll: number) =>
    sessionPrototypeHit(start, roll, false, true).events,
  'a weapon in the simulator': (start: IGameSession, roll: number) =>
    runnerPrototypeHit(start, roll, false, true).events,
};

describe.each(Object.entries({ ...PHYSICAL, ...THROUGH_ARMOR }))(
  'Anti-Penetrative Ablation armor on a critical roll from %s',
  (_cause, play) => {
    const count = (roll: number, armorType: string, armor = 20) =>
      criticalEvents(play(prototypeSession([], { armor, armorType }), roll))
        .length;

    it.each(['Anti-Penetrative Ablation', 'ANTI_PENETRATIVE_ABLATION'])(
      '%s takes 2 off while it lasts',
      (armorType) => {
        expect(count(9, armorType)).toBe(0);
        expect(count(10, armorType)).toBe(1);
      },
    );

    it('is no other armor', () => {
      expect(count(8, 'Standard')).toBe(1);
    });
  },
);

it.each(Object.entries(PHYSICAL))(
  'Anti-Penetrative Ablation armor that is gone does nothing: %s',
  (_cause, play) => {
    const bare = prototypeSession([], {
      armor: 0,
      armorType: 'Anti-Penetrative Ablation',
    });
    expect(criticalEvents(play(bare, 8))).toHaveLength(1);
  },
);

/** TWGameManager.java:23298-23301. */
it.each(Object.entries({ ...PHYSICAL, ...THROUGH_ARMOR, 'a fall': fall }))(
  'reinforced structure takes 1 off a critical roll from %s',
  (cause, play) => {
    const count = (roll: number) =>
      criticalEvents(
        play(
          prototypeSession([], {
            armor: cause === 'a fall' ? 0 : 20,
            reinforcedStructure: true,
          }),
          roll,
        ),
      ).length;
    expect(count(8)).toBe(0);
    expect(count(9)).toBe(1);
  },
);

it('a hit in the back meets the reinforced structure of the torso', () => {
  const target = {
    armor: {},
    structureTypeByLocation: { left_torso: 'reinforced' },
  } as const;
  expect(criticalRollModifier(target, 'left_torso_rear')).toBe(-1);
  expect(criticalRollModifier(target, 'right_torso')).toBe(0);
});

/** TWGameManager.java:23292-23295 and 23403-23405. */
describe('an IndustrialMech', () => {
  it.each(Object.entries({ ...PHYSICAL, ...THROUGH_ARMOR, 'a fall': fall }))(
    'adds 2 to a critical roll from %s',
    (cause, play) => {
      const count = (roll: number) =>
        criticalEvents(
          play(
            prototypeSession([], {
              armor: cause === 'a fall' ? 0 : 20,
              hasIndustrialStructure: true,
            }),
            roll,
          ),
        ).length;
      expect(count(5)).toBe(0);
      expect(count(6)).toBe(1);
    },
  );

  it.each([
    [[5, 6], true, 'left_torso', 3],
    [[6, 6], true, 'left_torso', 4],
    [[6, 6], false, 'left_torso', 3],
  ] as const)(
    'on %j, industrial %s, a torso takes the right number of criticals',
    (roll, hasIndustrialStructure, location, hits) => {
      const slots = [0, 1, 2, 3, 4, 5].map((slotIndex) => ({
        slotIndex,
        componentType: 'heat_sink' as const,
        componentName: 'Heat Sink',
        destroyed: false,
      }));
      const result = resolveCriticalHits(
        'target',
        location,
        { [location]: slots },
        buildDefaultComponentDamageState(),
        dice(...roll),
        undefined,
        { target: { armor: {}, hasIndustrialStructure } },
      );
      expect(result.hits).toHaveLength(hits);
    },
  );
});
