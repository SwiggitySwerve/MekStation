/**
 * The campaign options a player can change: those the game reads. An option
 * that does nothing yet is left out until the system behind it exists. While an
 * option needs another one, `campaignOptionSections` leaves it out and
 * `allCampaignOptionSections` marks it unavailable.
 *
 * `startingFunds` is spent when the campaign is made, so it is not here.
 */
import type { ICampaignOptions } from '@/types/campaign/CampaignOptions';

import { entryAt } from '@/utils/indexed';

import type { ICampaignOptionMeta } from './campaignOptionMeta';
import type {
  CampaignOptionValue,
  IOptionChoice,
  IWorkingOption,
  OptionSubject,
} from './workingOption';

import { OPTION_META } from '../CampaignOptionGroup';
import { defaults } from './campaignOptionMeta';
import { CAMPAIGN_OPTION_SECTIONS } from './campaignOptionSectionList';
import { withPartLimits } from './partLimits';

export type { CampaignOptionValue } from './workingOption';
export type { IOptionChoice, OptionSubject } from './workingOption';

export interface ICampaignOptionField {
  /** The option's key, or key and part for one switch of several. */
  readonly id: string;
  readonly meta: ICampaignOptionMeta;
  readonly choices?: readonly IOptionChoice[];
  readonly value: CampaignOptionValue;
}

/** A field with what the Options page needs to filter and reset it. */
export interface ICampaignOptionState extends ICampaignOptionField {
  /** What a new campaign has here. */
  readonly defaultValue: CampaignOptionValue;
  /** Also true where the campaign is older than the option. */
  readonly isDefault: boolean;
  readonly about: readonly OptionSubject[];
  /** What to do first, while the option changes nothing. */
  readonly unavailable?: string;
  /** The ids of the options that have to be set for that. */
  readonly waitsFor: readonly string[];
}

export interface ICampaignOptionSection {
  readonly title: string;
  readonly fields: readonly ICampaignOptionState[];
}

/** The id that stands for every group price in a reset. */
export const PRICE_GROUPS_RESET_ID = 'priceGroups';

const NOT_CHANGEABLE = 'This option cannot be changed.';

/** An option's saved value, or one part's; undefined when none is saved. */
function savedValue(
  options: ICampaignOptions,
  { key, part, legacy }: IWorkingOption,
): CampaignOptionValue | undefined {
  return (part ? part.read(options) : (options[key] ?? legacy?.(options))) as
    | CampaignOptionValue
    | undefined;
}

function fieldOf(
  options: ICampaignOptions,
  option: IWorkingOption,
): ICampaignOptionField {
  const { key, choices, whenAbsent, part } = option;
  const listed = entryAt(OPTION_META, key);
  const meta: ICampaignOptionMeta = part
    ? {
        ...listed,
        label: part.label,
        description: part.description,
        type: 'boolean',
      }
    : listed;
  const id = part?.id ?? key;
  const value = (savedValue(options, option) ??
    whenAbsent ??
    meta.defaultValue) as CampaignOptionValue;
  if (!choices) return { id, meta, value };
  return {
    id,
    meta,
    choices,
    value: (choices.find((one) => one.value === value) ?? choices.at(-1)!)
      .value,
  };
}

/** The options that change something in this campaign, with their values. */
export function campaignOptionSections(options: ICampaignOptions): readonly {
  readonly title: string;
  readonly fields: readonly ICampaignOptionField[];
}[] {
  const current = withPartLimits(options);
  return CAMPAIGN_OPTION_SECTIONS.map(({ title, options: section }) => ({
    title,
    fields: section
      .filter(({ needs }) => !needs?.(current))
      .map((option) => fieldOf(current, option)),
  }));
}

/** Every option with its value, also those that change nothing just now. */
export function allCampaignOptionSections(
  options: ICampaignOptions,
): readonly ICampaignOptionSection[] {
  const current = withPartLimits(options);
  const fresh = withPartLimits(defaults);
  return CAMPAIGN_OPTION_SECTIONS.map(({ title, options: section }) => ({
    title,
    fields: section.map((option) => {
      const field = fieldOf(current, option);
      const defaultValue = fieldOf(fresh, option).value;
      const need = option.needs?.(current);
      return {
        ...field,
        defaultValue,
        isDefault:
          savedValue(current, option) === undefined ||
          field.value === defaultValue,
        about: option.about ?? [],
        waitsFor: need?.waitsFor ?? [],
        unavailable: need?.text,
      };
    }),
  }));
}

const allFields = (options: ICampaignOptions): ICampaignOptionState[] =>
  allCampaignOptionSections(options).flatMap(({ fields }) => [...fields]);

const workingOption = (id: string): IWorkingOption | undefined =>
  CAMPAIGN_OPTION_SECTIONS.flatMap((section) => section.options).find(
    ({ key, part }) => (part?.id ?? key) === id,
  );

/** The options with one field's value changed. */
export function campaignOptionsWith(
  options: ICampaignOptions,
  id: string,
  value: CampaignOptionValue,
): ICampaignOptions {
  const option = workingOption(id);
  if (!option) return options;
  const current = withPartLimits(options);
  return option.part
    ? option.part.write(current, value === true)
    : { ...current, [option.key]: value };
}

/** The value a preset file holds for a field, or undefined when it has none. */
export function campaignPresetValue(
  preset: Partial<ICampaignOptions>,
  id: string,
): CampaignOptionValue | undefined {
  const option = workingOption(id);
  return option && savedValue(preset as ICampaignOptions, option);
}

/** Why a value cannot be set, or undefined when it can. */
export function campaignOptionRefusal(
  options: ICampaignOptions,
  id: string,
  value: CampaignOptionValue,
): string | undefined {
  const field = allFields(options).find((one) => one.id === id);
  if (!field) return NOT_CHANGEABLE;
  if (field.unavailable) return field.unavailable;
  const { meta, choices } = field;
  if (choices)
    return choices.some((one) => one.value === value)
      ? undefined
      : `${meta.label} does not have that choice.`;
  if (meta.type === 'boolean')
    return typeof value === 'boolean'
      ? undefined
      : `${meta.label} is either on or off.`;
  const { min = 0, max = Number.MAX_SAFE_INTEGER, step = 1 } = meta;
  if (
    typeof value !== 'number' ||
    !(value >= min && value <= max) ||
    (Number.isInteger(step) && !Number.isInteger(value))
  )
    return `${meta.label} must be a ${Number.isInteger(step) ? 'whole number' : 'number'} from ${min} to ${max}.`;
  return undefined;
}

/**
 * Why these fields cannot be reset together, or undefined when they can. A
 * reset that only names options which change nothing is refused with the
 * first one's sentence.
 */
export function campaignOptionResetRefusal(
  options: ICampaignOptions,
  ids: readonly string[],
): string | undefined {
  const fields = allFields(options);
  const named = ids.filter((id) => id !== PRICE_GROUPS_RESET_ID);
  const found = named.map((id) => fields.find((one) => one.id === id));
  if (found.includes(undefined)) return NOT_CHANGEABLE;
  return named.length === ids.length && found.every((one) => one?.unavailable)
    ? found[0]?.unavailable
    : undefined;
}

/**
 * The options with the listed fields as a new campaign has them; fields
 * already so, or never saved, are not written. `PRICE_GROUPS_RESET_ID` removes
 * every group price.
 */
export function campaignOptionsReset(
  options: ICampaignOptions,
  ids: readonly string[],
): ICampaignOptions {
  const start = ids.includes(PRICE_GROUPS_RESET_ID)
    ? { ...options, priceGroups: undefined }
    : options;
  return allFields(start)
    .filter((field) => !field.isDefault && ids.includes(field.id))
    .reduce(
      (next, { id, defaultValue }) =>
        campaignOptionsWith(next, id, defaultValue),
      start,
    );
}
