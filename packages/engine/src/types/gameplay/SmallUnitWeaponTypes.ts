/** What attack resolution needs to know about a small unit's weapon. */
export interface ISmallUnitWeaponFacts {
  /**
   * Who fires it: the platoon's small arms, a platoon's field gun, every
   * trooper of a squad, one trooper, or a squad support weapon.
   */
  readonly carriedBy: 'platoon' | 'fieldGun' | 'squad' | 'trooper' | 'support';
  /** Set on infantry weapons only: these resolve with `resolvePlatoonFire`. */
  readonly damagePerTrooper?: number;
  /** +1D6 against conventional infantry. */
  readonly burst?: boolean;
  readonly isMissile?: boolean;
  /** Missiles per launcher. */
  readonly rackSize?: number;
  /** Damage of one shot or missile, for `resolveSquadWeaponHits`. */
  readonly damagePerHit?: number;
}
