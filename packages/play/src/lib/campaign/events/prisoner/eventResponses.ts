/**
 * The answers to the prisoner events that ask for one. Our own rules: MekHQ
 * keeps its events' responses in data files this game does not have. The first
 * answer of each is the mildest and costs no money; an unanswered event takes
 * it at the next fortnightly check.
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
import { QUIET_EVENT_RESPONSES } from './quietEventResponses';

export type { IPrisonerEventResponse } from './eventResponseParts';

export const EVENT_RESPONSES: ReadonlyMap<
  PrisonerEventType,
  readonly IPrisonerEventResponse[]
> = new Map<PrisonerEventType, readonly IPrisonerEventResponse[]>([
  [
    PrisonerEventType.ARGUMENT,
    [
      {
        id: 'ignore',
        label: 'Let Them Settle It',
        terms: 'Free. 1 in 6 chance that a prisoner dies.',
        effects: [],
        risk: { inSix: 1, effects: [deaths(1)] },
      },
      {
        id: 'separate',
        label: 'Separate Them',
        terms: 'Costs 500 C-bills. Capacity rises by 2 points for now.',
        effects: [money(-500, 'Extra holding space'), capacity(2)],
      },
      {
        id: 'free',
        label: 'Free the Troublemaker',
        terms: 'Free. One prisoner goes home.',
        effects: [{ type: 'prisoner_release', count: 1 }],
      },
    ],
  ],
  [
    PrisonerEventType.PLOTTING,
    [
      {
        id: 'watch',
        label: 'Keep Watching',
        terms: 'Free. 1 in 6 chance that some prisoners escape.',
        effects: [],
        risk: { inSix: 1, effects: [escapes(0.02)] },
      },
      {
        id: 'guards',
        label: 'Hire Extra Guards',
        terms: 'Costs 1,000 C-bills. Capacity rises by 5 points for now.',
        effects: [money(-1000, 'Extra guards'), capacity(5)],
      },
      {
        id: 'crackdown',
        label: 'Crack Down',
        terms:
          'Free. Capacity rises by 10 points for now. 2 in 6 chance that company morale falls.',
        effects: [capacity(10)],
        risk: { inSix: 2, effects: [MORALE_FALLS] },
      },
    ],
  ],
  [
    PrisonerEventType.LETTER,
    [
      {
        id: 'refuse',
        label: 'Refuse the Letter',
        terms: 'Free. Capacity falls by 2 points for now.',
        effects: [capacity(-2)],
      },
      {
        id: 'censor',
        label: 'Read It and Send It',
        terms: 'Costs 500 C-bills. Capacity rises by 5 points for now.',
        effects: [money(-500, 'Screening prisoner mail'), capacity(5)],
      },
    ],
  ],
  [
    PrisonerEventType.HOLIDAY,
    [
      {
        id: 'routine',
        label: 'Keep the Routine',
        terms: 'Free. Capacity falls by 5 points for now.',
        effects: [capacity(-5)],
      },
      {
        id: 'celebrate',
        label: 'Allow a Celebration',
        terms: 'Costs 1,000 C-bills. Capacity rises by 10 points for now.',
        effects: [money(-1000, 'Prisoner holiday meal'), capacity(10)],
      },
    ],
  ],
  [
    PrisonerEventType.PHOTO,
    [
      {
        id: 'return',
        label: 'Return the Photo',
        terms: 'Free. Capacity rises by 2 points for now.',
        effects: [capacity(2)],
      },
      {
        id: 'sell',
        label: 'Sell What It Shows',
        terms: 'Earns 2,000 C-bills. Capacity falls by 10 points for now.',
        effects: [money(2000, 'Intelligence sold'), capacity(-10)],
      },
    ],
  ],
  [
    PrisonerEventType.ESCAPE_ROPE,
    [
      {
        id: 'confiscate',
        label: 'Take the Rope Away',
        terms: 'Free. 2 in 6 chance that some prisoners still get out.',
        effects: [],
        risk: { inSix: 2, effects: [escapes(0.05)] },
      },
      {
        id: 'refit',
        label: 'Refit the Cells',
        terms: 'Costs 3,000 C-bills. Capacity rises by 5 points for now.',
        effects: [money(-3000, 'Cell refit'), capacity(5)],
      },
      {
        id: 'punish',
        label: 'Punish the Block',
        terms:
          'Free. Capacity rises by 10 points for now. 3 in 6 chance that company morale falls.',
        effects: [capacity(10)],
        risk: { inSix: 3, effects: [MORALE_FALLS] },
      },
    ],
  ],
  [
    PrisonerEventType.UNDERCOVER,
    [
      {
        id: 'isolate',
        label: 'Isolate the Agent',
        terms: 'Free. Capacity falls by 5 points for now.',
        effects: [capacity(-5)],
      },
      {
        id: 'interrogate',
        label: 'Interrogate the Agent',
        terms:
          'Free. Capacity rises by 10 points for now. 2 in 6 chance that a prisoner dies and company morale falls.',
        effects: [capacity(10)],
        risk: { inSix: 2, effects: [deaths(1), MORALE_FALLS] },
      },
      {
        id: 'sell',
        label: 'Sell the Agent Back',
        terms:
          'Earns 5,000 C-bills. One prisoner goes home. 3 in 6 chance that capacity falls by 10 points for now.',
        effects: [
          money(5000, 'Agent returned for a fee'),
          { type: 'prisoner_release', count: 1 },
        ],
        risk: { inSix: 3, effects: [capacity(-10)] },
      },
    ],
  ],
  ...QUIET_EVENT_RESPONSES,
]);
