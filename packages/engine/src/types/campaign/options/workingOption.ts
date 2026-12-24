/** The shape of one option the Options page can show. */
import type { ICampaignOptions } from '@/types/campaign/CampaignOptions';

export type CampaignOptionValue = boolean | number | string;

export interface IOptionChoice {
  readonly value: string | number;
  readonly label: string;
}

export interface IWorkingOption {
  readonly key: keyof ICampaignOptions;
  /** What to pick from. A saved value not listed acts as the last choice. */
  readonly choices?: readonly IOptionChoice[];
  readonly appliesWhen?: (options: ICampaignOptions) => boolean;
  /** What a campaign from before this option does; else the default. */
  readonly whenAbsent?: CampaignOptionValue;
  /**
   * The same, where it depends on the campaign's other options: older saves
   * hold one number where there are now several.
   */
  readonly legacy?: (
    options: Partial<ICampaignOptions>,
  ) => CampaignOptionValue | undefined;
  /** What to do first while `appliesWhen` is false, as a sentence. */
  readonly needs?: string;
  /** The options that sentence names, so the page can lead to them. */
  readonly waitsFor?: readonly (keyof ICampaignOptions)[];
  /** What the option is about, for the filters of the Options page. */
  readonly about?: readonly OptionSubject[];
  /** One switch inside an option that holds several. */
  readonly part?: IOptionPart;
}

export type OptionSubject =
  | 'innerSphere'
  | 'clan'
  | 'mixed'
  | 'units'
  | 'equipment';

export interface IOptionPart {
  readonly id: string;
  readonly label: string;
  readonly description: string;
  readonly read: (options: ICampaignOptions) => boolean | undefined;
  readonly write: (
    options: ICampaignOptions,
    value: boolean,
  ) => ICampaignOptions;
}

/** A titled group of options, as the Options page shows them. */
export interface IOptionSection {
  readonly title: string;
  readonly options: readonly IWorkingOption[];
}
