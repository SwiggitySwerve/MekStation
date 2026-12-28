/**
 * Bombs, punches, kicks and falls on Reactive and Ballistic-Reinforced armor
 * (MegaMek 48fcb2f64a1b TWDamageManager.java:3502-3575). A blast is area
 * damage (AreaEffectHelper.java:729-736), which reactive armor halves; punches,
 * kicks and falls are impacts (HitData.java:231-233), which neither armor does.
 */
import type { IUnitGameState } from '@/types/gameplay';

import { GameEventType } from '@/types/gameplay';
import { declareBombing } from '@/utils/gameplay/bombAttack';
import { resolveHexAttacks } from '@/utils/gameplay/hexAttackResolution';

import { readCatalogUnit, type CatalogUnitFile } from './catalogBattle';
import { duel, strike } from './meleeBattle';
import { overflown } from './strafing.test-helpers';

const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';
const REACTIVE = 'battlemechs/4-clan-invasion/standard/Mantis MTS-T3';
const BALLISTIC = 'battlemechs/6-dark-age/experimental/Atlas AS8-K';
const FOE = { q: 0, r: 0 };

const armorOf = (unit: IUnitGameState): number =>
  Object.values(unit.armor).reduce((sum, points) => sum + points, 0);

/** The same unit in standard armor. */
function plain(file: string): CatalogUnitFile {
  const unit = readCatalogUnit(file);
  return {
    ...unit,
    armor: { ...(unit.armor as object), type: 'STANDARD' },
  } as unknown as CatalogUnitFile;
}

it.each([
  // A 10-point HE bomb lands in two groups of five.
  ['Reactive', REACTIVE, 4],
  ['Ballistic-Reinforced', BALLISTIC, 10],
])('takes a bomb on %s armor', (_, foe, lost) => {
  const battle = overflown(
    4,
    { foe: FOE, friend: { q: 1, r: 0 }, far: { q: 0, r: -7 } },
    { bombs: { he: 1, cluster: 0 }, foe },
  );
  const before = armorOf(battle.getSession().currentState.units.foe!);
  const after = resolveHexAttacks(
    declareBombing(battle.getSession(), {
      attackerId: 'fighter',
      bombing: 'dive-bomb',
      drops: [{ hex: FOE, he: 1, cluster: 0 }],
    }),
    () => ({
      dice: [3, 4],
      total: 7,
      isSnakeEyes: false,
      isBoxcars: false,
    }),
    battle.getGrid(),
  );

  expect(before - armorOf(after.currentState.units.foe!)).toBe(lost);
});

describe.each([
  ['Reactive', REACTIVE],
  ['Ballistic-Reinforced', BALLISTIC],
])('%s armor against an impact', (_, file) => {
  /** A hit, then a failed piloting roll and the fall. */
  function blow(target: string | CatalogUnitFile, attack: 'punch' | 'kick') {
    const battle = duel(ATLAS, target);
    const at = () => battle.session.getSession().currentState.units.target;
    const before = armorOf(at());
    const { events } = strike(
      battle,
      attack,
      [6, 6, 3, 1, 1],
      attack === 'kick' ? 'rightLeg' : 'rightArm',
    );
    return {
      lost: before - armorOf(at()),
      fell: events.some(({ type }) => type === GameEventType.UnitFell),
    };
  }

  it('takes a punch as standard armor does', () => {
    expect(blow(file, 'punch')).toEqual(blow(plain(file), 'punch'));
  });

  it('takes a kick and the fall after it as standard armor does', () => {
    const standard = blow(plain(file), 'kick');
    expect(standard.fell).toBe(true);
    expect(blow(file, 'kick')).toEqual(standard);
  });
});
