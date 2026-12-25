export type CockpitType =
  | 'standard'
  | 'small'
  | 'torso-mounted'
  | 'small-command-console'
  | 'command-console'
  | 'interface'
  | 'vrrp'
  | 'drone-operating-system';

export function getCockpitModifier(cockpitType?: CockpitType): number {
  switch (cockpitType) {
    case 'small':
    case 'torso-mounted':
    case 'small-command-console':
    case 'drone-operating-system':
      return 0.95;
    case 'interface':
      return 1.3;
    case 'vrrp':
      return 1.4;
    default:
      return 1.0;
  }
}

/** Shared base-unit summary; pilot adjustment follows this integer rounding. */
export function calculateBaseBV(
  defensiveBV: number,
  offensiveBV: number,
  cockpitModifiers: readonly number[] = [],
): number {
  return Math.round(
    cockpitModifiers.reduce(
      (bv, modifier) => bv * modifier,
      defensiveBV + offensiveBV,
    ),
  );
}
