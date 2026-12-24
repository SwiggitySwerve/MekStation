/**
 * Answers to the small events in which nothing has happened yet. Our own rules;
 * see eventResponses.ts, which holds the whole list.
 */
import { PrisonerEventType } from '@/types/campaign/events/randomEventTypes';

import {
  capacity,
  deaths,
  escapes,
  money,
  MORALE_FALLS,
  type IPrisonerEventResponse,
} from './eventResponseParts';

export const QUIET_EVENT_RESPONSES: ReadonlyArray<
  readonly [PrisonerEventType, readonly IPrisonerEventResponse[]]
> = [
  [
    PrisonerEventType.WILD_STORIES,
    [
      {
        id: 'listen',
        label: 'Let Them Talk',
        terms: 'Free. 1 in 6 chance that company morale falls.',
        effects: [],
        risk: { inSix: 1, effects: [MORALE_FALLS] },
      },
      {
        id: 'hush',
        label: 'Put a Stop to It',
        terms: 'Free. Capacity falls by 2 points for now.',
        effects: [capacity(-2)],
      },
    ],
  ],
  [
    PrisonerEventType.CONVERSATIONS,
    [
      {
        id: 'leave',
        label: 'Leave Them Be',
        terms: 'Free. 1 in 6 chance that some prisoners escape.',
        effects: [],
        risk: { inSix: 1, effects: [escapes(0.02)] },
      },
      {
        id: 'news',
        label: 'Bring Them News From Home',
        terms: 'Costs 500 C-bills. Capacity rises by 5 points for now.',
        effects: [money(-500, 'News for the prisoners'), capacity(5)],
      },
    ],
  ],
  [
    PrisonerEventType.TRADE,
    [
      {
        id: 'allow',
        label: 'Let Them Trade',
        terms: 'Free. 1 in 6 chance that a prisoner dies.',
        effects: [],
        risk: { inSix: 1, effects: [deaths(1)] },
      },
      {
        id: 'search',
        label: 'Search the Cells',
        terms: 'Free. Capacity falls by 2 points for now.',
        effects: [capacity(-2)],
      },
      {
        id: 'store',
        label: 'Run a Camp Store',
        terms: 'Costs 1,000 C-bills. Capacity rises by 5 points for now.',
        effects: [money(-1000, 'Camp store'), capacity(5)],
      },
    ],
  ],
  [
    PrisonerEventType.VETERAN,
    [
      {
        id: 'apart',
        label: 'Keep the Veteran Apart',
        terms: 'Free. Capacity falls by 2 points for now.',
        effects: [capacity(-2)],
      },
      {
        id: 'talk',
        label: 'Let the Guards Listen',
        terms:
          'Free. Capacity rises by 5 points for now. 2 in 6 chance that company morale falls.',
        effects: [capacity(5)],
        risk: { inSix: 2, effects: [MORALE_FALLS] },
      },
    ],
  ],
  [
    PrisonerEventType.GRAFFITI,
    [
      {
        id: 'ignore',
        label: 'Leave It on the Walls',
        terms: 'Free. 1 in 6 chance that company morale falls.',
        effects: [],
        risk: { inSix: 1, effects: [MORALE_FALLS] },
      },
      {
        id: 'scrub',
        label: 'Have It Scrubbed Off',
        terms: 'Costs 500 C-bills. Capacity rises by 2 points for now.',
        effects: [money(-500, 'Cleaning the cells'), capacity(2)],
      },
    ],
  ],
  [
    PrisonerEventType.PRAYER,
    [
      {
        id: 'permit',
        label: 'Permit the Service',
        terms: 'Free. Capacity rises by 2 points for now.',
        effects: [capacity(2)],
      },
      {
        id: 'forbid',
        label: 'Forbid Gatherings',
        terms:
          'Free. Capacity rises by 5 points for now. 3 in 6 chance that company morale falls.',
        effects: [capacity(5)],
        risk: { inSix: 3, effects: [MORALE_FALLS] },
      },
    ],
  ],
  [
    PrisonerEventType.BARTERING,
    [
      {
        id: 'refuse',
        label: 'Refuse the Guards Any Trade',
        terms: 'Free. Capacity falls by 2 points for now.',
        effects: [capacity(-2)],
      },
      {
        id: 'comforts',
        label: 'Issue Small Comforts',
        terms: 'Costs 1,000 C-bills. Capacity rises by 5 points for now.',
        effects: [money(-1000, 'Prisoner comforts'), capacity(5)],
      },
    ],
  ],
  [
    PrisonerEventType.SONGS,
    [
      {
        id: 'sing',
        label: 'Let Them Sing',
        terms: 'Free. 1 in 6 chance that company morale falls.',
        effects: [],
        risk: { inSix: 1, effects: [MORALE_FALLS] },
      },
      {
        id: 'silence',
        label: 'Silence Them',
        terms: 'Free. Capacity falls by 5 points for now.',
        effects: [capacity(-5)],
      },
    ],
  ],
  [
    PrisonerEventType.PARANOIA,
    [
      {
        id: 'watch',
        label: 'Keep an Eye on Them',
        terms: 'Free. 1 in 6 chance that a prisoner dies.',
        effects: [],
        risk: { inSix: 1, effects: [deaths(1)] },
      },
      {
        id: 'medic',
        label: 'Have a Medic See Them',
        terms: 'Costs 500 C-bills. Capacity rises by 2 points for now.',
        effects: [money(-500, 'Prisoner medical treatment'), capacity(2)],
      },
      {
        id: 'free',
        label: 'Send Them Home',
        terms: 'Free. One prisoner goes home.',
        effects: [{ type: 'prisoner_release', count: 1 }],
      },
    ],
  ],
  [
    PrisonerEventType.SINGING,
    [
      {
        id: 'let',
        label: 'Let It Pass',
        terms: 'Free. Capacity falls by 2 points for now.',
        effects: [capacity(-2)],
      },
      {
        id: 'bunks',
        label: 'Move the Bunks',
        terms: 'Costs 500 C-bills. Capacity rises by 2 points for now.',
        effects: [money(-500, 'Extra bunks'), capacity(2)],
      },
    ],
  ],
  [
    PrisonerEventType.WHISPERS,
    [
      {
        id: 'wait',
        label: 'Wait and Watch',
        terms: 'Free. 1 in 6 chance that some prisoners escape.',
        effects: [],
        risk: { inSix: 1, effects: [escapes(0.02)] },
      },
      {
        id: 'shakedown',
        label: 'Search the Cells',
        terms: 'Costs 500 C-bills. Capacity rises by 2 points for now.',
        effects: [money(-500, 'Cell search'), capacity(2)],
      },
      {
        id: 'split',
        label: 'Split the Block',
        terms: 'Costs 2,000 C-bills. Capacity rises by 5 points for now.',
        effects: [money(-2000, 'Splitting the block'), capacity(5)],
      },
    ],
  ],
  [
    PrisonerEventType.SENTIMENTAL_ITEM,
    [
      {
        id: 'keep',
        label: 'Let Them Keep It',
        terms: 'Free. Capacity rises by 2 points for now.',
        effects: [capacity(2)],
      },
      {
        id: 'confiscate',
        label: 'Confiscate It',
        terms: 'Free. Capacity falls by 5 points for now.',
        effects: [capacity(-5)],
      },
    ],
  ],
];
