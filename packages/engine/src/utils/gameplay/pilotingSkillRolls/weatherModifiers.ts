import type {
  IEnvironmentalConditions,
  IUnitGameState,
} from '@/types/gameplay';

import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';

import { hasSPA } from '../spaModifiers';

/** The part of a battle's conditions that a piloting or driving roll reads. */
type IPilotingWeather = Pick<
  IEnvironmentalConditions,
  'precipitation' | 'wind'
>;

/** What the wind meets: how the unit moves, and whether it is in the air. */
interface IWindMover {
  /** A vehicle's motion, or that of a WiGE for an AirMech. */
  readonly motionType?: GroundMotionType;
  readonly aloft?: boolean;
  /** An AirMech stays a 'Mech; one without a motion is known to be one. */
  readonly isMech?: boolean;
}

/** A moderate wind adds 1 for a VTOL or WiGE (PlanetaryConditions.java:378-382). */
function moderateWindPenalty(motionType: GroundMotionType | undefined): number {
  return motionType === GroundMotionType.VTOL ||
    motionType === GroundMotionType.WIGE
    ? 1
    : 0;
}

/**
 * What a strong wind adds: 2 for a hovercraft, VTOL or WiGE, nothing for a
 * tracked or wheeled vehicle, 1 for anything that is not a vehicle
 * (PlanetaryConditions.java:383-389).
 */
function strongWindPenalty(motionType: GroundMotionType | undefined): number {
  switch (motionType) {
    case undefined:
      return 1;
    case GroundMotionType.HOVER:
    case GroundMotionType.VTOL:
    case GroundMotionType.WIGE:
      return 2;
    default:
      return 0;
  }
}

/**
 * Whether a wind specialist's skill helps: in a moderate wind only in the air,
 * in a strong one also a 'Mech or a hovercraft on the ground
 * (Entity.java:9041-9049).
 */
function windSkillHelps(
  strong: boolean,
  { motionType, aloft = false, isMech = motionType === undefined }: IWindMover,
): boolean {
  return aloft || (strong && (isMech || motionType === GroundMotionType.HOVER));
}

/**
 * Of this game's condition values, `heavy_rain` is MegaMek's heavy rain,
 * `moderate` wind its moderate gale and `strong` its strong one. Light rain
 * costs nothing. `snow` states no depth, and MegaMek
 * penalizes only heavy snow, so it costs nothing (MegaMek 48fcb2f64
 * PlanetaryConditions.java:353-410).
 */
function penalizes({ precipitation, wind }: IPilotingWeather): boolean {
  return precipitation === 'heavy_rain' || wind !== 'none';
}

/**
 * Each unit knows the weather that changes its rolls, and the gravity, air,
 * wind and temperature that change its MP. Returns the same units when nothing
 * does, so those battles keep the state they had. How bad the air is counts
 * only where the battle's opening says it gets in through a hole.
 */
export function withBattleConditions(
  units: Record<string, IUnitGameState>,
  conditions: IEnvironmentalConditions | undefined,
  badAirGetsIn?: boolean,
): Record<string, IUnitGameState> {
  if (!conditions) return units;
  const { gravity, precipitation, wind } = conditions;
  const { atmosphere = 'standard', temperature = 'normal' } = conditions;
  const { taint, taintKind } = conditions;
  const harsh = {
    atmosphere,
    temperature,
    ...(taintKind && { taintKind }),
    ...(badAirGetsIn && taint && { taint }),
  };
  const facts = {
    ...(penalizes(conditions)
      ? { pilotingWeather: { precipitation, wind } }
      : {}),
    ...(gravity !== 1 ? { gravity } : {}),
    ...(atmosphere !== 'standard' || temperature !== 'normal' || taintKind
      ? { airConditions: harsh }
      : {}),
    ...(wind !== 'none'
      ? { airConditions: { ...harsh, wind, precipitation } }
      : {}),
  };
  if (Object.keys(facts).length === 0) return units;
  return Object.fromEntries(
    Object.entries(units).map(([id, unit]) => [id, { ...unit, ...facts }]),
  );
}

/**
 * The weather's lines on a piloting roll. All Weather removes them all. An
 * Environmental Specialist takes 1 off the rain penalty, or off the wind
 * penalty when no rain or snow falls and `windSkillHelps` (MegaMek 48fcb2f64
 * Entity.java:8993-9062).
 */
export function weatherPilotingModifiers(
  weather: IPilotingWeather | undefined,
  pilotAbilities: readonly string[],
  designatedEnvironment: string | undefined,
  mover: IWindMover = {},
): readonly { readonly name: string; readonly value: number }[] {
  if (!weather || hasSPA(pilotAbilities, 'allweather')) return [];
  const specialty = hasSPA(pilotAbilities, 'env_specialist')
    ? designatedEnvironment?.toLowerCase()
    : undefined;
  const modifiers: { name: string; value: number }[] = [];

  if (weather.precipitation === 'heavy_rain') {
    modifiers.push({ name: 'Heavy rain', value: 1 });
    if (specialty === 'rain') {
      modifiers.push({ name: 'Environmental Specialist (Rain)', value: -1 });
    }
  }
  const strong = weather.wind === 'strong';
  const wind = strong
    ? strongWindPenalty(mover.motionType)
    : weather.wind === 'moderate'
      ? moderateWindPenalty(mover.motionType)
      : 0;
  if (wind > 0) {
    modifiers.push({
      name: strong ? 'Strong wind' : 'Moderate wind',
      value: wind,
    });
    if (
      specialty === 'wind' &&
      weather.precipitation === 'none' &&
      windSkillHelps(strong, mover)
    ) {
      modifiers.push({ name: 'Environmental Specialist (Wind)', value: -1 });
    }
  }
  return modifiers;
}
