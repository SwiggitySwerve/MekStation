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
  /** One switch inside an option that holds several. */
  readonly part?: IOptionPart;
}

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
