import type { IFallOnUnit, IGameEvent } from '@/types/gameplay';

import { formatEvent } from '@/components/gameplay/EventLogDisplay.formatters';
import { createPhysicalAttackResolvedEvent } from '@/utils/gameplay/gameEvents';

const names = { p: 'Atlas', o: 'Hunchback', o2: 'Locust' };

function shove(fall: Omit<IFallOnUnit, 'unitId' | 'targetId'>): IGameEvent {
  return createPhysicalAttackResolvedEvent({
    gameId: 'game',
    sequence: 1,
    turn: 1,
    attackerId: 'p',
    targetId: 'o',
    attackType: 'push',
    roll: 8,
    toHitNumber: 4,
    hit: true,
    fallsOnUnits: [{ unitId: 'o', targetId: 'o2', ...fall }],
  });
}

const text = (event: IGameEvent, lookup: Record<string, string> = names) =>
  formatEvent(event, {}, lookup).text;

describe('a unit shoved onto another in the battle log', () => {
  it('tells who was hit, on what roll and how hard', () => {
    expect(
      text(shove({ toHitNumber: 7, roll: 9, hit: true, damage: 12 })),
    ).toBe(
      'Physical push HIT (rolled 8, needed 4+). Hunchback falls on Locust (rolled 9, needed 7+) for 12 damage',
    );
  });

  it('tells of a miss and of a hit without a roll', () => {
    expect(
      text(shove({ toHitNumber: 7, roll: 6, hit: false, damage: 0 })),
    ).toContain('. Hunchback falls past Locust (rolled 6, needed 7+)');
    expect(text(shove({ hit: true, damage: 12 }))).toContain(
      '. Hunchback falls on Locust (automatic) for 12 damage',
    );
  });

  it('does not name a hidden unit', () => {
    expect(
      text(shove({ hit: true, damage: 12 }), { p: 'Atlas', o: 'Hunchback' }),
    ).toContain('Hunchback falls on an unidentified unit');
  });
});
