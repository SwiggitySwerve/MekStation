/**
 * A mount id starts with the id of the unit, and variants are named after
 * weapons. What a weapon does comes from its own name.
 */
import {
  clusterRackSize,
  isMissileClusterWeapon,
  isStreakLauncher,
} from '../clusterWeapons';
import { clusterHitStats } from '../damage/expectedDamage';
import { isIndirectFireCapable } from '../indirectFire';
import { weaponTypeText } from '../weaponTypeText';

describe('weapon type of a mount on a unit named after a weapon', () => {
  it('keeps a Medium Laser on a Hunter (LRM10) a laser', () => {
    const id = 'hunter-light-support-tank-lrm10-medium-laser-1';

    expect(clusterRackSize(id, 'Medium Laser')).toBeUndefined();
    expect(isMissileClusterWeapon(id, 'Medium Laser')).toBe(false);
    expect(isIndirectFireCapable(id, 'Medium Laser')).toBe(false);
  });

  it('reads the LRM 5 of a Maxim (SRM2) as a rack of five', () => {
    const id = 'maxim-heavy-hover-transport-srm2-lrm-5-1';

    expect(clusterRackSize(id, 'LRM 5')).toBe(5);
  });

  it('rolls the plain SRM 2 of a Plainsman (Streak) on the cluster table', () => {
    const id = 'plainsman-medium-hovertank-streak-srm-2-1';
    const weapon = {
      id,
      name: 'SRM 2',
      damage: 4,
      heat: 2,
      minRange: 0,
      shortRange: 3,
      mediumRange: 6,
      longRange: 9,
      ammoPerTon: 50,
      destroyed: false,
    };

    expect(isStreakLauncher(id, 'SRM 2')).toBe(false);
    expect(clusterHitStats(weapon).mean).toBeLessThan(2);
  });

  it('lets the LRM of a unit named Streak fire indirectly', () => {
    expect(isIndirectFireCapable('example-streak-lrm-10-1', 'LRM 10')).toBe(
      true,
    );
  });

  it('reads the id only when a mount carries no name', () => {
    expect(weaponTypeText('lrm-20-2', undefined)).toBe('lrm-20');
    expect(weaponTypeText('lrm-20-2', '')).toBe('lrm-20');
    expect(weaponTypeText('lrm-20-2', 'LRM 20')).toBe('LRM 20');
  });
});
