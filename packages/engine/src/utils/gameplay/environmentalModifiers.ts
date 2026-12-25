/**
 * Environmental Modifiers Module
 * Implements BattleTech environmental combat modifiers for light, weather,
 * wind, gravity, and atmosphere conditions.
 */

import type { IToHitModifierDetail } from '@/types/gameplay/CombatInterfaces';
import type {
  FogCondition,
  IEnvironmentalConditions,
  LightCondition,
  PrecipitationCondition,
  TemperatureCondition,
  WindCondition,
} from '@/types/gameplay/EnvironmentalConditions';

import { hasRepresentedActiveEI } from '@/lib/spa/neuralInterface';

import { hasSPA } from './spaModifiers/canonicalize';

export type {
  AtmosphereCondition,
  FogCondition,
  IEnvironmentalConditions,
  LightCondition,
  PrecipitationCondition,
  TemperatureCondition,
  WindCondition,
} from '@/types/gameplay/EnvironmentalConditions';

// =============================================================================
// Constants
// =============================================================================

/** Heat dissipation bonus in extreme cold */
const EXTREME_COLD_HEAT_BONUS = 2;

/** Heat dissipation penalty in extreme heat */
const EXTREME_HEAT_PENALTY = -2;

/**
 * Default environmental conditions (normal daylight, standard everything).
 */
export const DEFAULT_ENVIRONMENTAL_CONDITIONS: IEnvironmentalConditions = {
  light: 'daylight',
  precipitation: 'none',
  fog: 'none',
  blowingSand: false,
  wind: 'none',
  gravity: 1.0,
  atmosphere: 'standard',
  temperature: 'normal',
};

/**
 * Create environmental conditions with defaults for unspecified fields.
 */
export function createEnvironmentalConditions(
  overrides: Partial<IEnvironmentalConditions> = {},
): IEnvironmentalConditions {
  return {
    ...DEFAULT_ENVIRONMENTAL_CONDITIONS,
    ...overrides,
  };
}

// =============================================================================
// Light Condition Modifiers
// =============================================================================

/** Light condition to-hit modifiers */
const LIGHT_MODIFIERS: Readonly<Record<LightCondition, number>> = {
  daylight: 0,
  dawn: 1,
  dusk: 1,
  night: 2,
  full_moon: 2,
  glare: 2,
  moonless: 3,
  solar_flare: 3,
  pitch_black: 4,
};

/**
 * The lights in which a lit target takes the darkness off: full moon,
 * moonless and pitch black, not dusk, glare or solar flare. `night` is what
 * older battles recorded for a full moon.
 */
export const SEARCHLIGHT_LIGHTS: ReadonlySet<LightCondition> =
  new Set<LightCondition>(['night', 'full_moon', 'moonless', 'pitch_black']);

/**
 * Calculate to-hit modifier from light conditions.
 * Weapon light penalties, MegaMek 48fcb2f64 PlanetaryConditions.java:297-309.
 * Dawn counts as dusk and night as a full moon: older battles recorded them.
 */
export function calculateLightModifier(
  light: LightCondition,
): IToHitModifierDetail | null {
  const value = LIGHT_MODIFIERS[light];
  if (value === 0) return null;

  return {
    name: 'Light Conditions',
    value,
    source: 'environmental',
    description: `${light} conditions: +${value}`,
  };
}

// =============================================================================
// Precipitation Modifiers
// =============================================================================

/**
 * Precipitation to-hit modifiers, MegaMek 48fcb2f64
 * PlanetaryConditions.java:340-350. Light rain troubles only conventional
 * infantry; `snow` is MegaMek's moderate snowfall.
 */
const PRECIPITATION_MODIFIERS: Readonly<
  Record<PrecipitationCondition, number>
> = {
  none: 0,
  light_rain: 0,
  heavy_rain: 1,
  snow: 1,
};

/**
 * Calculate to-hit modifier from precipitation.
 * Heavy rain: +1, Snow: +1.
 */
export function calculatePrecipitationModifier(
  precipitation: PrecipitationCondition,
): IToHitModifierDetail | null {
  const value = PRECIPITATION_MODIFIERS[precipitation];
  if (value === 0) return null;

  const labels: Record<string, string> = {
    light_rain: 'Light rain',
    heavy_rain: 'Heavy rain',
    snow: 'Snowfall',
  };

  return {
    name: 'Precipitation',
    value,
    source: 'environmental',
    description: `${labels[precipitation]}: +${value}`,
  };
}

// =============================================================================
// Fog Modifiers
// =============================================================================

/**
 * Heavy fog adds 1 to energy weapons only; light fog changes no shot
 * (MegaMek 48fcb2f64 ComputeEnvironmentalToHitMods.java:118-121).
 */
export function calculateFogModifier(
  fog: FogCondition,
  isEnergyWeapon: boolean = false,
): IToHitModifierDetail | null {
  if (fog !== 'heavy_fog' || !isEnergyWeapon) return null;

  return {
    name: 'Fog',
    value: 1,
    source: 'environmental',
    description: 'Heavy fog affects energy weapons: +1',
  };
}

// =============================================================================
// Blowing Sand Modifiers
// =============================================================================

/**
 * Calculate the MegaMek blowing-sand modifier.
 * Blowing sand applies +1 only to energy-weapon attacks.
 */
export function calculateBlowingSandModifier(
  blowingSand: boolean,
  isEnergyWeapon: boolean = false,
): IToHitModifierDetail | null {
  if (!blowingSand || !isEnergyWeapon) return null;

  return {
    name: 'Blowing Sand',
    value: 1,
    source: 'environmental',
    description: 'Blowing sand affects energy weapons: +1',
  };
}

// =============================================================================
// Wind Modifiers
// =============================================================================

/** Wind to-hit modifiers for missile weapons */
const WIND_MISSILE_MODIFIERS: Readonly<Record<WindCondition, number>> = {
  none: 0,
  moderate: 1,
  strong: 2,
};

/**
 * Calculate missile to-hit modifier from wind conditions.
 * Moderate wind: +1 missiles, Strong wind: +2 missiles.
 * Only applies to missile weapons — caller must filter.
 */
export function calculateWindMissileModifier(
  wind: WindCondition,
): IToHitModifierDetail | null {
  const value = WIND_MISSILE_MODIFIERS[wind];
  if (value === 0) return null;

  return {
    name: 'Wind (Missiles)',
    value,
    source: 'environmental',
    description: `${wind === 'moderate' ? 'Moderate' : 'Strong'} wind affects missiles: +${value}`,
  };
}

/**
 * A strong gale also adds 1 to direct-fire ballistic weapons
 * (MegaMek 48fcb2f64 ComputeEnvironmentalToHitMods.java:95-100).
 */
function calculateWindBallisticModifier(
  wind: WindCondition,
): IToHitModifierDetail | null {
  if (wind !== 'strong') return null;
  return {
    name: 'Wind (Ballistics)',
    value: 1,
    source: 'environmental',
    description: 'Strong wind affects ballistic weapons: +1',
  };
}

// =============================================================================
// Gravity Effects
// =============================================================================

/**
 * Walking or jumping MP under gravity: divided by it and rounded, a half going
 * down (MegaMek 48fcb2f64 Entity.java:11748-11757). Zero or less counts as 1 G.
 */
export function scaleMovementPoints(mp: number, gravity: number): number {
  if (gravity <= 0) return mp;
  return Math.max(0, Math.ceil(mp / gravity - 0.5));
}

/**
 * Gravity adds 1 for each full 0.2 G away from 1 G to missiles and direct-fire
 * ballistic weapons (MegaMek 48fcb2f64 ComputeEnvironmentalToHitMods.java:
 * 136-142). Java's 32-bit rounding loses the step at exactly 0.8, 0.6 and
 * 1.4 G; this keeps it, as the rule means.
 */
function calculateGravityModifier(
  gravity: number,
): IToHitModifierDetail | null {
  const value = Math.floor(Math.abs(gravity - 1) / 0.2 + 1e-6);
  if (value === 0) return null;
  return {
    name: 'Gravity',
    value,
    source: 'environmental',
    description: `${gravity} G affects missiles and ballistic weapons: +${value}`,
  };
}

/**
 * Scale fall damage by gravity factor.
 * Higher gravity = more fall damage, lower gravity = less.
 *
 * @param baseDamage - Base fall damage
 * @param gravity - Gravity in G units (1.0 = standard)
 * @returns Adjusted fall damage (minimum 0)
 */
export function scaleFallDamage(baseDamage: number, gravity: number): number {
  if (gravity <= 0) return 0; // Safety
  return Math.max(0, Math.round(baseDamage * gravity));
}

// =============================================================================
// Temperature Effects
// =============================================================================

/**
 * Get heat dissipation modifier from temperature extremes. MegaMek changes
 * heat by 1 for each 10 degrees C above 50 or below -30 (HeatResolver.java
 * :1365-1396), so these two steps stand for 70 and -50 degrees.
 * Extreme cold: +2 effective heat sinks.
 * Extreme heat: -2 effective heat sinks.
 *
 * @param temperature - Temperature condition
 * @returns Heat dissipation modifier
 */
export function getTemperatureHeatModifier(
  temperature: TemperatureCondition,
): number {
  switch (temperature) {
    case 'extreme_cold':
      return EXTREME_COLD_HEAT_BONUS;
    case 'normal':
      return 0;
    case 'extreme_heat':
      return EXTREME_HEAT_PENALTY;
  }
}

// =============================================================================
// Combined Environmental Modifier Calculation
// =============================================================================

/**
 * Options for calculating environmental modifiers.
 */
interface IEnvironmentalModifierOptions {
  /** Whether the weapon is an energy weapon (for blowing sand effects) */
  readonly isEnergyWeapon?: boolean;
  /** Whether the weapon is a missile weapon (for wind effects) */
  readonly isMissileWeapon?: boolean;
  /** Whether the weapon is a direct-fire ballistic weapon (wind, gravity). */
  readonly isBallisticWeapon?: boolean;
  /** The target's heat, which gives it away in the dark. */
  readonly targetHeat?: number;
  /** Pilot SPA ids available to environmental combat modifiers. */
  readonly pilotAbilities?: readonly string[];
  /** Explicit Environmental Specialist selection copied from SPA designation state. */
  readonly designatedEnvironment?: string;
  /** Target illumination state; a target nothing lights leaves it unset. */
  readonly targetIlluminated?: boolean;
  /** Explicit false switches the pilot's neural interface off. */
  readonly neuralInterfaceActive?: boolean;
}

/** Heat that makes a target 1 easier to hit, by light. */
const NIGHT_HEAT_STEP: Readonly<Record<LightCondition, number>> = {
  daylight: Infinity,
  dawn: 25,
  dusk: 25,
  night: 20,
  full_moon: 20,
  glare: 20,
  moonless: 15,
  solar_flare: 15,
  pitch_black: 10,
};

/**
 * A hot target glows in the dark (MegaMek 48fcb2f64 PlanetaryConditions.java:
 * 324-337, AbstractAttackAction.java:234-240).
 */
function calculateNightHeatModifier(
  light: LightCondition,
  targetHeat: number,
): IToHitModifierDetail | null {
  const value = Math.floor(targetHeat / NIGHT_HEAT_STEP[light]);
  if (value <= 0) return null;
  return {
    name: 'Hot Target at Night',
    value: -value,
    source: 'environmental',
    description: `Target heat ${targetHeat} in the dark: -${value}`,
  };
}

/** Darkness on a physical attack, PlanetaryConditions.java:310-316. */
export function calculateNightPhysicalModifiers(
  light: LightCondition | undefined,
  options: Pick<
    IEnvironmentalModifierOptions,
    | 'neuralInterfaceActive'
    | 'pilotAbilities'
    | 'targetHeat'
    | 'targetIlluminated'
  > = {},
): readonly IToHitModifierDetail[] {
  if (light === undefined || light === 'daylight') return [];
  const abilities = options.pilotAbilities ?? [];
  if (hasRepresentedActiveEI(abilities, options.neuralInterfaceActive)) {
    return [];
  }
  const base =
    light === 'pitch_black'
      ? 2
      : light === 'moonless' || light === 'solar_flare'
        ? 1
        : 0;
  // A physical attack's penalty is 1 or 2, so a lit target takes all of it.
  const lit =
    options.targetIlluminated === true && SEARCHLIGHT_LIGHTS.has(light);
  const value = lit ? 0 : base;
  const modifiers: IToHitModifierDetail[] = [];
  if (value > 0) {
    modifiers.push({
      name: 'Light Conditions',
      value,
      source: 'environmental',
      description: `${light} conditions: +${value}`,
    });
  }
  const heat = calculateNightHeatModifier(light, options.targetHeat ?? 0);
  if (heat) modifiers.push(heat);
  if (value + (heat?.value ?? 0) > 0 && hasSPA(abilities, 'blind_fighter')) {
    modifiers.push(BLIND_FIGHTER);
  }
  return modifiers;
}

const BLIND_FIGHTER: IToHitModifierDetail = {
  name: 'Blind Fighter',
  value: -1,
  source: 'spa',
  description: 'Blind Fighter: -1 in darkness',
};

function normalizedDesignation(value: string | undefined): string | undefined {
  return value
    ?.trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_');
}

/** What a pilot's Environmental Specialist covers, if they have it. */
export function environmentalSpecialtyOf(
  abilities: readonly string[],
  designatedEnvironment: string | undefined,
): string | undefined {
  return hasSPA(abilities, 'env_specialist')
    ? normalizedDesignation(designatedEnvironment)
    : undefined;
}

export function calculateEnvironmentalSpecialistRangedToHitModifier(
  conditions: IEnvironmentalConditions,
  options: Pick<
    IEnvironmentalModifierOptions,
    | 'designatedEnvironment'
    | 'isEnergyWeapon'
    | 'isMissileWeapon'
    | 'pilotAbilities'
    | 'targetIlluminated'
  > = {},
): IToHitModifierDetail | null {
  if (!hasSPA(options.pilotAbilities ?? [], 'env_specialist')) return null;
  const designation = normalizedDesignation(options.designatedEnvironment);

  if (designation === 'light') {
    const targetIlluminated = options.targetIlluminated ?? false;
    const appliesToUnilluminated =
      !targetIlluminated &&
      RANGED_LIGHT_SPECIALIST_UNILLUMINATED_CONDITIONS.has(conditions.light);
    const appliesToIlluminatedPitchBlack =
      targetIlluminated && conditions.light === 'pitch_black';

    if (appliesToUnilluminated || appliesToIlluminatedPitchBlack) {
      return {
        name: 'Environmental Specialist (Light)',
        value: -1,
        source: 'spa',
        description:
          'Environmental Specialist (Light): -1 with represented target illumination state',
      };
    }
  }

  if (
    designation === 'fog' &&
    conditions.fog === 'heavy_fog' &&
    options.isEnergyWeapon === true
  ) {
    return {
      name: 'Environmental Specialist (Fog)',
      value: -1,
      source: 'spa',
      description:
        'Environmental Specialist (Fog): -1 with energy weapons in heavy fog',
    };
  }

  if (designation === 'snow' && conditions.precipitation === 'snow') {
    return {
      name: 'Environmental Specialist (Snow)',
      value: -1,
      source: 'spa',
      description: 'Environmental Specialist (Snow): -1 in snow',
    };
  }

  if (designation === 'rain' && conditions.precipitation === 'heavy_rain') {
    return {
      name: 'Environmental Specialist (Rain)',
      value: -1,
      source: 'spa',
      description: 'Environmental Specialist (Rain): -1 in heavy rain',
    };
  }

  if (
    designation === 'wind' &&
    conditions.wind === 'moderate' &&
    options.isMissileWeapon === true
  ) {
    return {
      name: 'Environmental Specialist (Wind)',
      value: -1,
      source: 'spa',
      description:
        'Environmental Specialist (Wind): -1 for missiles in moderate wind',
    };
  }

  return null;
}

const RANGED_LIGHT_SPECIALIST_UNILLUMINATED_CONDITIONS: ReadonlySet<LightCondition> =
  new Set<LightCondition>([
    'dusk',
    'full_moon',
    'glare',
    'moonless',
    'solar_flare',
    'pitch_black',
  ]);

const PHYSICAL_LIGHT_SPECIALIST_CONDITIONS: ReadonlySet<LightCondition> =
  new Set<LightCondition>(['moonless', 'solar_flare', 'pitch_black']);

export function calculateEnvironmentalSpecialistPhysicalToHitModifier(
  light: LightCondition | undefined,
  options: Pick<
    IEnvironmentalModifierOptions,
    'designatedEnvironment' | 'pilotAbilities'
  > & { readonly targetIlluminated?: boolean } = {},
): IToHitModifierDetail | null {
  if (!hasSPA(options.pilotAbilities ?? [], 'env_specialist')) return null;
  if (normalizedDesignation(options.designatedEnvironment) !== 'light') {
    return null;
  }
  if (light === undefined || !PHYSICAL_LIGHT_SPECIALIST_CONDITIONS.has(light)) {
    return null;
  }
  if (options.targetIlluminated === true) return null;

  return {
    name: 'Environmental Specialist (Light)',
    value: -1,
    source: 'spa',
    description:
      'Environmental Specialist (Light): -1 against unilluminated targets',
  };
}

/**
 * Calculate all applicable environmental to-hit modifiers.
 * Returns array of modifier details for inclusion in to-hit calculation.
 *
 * @param conditions - Current environmental conditions
 * @param options - Additional options (e.g., weapon type for wind)
 * @returns Array of environmental modifiers (empty if all conditions are normal)
 */
export function calculateEnvironmentalModifiers(
  conditions: IEnvironmentalConditions,
  options: IEnvironmentalModifierOptions = {},
): readonly IToHitModifierDetail[] {
  const modifiers: IToHitModifierDetail[] = [];

  // Light. Enhanced imaging ignores darkness and Blind Fighter takes one off
  // it (AbstractAttackAction.java:137,243).
  const abilities = options.pilotAbilities ?? [];
  const lightMod = hasRepresentedActiveEI(
    abilities,
    options.neuralInterfaceActive,
  )
    ? null
    : calculateLightModifier(conditions.light);
  const heatMod =
    lightMod &&
    calculateNightHeatModifier(conditions.light, options.targetHeat ?? 0);
  // A lit target takes up to 3 off the darkness
  // (AbstractAttackAction.java:165-190).
  const litMod: IToHitModifierDetail | null =
    lightMod &&
    options.targetIlluminated === true &&
    SEARCHLIGHT_LIGHTS.has(conditions.light)
      ? {
          name: 'Target Lit',
          value: -Math.min(3, lightMod.value),
          source: 'environmental',
          description: `Target lit by a searchlight: -${Math.min(3, lightMod.value)}`,
        }
      : null;
  if (lightMod) {
    modifiers.push(lightMod);
    if (litMod) modifiers.push(litMod);
    if (heatMod) modifiers.push(heatMod);
    if (
      lightMod.value + (litMod?.value ?? 0) + (heatMod?.value ?? 0) > 0 &&
      hasSPA(abilities, 'blind_fighter')
    ) {
      modifiers.push(BLIND_FIGHTER);
    }
  }

  // Precipitation
  const precipMod = calculatePrecipitationModifier(conditions.precipitation);
  if (precipMod) modifiers.push(precipMod);

  const envSpecialistMod = calculateEnvironmentalSpecialistRangedToHitModifier(
    conditions,
    options,
  );
  if (envSpecialistMod) modifiers.push(envSpecialistMod);

  // Fog
  const fogMod = calculateFogModifier(conditions.fog, options.isEnergyWeapon);
  if (fogMod) modifiers.push(fogMod);

  // Blowing sand (energy only)
  const sandMod = calculateBlowingSandModifier(
    conditions.blowingSand,
    options.isEnergyWeapon,
  );
  if (sandMod) modifiers.push(sandMod);

  // Wind (missiles and direct-fire ballistics)
  const windMod = options.isMissileWeapon
    ? calculateWindMissileModifier(conditions.wind)
    : options.isBallisticWeapon
      ? calculateWindBallisticModifier(conditions.wind)
      : null;
  if (windMod) modifiers.push(windMod);

  // Weathered takes one off weather that adds anything
  // (ComputeEnvironmentalToHitMods.java:129-132).
  const weather = modifiers
    .filter(
      (mod) =>
        mod.source === 'environmental' &&
        mod !== lightMod &&
        mod !== litMod &&
        mod !== heatMod,
    )
    .reduce((total, { value }) => total + value, 0);
  if (weather > 0 && hasSPA(abilities, 'weathered')) {
    modifiers.push({
      name: 'Weathered',
      value: -1,
      source: 'spa',
      description: 'Weathered: -1 in weather',
    });
  }

  // Gravity is no weather, so Weathered does not count it.
  if (options.isMissileWeapon || options.isBallisticWeapon) {
    const gravityMod = calculateGravityModifier(conditions.gravity);
    if (gravityMod) modifiers.push(gravityMod);
  }

  return modifiers;
}

/**
 * The change to heat dissipation from the battle's conditions (positive = more
 * cooling). Only temperature counts: MegaMek's heat phase reads no atmosphere
 * (48fcb2f64 HeatResolver.java:1365-1396). Heat-dissipating armor halves what
 * hot air costs, rounded down, and leaves the cold alone (:1376-1381).
 */
export function calculateEnvironmentalHeatModifier(
  conditions:
    | Partial<Pick<IEnvironmentalConditions, 'temperature'>>
    | undefined,
  heatDissipatingArmor = false,
): number {
  const modifier = getTemperatureHeatModifier(
    conditions?.temperature ?? 'normal',
  );
  return heatDissipatingArmor && modifier < 0
    ? -Math.floor(-modifier / 2)
    : modifier;
}
