/** What attack resolution needs to know about a small unit's weapon. */
export interface ISmallUnitWeaponFacts {
  /**
   * Who fires it: the platoon's small arms, a platoon's field gun, every
   * trooper of a squad, one trooper, or a squad support weapon.
   */
  readonly carriedBy: 'platoon' | 'fieldGun' | 'squad' | 'trooper' | 'support';
  /** The location of the one trooper who carries it. */
  readonly trooper?: string;
  /** Set on infantry weapons only: these resolve with `resolvePlatoonFire`. */
  readonly damagePerTrooper?: number;
  /** +1D6 against conventional infantry. */
  readonly burst?: boolean;
  /** A platoon's prosthetics: damage per trooper at range 0. */
  readonly prostheticDamage?: number;
  /** The same, of those that only hurt conventional infantry. */
  readonly prostheticAntiInfantryDamage?: number;
  /** A platoon's extraneous limbs: damage per trooper at range 0. */
  readonly extraLimbDamage?: number;
  /** The same, of those that only hurt conventional infantry. */
  readonly extraLimbAntiInfantryDamage?: number;
  /** To-hit penalty of prosthetic melee weapons at range 0. */
  readonly prostheticToHit?: number;
  /** What a beast adds at range 0 against all but conventional infantry. */
  readonly mountDamage?: number;
  /** D6 a beast adds at range 0 against conventional infantry. */
  readonly mountBurstDice?: number;
  /** What grapplers or climbing claws take off a leg or swarm attack. */
  readonly prostheticAntiMek?: number;
  /** A weapon that harms only conventional infantry. */
  readonly nonPenetrating?: true;
  readonly isMissile?: boolean;
  /** Missiles per launcher. */
  readonly rackSize?: number;
  /** Damage of one shot or missile, for `resolveSquadWeaponHits`. */
  readonly damagePerHit?: number;
}
