/**
 * Light, weather, wind, gravity, air pressure and temperature of a battle about
 * to be set up. Quick Game, encounters, hosted matches and solo campaigns share
 * it. Each choice says what it does.
 */
import type { IEnvironmentalConditions } from '@/types/gameplay';

import { Input, Select } from '@/components/ui';
import {
  ATMOSPHERE_OPTIONS,
  battleConditions,
  chosenLight,
  chosenWeather,
  GRAVITY_RANGE,
  LIGHT_OPTIONS,
  TEMPERATURE_OPTIONS,
  WEATHER_OPTIONS,
  WIND_OPTIONS,
} from '@/constants/scenario/battleConditions';

type Conditions = Partial<IEnvironmentalConditions>;

interface BattleConditionsControlsProps {
  readonly conditions: Conditions | undefined;
  readonly onChange: (conditions: Conditions) => void;
  readonly disabled?: boolean;
  /** Offered for what the player leaves open, where something else decides. */
  readonly openLabel?: string;
  /** Gravity, air and temperature in words where the planet sets them, not the player. */
  readonly planet?: string;
}

interface ConditionSelectProps {
  readonly label: string;
  /** Empty while the choice is left open. */
  readonly value: string;
  readonly options: readonly {
    readonly value: string;
    readonly label: string;
    readonly effect: string;
  }[];
  readonly openLabel?: string;
  readonly disabled?: boolean;
  readonly onChange: (value: string) => void;
}

function ConditionSelect({
  label,
  value,
  options,
  openLabel,
  disabled,
  onChange,
}: ConditionSelectProps): React.ReactElement {
  const effect = options.find((option) => option.value === value)?.effect;
  return (
    <div>
      <Select
        label={label}
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
        options={[
          ...(openLabel ? [{ value: '', label: openLabel }] : []),
          ...options.map((option) => ({
            value: option.value,
            label: option.label,
          })),
        ]}
      />
      {effect && <p className="text-text-theme-muted mt-1 text-xs">{effect}</p>}
    </div>
  );
}

export function BattleConditionsControls({
  conditions = {},
  onChange,
  disabled,
  openLabel,
  planet,
}: BattleConditionsControlsProps): React.ReactElement {
  const {
    light,
    wind,
    gravity = 1,
    atmosphere,
    taint: _planetAir,
    taintKind: _planetAirKind,
    temperature,
    ...weather
  } = conditions;
  const isOpen = (chosen: unknown) => !!openLabel && chosen === undefined;
  // A choice left open is not kept at all, so what decides it still can.
  const change = (
    fields: Readonly<
      Partial<Record<keyof Conditions, string | number | boolean | undefined>>
    >,
  ) =>
    onChange(
      Object.fromEntries(
        Object.entries({ ...conditions, ...fields }).filter(
          ([, value]) => value !== undefined,
        ),
      ),
    );
  const changeWeather = (value: string) =>
    change(
      WEATHER_OPTIONS.find((option) => option.value === value)?.sets ?? {
        fog: undefined,
        precipitation: undefined,
        blowingSand: undefined,
      },
    );
  const keepGravity = (input: HTMLInputElement) => {
    const typed = input.valueAsNumber;
    const kept = Number.isFinite(typed)
      ? Math.min(GRAVITY_RANGE.max, Math.max(GRAVITY_RANGE.min, typed))
      : gravity;
    input.value = String(kept);
    if (kept !== gravity) change({ gravity: kept });
  };

  return (
    <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
      <ConditionSelect
        label="Light"
        value={isOpen(light) ? '' : chosenLight(light ?? 'daylight')}
        options={LIGHT_OPTIONS}
        openLabel={openLabel}
        disabled={disabled}
        onChange={(value) => change({ light: value || undefined })}
      />
      <ConditionSelect
        label="Weather"
        value={
          isOpen(weather.fog) ? '' : chosenWeather(battleConditions(conditions))
        }
        // Only what the chosen air can hold.
        options={WEATHER_OPTIONS.filter(
          ({ value, sets }) =>
            chosenWeather(battleConditions({ ...sets, atmosphere })) === value,
        )}
        openLabel={openLabel}
        disabled={disabled}
        onChange={changeWeather}
      />
      <ConditionSelect
        label="Wind"
        value={
          isOpen(wind) && !weather.blowingSand
            ? ''
            : battleConditions(conditions).wind
        }
        options={WIND_OPTIONS.filter(
          ({ value }) =>
            battleConditions({ wind: value, atmosphere }).wind === value,
        )}
        openLabel={openLabel}
        disabled={disabled}
        onChange={(value) => change({ wind: value || undefined })}
      />
      {!planet && (
        <>
          <ConditionSelect
            label="Air Pressure"
            value={isOpen(atmosphere) ? '' : (atmosphere ?? 'standard')}
            options={ATMOSPHERE_OPTIONS}
            openLabel={openLabel}
            disabled={disabled}
            onChange={(value) => change({ atmosphere: value || undefined })}
          />
          <ConditionSelect
            label="Temperature"
            value={isOpen(temperature) ? '' : (temperature ?? 'normal')}
            options={TEMPERATURE_OPTIONS}
            openLabel={openLabel}
            disabled={disabled}
            onChange={(value) => change({ temperature: value || undefined })}
          />
        </>
      )}
      {planet ? (
        <p className="text-text-theme-secondary text-sm md:col-span-2">
          From the planet: {planet}
        </p>
      ) : (
        <div>
          <Input
            // A new number from outside starts the field again.
            key={gravity}
            label="Gravity (G)"
            type="number"
            min={GRAVITY_RANGE.min}
            max={GRAVITY_RANGE.max}
            step={0.1}
            defaultValue={gravity}
            disabled={disabled}
            onBlur={(event) => keepGravity(event.currentTarget)}
          />
          <p className="text-text-theme-muted mt-1 text-xs">
            Divides walking and jumping MP and scales falling damage. Each 0.2 G
            from normal adds 1 to hit with missiles and ballistic weapons.
          </p>
        </div>
      )}
    </div>
  );
}
