/**
 * Campaign Option Metadata Types
 * Shared types and defaults for campaign option definitions.
 */

import type { ICampaignOptions } from '@/types/campaign/Campaign';

import { createDefaultCampaignOptions } from '@/types/campaign/Campaign';

export interface ICampaignOptionMeta {
  readonly key: keyof ICampaignOptions;
  readonly label: string;
  readonly description: string;
  readonly type: 'boolean' | 'number' | 'string' | 'enum';
  readonly min?: number;
  readonly max?: number;
  readonly step?: number;
  readonly enumValues?: readonly string[];
  readonly defaultValue: unknown;
}

/** Cached default campaign options for option metadata definitions */
export const defaults = createDefaultCampaignOptions();
