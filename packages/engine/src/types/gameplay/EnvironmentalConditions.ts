export type LightCondition =
  | 'daylight'
  | 'dawn'
  | 'dusk'
  | 'night'
  | 'full_moon'
  | 'glare'
  | 'moonless'
  | 'solar_flare'
  | 'pitch_black';

export type PrecipitationCondition =
  | 'none'
  | 'light_rain'
  | 'heavy_rain'
  | 'snow';

export type FogCondition = 'none' | 'light_fog' | 'heavy_fog';

export type WindCondition = 'none' | 'moderate' | 'strong';

export type AtmosphereCondition =
  | 'standard'
  | 'high'
  | 'thin'
  | 'trace'
  | 'vacuum';

/**
 * Air that harms whoever breathes it (MegaMek 48fcb2f64 AtmosphericTaint.java):
 * caustic or poisonous, not the flammable kind.
 */
export type AirTaint = 'tainted' | 'toxic';

/** How that air harms people. */
export type AirTaintKind = 'caustic' | 'poison';

export type TemperatureCondition = 'extreme_cold' | 'normal' | 'extreme_heat';

export interface IEnvironmentalConditions {
  readonly light: LightCondition;
  readonly precipitation: PrecipitationCondition;
  readonly fog: FogCondition;
  readonly blowingSand: boolean;
  readonly wind: WindCondition;
  readonly gravity: number;
  readonly atmosphere: AtmosphereCondition;
  /** Absent in breathable air. */
  readonly taint?: AirTaint;
  /** Absent in battles begun before it counted: such air hurts nobody more. */
  readonly taintKind?: AirTaintKind;
  readonly temperature: TemperatureCondition;
}

/** Above 50 or below -30 °C (MegaMek 48fcb2f64 PlanetaryConditions.java:964). */
export function extremeTemperature(celsius = 20): TemperatureCondition {
  if (celsius > 50) return 'extreme_heat';
  return celsius < -30 ? 'extreme_cold' : 'normal';
}
