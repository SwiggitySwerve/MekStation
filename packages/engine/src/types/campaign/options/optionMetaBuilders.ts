/** Short ways to describe one money option for the Options page. */
import type { ICampaignOptions } from '@/types/campaign/CampaignOptions';

import type { ICampaignOptionMeta } from './campaignOptionMeta';

import { defaults, OptionGroupId } from './campaignOptionMeta';

export type Limits = Pick<ICampaignOptionMeta, 'min' | 'max' | 'step'>;

type Describe<Rest extends readonly unknown[]> = (
  key: keyof ICampaignOptions,
  label: string,
  description: string,
  ...rest: Rest
) => ICampaignOptionMeta;

const base = (
  key: keyof ICampaignOptions,
  label: string,
  description: string,
) => ({
  key,
  group: OptionGroupId.Financial,
  label,
  description,
  defaultValue: defaults[key],
});

export const number: Describe<[Limits]> = (key, label, text, limits) => ({
  ...base(key, label, text),
  type: 'number',
  ...limits,
});

export const toggle: Describe<[]> = (key, label, text) => ({
  ...base(key, label, text),
  type: 'boolean',
});

export const oneOf: Describe<[readonly string[]]> = (
  key,
  label,
  text,
  enumValues,
) => ({ ...base(key, label, text), type: 'enum', enumValues });

export const byKey = (
  options: readonly ICampaignOptionMeta[],
): Record<string, ICampaignOptionMeta> =>
  Object.fromEntries(options.map((one) => [one.key, one]));
