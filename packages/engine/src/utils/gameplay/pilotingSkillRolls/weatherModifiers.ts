import type {
  IEnvironmentalConditions,
  IUnitGameState,
} from '@/types/gameplay';

import { hasSPA } from '../spaModifiers';

/** The part of a battle's conditions that a 'Mech's piloting roll reads. */
type IPilotingWeather = Pick<
  IEnvironmentalConditions,
  'precipitation' | 'wind'
>;

/**
 * Of this game's condition values, `heavy_rain` is MegaMek's heavy rain and
 * `strong` wind its strong gale, +1 each for a 'Mech. Light rain and a
 * moderate wind cost a 'Mech nothing. `snow` states no depth, and MegaMek
 * penalizes only heavy snow, so it costs nothing (MegaMek 48fcb2f64
 * PlanetaryConditions.java:353-410).
 */
function penalizes({ precipitation, wind }: IPilotingWeather): boolean {
  return precipitation === 'heavy_rain' || wind === 'strong';
}

/**
 * Each unit knows the weather that changes its rolls, and the gravity, air,
 * wind and temperature that change its MP. Returns the same units when nothing
 * does, so those battles keep the state they had.
 */
export function withBattleConditions(
  units: Record<string, IUnitGameState>,
  conditions: IEnvironmentalConditions | undefined,
): Record<string, IUnitGameState> {
  if (!conditions) return units;
  const { gravity, precipitation, wind } = conditions;
  const { atmosphere = 'standard', temperature = 'normal' } = conditions;
  const facts = {
    ...(penalizes(conditions)
      ? { pilotingWeather: { precipitation, wind } }
      : {}),
    ...(gravity !== 1 ? { gravity } : {}),
    ...(atmosphere !== 'standard' || temperature !== 'normal'
      ? { airConditions: { atmosphere, temperature } }
      : {}),
    ...(wind !== 'none'
      ? { airConditions: { atmosphere, temperature, wind, precipitation } }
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
 * penalty when no rain or snow falls (MegaMek 48fcb2f64
 * Entity.java:8993-9062).
 */
export function weatherPilotingModifiers(
  weather: IPilotingWeather | undefined,
  pilotAbilities: readonly string[],
  designatedEnvironment: string | undefined,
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
  if (weather.wind === 'strong') {
    modifiers.push({ name: 'Strong wind', value: 1 });
    if (specialty === 'wind' && weather.precipitation === 'none') {
      modifiers.push({ name: 'Environmental Specialist (Wind)', value: -1 });
    }
  }
  return modifiers;
}
