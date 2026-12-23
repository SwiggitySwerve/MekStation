/**
 * Pinned MegaMek 48fcb2f64 aerospace/capital controls mass and era-band
 * engine/control multipliers (TestAero, TestSmallCraft, TestAdvancedAerospace).
 */

import { ceilToHalfTon, roundToHalfTon } from '@/utils/physical/weightUtils';

/** Cockpit tonnage by cockpit type name (Aero.java:106-113; TestAero.java:530-540). */
const COCKPIT_TONS: Readonly<Record<string, number>> = {
  Standard: 3,
  Small: 2,
  Primitive: 5,
  'Command Console': 6,
};

const COCKPIT_NAMES_BY_CODE = [
  'Standard',
  'Small',
  'Command Console',
  'Primitive',
] as const;

/** Return tonnage for a cockpit type string. Defaults to 3 (standard). */
export function cockpitTons(cockpitType: string): number {
  return COCKPIT_TONS[cockpitType] ?? 3;
}

/** TestSmallCraft.java:236-252 (MegaMek 48fcb2f64). */
export function smallCraftEngineMultiplier(year: number): number {
  if (year >= 2500) return 0.065;
  if (year >= 2400) return 0.078;
  if (year >= 2300) return 0.091;
  if (year >= 2251) return 0.0975;
  if (year >= 2201) return 0.1105;
  if (year >= 2151) return 0.1235;
  return 0.143;
}

/** TestSmallCraft.java:272-288 (MegaMek 48fcb2f64). */
export function dropshipEngineMultiplier(year: number): number {
  if (year >= 2500) return 0.065;
  if (year >= 2351) return 0.0715;
  if (year >= 2300) return 0.0845;
  if (year >= 2251) return 0.091;
  if (year >= 2201) return 0.1104;
  if (year >= 2151) return 0.117;
  return 0.13;
}

/** TestAdvancedAerospace.java:250-262 (MegaMek 48fcb2f64). */
export function primitiveCapitalEngineMultiplier(year: number): number {
  if (year >= 2300) return 0.06;
  if (year >= 2251) return 0.066;
  if (year >= 2201) return 0.084;
  if (year >= 2151) return 0.102;
  return 0.12;
}

/** TestSmallCraft.java:254-270 (MegaMek 48fcb2f64). */
function smallCraftControlMultiplier(year: number): number {
  if (year >= 2500) return 0.0075;
  if (year >= 2400) return 0.00825;
  if (year >= 2300) return 0.00975;
  if (year >= 2251) return 0.01125;
  if (year >= 2201) return 0.01275;
  if (year >= 2151) return 0.01245;
  return 0.01575;
}

/** TestSmallCraft.java:290-306 (MegaMek 48fcb2f64). */
function dropshipControlMultiplier(year: number): number {
  if (year >= 2500) return 0.0075;
  if (year >= 2351) return 0.009;
  if (year >= 2300) return 0.00975;
  if (year >= 2251) return 0.0105;
  if (year >= 2201) return 0.012;
  if (year >= 2151) return 0.0135;
  return 0.015;
}

/** TestAdvancedAerospace.java:376-388 (MegaMek 48fcb2f64). */
function primitiveCapitalControlMultiplier(year: number): number {
  if (year >= 2300) return 0.0025;
  if (year >= 2251) return 0.00275;
  if (year >= 2201) return 0.0035;
  if (year >= 2151) return 0.005;
  return 0.00625;
}

export type AerospaceControlsTonsInput =
  | {
      readonly family: 'aerospaceFighter';
      readonly cockpitType: number;
    }
  | {
      readonly family: 'conventionalFighter';
      readonly tonnage: number;
    }
  | {
      readonly family: 'smallCraft' | 'dropShip';
      readonly tonnage: number;
      readonly primitive: boolean;
      readonly originalBuildYear: number;
    }
  | {
      readonly family: 'jumpShip' | 'warShip' | 'spaceStation';
      readonly tonnage: number;
      readonly primitive: boolean;
      readonly originalBuildYear: number;
    };

/**
 * Pinned MegaMek controls / cockpit tonnage (`getWeightControls`).
 * MegaMek 48fcb2f64:
 * - TestAero.java:523-541 (ASF cockpit table; CF 10% rounded to nearest half ton)
 * - TestSmallCraft.java:254-270,290-306,361-370 (SmallCraft Ceil.HALF_TON; DropShip Ceil.TON)
 * - TestAdvancedAerospace.java:361-388 (SpaceStation 0.001; JumpShip/WarShip 0.0025; primitive by year; Ceil.TON)
 */
export function aerospaceControlsTons(
  input: AerospaceControlsTonsInput,
): number {
  switch (input.family) {
    case 'aerospaceFighter':
      return cockpitTons(
        COCKPIT_NAMES_BY_CODE[input.cockpitType] ?? 'Standard',
      );
    case 'conventionalFighter':
      return roundToHalfTon(0.1 * input.tonnage);
    case 'smallCraft': {
      const year = input.primitive ? input.originalBuildYear : 2500;
      return ceilToHalfTon(input.tonnage * smallCraftControlMultiplier(year));
    }
    case 'dropShip': {
      const year = input.primitive ? input.originalBuildYear : 2500;
      return Math.ceil(input.tonnage * dropshipControlMultiplier(year));
    }
    case 'jumpShip':
    case 'warShip':
    case 'spaceStation': {
      if (input.primitive) {
        return Math.ceil(
          input.tonnage *
            primitiveCapitalControlMultiplier(input.originalBuildYear),
        );
      }
      const mult = input.family === 'spaceStation' ? 0.001 : 0.0025;
      return Math.ceil(input.tonnage * mult);
    }
  }
}
