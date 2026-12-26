/**
 * The light, weather, wind, gravity, air pressure and temperature a battle can
 * be set up with, and what each does. The rules live in
 * `environmentalModifiers.ts`, `movementStepCost.ts` and
 * `runtimeCapability.ts`; the texts here only tell the player about them.
 */
import type {
  AtmosphereCondition,
  IEnvironmentalConditions,
  LightCondition,
  TemperatureCondition,
  WindCondition,
} from '@/types/gameplay';

import { createEnvironmentalConditions } from '@/utils/gameplay/environmentalModifiers';

export type BattleWeather =
  | 'clear'
  | 'light_rain'
  | 'heavy_rain'
  | 'snow'
  | 'light_fog'
  | 'heavy_fog'
  | 'blowing_sand';

interface IConditionOption<T extends string> {
  readonly value: T;
  readonly label: string;
  /** What it does to a battle between 'Mechs and vehicles. */
  readonly effect: string;
}

export const LIGHT_OPTIONS: readonly IConditionOption<LightCondition>[] = [
  { value: 'daylight', label: 'Daylight', effect: 'No effect.' },
  { value: 'dusk', label: 'Dusk', effect: '+1 to hit.' },
  {
    value: 'full_moon',
    label: 'Full Moon',
    effect: '+2 to hit and 1 extra MP per hex; searchlights cancel both.',
  },
  {
    value: 'glare',
    label: 'Glare',
    effect: '+2 to hit and 1 extra MP per hex.',
  },
  {
    value: 'moonless',
    label: 'Moonless Night',
    effect:
      '+3 to hit, +1 on physical attacks and 2 extra MP per hex; searchlights cancel them.',
  },
  {
    value: 'solar_flare',
    label: 'Solar Flare',
    effect: '+3 to hit, +1 on physical attacks and 2 extra MP per hex.',
  },
  {
    value: 'pitch_black',
    label: 'Pitch Black',
    effect:
      '+4 to hit, +2 on physical attacks and 3 extra MP per hex; searchlights cancel all but +1 to hit and the MP.',
  },
];

type WeatherFields = Pick<
  IEnvironmentalConditions,
  'precipitation' | 'fog' | 'blowingSand'
>;

const CLEAR: WeatherFields = {
  precipitation: 'none',
  fog: 'none',
  blowingSand: false,
};

export const WEATHER_OPTIONS: readonly (IConditionOption<BattleWeather> & {
  readonly sets: WeatherFields;
})[] = [
  { value: 'clear', label: 'Clear', effect: 'No effect.', sets: CLEAR },
  {
    value: 'light_rain',
    label: 'Light Rain',
    effect: 'Troubles only conventional infantry.',
    sets: { ...CLEAR, precipitation: 'light_rain' },
  },
  {
    value: 'heavy_rain',
    label: 'Heavy Rain',
    effect: '+1 to hit and on piloting and driving rolls.',
    sets: { ...CLEAR, precipitation: 'heavy_rain' },
  },
  {
    value: 'snow',
    label: 'Snow',
    effect: '+1 to hit.',
    sets: { ...CLEAR, precipitation: 'snow' },
  },
  {
    value: 'light_fog',
    label: 'Light Fog',
    effect: '1 extra MP per hex.',
    sets: { ...CLEAR, fog: 'light_fog' },
  },
  {
    value: 'heavy_fog',
    label: 'Heavy Fog',
    effect: '+1 to hit with energy weapons and 2 extra MP per hex.',
    sets: { ...CLEAR, fog: 'heavy_fog' },
  },
  {
    value: 'blowing_sand',
    label: 'Blowing Sand',
    effect:
      '+1 to hit with energy weapons. Sand needs at least a moderate gale.',
    sets: { ...CLEAR, blowingSand: true },
  },
];

export const WIND_OPTIONS: readonly IConditionOption<WindCondition>[] = [
  { value: 'none', label: 'Calm', effect: 'No effect.' },
  {
    value: 'moderate',
    label: 'Moderate Gale',
    effect:
      '+1 to hit with missiles and on driving rolls of VTOLs and WiGEs. Infantry platoons lose 1 MP.',
  },
  {
    value: 'strong',
    label: 'Strong Gale',
    effect:
      "+2 to hit with missiles, +1 with ballistic weapons and on 'Mech piloting rolls, +2 on driving rolls of hovercraft, VTOLs and WiGEs. Infantry platoons lose 2 MP and cannot jump, battle armor loses 1 MP.",
  },
];

/**
 * MegaMek 48fcb2f64 PlanetaryConditions.java:588-640 and hullBreach.ts. Very
 * high pressure differs only in ejection and a light partial wing, so it is not
 * offered.
 */
export const ATMOSPHERE_OPTIONS: readonly IConditionOption<AtmosphereCondition>[] =
  [
    { value: 'standard', label: 'Standard', effect: 'No effect.' },
    {
      value: 'high',
      label: 'High Pressure',
      effect:
        "Hovercraft, VTOLs and WiGEs gain 1 MP, and a heavy 'Mech's partial wing jumps 1 further.",
    },
    {
      value: 'thin',
      label: 'Thin',
      effect:
        'Hovercraft, VTOLs and WiGEs lose 2 MP, and a partial wing lifts and cools less.',
    },
    {
      value: 'trace',
      label: 'Trace Atmosphere',
      effect:
        "A hit can breach a 'Mech or vehicle on 12+, unsealed and air-breathing units cannot fight, battle armor takes double damage and a hit life support wounds. No weather or fog.",
    },
    {
      value: 'vacuum',
      label: 'Vacuum',
      effect:
        "A hit can breach a 'Mech or vehicle on 10+, unsealed and air-breathing units cannot fight, battle armor takes double damage and a hit life support wounds. No weather, fog or wind.",
    },
  ];

export const TEMPERATURE_OPTIONS: readonly IConditionOption<TemperatureCondition>[] =
  [
    { value: 'normal', label: 'Normal', effect: 'No effect.' },
    {
      value: 'extreme_heat',
      label: 'Extreme Heat',
      effect:
        'Heat sinks remove 2 less heat a turn, vehicles and ProtoMechs lose 2 MP and unprotected infantry platoons cannot fight.',
    },
    {
      value: 'extreme_cold',
      label: 'Extreme Cold',
      effect:
        'Heat sinks remove 2 more heat a turn, vehicles and ProtoMechs lose 2 MP and unprotected infantry platoons cannot fight.',
    },
  ];

/** MegaMek 48fcb2f64 PlanetaryConditionsDialog.java accepts the same range. */
export const GRAVITY_RANGE = { min: 0.1, max: 10 } as const;

/** Older battles recorded dawn and night; they count as dusk and full moon. */
export function chosenLight(light: LightCondition): LightCondition {
  if (light === 'dawn') return 'dusk';
  return light === 'night' ? 'full_moon' : light;
}

export function chosenWeather(fields: Partial<WeatherFields>): BattleWeather {
  if (fields.fog && fields.fog !== 'none') return fields.fog;
  if (fields.precipitation && fields.precipitation !== 'none')
    return fields.precipitation;
  return fields.blowingSand ? 'blowing_sand' : 'clear';
}

/** Complete a setup's choices. Sand needs a moderate gale to blow. */
export function battleConditions(
  chosen: Partial<IEnvironmentalConditions>,
): IEnvironmentalConditions {
  const air = createEnvironmentalConditions(chosen);
  // No weather to speak of (PlanetaryConditionsDialog.java:444-464).
  const conditions =
    air.atmosphere === 'vacuum' || air.atmosphere === 'trace'
      ? {
          ...air,
          precipitation: 'none' as const,
          fog: 'none' as const,
          ...(air.atmosphere === 'vacuum'
            ? { wind: 'none' as const, blowingSand: false }
            : {}),
        }
      : air;
  return conditions.blowingSand && conditions.wind === 'none'
    ? { ...conditions, wind: 'moderate' }
    : conditions;
}

const labelOf = <T extends string>(
  options: readonly IConditionOption<T>[],
  chosen: T,
) => options.find(({ value }) => value === chosen)?.label;

/** What a planet's gravity, air and temperature have out of the ordinary; empty for none. */
export function describePlanetConditions({
  gravity = 1,
  atmosphere = 'standard',
  taint,
  taintKind,
  temperature = 'normal',
}: Partial<
  Pick<
    IEnvironmentalConditions,
    'gravity' | 'atmosphere' | 'taint' | 'taintKind' | 'temperature'
  >
>): string {
  return [
    gravity !== 1 && `${gravity} G`,
    atmosphere === 'thin'
      ? 'Thin Air'
      : atmosphere !== 'standard' && labelOf(ATMOSPHERE_OPTIONS, atmosphere),
    taint &&
      [
        taintKind && (taintKind === 'poison' ? 'Poisonous' : 'Caustic'),
        taint === 'toxic' ? 'Toxic Air' : 'Tainted Air',
      ]
        .filter(Boolean)
        .join(' '),
    temperature !== 'normal' && labelOf(TEMPERATURE_OPTIONS, temperature),
  ]
    .filter(Boolean)
    .join(', ');
}

/** Everything out of the ordinary, or that nothing is. */
export function describeBattleConditions(
  conditions: Partial<IEnvironmentalConditions> | undefined,
): string {
  const {
    light,
    wind,
    gravity,
    atmosphere,
    taint,
    taintKind,
    temperature,
    ...weather
  } = battleConditions(conditions ?? {});
  const parts = [
    labelOf(LIGHT_OPTIONS, chosenLight(light)),
    labelOf(WEATHER_OPTIONS, chosenWeather(weather)),
    ...(wind === 'none' ? [] : [labelOf(WIND_OPTIONS, wind)]),
    describePlanetConditions({
      gravity,
      atmosphere,
      taint,
      taintKind,
      temperature,
    }),
  ];
  return parts.filter(Boolean).join(', ');
}
