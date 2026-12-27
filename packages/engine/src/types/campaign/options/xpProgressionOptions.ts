import type { ICampaignOptionMeta } from './campaignOptionMeta';

import { byKey, number, toggle } from './optionMetaBuilders';

export const XP_PROGRESSION_OPTIONS: Record<string, ICampaignOptionMeta> =
  byKey([
    number(
      'scenarioXP',
      'Experience Per Battle',
      'Experience each pilot earns for a battle.',
      {
        min: 0,
        max: 100,
        step: 1,
      },
    ),
    number(
      'killXPAward',
      'Experience For Kills',
      'Experience a pilot earns for kills, whichever side wins.',
      {
        min: 0,
        max: 100,
        step: 1,
      },
    ),
    number(
      'killsForXP',
      'Kills Needed',
      'Kills a pilot needs for that experience, counted over all battles.',
      {
        min: 1,
        max: 100,
        step: 1,
      },
    ),
    number(
      'taskXP',
      'Experience For Work',
      'Experience a doctor or technician earns for finished jobs.',
      {
        min: 0,
        max: 100,
        step: 1,
      },
    ),
    number(
      'nTasksXP',
      'Jobs Needed',
      'Finished jobs needed for that experience.',
      {
        min: 1,
        max: 100,
        step: 1,
      },
    ),
    number(
      'vocationalXP',
      'Training Experience',
      'Experience a pilot earns when a training check succeeds.',
      {
        min: 0,
        max: 100,
        step: 1,
      },
    ),
    number(
      'vocationalXPTargetNumber',
      'Training Target Number',
      'What a training check must roll on two dice.',
      {
        min: 2,
        max: 12,
        step: 1,
      },
    ),
    number(
      'vocationalXPCheckFrequency',
      'Days Between Training Checks',
      'How many days pass between training checks.',
      {
        min: 1,
        max: 365,
        step: 1,
      },
    ),
    number(
      'adminXP',
      'Experience For Office Work',
      'Experience an administrator earns each period.',
      {
        min: 0,
        max: 100,
        step: 1,
      },
    ),
    number(
      'adminXPPeriod',
      'Office Work Period',
      'Days an administrator works for that experience.',
      {
        min: 1,
        max: 365,
        step: 1,
      },
    ),
    number(
      'missionFailXP',
      'Experience For A Failed Contract',
      'Experience everyone earns when a contract fails.',
      {
        min: 0,
        max: 100,
        step: 1,
      },
    ),
    number(
      'missionSuccessXP',
      'Experience For A Contract',
      'Experience everyone earns when a contract succeeds.',
      {
        min: 0,
        max: 100,
        step: 1,
      },
    ),
    number(
      'missionOutstandingXP',
      'Experience For An Outstanding Contract',
      'Experience everyone earns when a contract goes very well.',
      {
        min: 0,
        max: 100,
        step: 1,
      },
    ),
    toggle(
      'useAgingEffects',
      'Aging Effects',
      'People learn more slowly from 61 and are easier to knock out from 71.',
    ),
  ]);
