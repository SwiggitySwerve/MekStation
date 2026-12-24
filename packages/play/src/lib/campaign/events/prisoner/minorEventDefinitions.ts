import type { IRandomEventEffect } from '@/types/campaign/events/randomEventTypes';

import { PrisonerEventType } from '@/types/campaign/events/randomEventTypes';

export interface IPrisonerEventDefinition {
  readonly type: PrisonerEventType;
  readonly title: string;
  readonly description: string;
  readonly effects: readonly IRandomEventEffect[];
}

export const MINOR_EVENT_DEFINITIONS: ReadonlyMap<
  PrisonerEventType,
  IPrisonerEventDefinition
> = new Map([
  [
    PrisonerEventType.ARGUMENT,
    {
      type: PrisonerEventType.ARGUMENT,
      title: 'Prisoner Argument',
      description:
        'Two prisoners got into a heated argument about who was right.',
      effects: [],
    },
  ],
  [
    PrisonerEventType.WILD_STORIES,
    {
      type: PrisonerEventType.WILD_STORIES,
      title: 'Wild Stories',
      description: 'A prisoner entertains the guards with wild war stories.',
      effects: [],
    },
  ],
  [
    PrisonerEventType.CONVERSATIONS,
    {
      type: PrisonerEventType.CONVERSATIONS,
      title: 'Prisoner Conversations',
      description:
        'Some prisoners have been having quiet conversations about home.',
      effects: [],
    },
  ],
  [
    PrisonerEventType.RATIONS,
    {
      type: PrisonerEventType.RATIONS,
      title: 'Rations Complaint',
      description: 'Prisoners are complaining about the quality of rations.',
      effects: [{ type: 'morale_change', value: -1 }],
    },
  ],
  [
    PrisonerEventType.TRADE,
    {
      type: PrisonerEventType.TRADE,
      title: 'Prisoner Trade',
      description:
        'Prisoners have been trading personal items among themselves.',
      effects: [],
    },
  ],
  [
    PrisonerEventType.VETERAN,
    {
      type: PrisonerEventType.VETERAN,
      title: 'Veteran Prisoner',
      description:
        'A veteran prisoner shares tactical insights that impress the guards.',
      effects: [],
    },
  ],
  [
    PrisonerEventType.GRAFFITI,
    {
      type: PrisonerEventType.GRAFFITI,
      title: 'Graffiti Found',
      description:
        'Guards discover graffiti scratched into the holding cell walls.',
      effects: [],
    },
  ],
  [
    PrisonerEventType.PRAYER,
    {
      type: PrisonerEventType.PRAYER,
      title: 'Prisoner Prayer',
      description: 'Prisoners hold a quiet prayer service together.',
      effects: [],
    },
  ],
  [
    PrisonerEventType.BARTERING,
    {
      type: PrisonerEventType.BARTERING,
      title: 'Bartering',
      description:
        'Prisoners attempt to barter with the guards for small comforts.',
      effects: [],
    },
  ],
  [
    PrisonerEventType.SONGS,
    {
      type: PrisonerEventType.SONGS,
      title: 'Prisoner Songs',
      description: 'The prisoners are singing their faction anthem.',
      effects: [],
    },
  ],
  [
    PrisonerEventType.PROPAGANDA,
    {
      type: PrisonerEventType.PROPAGANDA,
      title: 'Propaganda',
      description: 'A prisoner is spreading propaganda among the others.',
      effects: [{ type: 'morale_change', value: -1 }],
    },
  ],
  [
    PrisonerEventType.PLOTTING,
    {
      type: PrisonerEventType.PLOTTING,
      title: 'Plotting Overheard',
      description:
        'Guards overhear prisoners plotting something. Extra watch assigned.',
      effects: [],
    },
  ],
  [
    PrisonerEventType.LETTER,
    {
      type: PrisonerEventType.LETTER,
      title: 'Letter Request',
      description:
        'A prisoner requests to write a letter to family. Permission granted.',
      effects: [],
    },
  ],
  [
    PrisonerEventType.ILLNESS,
    {
      type: PrisonerEventType.ILLNESS,
      title: 'Prisoner Illness',
      description: 'A prisoner has fallen ill. Medical attention provided.',
      effects: [
        {
          type: 'financial',
          amount: -500,
          description: 'Prisoner medical treatment',
        },
      ],
    },
  ],
  [
    PrisonerEventType.PARANOIA,
    {
      type: PrisonerEventType.PARANOIA,
      title: 'Prisoner Paranoia',
      description: 'A prisoner is showing signs of paranoia and distrust.',
      effects: [],
    },
  ],
  [
    PrisonerEventType.SINGING,
    {
      type: PrisonerEventType.SINGING,
      title: 'Singing',
      description: 'A prisoner sings quietly to themselves through the night.',
      effects: [],
    },
  ],
  [
    PrisonerEventType.HOLIDAY,
    {
      type: PrisonerEventType.HOLIDAY,
      title: 'Holiday Observance',
      description: 'Prisoners observe a holiday from their faction calendar.',
      effects: [],
    },
  ],
  [
    PrisonerEventType.WHISPERS,
    {
      type: PrisonerEventType.WHISPERS,
      title: 'Whispers',
      description:
        'Hushed whispers among the prisoners. Guards increase patrols.',
      effects: [],
    },
  ],
  [
    PrisonerEventType.SENTIMENTAL_ITEM,
    {
      type: PrisonerEventType.SENTIMENTAL_ITEM,
      title: 'Sentimental Item',
      description:
        'A prisoner clutches a photo of loved ones. Guards allow it.',
      effects: [],
    },
  ],
  [
    PrisonerEventType.PHOTO,
    {
      type: PrisonerEventType.PHOTO,
      title: 'Photo Discovered',
      description:
        "A prisoner's personal photo reveals information about their unit.",
      effects: [],
    },
  ],
]);
