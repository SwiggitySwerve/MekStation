/**
 * The one optional minefield setting: what may be chosen, what it lays, and
 * that a battle without it is the battle it was before.
 */
import { createLiveBattleEngine } from '@/engine/createLiveBattleEngine';
import { createMinimalGrid } from '@/engine/GameEngine.helpers';
import {
  layMinefields,
  MINEFIELD_CHOICES,
  minefieldSettingSchema,
} from '@/utils/gameplay/minefields/minefieldSetting';

const FEW = { count: 8, density: 10 } as const;

describe('minefield setting', () => {
  it('offers Few (eight fields of density 10) and Many', () => {
    expect(MINEFIELD_CHOICES.map(({ label }) => label)).toEqual([
      'Few',
      'Many',
    ]);
    expect(MINEFIELD_CHOICES[0].setting).toEqual(FEW);
  });

  it('accepts only the offered choices', () => {
    for (const { setting } of MINEFIELD_CHOICES)
      expect(minefieldSettingSchema.parse(setting)).toEqual(setting);
    for (const refused of [
      { count: 5000, density: 10 },
      { count: 8, density: 30 },
      { count: 0, density: 10 },
      { count: 8 },
      { count: 8, density: 10, hidden: false },
    ])
      expect(minefieldSettingSchema.safeParse(refused).success).toBe(false);
  });

  it('lays hidden fields clear of the deployment rows, the same per seed', () => {
    const grid = createMinimalGrid(8);
    const fields = layMinefields(grid, 42, FEW) ?? {};
    expect(Object.keys(fields)).toHaveLength(8);
    for (const [key, field] of Object.entries(fields)) {
      expect(Math.abs(Number(key.split(',')[1]))).toBeLessThan(4);
      expect(field).toMatchObject({ density: 10, hidden: true });
    }
    expect(layMinefields(grid, 42, FEW)).toEqual(fields);
    expect(layMinefields(grid, 42, undefined)).toBeUndefined();
    expect(layMinefields(grid, 42, null)).toBeUndefined();
  });

  it('puts the fields into a battle, and none without the setting', () => {
    const open = (minefieldSetting?: typeof FEW) =>
      createLiveBattleEngine({
        seed: 7,
        mapRadius: 8,
        minefieldSetting,
      })
        .createInteractiveSession([], [], [], {}, { id: 'mine-battle' })
        .getSession();
    expect(Object.keys(open(FEW).currentState.minefields ?? {})).toHaveLength(
      8,
    );
    expect(open().currentState.minefields).toBeUndefined();
  });
});
