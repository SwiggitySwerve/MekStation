import type { IWeapon } from '@/types/gameplay/CombatWeaponTypes';

export interface WeaponSelectorProps {
  /** All weapons mounted on the attacker */
  weapons: readonly IWeapon[];
  /**
   * Distance in hexes from attacker to target. Without it no range bracket is
   * marked and no range or minimum-range warning shows.
   */
  rangeToTarget?: number;
  /** Currently selected weapon ids */
  selectedWeaponIds: readonly string[];
  /** Ammo remaining per weapon id (-1 = energy / unlimited) */
  ammo: Readonly<Record<string, number>>;
  /** Callback fired when a weapon is toggled */
  onToggle: (weaponId: string) => void;
}
