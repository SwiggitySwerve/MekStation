/** Only the page's static data loader imports this module. Keep the full
 * equipment tables and simulation adapters out of the viewer bundle.
 * @spec openspec/changes/add-guided-battle-demo/specs/tactical-map-interface/spec.md
 */
import {
  DemoWeapon,
  type IDemoWeaponSpec,
} from '@/components/gameplay/battleDemo/scenario.cast';
import { getWeaponData } from '@/engine/adapters/CompendiumAdapter.weaponData';
import { normalizeWeaponKey } from '@/utils/effects/weaponEffectMap';
import { damageForProjectiles } from '@/utils/gameplay/clusterWeapons/projectileDamage';
import { getClusterSizeForWeapon } from '@/utils/gameplay/clusterWeapons/weaponSizes';

export function guidedBattleCatalog(): readonly IDemoWeaponSpec[] {
  return Object.values(DemoWeapon).map((name) => {
    const id = normalizeWeaponKey(name);
    const data = getWeaponData(id);
    if (!data)
      throw new Error(
        `Switchback Pass cannot find ${id} in the equipment catalog.`,
      );
    const rack = getClusterSizeForWeapon(id);
    return {
      name,
      damage: rack ? damageForProjectiles(data.damage, rack, 1) : data.damage,
      heat: data.heat,
      usesAmmo: data.ammoPerTon > 0,
      ...(rack ? { rack } : {}),
      range: {
        minimum: data.minRange ?? 0,
        short: data.shortRange,
        medium: data.mediumRange,
        long: data.longRange,
      },
    };
  });
}
