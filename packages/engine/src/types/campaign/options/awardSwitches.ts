/** One Options page switch for each category of automatic award. */
import type { ICampaignOptions } from '@/types/campaign/CampaignOptions';

import {
  activeAutoAwardConfig,
  AutoAwardCategory,
  createDefaultAutoAwardConfig,
} from '@/types/campaign/awards/autoAwardTypes';

import type { IWorkingOption } from './workingOption';

const givesAwards = (o: ICampaignOptions) => activeAutoAwardConfig(o) !== null;

const AWARD_SWITCHES: Readonly<
  Record<AutoAwardCategory, readonly [label: string, description: string]>
> = {
  [AutoAwardCategory.KILL]: ['Kill Awards', 'For kills in the campaign.'],
  [AutoAwardCategory.SCENARIO_KILL]: [
    'Single Battle Kill Awards',
    'For many kills in one battle.',
  ],
  [AutoAwardCategory.SCENARIO]: [
    'Mission Awards',
    'For missions in the campaign.',
  ],
  [AutoAwardCategory.COMBAT]: ['Combat Awards', 'For damage dealt in battle.'],
  [AutoAwardCategory.SURVIVAL]: [
    'Survival Awards',
    'For living through battles.',
  ],
  [AutoAwardCategory.INJURY]: ['Injury Awards', 'For injuries taken.'],
  [AutoAwardCategory.SERVICE]: ['Service Awards', 'For battles served.'],
  [AutoAwardCategory.TIME]: ['Time In Service Awards', 'For years served.'],
  [AutoAwardCategory.RANK]: ['Rank Awards', 'For the rank held.'],
  [AutoAwardCategory.SKILL]: ['Skill Awards', 'For good gunnery and piloting.'],
  [AutoAwardCategory.SPECIAL]: [
    'Special Awards',
    'For winning outnumbered or as the only survivor.',
  ],
};

/** A campaign without saved settings gives every category. */
export const awardSwitches: readonly IWorkingOption[] = Object.values(
  AutoAwardCategory,
).map((category) => ({
  key: 'autoAwardConfig',
  appliesWhen: givesAwards,
  part: {
    id: `autoAwardConfig-${category}`,
    label: AWARD_SWITCHES[category][0],
    description: AWARD_SWITCHES[category][1],
    read: (o) =>
      o.autoAwardConfig
        ? o.autoAwardConfig.enabledCategories?.[category]
        : undefined,
    write: (o, value) => {
      const config = o.autoAwardConfig ?? createDefaultAutoAwardConfig();
      return {
        ...o,
        autoAwardConfig: {
          ...config,
          enabledCategories: {
            ...config.enabledCategories,
            [category]: value,
          },
        },
      };
    },
  },
  whenAbsent: true,
}));
