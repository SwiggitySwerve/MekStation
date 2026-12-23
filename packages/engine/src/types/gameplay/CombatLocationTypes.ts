/**
 * Standard biped/quad combat location strings (including rear torso keys).
 */
export type BipedCombatLocation =
  | 'head'
  | 'center_torso'
  | 'center_torso_rear'
  | 'left_torso'
  | 'left_torso_rear'
  | 'right_torso'
  | 'right_torso_rear'
  | 'left_arm'
  | 'right_arm'
  | 'left_leg'
  | 'right_leg';

/**
 * Combat-specific location strings that map to MechLocation enum values.
 * Includes Tripod `'center_leg'` (MegaMek 48fcb2f64 `TripodMek.java:63-66`, `Mek.java:170`).
 */
export type CombatLocation = BipedCombatLocation | 'center_leg';

/**
 * Per-location numeric values (armor or internal structure) for a BattleMech.
 * Standard locations are required; Tripod `'center_leg'` is optional so bipeds
 * and quads do not carry a phantom center leg.
 */
export type CombatLocationValues = Record<BipedCombatLocation, number> &
  Partial<Record<'center_leg', number>>;
