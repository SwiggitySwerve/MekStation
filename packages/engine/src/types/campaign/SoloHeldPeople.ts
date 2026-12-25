/**
 * What the player decides about captured people on either side. The request
 * names who or which offer; every amount comes from the source.
 */
import { z } from 'zod';

import { soloHeadSchema, soloRequestIdSchema } from './SoloCampaign';

/** Built from the match and the enemy unit, so longer than other ids. */
const prisonerId = z.string().min(1).max(512);

export const soloHeldPeopleSchema = z.strictObject({
  kind: z.literal('DecideHeldPeople'),
  expected: soloHeadSchema,
  choice: z.discriminatedUnion('kind', [
    // Our people: the enemy's open offer, or one whose contract is over.
    z.strictObject({ kind: z.literal('PayRansom') }),
    z.strictObject({
      kind: z.literal('BuyBack'),
      pilotId: soloRequestIdSchema,
    }),
    // Their people: the offer that arrived on this day, or one of them.
    z.strictObject({
      kind: z.literal('AcceptRansom'),
      offeredOn: z.iso.date(),
    }),
    z.strictObject({ kind: z.literal('Release'), prisonerId }),
    z.strictObject({ kind: z.literal('Recruit'), prisonerId }),
  ]),
});
export type SoloHeldPeopleChoice = z.infer<
  typeof soloHeldPeopleSchema
>['choice'];
